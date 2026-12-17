import { AfterAll, Before, setDefaultTimeout } from '@cucumber/cucumber';
import { accessToken } from '../../lib/auth';
import { closeApiContext } from '../../lib/api-client';
import { offerDatabaseCleanup } from '../../lib/db-cleanup';
import { writeReport } from '../../lib/report';
import { createdInThisRun } from '../../lib/runner';
import { blockedReason, missing, missingMessage, settings } from '../../lib/config';
import { KwWorld } from './world';

// The scenarios wait for a lambda that runs every 2 minutes, so a step may take several minutes.
setDefaultTimeout(20 * 60 * 1000);

// Without the API settings the scenarios are skipped (not failed), and the report says why.
Before(function (this: KwWorld) {
  const s = settings();
  if (blockedReason(s)) throw new Error(blockedReason(s));
  if (missing(s).length) {
    this.log(`Skipped: ${missingMessage(s)}`);
    return 'skipped';
  }
});

// Every scenario that calls the API with the tester's sign-in starts with a brand new token,
// asked for with the saved sign-in (no browser).
Before({ tags: '@write' }, async function (this: KwWorld) {
  await accessToken(true);
  this.log('A new token was requested for this scenario.');
});

AfterAll(async function () {
  await closeApiContext();
  const dbInfo = await offerDatabaseCleanup();
  try {
    const file = await writeReport(dbInfo, [...new Set(createdInThisRun)]);
    if (file) process.stdout.write(`\nExcel report: ${file}\n`);
  } catch (e) {
    process.stdout.write(`\nThe Excel report could not be written: ${e instanceof Error ? e.message : 'error'}\n`);
  }
});
