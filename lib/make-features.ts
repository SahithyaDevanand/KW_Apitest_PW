import * as fs from 'fs';
import * as path from 'path';
import { loadWorkbook, validate, workbookFiles, looksLikeRead } from './workbook';

/**
 * Turns each scenarios workbook into a Cucumber feature file (features/generated/<workbook>.feature) so the normal run,
 * the reports and the Allure steps all work. One scenario per tab; one line per step.
 *   npm run features          (bash run-tests.sh does this first)
 *   npm run check             the same, but only reads the workbook and lists every problem it finds (no API calls)
 */
async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const files = workbookFiles();
  if (files.length === 0) {
    console.log('No scenarios workbook found in the scenarios folder.');
    return;
  }
  const outDir = path.join(process.cwd(), 'features', 'generated');
  fs.mkdirSync(outDir, { recursive: true });
  if (!checkOnly) for (const f of fs.readdirSync(outDir)) if (f.endsWith('.feature')) fs.rmSync(path.join(outDir, f));

  let bad = 0;
  for (const file of files) {
    const base = path.basename(file, path.extname(file));
    const wb = await loadWorkbook(file);
    const problems = validate(wb);
    if (problems.length) {
      bad += problems.length;
      console.error(`\n${path.basename(file)} has ${problems.length} problem(s):`);
      for (const p of problems) console.error(`  - ${p}`);
      continue;
    }
    const ran = wb.scenarios.filter((s) => s.run);
    if (checkOnly) {
      console.log(`${path.basename(file)}: OK. ${ran.length} scenario(s) will run:`);
      for (const s of wb.scenarios) console.log(`  ${s.run ? 'run ' : 'off '} ${s.tab}  (${s.steps.length} steps)  ${s.tags.join(' ')}`);
      continue;
    }
    const lines: string[] = [
      `# Generated from scenarios/${path.basename(file)} by npm run features. Do not edit: change the workbook instead.`,
      `Feature: ${base}`,
      '',
    ];
    for (const s of ran) {
      const changes = s.steps.some((st) => {
        const row = wb.services.find((x) => x.service === st.service);
        return row ? row.changes : !looksLikeRead(st.service);
      });
      const tags = ['@api', '@excel', ...(changes ? ['@write'] : []), ...s.tags];
      lines.push(`  ${[...new Set(tags)].join(' ')}`);
      lines.push(`  Scenario: ${s.tab}`);
      if (s.description) lines.push(`    # ${s.description.replace(/\s+/g, ' ')}`);
      for (const st of s.steps.filter((x) => x.onFail !== 'cleanup')) lines.push(`    When step ${st.no}: ${st.description || st.service}`);
      lines.push('');
    }
    fs.writeFileSync(path.join(outDir, `${base}.feature`), lines.join('\n'), 'utf8');
    console.log(`${path.basename(file)}: ${ran.length} scenario(s) ready.`);
  }
  if (bad) process.exit(1);
}

main().catch((e) => {
  console.error(`\nCould not read the workbook: ${e instanceof Error ? e.message : 'unknown error'}`);
  process.exit(1);
});
