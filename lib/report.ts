import * as ExcelJS from 'exceljs';
import * as fs from 'fs';
import * as path from 'path';
import { settings } from './config';

/**
 * The Excel report of a run: reports/api_<environment>_<workspace>_<date>_<time>.xlsx
 *   Summary   every step of every scenario, grouped by scenario, with its status
 *   Failed    the steps that failed, with the request, the answer and the reason
 *   Passed    the steps that passed, with the request and the answer
 *   Skipped   the steps that did not run, and why
 *   Cleanup   the test tasks of the run: moved to the trash of the application? database cleanup prepared?
 * Tokens, keys, headers and the contents of documents are never written. Set REPORT_PAYLOADS=no to leave out the
 * request and answer columns too.
 */
export type Status = 'PASSED' | 'FAILED' | 'SKIPPED';
export interface ReportRow {
  scenario: string; no: number; what: string; service: string; api: string; cleanup: boolean;
  status: Status; message: string; http?: number; apiCode?: unknown; request?: unknown; response?: unknown; seconds: number;
}

const rows: ReportRow[] = [];
const scenarioText = new Map<string, string>();
const taskOwner = new Map<string, string>(); // task id -> scenario
const startedAt = new Date();

export const record = (r: ReportRow): void => { rows.push(r); };
export const noteTask = (scenario: string, taskId: string): void => { taskOwner.set(taskId, scenario); };
export const describeScenario = (name: string, description: string): void => { scenarioText.set(name, description); };

/** Adds the steps that never ran (an earlier step failed or skipped the scenario) as skipped rows. */
export function markNotRun(scenario: string, steps: Array<{ no: number; description: string; service: string; cleanup: boolean }>, apiOf: (s: string) => string, why: string): void {
  const done = new Set(rows.filter((r) => r.scenario === scenario).map((r) => r.no));
  const first = rows.find((r) => r.scenario === scenario && !r.cleanup && r.status !== 'PASSED');
  const reason = first
    ? `Not run: step ${first.no} ${first.status === 'FAILED' ? 'failed' : 'ended the scenario'}`
    : why;
  for (const s of steps) {
    if (done.has(s.no)) continue;
    rows.push({ scenario, no: s.no, what: s.description || s.service, service: s.service, api: apiOf(s.service), cleanup: s.cleanup,
      status: 'SKIPPED', message: s.cleanup ? 'Cleanup not needed: nothing was created' : reason, seconds: 0 });
  }
}

const HIDE_KEY = /token|authorization|password|passwd|secret|api[_-]?key|subscription|bearer|credential/i;
const BASE64 = /^[A-Za-z0-9+/=\s]{400,}$/;
const JWT = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/;

function scrub(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => scrub(x, key));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) out[k] = HIDE_KEY.test(k) ? '<hidden>' : scrub(x, k);
    return out;
  }
  if (typeof v === 'string') {
    if (JWT.test(v) || /^Bearer\s/i.test(v)) return '<hidden>';
    if (BASE64.test(v)) return `<file content, ${v.length} characters, not written>`;
  }
  return v;
}

function text(v: unknown): string {
  if (process.env.REPORT_PAYLOADS && process.env.REPORT_PAYLOADS.toLowerCase() === 'no') return '(switched off: REPORT_PAYLOADS=no)';
  if (v === undefined || v === null) return '';
  const t = JSON.stringify(scrub(v), null, 2);
  return t.length > 30000 ? `${t.slice(0, 30000)}\n... (cut, too long for one cell)` : t;
}

/** What the tester sees for a row: a cleanup that did not work is a warning, one with nothing to clean is skipped. */
function shown(r0: ReportRow): { status: Status | 'WARNING'; message: string } {
  const r = { ...r0, message: r0.message.split('\nCall log:')[0].replace(/\u001b\[[0-9;]*m/g, '') };
  if (r.cleanup && r.status === 'FAILED') {
    if (/is not known here/.test(r.message)) return { status: 'SKIPPED', message: 'Cleanup not needed: nothing was created' };
    return { status: 'WARNING', message: r.message };
  }
  return { status: r.status, message: r.message };
}

const code = (r: ReportRow): string => `${r.scenario}-${String(r.no).padStart(2, '0')}`;
const pad = (n: number): string => String(n).padStart(2, '0');
export const stamp = (d: Date): string => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}_${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
const COLORS: Record<string, [string, string]> = { PASSED: ['FFC6EFCE', 'FF006100'], FAILED: ['FFFFC7CE', 'FF9C0006'], SKIPPED: ['FFEDEDED', 'FF595959'], WARNING: ['FFFFEB9C', 'FF9C5700'] };
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } } } as const;

