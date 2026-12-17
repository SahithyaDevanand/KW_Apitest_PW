# Kognitive Works API tests

Tests of the Kognitive Works API, with no pages involved. You do not need to code: the scenarios are written in an Excel
workbook, and the environments are small settings files.

## The three things you do

**1. Pick the environment.** Same as the Python apitest_tool. `env.json` says which environment and workspace:

```json
{ "active_config": "kwtest", "active_workspace": "ClaimsOperations" }
```

Each environment has a file `config/<active_config>.json` (endpoints, `api_key`, `authType` `azure` or `aws`, and `auth` with
`clientId`, `authority`, `scopes`). Copy `config/kwtest.template.json` (or `awstest.template.json`), rename the copy, fill it in.
`config/*.json` is git-ignored; only the templates are committed. `API_KEY` in the shell overrides `api_key`.
For one run, `bash run-tests.sh stage` (or `TEST_ENV` / `TEST_WORKSPACE`) overrides env.json. Production is blocked on purpose
(`"allow_prod": true` in the config unblocks it).

**2. Run it.**

| You type | What happens |
|---|---|
| `bash run-tests.sh` | the environment of env.json, the tests tagged `@regression` |
| `bash run-tests.sh stage` | the same on the environment `stage` |
| `bash run-tests.sh kwtest @excel` | all scenarios of the Excel workbook |
| `bash run-tests.sh kwtest @scenario1` | Scenario 1: IDP success + workflow success |
| `bash run-tests.sh kwtest @scenario2` | Scenario 2: IDP failure + recovery, workflow failure + recovery |
| `bash run-tests.sh check` | only reads the workbook and lists every mistake in plain words. Calls nothing. |

The first run installs what it needs and asks you to sign in once with your work account (a code and a Microsoft page).
Later runs sign in silently until the saved sign-in expires.

**3. Read the result.** `reports/cucumber-report.html` (open it in a browser). For the Allure report: `npm run allure`
(needs Java). Reports show service names, HTTP status and counts only: never tokens, keys or values from the answers.

## The workbook: `scenarios/kw-scenarios.xlsx`

Open it in Excel. The first sheet, **How to use**, explains every column and check in plain words. In short:

- **Scenarios**: one row per scenario: the tab that holds its steps, Run yes/no, extra tags.
- **Services**: every service and which API answers it. **A new service is one new row.** Mark whether it changes data.
- **Data**: the test values (policy, claim, names, document). A column named like the environment (`kwtest`, `stage` ...)
  overrides `Default`, so one scenario runs on every environment.
- **One tab per scenario**: one row per step: the service, what to send, what to check, what to keep for later steps, how
  long to keep trying (to wait for a status), and what to do if it fails.

To add a scenario: copy a tab, change its rows, add one row in **Scenarios**, run `bash run-tests.sh check`.

Safety rules built in: a step that changes data may only use a task, document or execution that the scenario created
itself, and the tests never print a token or a key.

## Test documents (samples)

Same as the Python tool: the sample documents already sit in the environment's storage and are **not downloaded**; `create_task`
is given their bucket and object name. Set them in `config/<env>.json` (each value may be a string or `{ "<workspace>": "...", "_default": "..." }`):

| Config key | Meaning |
|---|---|
| `samples_bucket` | S3 bucket, or Azure container |
| `storage_account` | set it for Azure Blob (uses your `az login`); empty = S3 with `aws_profile` / `region` (your `aws sso login`) |
| `samples_object_prefix` | folder: one document per object under it (folder mode: Azure with `storage_account`, or AWS when the key is present) |
| `samples_object` | one single document, when there is no folder mode |
| `ve_samples_object_prefix` / `ve_samples_object` | documents that land the task in validation_error |
| `review_samples_object_prefix` | documents that park the task for human review |

In a step's Request of the workbook, write `"documents": "{samples}"` (or `"{samples:ve}"`, `"{samples:review}"`, with the quotes):
it becomes the list of documents. `{sample_bucket}`, `{sample_object}`, `{sample_name}` give the first one (for a classifier / extractor).

Local files still work for the older scenarios: put them in `test-data` and use `{file:test-data/x.pdf}`; `{file:s3:key}` downloads one from S3.

## Database rows the IDP fix scenario needs

`test-data/sql/` holds the SQL for the policies and claims (`kwi_businessentity`, `kwi_mcp_businessentity`). A new task with
the same policy attaches to the old task's workflow, so delete the old workflow row of the policy before a run; the
scenario skips itself (not fails) when it still finds one.

**Cleaning up after a run.** The scenario moves its test task to the trash of the application (the last row of the tab).
At the very end of the run the tool asks: *"Prepare the database cleanup for it? (yes / no)"*. Nothing is deleted by the
tool. Only after you type `yes` it saves two files in `test-data/sql/ready/` with the task id already filled in:
`cleanup_<task id>.sql` (Insights tables, kwi_) and `cleanup_app_<task id>.sql` (application tables, kw_: audit log, transaction, document, task).
Open each file in pgAdmin (Query Tool on `db_kwtest`) and run it: the first run only counts the rows, then change
`v_dry := true` to `false` and run it again to delete. When nobody is at the keyboard (Jenkins), nothing is asked.
To switch the question off: `DB_CLEANUP=no bash run-tests.sh kwtest @excel`.

## The Excel report

Every run writes `reports/api_<environment>_<workspace>_<date>_<time>.xlsx` (the file name is printed at the end of the run):

- **Summary**: every step of every scenario, grouped by scenario, with PASSED / FAILED / SKIPPED, the HTTP status, the API code and the message.
- **Failed**: the failed steps with the request, the answer and the reason.
- **Passed**: the passed steps with the request and the answer.
- **Skipped**: steps that did not run and why (an earlier step failed, or the scenario skipped itself).
- **Cleanup**: the test tasks of the run, whether they were moved to the trash of the application, and the database cleanup file.

Tokens, keys, headers and the contents of documents are never written. To leave out the request and answer columns as well:
`REPORT_PAYLOADS=no bash run-tests.sh kwtest`. The `reports` folder stays on your computer (it is not committed).

## For developers

TypeScript: Cucumber + Playwright (API requests only, no browser). `lib/` holds the engine (`workbook.ts` reads the Excel
file, `expr.ts` the checks, `template.ts` the `{values}`, `runner.ts` runs a step, `make-features.ts` turns the workbook
into feature files). `docs/api-shapes.md` lists the
request and answer shapes. `npm run typecheck` checks the code. Node 20 or newer.
