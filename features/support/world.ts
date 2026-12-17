import { World, setWorldConstructor, IWorldOptions } from '@cucumber/cucumber';
import { RunContext } from '../../lib/runner';

/**
 * Per-scenario state, shared by all steps of the scenario (Cucumber makes one World for each scenario).
 * The scenarios come from the Excel workbook (scenarios/*.xlsx), see features/step-definitions/excel.steps.ts.
 */
export class KwWorld extends World {
  scenarioName = '';
  featureUri = '';
  run?: RunContext;

  constructor(options: IWorldOptions) {
    super(options);
  }
}

setWorldConstructor(KwWorld);