function header(ws: ExcelJS.Worksheet, rowNo: number, names: string[]): void {
  const row = ws.getRow(rowNo);
  names.forEach((n, i) => { const c = row.getCell(i + 1); c.value = n; c.font = HEAD.font; c.fill = HEAD.fill as ExcelJS.Fill; c.alignment = { vertical: 'middle' }; });
}
function statusCell(c: ExcelJS.Cell, status: string): void {
  const [bg, fg] = COLORS[status] ?? COLORS.SKIPPED;
  c.value = status; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } }; c.font = { bold: true, color: { argb: fg } };
}
const wrap: Partial<ExcelJS.Alignment> = { wrapText: true, vertical: 'top' };
const mono = { name: 'Consolas', size: 9 };

/** info: per test task, what the cleanup did. */
export async function writeReport(dbInfo: Map<string, string>, tasks: string[]): Promise<string | undefined> {
  if (!rows.length) return undefined;
  const s = settings();
  const order = [...new Set(rows.map((r) => r.scenario))];
  const sorted = [...rows].sort((a, b) => order.indexOf(a.scenario) - order.indexOf(b.scenario) || a.no - b.no);
  const view = sorted.map((r) => ({ r, ...shown(r) }));
  const count = (st: string): number => view.filter((v) => v.status === st).length;
  const wb = new ExcelJS.Workbook();

  // ---- Summary
  const sum = wb.addWorksheet('Summary');
  sum.columns = [{ width: 15 }, { width: 52 }, { width: 28 }, { width: 11 }, { width: 8 }, { width: 10 }, { width: 80 }];
  sum.mergeCells('A1:G1');
  sum.getCell('A1').value = `API Test Run — ${startedAt.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  sum.getCell('A1').font = { bold: true, size: 14 };
  const counts = [`Total: ${view.length}`, `Passed: ${count('PASSED')}`, `Failed: ${count('FAILED')}`, `Skipped: ${count('SKIPPED')}`];
  if (count('WARNING')) counts.push(`Warnings: ${count('WARNING')}`);
  counts.forEach((t, i) => { sum.getCell(2, i + 1).value = t; sum.getCell(2, i + 1).font = { bold: true }; });
  sum.mergeCells('A3:G3');
  sum.getCell('A3').value = `Environment: ${s.env}   |   Workspace: ${s.workspace}`;
  header(sum, 4, ['Code', 'What the step does', 'Service Name', 'Status', 'HTTP', 'API Code', 'Message / Reason']);
  let line = 5;
  const names = [...new Set(rows.map((r) => r.scenario))];
  for (const n of names) {
    const mine = view.filter((v) => v.r.scenario === n);
    const bad = mine.some((v) => v.status === 'FAILED');
    const skipped = mine.some((v) => v.status === 'SKIPPED' && !v.r.cleanup);
    const overall = bad ? 'FAILED' : skipped ? 'SKIPPED' : 'PASSED';
    sum.mergeCells(`A${line}:G${line}`);
    const g = sum.getCell(`A${line}`);
    g.value = `${n}   [${overall}]   ${mine.filter((v) => v.status === 'PASSED').length} passed, ${mine.filter((v) => v.status === 'FAILED').length} failed, ${mine.filter((v) => v.status === 'SKIPPED').length} skipped${scenarioText.get(n) ? `   —   ${scenarioText.get(n)!.slice(0, 160)}` : ''}`;
    g.font = { bold: true }; g.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E2F3' } };
    line++;
    for (const v of mine) {
      const row = sum.getRow(line);
      row.getCell(1).value = code(v.r); row.getCell(2).value = v.r.what; row.getCell(3).value = v.r.service;
      statusCell(row.getCell(4), v.status);
      if (v.r.http !== undefined) row.getCell(5).value = v.r.http;
      if (v.r.apiCode !== undefined && v.r.apiCode !== null) row.getCell(6).value = Number(v.r.apiCode) || String(v.r.apiCode);
      row.getCell(7).value = v.message; row.getCell(7).alignment = wrap; row.getCell(2).alignment = wrap;
      line++;
    }
  }

  // ---- Failed / Passed / Skipped
  const payloadSheet = (title: string, list: typeof view, withError: boolean): void => {
    const ws = wb.addWorksheet(title);
    const cols = ['Code', 'Scenario', 'Service Name', 'HTTP', 'API Code', 'Request Payload', 'Response Payload'].concat(withError ? ['Error'] : []);
    ws.columns = [{ width: 15 }, { width: 18 }, { width: 28 }, { width: 8 }, { width: 10 }, { width: 55 }, { width: 55 }].concat(withError ? [{ width: 70 }] : []);
    ws.mergeCells(1, 1, 1, 5); ws.getCell('A1').value = `${title} Tests`; ws.getCell('A1').font = { bold: true, size: 13 };
    header(ws, 2, cols);
    let r = 3;
    for (const v of list) {
      const row = ws.getRow(r++);
      row.getCell(1).value = code(v.r); row.getCell(2).value = v.r.scenario; row.getCell(3).value = v.r.service;
      if (v.r.http !== undefined) row.getCell(4).value = v.r.http;
      if (v.r.apiCode !== undefined && v.r.apiCode !== null) row.getCell(5).value = Number(v.r.apiCode) || String(v.r.apiCode);
      row.getCell(6).value = text(v.r.request); row.getCell(7).value = text(v.r.response);
      for (const c of [6, 7]) { row.getCell(c).alignment = wrap; row.getCell(c).font = mono; }
      if (withError) { row.getCell(8).value = v.message; row.getCell(8).alignment = wrap; }
    }
    ws.views = [{ state: 'frozen', ySplit: 2 }];
  };
  payloadSheet('Failed', view.filter((v) => v.status === 'FAILED' || v.status === 'WARNING'), true);
  payloadSheet('Passed', view.filter((v) => v.status === 'PASSED'), false);

  const sk = wb.addWorksheet('Skipped');
  sk.columns = [{ width: 15 }, { width: 18 }, { width: 28 }, { width: 100 }];
  sk.mergeCells('A1:D1'); sk.getCell('A1').value = 'Skipped Tests'; sk.getCell('A1').font = { bold: true, size: 13 };
  header(sk, 2, ['Code', 'Scenario', 'Service Name', 'Reason']);
  let k = 3;
  for (const v of view.filter((x) => x.status === 'SKIPPED')) {
    const row = sk.getRow(k++);
    row.getCell(1).value = code(v.r); row.getCell(2).value = v.r.scenario; row.getCell(3).value = v.r.service; row.getCell(4).value = v.message; row.getCell(4).alignment = wrap;
  }

  // ---- Cleanup (what happened to the test tasks)
  const cl = wb.addWorksheet('Cleanup');
  cl.columns = [{ width: 30 }, { width: 18 }, { width: 38 }, { width: 80 }];
  cl.mergeCells('A1:D1'); cl.getCell('A1').value = 'Cleanup of the test tasks'; cl.getCell('A1').font = { bold: true, size: 13 };
  header(cl, 2, ['Task', 'Scenario', 'Moved to the trash in the application', 'Database cleanup (run the SQL file in pgAdmin)']);
  let c = 3;
  for (const t of tasks) {
    const scenario = taskOwner.get(t) ?? '';
    const del = rows.find((r) => r.scenario === scenario && r.cleanup && r.service === 'delete_task');
    const row = cl.getRow(c++);
    row.getCell(1).value = t; row.getCell(2).value = scenario;
    row.getCell(3).value = !del ? 'no cleanup step in the scenario' : shown(del).status === 'PASSED' ? 'yes' : `no (${shown(del).status.toLowerCase()})`;
    row.getCell(4).value = dbInfo.get(t) ?? 'not offered';
  }
  if (c === 3) cl.getCell('A3').value = 'No test task was created in this run.';

  const dir = path.resolve(process.cwd(), process.env.REPORT_DIR || 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `api_${s.env}_${s.workspace}_${stamp(startedAt)}.xlsx`.replace(/[^A-Za-z0-9._-]/g, '_'));
  await wb.xlsx.writeFile(file);
  return path.relative(process.cwd(), file);
}
