import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';
import { Api } from './api-services';
import { parseChecks } from './expr';
import { BUILTIN_NAMES, TOKEN } from './template';

/**
 * The scenarios workbook (scenarios/*.xlsx). Everything a tester edits lives here; no code.
 *   Scenarios   which tab is a scenario, whether it runs, its tags
 *   Services    every service and which API answers it   (a new service = a new row)
 *   Data        the test values, with a column per environment that overrides "Default"
 *   <one tab per scenario>   one row per step
 */
export interface ServiceRow { service: string; api: Api; changes: boolean; description: string }

export interface Step {
  no: number;
  row: number;
  description: string;
  service: string;
  request: string;
  waitAfter: number;
  timeout: number;
  every: number;
  expect: string;
  keep: string;
  onFail: 'fail' | 'skip' | 'cleanup';
}

export interface ScenarioDef { tab: string; run: boolean; tags: string[]; description: string; steps: Step[] }

export interface Workbook {
  file: string;
  services: ServiceRow[];
  data: Map<string, string>;
  dataNames: Set<string>;
  scenarios: ScenarioDef[];
  problems: string[];
}

function cellText(cell: ExcelJS.Cell | undefined): string {
  if (!cell) return '';
  const v: any = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v.richText)) return v.richText.map((r: any) => r.text).join('').trim();
  if (v.result !== undefined && v.result !== null) return String(v.result).trim();
  if (typeof v.text === 'string') return v.text.trim();
  return String(cell.text ?? '').trim();
}

const key = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const yes = (s: string): boolean => ['yes', 'y', 'true', '1', 'x'].includes(s.trim().toLowerCase());

function headerRow(ws: ExcelJS.Worksheet, mustHave: string): { row: number; cols: Map<string, number> } | undefined {
  for (let r = 1; r <= Math.min(ws.rowCount, 12); r++) {
    const cols = new Map<string, number>();
    ws.getRow(r).eachCell((cell, c) => { const t = key(cellText(cell)); if (t) cols.set(t, c); });
    if (cols.has(key(mustHave))) return { row: r, cols };
  }
  return undefined;
}

function pick(cols: Map<string, number>, ...names: string[]): number | undefined {
  for (const n of names) { const c = cols.get(key(n)); if (c) return c; }
  return undefined;
}

function normalizeApi(text: string): Api | undefined {
  const t = text.toLowerCase();
  if (t.includes('ingest')) return 'kwingestion';
  if (t.includes('tool')) return 'kwtool';
  if (t.includes('insight')) return 'kwinsights';
  return undefined;
}

/** A guess for a service the sheet does not mark: reading services start with get_ / load_ / list_. */
export const looksLikeRead = (service: string): boolean => /^(get|load|list|read|search|find|check)_/.test(service);

