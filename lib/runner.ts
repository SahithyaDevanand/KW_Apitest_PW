import { call, payloadOf, problemOf, ApiCall } from './api-client';
import { signedInUser } from './auth';
import { settings } from './config';
import { isKnownService, apiOf } from './api-services';
import { parseChecks, parsePath, evaluate, runCheck, rootOf } from './expr';
import { sleep } from './poll';
import { fill, FillContext } from './template';
import { record, noteTask } from './report';
import { parseKeep, ServiceRow, Step, Workbook, looksLikeRead } from './workbook';

/**
 * Runs one row of a scenario tab: fill in the {placeholders}, call the service, check the answer, keep values for later.
 * The terminal and the Allure report get the service name, the HTTP status and the words of the checks, nothing more.
 * The Excel report (lib/report.ts) also gets the request and the answer, with tokens, keys and document bodies removed.
 * Never a token, a key or a header anywhere.
 */
const two = (n: number): string => String(n).padStart(2, '0');

export function newTaskId(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  return `T${stamp}-${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}000`;
}

/** The state of one scenario run. */
export class RunContext implements FillContext {
  vars = new Map<string, string>();
  /** The tab name, for the Excel report. */
  scenario = '';
  /** The tasks this scenario really created (used at the end to offer the database cleanup). */
  readonly createdTasks: string[] = [];
  readonly taskIdNew = newTaskId();
  constructor(readonly workbook: Workbook, readonly data: Map<string, string>) {}

  async builtin(name: string): Promise<string | undefined> {
    switch (name) {
      case 'workspace': return settings().workspace;
      case 'env': return settings().env;
      case 'new_task_id': return this.taskIdNew;
      case 'me': return signedInUser();
      default: return undefined;
    }
  }

  /** The ids this scenario made or learned about itself: the only ones it may change. */
  ownIds(): Set<string> {
    return new Set([this.taskIdNew, ...this.vars.values()]);
  }

  serviceRow(service: string): ServiceRow | undefined {
    return this.workbook.services.find((s) => s.service === service);
  }
}

/** Every task created during this whole run (all scenarios), for the question at the end. */
export const createdInThisRun: string[] = [];

export type StepResult = 'done' | 'skipped';

interface StepInfo { payload?: Record<string, unknown>; last?: ApiCall; skipReason?: string }

/** Runs one row and writes it to the Excel report (passed, failed or skipped). */
export async function runStep(ctx: RunContext, step: Step, log: (text: string) => void): Promise<StepResult> {
  const info: StepInfo = {};
  const t0 = Date.now();
  const base = { scenario: ctx.scenario, no: step.no, what: step.description || step.service, service: step.service,
    api: apiOf(step.service), cleanup: step.onFail === 'cleanup' };
  const seconds = (): number => Math.round((Date.now() - t0) / 100) / 10;
  try {
    const result = await runStepInner(ctx, step, log, info);
    record({ ...base, status: result === 'skipped' ? 'SKIPPED' : 'PASSED', message: result === 'skipped' ? (info.skipReason ?? '') : 'Checks met',
      http: info.last?.httpStatus, apiCode: info.last?.body?.statusCode, request: info.payload, response: info.last?.body ?? undefined, seconds: seconds() });
    return result;
  } catch (e) {
    record({ ...base, status: 'FAILED', message: e instanceof Error ? e.message : 'error',
      http: info.last?.httpStatus, apiCode: info.last?.body?.statusCode, request: info.payload, response: info.last?.body ?? undefined, seconds: seconds() });
    throw e;
  }
}

async function runStepInner(ctx: RunContext, step: Step, log: (text: string) => void, info: StepInfo): Promise<StepResult> {
  const where = `step ${step.no}`;
  if (!isKnownService(step.service) && !ctx.serviceRow(step.service)) {
    throw new Error(`${where}: the service "${step.service}" is not in the Services sheet. Add a row for it there.`);
  }

  // 1. the request
  const requestText = await fill(step.request || '{}', ctx, true);
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(requestText);
  } catch (e) {
    throw new Error(`${where}: the Request is not valid JSON after the values were filled in (${e instanceof Error ? e.message : 'error'}).`);
  }
  info.payload = payload;

  // 2. only change what this scenario created itself
  const row = ctx.serviceRow(step.service);
  const changes = row ? row.changes : !looksLikeRead(step.service);
  if (changes) {
    const own = ctx.ownIds();
    for (const k of ['taskId', 'documentId', 'executionId']) {
      const v = payload[k];
      if (v !== undefined && !own.has(String(v))) {
        throw new Error(`${where}: "${step.service}" changes data, but the ${k} in the Request is not one this scenario created. ` +
          'Use a value kept by an earlier step, for example {task_id}. The tests only change what they created themselves.');
      }
    }
  }

  // 3. the checks
  const checks = parseChecks(await fill(step.expect, ctx, false));
  const expectsAnError = checks.some((c) => /^(statusCode|statusMessage|httpStatus)\b/.test(c.path));

  // 4. call (again and again while "Keep trying" lasts)
  const deadline = Date.now() + step.timeout * 1000;
  let attempts = 0;
  let last: ApiCall;
  let failure = '';
  for (;;) {
    attempts++;
    last = await call(step.service, payload);
    failure = '';
    const problem = problemOf(last);
    if (problem && !expectsAnError) failure = problem;
    else {
      const root = rootOf(last.body, last.httpStatus);
      for (const c of checks) {
        const r = runCheck(root, c);
        if (!r.ok) { failure = `check not met: ${c.text}  (${r.why})`; break; }
      }
    }
    if (!failure) break;
    if (step.timeout <= 0 || Date.now() > deadline) break;
    await sleep(step.every * 1000);
  }
  info.last = last;
  log(`${step.service} (${apiOf(step.service)}): HTTP ${last.httpStatus}` + (attempts > 1 ? `, ${attempts} tries` : ''));

  if (failure) {
    const tries = attempts > 1 ? ` Tried ${attempts} times over ${step.timeout} seconds.` : '';
    if (step.onFail === 'skip') {
      info.skipReason = `${failure}.${tries}`.trim();
      log(`Skipped the rest of this scenario: ${failure}.${tries}`);
      return 'skipped';
    }
    throw new Error(`${where} "${step.description}": ${failure}.${tries}`);
  }

  if (step.service === 'create_task' && typeof payload.taskId === 'string') {
    ctx.createdTasks.push(payload.taskId);
    createdInThisRun.push(payload.taskId);
    noteTask(ctx.scenario, payload.taskId);
  }

  // 5. keep values for the next steps
  for (const k of parseKeep(step.keep)) {
    let value: string | undefined;
    if (/^\{.*\}$/.test(k.from)) value = await fill(k.from, ctx, false);
    else {
      const found = evaluate(rootOf(last.body, last.httpStatus), parsePath(await fill(k.from, ctx, false))).filter((v) => v !== undefined && v !== null);
      if (found.length) value = typeof found[0] === 'object' ? JSON.stringify(found[0]) : String(found[0]);
    }
    if (value === undefined || value === '') throw new Error(`${where}: nothing was found to keep as "${k.name}" (${k.from}).`);
    ctx.vars.set(k.name, value);
    log(`Kept ${k.name}`);
  }

  if (step.waitAfter > 0) {
    log(`Waiting ${step.waitAfter} seconds`);
    await sleep(step.waitAfter * 1000);
  }
  void payloadOf;
  return 'done';
}
