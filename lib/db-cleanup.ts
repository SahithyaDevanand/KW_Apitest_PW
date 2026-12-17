import * as fs from 'fs';
import * as path from 'path';
import * as readline from 'readline';
import { settings } from './config';
import { createdInThisRun } from './runner';

/**
 * At the end of a run: ask the tester whether the test task(s) should also be removed from the database.
 * Only after a clear "yes" is anything prepared, and even then the tool does not touch the database itself:
 * it saves two SQL files (Insights tables and application tables; the test task id already filled in, counting only) that the tester opens and runs in pgAdmin.
 * No database login is needed here. Nobody at the keyboard (Jenkins, a script) means "no".
 */
const TEMPLATES = [
  { template: 'cleanup_task.sql', prefix: 'cleanup_', label: 'Insights tables (kwi_)' },
  { template: 'cleanup_task_app.sql', prefix: 'cleanup_app_', label: 'application tables (kw_)' },
];
const OUT_DIR = path.join('test-data', 'sql', 'ready');

function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (a) => { rl.close(); resolve(a.trim().toLowerCase()); });
  });
}

export function prepareSql(taskId: string, root = process.cwd(), which = TEMPLATES[0]): string {
  if (!/^T[0-9]{8}-[0-9]{6}-[0-9]{6}$/.test(taskId)) throw new Error('not a test task id');
  const template = fs.readFileSync(path.join(root, 'test-data', 'sql', which.template), 'utf8');
  const line = /^(\s*v_task\s+text\s*:=\s*)'[^']*'/m;
  if (!line.test(template)) throw new Error(`the line "v_task text := '...'" was not found in ${which.template}`);
  const filled = template.replace(line, `$1'${taskId}'`);
  fs.mkdirSync(path.join(root, OUT_DIR), { recursive: true });
  const file = path.join(OUT_DIR, `${which.prefix}${taskId}.sql`);
  fs.writeFileSync(path.join(root, file), filled);
  return file;
}

export async function offerDatabaseCleanup(): Promise<Map<string, string>> {
  const info = new Map<string, string>();
  const tasks = [...new Set(createdInThisRun)];
  if (!tasks.length) return info;
  const out = (t: string) => process.stdout.write(`${t}\n`);
  if ((process.env.DB_CLEANUP || '').toLowerCase() === 'no') { tasks.forEach((t) => info.set(t, 'not offered (DB_CLEANUP=no)')); return info; }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    out(`\nThis run created ${tasks.length} test task(s). Nobody is at the keyboard, so the database cleanup was not offered.`);
    tasks.forEach((t) => info.set(t, 'not offered (nobody at the keyboard)'));
    return info;
  }
  const names = tasks.join(', ');
  out(`\nThis run created the test task ${names} (environment ${settings().env}).`);
  const a = await ask('Prepare the database cleanup for it? Nothing is deleted yet. (yes / no): ');
  if (a !== 'yes' && a !== 'y') { out('OK, the database was left as it is.'); tasks.forEach((t) => info.set(t, 'answered no: database left as it is')); return info; }
  for (const t of tasks) {
    const files: string[] = [];
    for (const which of TEMPLATES) {
      try {
        const file = prepareSql(t, process.cwd(), which);
        out(`Saved (${which.label}): ${file}`);
        files.push(file);
      } catch (e) {
        out(`Could not prepare ${which.template} for ${t}: ${e instanceof Error ? e.message : 'error'}`);
      }
    }
    info.set(t, files.length ? `SQL files prepared: ${files.join(' and ')}` : 'could not prepare the SQL files');
  }
  out('Next: open each file in pgAdmin (Query Tool on db_kwtest) and run it. It only counts the rows first.');
  out('If the list looks right, change  v_dry := true  to  v_dry := false  and run it again.');
  return info;
}
