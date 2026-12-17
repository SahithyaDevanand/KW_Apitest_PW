import { After, Before, When } from '@cucumber/cucumber';
import * as path from 'path';
import { apiOf, registerServices } from '../../lib/api-services';
import { describeScenario, markNotRun } from '../../lib/report';
import { settings } from '../../lib/config';
import { RunContext, runStep } from '../../lib/runner';
import { loadWorkbook, validate, Workbook } from '../../lib/workbook';
import { KwWorld } from '../support/world';

/**
 * One generic step runs every row of every scenario tab of the workbook (the feature files are generated from the
 * workbook, see lib/make-features.ts). A step line looks like:  step 3: Upload the document
 * The scenario name is the tab name; the workbook is the one the feature file was generated from.
 */
const loaded = new Map<string, Promise<Workbook>>();

function workbookFor(featureUri: string): Promise<Workbook> {
  const base = path.basename(featureUri, '.feature');
  const file = process.env.SCENARIO_FILE && process.env.SCENARIO_FILE.trim()
    ? path.resolve(process.cwd(), process.env.SCENARIO_FILE.trim())
    : path.join(process.cwd(), 'scenarios', `${base}.xlsx`);
  let p = loaded.get(file);
  if (!p) {
    p = loadWorkbook(file, settings().env).then((wb) => {
      const problems = validate(wb);
      if (problems.length) throw new Error(`The workbook has problems:\n  - ${problems.join('\n  - ')}`);
      registerServices(wb.services.map((s) => ({ service: s.service, api: s.api })));
      return wb;
    });
    loaded.set(file, p);
  }
  return p;
}

Before(function (this: KwWorld, { pickle }) {
  this.scenarioName = pickle.name;
  this.featureUri = pickle.uri;
  this.run = undefined;
});

When(/^step (\d+): (.*)$/, async function (this: KwWorld, no: string, _what: string) {
  const wb = await workbookFor(this.featureUri);
  if (!this.run) { this.run = new RunContext(wb, wb.data); this.run.scenario = this.scenarioName; }
  const scenario = wb.scenarios.find((s) => s.tab === this.scenarioName);
  if (scenario) describeScenario(scenario.tab, scenario.description);
  const step = scenario?.steps.find((s) => s.no === parseInt(no, 10));
  if (!step) throw new Error(`Step ${no} of "${this.scenarioName}" is not in the workbook any more. Run again to regenerate.`);
  const result = await runStep(this.run, step, (t) => this.log(t));
  if (result === 'skipped') return 'skipped';
});

/**
 * Rows marked "cleanup" in the "If it fails" column run at the end of the scenario, even when it failed or stopped early.
 * They only clean up what this scenario created; a problem there is a warning in the report, never a failure.
 */
After(async function (this: KwWorld) {
  let wbScenario;
  try {
    const wb = await workbookFor(this.featureUri);
    wbScenario = wb.scenarios.find((s) => s.tab === this.scenarioName);
  } catch {
    return;
  }
  const steps = wbScenario?.steps ?? [];
  const notRun = (why: string): void => {
    if (!wbScenario) return;
    describeScenario(wbScenario.tab, wbScenario.description);
    markNotRun(wbScenario.tab, steps.map((s) => ({ no: s.no, description: s.description, service: s.service, cleanup: s.onFail === 'cleanup' })), apiOf, why);
  };
  if (!this.run) { // no step ran (settings missing or blocked): nothing was created
    notRun('Not run: the settings of this environment are missing or the environment is blocked');
    return;
  }
  for (const step of steps.filter((s) => s.onFail === 'cleanup')) {
    try {
      await runStep(this.run, step, (t) => this.log(`Cleanup: ${t}`));
      this.log(`Cleanup done: ${step.description || step.service}`);
    } catch (e) {
      const why = e instanceof Error ? e.message : 'error';
      // a value that was never created (the scenario stopped before the upload) means there is nothing to clean up
      this.log(/is not known here/.test(why)
        ? `Cleanup not needed: ${step.description || step.service} (nothing was created).`
        : `WARNING, cleanup did not work: ${step.description || step.service}. ${why}`);
    }
  }
  notRun('Not run');
});
