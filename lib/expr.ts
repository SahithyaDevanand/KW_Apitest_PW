/**
 * The small "checks" language of the Expect column, and the paths that find a value inside an API answer.
 * Nobody has to code: a check is one line of plain words.
 *
 *   payload.status = success                          the value at that path equals success (case does not matter)
 *   payload.items.entityValue = PAP-AT-1              a list is searched automatically: ANY item matches
 *   none payload.items.entityValue = PAP-AT-1         no item matches
 *   all payload.logs.status = 200                     every item matches
 *   payload.workflows[workflowName=Claims].executionId exists
 *   payload.documents[0].documentId exists            [0] = the first item
 *   payload.logs[serviceName=triage_task][response.result.skipped!=true] exists     filters can be chained
 *   payload.x is empty / is not empty / missing / exists
 *   payload.x contains word      payload.x matches ^status=(open|closed)$      payload.n >= 3
 *   count payload.items >= 1                          how many values are found
 *   statusCode = 400                                  the answer's own statusCode / httpStatus can be checked too
 *
 * Several checks go in one cell, one per line (or separated by ;). Paths have no spaces.
 */

type Tok =
  | { kind: 'key'; key: string }
  | { kind: 'index'; n: number }
  | { kind: 'star' }
  | { kind: 'filter'; path: string; negate: boolean; value: string };

export function parsePath(p: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < p.length) {
    const c = p[i];
    if (c === '.') { i++; continue; }
    if (c === '[') {
      const j = p.indexOf(']', i);
      if (j < 0) throw new Error(`The path "${p}" is missing a closing ]`);
      const inner = p.slice(i + 1, j);
      i = j + 1;
      if (inner === '*') toks.push({ kind: 'star' });
      else if (/^\d+$/.test(inner)) toks.push({ kind: 'index', n: parseInt(inner, 10) });
      else {
        const m = /^([^=!]+?)(!=|=)(.*)$/.exec(inner);
        if (!m) throw new Error(`The filter [${inner}] in "${p}" must look like [name=value] or [name!=value]`);
        toks.push({ kind: 'filter', path: m[1], negate: m[2] === '!=', value: m[3] });
      }
      continue;
    }
    let j = i;
    while (j < p.length && p[j] !== '.' && p[j] !== '[') j++;
    const key = p.slice(i, j);
    i = j;
    toks.push(/^\d+$/.test(key) ? { kind: 'index', n: parseInt(key, 10) } : { kind: 'key', key });
  }
  return toks;
}

export const norm = (v: unknown): string =>
  v === undefined || v === null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v)).trim().toLowerCase();

const isDefined = (v: unknown): boolean => v !== undefined && v !== null;

export function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

const expand = (n: unknown): unknown[] => (Array.isArray(n) ? n : [n]);

/** All the values found at the path (a list is opened up automatically). Missing values come back as undefined. */
export function evaluate(root: unknown, toks: Tok[]): unknown[] {
  let nodes: unknown[] = [root];
  for (const t of toks) {
    const next: unknown[] = [];
    for (const n of nodes) {
      if (t.kind === 'key') {
        for (const e of expand(n)) next.push(e !== null && typeof e === 'object' ? (e as Record<string, unknown>)[t.key] : undefined);
      } else if (t.kind === 'index') {
        next.push(Array.isArray(n) ? n[t.n] : undefined);
      } else if (t.kind === 'star') {
        if (Array.isArray(n)) next.push(...n); else next.push(n);
      } else {
        for (const e of expand(n)) {
          if (!isDefined(e)) continue;
          const seen = evaluate(e, parsePath(t.path)).flatMap(expand);
          const equal = seen.some((v) => norm(v) === norm(t.value));
          if (t.negate ? !equal : equal) next.push(e);
        }
      }
    }
    nodes = next;
  }
  return nodes.flatMap(expand);
}

export type Quantifier = 'any' | 'all' | 'none';
export interface Check {
  text: string;
  quant?: Quantifier;
  count: boolean;
  path: string;
  op: string;
  value: string;
}

const CHECK = /^(?:(any|all|none)\s+)?(count\s+)?(\S+)\s+(is not empty|is empty|exists|missing|!=|>=|<=|=|>|<|contains|matches)(?:\s+(.*))?$/i;

export function parseChecks(text: string): Check[] {
  const out: Check[] = [];
  for (const raw of text.split(/\r?\n|;/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = CHECK.exec(line);
    if (!m) {
      throw new Error(`Cannot read the check "${line}". Write it with spaces, like:  payload.status = success   (words: = != contains matches exists missing is empty is not empty)`);
    }
    let value = (m[5] ?? '').trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    const c: Check = { text: line, quant: m[1] ? (m[1].toLowerCase() as Quantifier) : undefined, count: !!m[2], path: m[3], op: m[4].toLowerCase(), value };
    parsePath(c.path); // fail early on a badly written path
    if (c.op === 'matches') new RegExp(`^(?:${c.value})$`, 'is'); // and on a badly written pattern
    out.push(c);
  }
  return out;
}

function compareNumbers(op: string, a: number, b: number): boolean {
  switch (op) {
    case '=': return a === b;
    case '!=': return a !== b;
    case '>': return a > b;
    case '<': return a < b;
    case '>=': return a >= b;
    case '<=': return a <= b;
    default: return false;
  }
}

export interface Outcome { ok: boolean; why: string }

/** Runs one check on an answer. The explanation holds counts only, never the values found. */
export function runCheck(root: unknown, c: Check): Outcome {
  const values = evaluate(root, parsePath(c.path));
  const defined = values.filter(isDefined);

  if (c.count) {
    const ok = compareNumbers(c.op, defined.length, Number(c.value));
    return { ok, why: `${defined.length} value(s) found` };
  }
  if (c.op === 'exists') return { ok: defined.length > 0, why: `${defined.length} value(s) found` };
  if (c.op === 'missing') return { ok: defined.length === 0, why: `${defined.length} value(s) found` };

  let test: (v: unknown) => boolean;
  switch (c.op) {
    case '=': test = (v) => norm(v) === norm(c.value); break;
    case '!=': test = (v) => norm(v) !== norm(c.value); break;
    case 'contains': test = (v) => norm(v).includes(norm(c.value)); break;
    case 'matches': { const re = new RegExp(`^(?:${c.value})$`, 'is'); test = (v) => re.test(v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)); break; }
    case 'is empty': test = (v) => isEmpty(v); break;
    case 'is not empty': test = (v) => !isEmpty(v); break;
    default: test = (v) => { const a = Number(v); const b = Number(c.value); return Number.isFinite(a) && Number.isFinite(b) && compareNumbers(c.op, a, b); };
  }
  const quant: Quantifier = c.quant ?? (c.op === '!=' || c.op === 'is empty' ? 'all' : 'any');
  const passing = values.filter(test).length;
  const ok = quant === 'any' ? passing > 0 : quant === 'all' ? passing === values.length : passing === 0;
  return { ok, why: `${values.length} value(s) found, ${passing} matching` };
}

/** The root a path starts from: the answer itself (statusCode, statusMessage, payload) plus the HTTP status. */
export const rootOf = (body: unknown, httpStatus: number): Record<string, unknown> =>
  ({ ...(body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}), httpStatus });