export async function loadWorkbook(file: string, env?: string): Promise<Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const problems: string[] = [];
  const out: Workbook = { file, services: [], data: new Map(), dataNames: new Set(), scenarios: [], problems };

  // ---- Services
  const sv = wb.worksheets.find((w) => key(w.name) === 'services');
  if (!sv) problems.push('The workbook has no "Services" sheet.');
  else {
    const h = headerRow(sv, 'Service');
    if (!h) problems.push('Services: the header row (Service | API | Changes data | Description) was not found.');
    else {
      const cS = pick(h.cols, 'Service')!, cA = pick(h.cols, 'API'), cC = pick(h.cols, 'Changes data'), cD = pick(h.cols, 'Description');
      for (let r = h.row + 1; r <= sv.rowCount; r++) {
        const row = sv.getRow(r);
        const name = cellText(row.getCell(cS));
        if (!name) continue;
        const api = normalizeApi(cA ? cellText(row.getCell(cA)) : '');
        if (!api) { problems.push(`Services row ${r}: the API of "${name}" must be kwingestion, kwtool or kwinsights.`); continue; }
        const changesText = cC ? cellText(row.getCell(cC)) : '';
        out.services.push({ service: name, api, changes: changesText ? yes(changesText) : !looksLikeRead(name), description: cD ? cellText(row.getCell(cD)) : '' });
      }
    }
  }

  // ---- Data
  const dt = wb.worksheets.find((w) => key(w.name) === 'data');
  if (!dt) problems.push('The workbook has no "Data" sheet.');
  else {
    const h = headerRow(dt, 'Name');
    if (!h) problems.push('Data: the header row (Name | Default | <environment> ...) was not found.');
    else {
      const cN = pick(h.cols, 'Name')!, cDef = pick(h.cols, 'Default', 'Value');
      const cEnv = env ? pick(h.cols, env) : undefined;
      for (let r = h.row + 1; r <= dt.rowCount; r++) {
        const row = dt.getRow(r);
        const name = cellText(row.getCell(cN));
        if (!name) continue;
        out.dataNames.add(name);
        const specific = cEnv ? cellText(row.getCell(cEnv)) : '';
        const value = specific || (cDef ? cellText(row.getCell(cDef)) : '');
        out.data.set(name, value);
      }
    }
  }

  // ---- Scenarios index
  const ix = wb.worksheets.find((w) => key(w.name) === 'scenarios');
  const listed: Array<{ tab: string; run: boolean; tags: string[]; description: string }> = [];
  if (!ix) problems.push('The workbook has no "Scenarios" sheet.');
  else {
    const h = headerRow(ix, 'Tab');
    if (!h) problems.push('Scenarios: the header row (Tab | Run | Tags | Description) was not found.');
    else {
      const cT = pick(h.cols, 'Tab')!, cR = pick(h.cols, 'Run'), cG = pick(h.cols, 'Tags'), cD = pick(h.cols, 'Description');
      for (let r = h.row + 1; r <= ix.rowCount; r++) {
        const row = ix.getRow(r);
        const tab = cellText(row.getCell(cT));
        if (!tab) continue;
        const tags = (cG ? cellText(row.getCell(cG)) : '').split(/[\s,]+/).filter(Boolean).map((t) => (t.startsWith('@') ? t : `@${t}`));
        listed.push({ tab, run: cR ? yes(cellText(row.getCell(cR))) : true, tags, description: cD ? cellText(row.getCell(cD)) : '' });
      }
    }
  }

  // ---- one tab per scenario
  for (const item of listed) {
    const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === item.tab.toLowerCase());
    if (!ws) { problems.push(`Scenarios: the tab "${item.tab}" does not exist.`); continue; }
    const h = headerRow(ws, 'Service');
    if (!h) { problems.push(`${item.tab}: the header row (Step | What this step does | Service | Request | ...) was not found.`); continue; }
    const c = {
      no: pick(h.cols, 'Step', 'Step no'), desc: pick(h.cols, 'What this step does', 'Description', 'Name'),
      service: pick(h.cols, 'Service')!, request: pick(h.cols, 'Request', 'Request payload'),
      wait: pick(h.cols, 'Wait after (sec)', 'Wait after'), timeout: pick(h.cols, 'Keep trying for (sec)', 'Keep trying for', 'Timeout'),
      every: pick(h.cols, 'Try every (sec)', 'Try every', 'Every'), expect: pick(h.cols, 'Expect', 'Check'),
      keep: pick(h.cols, 'Keep', 'Save'), onFail: pick(h.cols, 'If it fails', 'On failure'),
    };
    const steps: Step[] = [];
    const num = (r: ExcelJS.Row, col: number | undefined, what: string, fallback: number): number => {
      const t = col ? cellText(r.getCell(col)) : '';
      if (!t) return fallback;
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) { problems.push(`${item.tab} row ${r.number}: "${what}" must be a number of seconds, not "${t}".`); return fallback; }
      return n;
    };
    for (let r = h.row + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const service = cellText(row.getCell(c.service));
      if (!service) continue;
      const fail = (c.onFail ? cellText(row.getCell(c.onFail)) : '').toLowerCase();
      steps.push({
        no: c.no && cellText(row.getCell(c.no)) ? parseInt(cellText(row.getCell(c.no)), 10) : steps.length + 1,
        row: r,
        description: (c.desc ? cellText(row.getCell(c.desc)) : '').replace(/\s*\r?\n\s*/g, ' '),
        service,
        request: c.request ? cellText(row.getCell(c.request)) : '',
        waitAfter: num(row, c.wait, 'Wait after (sec)', 0),
        timeout: num(row, c.timeout, 'Keep trying for (sec)', 0),
        every: num(row, c.every, 'Try every (sec)', 5) || 5,
        expect: c.expect ? cellText(row.getCell(c.expect)) : '',
        keep: c.keep ? cellText(row.getCell(c.keep)) : '',
        onFail: fail.startsWith('skip') ? 'skip' : fail.startsWith('clean') ? 'cleanup' : 'fail',
      });
    }
    out.scenarios.push({ tab: ws.name, run: item.run, tags: item.tags, description: item.description, steps });
  }
  return out;
}

