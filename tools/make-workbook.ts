import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';

/**
 * Builds the starter workbook scenarios/kw-scenarios.xlsx (only needed once, or to start over):  npm run workbook
 * After that, testers edit the workbook in Excel and never touch this file.
 */
const wb = new ExcelJS.Workbook();
const HEAD = { bold: true, color: { argb: 'FFFFFFFF' } } as const;
const FILL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } };

function sheet(name: string, headers: string[], widths: number[], rows: Array<Array<string | number>>): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(headers);
  ws.getRow(1).eachCell((c) => { c.font = HEAD; c.fill = FILL; c.alignment = { vertical: 'middle', wrapText: true }; });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  for (const r of rows) ws.addRow(r).eachCell((c) => { c.alignment = { vertical: 'top', wrapText: true }; });
  return ws;
}

/** A drop-down list on a column range (cells in column `col`, rows from..to). */
function dropdown(ws: ExcelJS.Worksheet, col: string, from: number, to: number, formula: string): void {
  for (let r = from; r <= to; r++) ws.getCell(`${col}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: [formula] };
}

// ---- How to use ---------------------------------------------------------------------------------------------------
const how = wb.addWorksheet('How to use');
how.getColumn(1).width = 120;
[
  'HOW TO USE THIS WORKBOOK (no coding needed)',
  '',
  'Run:      bash run-tests.sh kwtest            (kwtest = the environment; its settings are in config/kwtest.json, picked in env.json)',
  'Check:    npm run check                       (reads this workbook and lists every mistake in plain words; calls nothing)',
  '',
  'SHEETS',
  '  Scenarios  one row per scenario. Tab = the name of the tab that holds its steps. Run = yes/no. Tags = extra tags such as @regression.',
  '  Services   every service the API has and which API answers it. A NEW SERVICE = ONE NEW ROW HERE. "Changes data" yes/no.',
  '  Data       the test values (policy, claim, names ...). The column named like the environment (kwtest, stage ...) wins over Default.',
  '  <a tab per scenario>   one row per step, run from top to bottom.',
  '',
  'COLUMNS OF A SCENARIO TAB',
  '  Step                    1, 2, 3 ...',
  '  What this step does     plain words; they appear in the report',
  '  Service                 the service to call (must be listed in Services)',
  '  Request                 what to send, as JSON: only the "payload" part. Put {values} where something comes from Data or from an earlier step.',
  '  Wait after (sec)        pause after this step',
  '  Keep trying for (sec)   if the check is not met yet, call again until this many seconds have passed (use it to wait for a status)',
  '  Try every (sec)         pause between tries (default 5)',
  '  Expect                  the checks, one per line (see below). All must be true.',
  '  Keep                    values to remember for later steps, one per line:   task_id = payload.taskId',
  '  If it fails             fail (default), skip or cleanup.',
  '                          skip = stop the scenario without failing it (for example "a workflow already exists").',
  '                          cleanup = run this row at the END, even when the scenario failed (delete the test task). A problem there is only a warning.',
  '',
  'VALUES you can put in {braces}',
  '  {data.policy}            the row "policy" of the Data sheet',
  '  {task_id}                something an earlier step kept',
  '  {workspace} {me} {env} {new_task_id}      the workspace of the environment, the signed-in tester, the environment name, a brand new task id',
  '  {file:test-data/a.pdf}   the file as base64 (to upload)       {filename:test-data/a.pdf}   its file name',
  '',
  'CHECKS (column Expect). Paths start with payload (the answer) ; lists are searched automatically.',
  '  payload.status = success                         equals (capital letters do not matter)',
  '  payload.items.entityValue = {data.policy}        ANY item in the list matches',
  '  none payload.items.entityValue = {data.policy}   NO item matches            all payload.logs.status = 200   EVERY item matches',
  '  payload.workflows[workflowName={data.workflow}].executionId exists      pick items with [name=value]; [0] = the first item',
  '  payload.x is empty    is not empty    exists    missing    contains word    matches ^status=(open|closed)$    >= 3',
  '  count payload.items >= 1                         how many values are found',
  '  statusCode = 400                                 check an error answer on purpose (a failing call is then not a failure)',
  '',
  'SAFETY  A step that changes data may only use a task, document or execution that this scenario created itself.',
  '        Reports show service names, HTTP status and counts only: never tokens, keys or values from the answers.',
].forEach((t, i) => { const r = how.addRow([t]); if (i === 0 || ['SHEETS', 'COLUMNS OF A SCENARIO TAB', 'VALUES you can put in {braces}'].includes(t) || t.startsWith('CHECKS') || t.startsWith('SAFETY')) r.font = { bold: true }; });

// ---- Scenarios ----------------------------------------------------------------------------------------------------
sheet('Scenarios', ['Tab', 'Run', 'Tags', 'Description'], [24, 8, 24, 100], [
  ['IdpFix', 'yes', '', 'IDP fix and workflow fix, from upload to Approved (about 8 minutes: the triage lambda runs every 2 minutes). Creates ONE task of its own. Needs the rows of test-data/sql in the database and no old workflow for the policy.'],
]);

// ---- Services -----------------------------------------------------------------------------------------------------
const S: Array<[string, string, string, string]> = [
  ['create_task', 'kwingestion', 'yes', 'Upload documents as a new task'],
  ['load_task_info', 'kwingestion', 'no', 'Read one task and its documents'],
  ['load_task_list_info', 'kwingestion', 'no', 'Read the task list'],
  ['load_document_info', 'kwingestion', 'no', 'Read one document'],
  ['get_audit_logs', 'kwingestion', 'no', 'Read audit logs'],
  ['update_analysis_output', 'kwingestion', 'yes', 'The IDP fix: change one extracted value of a document'],
  ['submit_document', 'kwingestion', 'yes', 'Submit button of the document page'],
  ['process_task', 'kwingestion', 'yes', 'Complete button of the task page'],
  ['delete_task', 'kwingestion', 'yes', 'Move a task to the trash of the application (soft delete)'],
  ['revert_task', 'kwingestion', 'yes', 'Restore a task from the trash'],
  ['get_specific_group', 'kwtool', 'no', 'Read one group'],
  ['load_all_specification_list', 'kwtool', 'no', 'List the specifications'],
  ['load_specification', 'kwtool', 'no', 'Read one specification'],
  ['get_workflow_list_for_workspace', 'kwinsights', 'no', 'Workflows of the workspace dashboard'],
  ['get_workflow_list_for_task', 'kwinsights', 'no', 'Workflows of one task'],
  ['get_workflow_logs', 'kwinsights', 'no', 'Logs of a task (one triage_task entry for each run of the triage lambda)'],
  ['get_activity', 'kwinsights', 'no', 'One stage of a workflow run'],
  ['assign_activity', 'kwinsights', 'yes', 'Assign a stage to the signed-in tester'],
  ['update_facts_and_reprocess', 'kwinsights', 'yes', 'Reviewer edit: change facts of a stage and reprocess'],
];
const services = sheet('Services', ['Service', 'API', 'Changes data', 'Description'], [34, 14, 14, 70], S);
dropdown(services, 'B', 2, 200, '"kwingestion,kwtool,kwinsights"');
dropdown(services, 'C', 2, 200, '"yes,no"');

// ---- Data ---------------------------------------------------------------------------------------------------------
sheet('Data', ['Name', 'Default', 'kwtest', 'stage', 'Note'], [26, 40, 18, 18, 70], [
  ['document', 'FixThenApprove_AT.pdf', '', '', 'The document to upload: its name in the samples folder of the storage (config samples_object_prefix; S3, or Azure Blob with storage_account), or a full object name. Its printed policy and claim are wrong on purpose'],
  ['description', 'API-Test_IDP fix then approve', '', '', 'Task description'],
  ['status_start', 'validation_error', '', '', 'Task status right after the upload'],
  ['claim', '26209380031', '', '', 'Claim number typed in the IDP fix (must exist in kwi_mcp_businessentity)'],
  ['policy', 'PAP-AT-846295', '', '', 'Policy number typed in the IDP fix (must exist in kwi_businessentity)'],
  ['status_after', 'success', '', '', 'Task status after Complete'],
  ['workflow', 'ClaimsOperations_With_Claims', '', '', 'The workflow the triage must start'],
  ['triage_service', 'triage_task', '', '', 'The name of the triage lambda in the logs'],
  ['documents_triaged', '1', '', '', 'Documents the triage handled'],
  ['review_stage', 'Claim_Assessment', '', '', 'The stage the reviewer works on'],
  ['before_outcome', 'REFER', '', '', 'Outcome before the reviewer edit'],
  ['edit_fact', 'authority_limit', '', '', 'The fact the reviewer changes'],
  ['edit_value', '5000', '', '', 'New value'],
  ['edit_reason', 'Automated test: reviewer raised the authority limit', '', '', 'Reason for the edit'],
  ['after_outcome', 'APPROVED', '', '', 'Outcome after the edit'],
  ['after_status', 'complete', '', '', 'Status of the stage after the edit'],
]);

// ---- IdpFix -------------------------------------------------------------------------------------------------------
const J = (o: unknown): string => JSON.stringify(o, null, 2);
const TRI = 'payload[serviceName={data.triage_service}]';
const STARTED = `${TRI}[response.result.skipped!=true]`;
type Row = [number, string, string, string, number | '', number | '', number | '', string, string, string];
const steps: Row[] = [
  [1, 'No workflow exists yet for the policy (otherwise this scenario is skipped)', 'get_workflow_list_for_workspace',
    J({ workspace: '{workspace}', limit: 500 }), '', '', '', 'none payload.items.entityValue = {data.policy}', '', 'skip'],
  [2, 'Upload the test document as a new task', 'create_task',
    J({ description: '{data.description}', source: 'upload', taskId: '{new_task_id}', workspace: '{workspace}', createdBy: '{me}',
      documents: '{sample:{data.document}}' }),
    '', '', '', '', 'task_id = {new_task_id}', ''],
  [3, 'The uploaded document appears in the task', 'load_task_info', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', 90, 5,
    'payload.documents[0].documentId exists', 'document_id = payload.documents[0].documentId', ''],
  [4, 'The task status becomes validation_error', 'load_task_info', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', 120, 5,
    'payload.postProcessOutput.status = {data.status_start}', '', ''],
  [5, 'IDP fix: correct the claim number', 'update_analysis_output',
    J({ documentId: '{document_id}', jsonpath: 'claim_numbers.[0]', value: '{data.claim}', workspace: '{workspace}' }), '', '', '', '', '', ''],
  [6, 'IDP fix: correct the policy number', 'update_analysis_output',
    J({ documentId: '{document_id}', jsonpath: 'policy_number.[0]', value: '{data.policy}', workspace: '{workspace}' }), '', '', '', '', '', ''],
  [7, 'Submit the document', 'submit_document', J({ documentId: '{document_id}', workspace: '{workspace}' }), 10, '', '', '', '', ''],
  [8, 'Complete the task', 'process_task', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', '', '', '', '', ''],
  [9, 'The task status becomes success', 'load_task_info', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', 120, 5,
    'payload.postProcessOutput.status = {data.status_after}', '', ''],
  [10, 'The task shows the corrected policy number', 'load_task_info', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', 90, 5,
    'payload.postProcessOutput.metadata.policy_number = {data.policy}', '', ''],
  [11, 'Triage creates the workflow (the lambda runs every 2 minutes)', 'get_workflow_list_for_task', J({ taskId: '{task_id}', workspace: '{workspace}' }), '', 360, 15,
    'payload.workflows[workflowName={data.workflow}] exists', 'execution_id = payload.workflows[workflowName={data.workflow}].executionId', ''],
  [12, 'The triage log shows the lambda ran for this task', 'get_workflow_logs', J({ taskId: '{task_id}' }), '', 120, 10,
    `${TRI} exists`, '', ''],
  [13, 'Every triage run was fine (HTTP 200, no exception, skipped only because the task was not ready)', 'get_workflow_logs', J({ taskId: '{task_id}' }), '', '', '',
    [`all ${TRI}.status = 200`, `all ${TRI}.exceptionLog is empty`,
      `all ${TRI}[response.result.skipped=true].response.result.reason matches status=(open|validation_error)`, `${STARTED} exists`].join('\n'), '', ''],
  [14, 'The triage run that started the workflow did the right things', 'get_workflow_logs', J({ taskId: '{task_id}' }), '', '', '',
    [`${STARTED}.response.result.taskId = {task_id}`,
      `${STARTED}.response.result.documentsTriaged = {data.documents_triaged}`,
      `${STARTED}.response.result.results[0].workflowName = {data.workflow}`,
      `${STARTED}.response.result.results[0].workflowStarted = true`,
      `${STARTED}.response.result.results[0].executionId = {execution_id}`,
      `${STARTED}.response.steps.message matches .*Matched.*{data.workflow}.*{data.policy}.*`,
      `${STARTED}.response.steps.message matches .*Task saved.*new workflow run.*`,
      `${STARTED}.response.steps.message matches .*{data.workflow}.*first activity has been triggered.*`].join('\n'), '', ''],
  [15, 'The workflow stops at the review stage with outcome REFER', 'get_activity', J({ executionId: '{execution_id}', activityName: '{data.review_stage}' }), '', 300, 10,
    'payload.outcome = {data.before_outcome}', '', ''],
  [16, 'Assign the stage to myself', 'assign_activity', J({ taskId: '{task_id}', workspace: '{workspace}', activityName: '{data.review_stage}' }), '', '', '', '', '', ''],
  [17, 'The stage is assigned to the signed-in tester', 'get_activity', J({ executionId: '{execution_id}', activityName: '{data.review_stage}' }), '', '', '',
    'payload.assignedTo = {me}', '', ''],
  [18, 'Reviewer edit: raise the authority limit', 'update_facts_and_reprocess',
    J({ taskId: '{task_id}', activityName: '{data.review_stage}', workspace: '{workspace}', userId: '{me}', reason: '{data.edit_reason}', updatedFacts: { '{data.edit_fact}': '{data.edit_value}' } }), '', '', '', '', '', ''],
  [19, 'The workflow ends APPROVED and complete', 'get_activity', J({ executionId: '{execution_id}', activityName: '{data.review_stage}' }), '', 240, 10,
    'payload.outcome = {data.after_outcome}\npayload.status = {data.after_status}', '', ''],
  [20, 'Clean up: move the test task to the trash of the application (delete this row to keep the task)', 'delete_task',
    J({ taskId: '{task_id}', workspace: '{workspace}' }), '', '', '', 'payload.workflowState = deleted', '', 'cleanup'],
];
const tab = sheet('IdpFix',
  ['Step', 'What this step does', 'Service', 'Request', 'Wait after (sec)', 'Keep trying for (sec)', 'Try every (sec)', 'Expect', 'Keep', 'If it fails'],
  [6, 46, 30, 60, 11, 13, 11, 70, 40, 11], steps.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], r[8], r[9]]));
dropdown(tab, 'J', 2, 100, '"fail,skip,cleanup"');
dropdown(tab, 'C', 2, 100, 'Services!$A$2:$A$200');
tab.eachRow((r, n) => { if (n > 1) r.getCell(4).font = { name: 'Consolas', size: 9 }; });

const out = path.join(process.cwd(), 'scenarios', 'kw-scenarios.xlsx');
fs.mkdirSync(path.dirname(out), { recursive: true });
wb.xlsx.writeFile(out).then(() => console.log(`Wrote ${out}`));