// ---- checks that need no API --------------------------------------------------------------------------------------

const KEEP_LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s*$/;
export function parseKeep(text: string): Array<{ name: string; from: string }> {
  const out: Array<{ name: string; from: string }> = [];
  for (const raw of text.split(/\r?\n|;/)) {
    if (!raw.trim()) continue;
    const m = KEEP_LINE.exec(raw);
    if (!m) throw new Error(`Cannot read "${raw.trim()}" in the Keep column. Write it like:  task_id = payload.taskId`);
    if (m[1].toLowerCase() === 'data' || BUILTIN_NAMES.includes(m[1])) throw new Error(`"${m[1]}" is a reserved name; choose another name to keep.`);
    out.push({ name: m[1], from: m[2] });
  }
  return out;
}

/** Everything that can be found wrong without calling the API. Returns plain sentences. */
export function validate(wb: Workbook): string[] {
  const problems = [...wb.problems];
  const known = new Set(wb.services.map((s) => s.service));
  const dupes = wb.services.map((s) => s.service).filter((s, i, a) => a.indexOf(s) !== i);
  for (const d of new Set(dupes)) problems.push(`Services: "${d}" is listed more than once.`);

  for (const sc of wb.scenarios) {
    if (!sc.run) continue;
    if (sc.steps.length === 0) problems.push(`${sc.tab}: the tab has no steps.`);
    const kept = new Set<string>();
    for (const st of sc.steps) {
      const where = `${sc.tab} step ${st.no} (row ${st.row})`;
      if (!known.has(st.service)) problems.push(`${where}: the service "${st.service}" is not in the Services sheet. Add a row for it there.`);

      const tokensIn = (text: string): string[] => [...text.matchAll(TOKEN)].map((m) => m[1]);
      const all = [...tokensIn(st.request), ...tokensIn(st.expect), ...tokensIn(st.keep)];
      for (const t of all) {
        if (t.startsWith('data.')) { if (!wb.dataNames.has(t.slice(5))) problems.push(`${where}: the Data sheet has no row named "${t.slice(5)}".`); }
        else if (!kept.has(t) && t !== 'samples' && !BUILTIN_NAMES.includes(t)) problems.push(`${where}: {${t}} is used before any step kept it.`);
      }
      const plain = (text: string): string => text.replace(TOKEN, 'x');
      try { JSON.parse(plain(st.request) || '{}'); } catch (e) { problems.push(`${where}: the Request is not valid JSON (${e instanceof Error ? e.message : 'error'}).`); }
      try { parseChecks(plain(st.expect)); } catch (e) { problems.push(`${where}: ${e instanceof Error ? e.message : 'bad check'}`); }
      try { for (const k of parseKeep(st.keep)) kept.add(k.name); } catch (e) { problems.push(`${where}: ${e instanceof Error ? e.message : 'bad Keep'}`); }
    }
  }
  return problems;
}

export function workbookFiles(): string[] {
  const dir = path.join(process.cwd(), 'scenarios');
  const chosen = process.env.SCENARIO_FILE && process.env.SCENARIO_FILE.trim();
  if (chosen) return [path.resolve(process.cwd(), chosen)];
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.xlsx$/i.test(f) && !f.startsWith('~$')).sort().map((f) => path.join(dir, f));
}
