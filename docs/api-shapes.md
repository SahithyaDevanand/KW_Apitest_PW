# API shapes read from the application (kwtest)

Every call is `POST https://apim-kwtest.azure-api.net/<api>/api/orchestrator` with `{"service": "...", "payload": {...}}` and the signed-in user's token.
Answers look like `{statusCode, statusMessage, payload}`. Values below are examples of keys, not data to copy.

## kwingestion
| service | payload | answer (what the tests read) |
|---|---|---|
| `create_task` | `description, source ("upload"), taskId, documents[{dataFormat "base64", documentName, contentType, body (base64), size}], workspace, createdBy` | |
| `load_task_info` | `taskId, workspace` | `payload.documents[0].documentId`, `payload.postProcessOutput.status` (`validation_error`, `success`), `payload.postProcessOutput.metadata.policy_number`, `payload.postProcessOutput.workflowState` |
| `update_analysis_output` | `documentId, jsonpath ("claim_numbers.[0]" or "policy_number.[0]"), value, workspace` | |
| `submit_document` | `documentId, workspace` | |
| `process_task` | `taskId, workspace` (the Complete button) | |
| `load_document_info` | `documentId, workspace` | |
| `get_audit_logs` | `entityId, entityType ("Task" or "Document"), workspace` | |

The task id is made by the page: `T<yyyyMMdd>-<HHmmss>-<6 digits>`. The document id is made by the system after the upload.

## kwinsights
| service | payload | answer (what the tests read) |
|---|---|---|
| `get_workflow_list_for_task` | `taskId, workspace` | `payload.workflows[] {executionId, workflowName, status, createdDate, endedDate}` |
| `get_workflow_logs` | `taskId` | `payload[] {serviceName "triage_task", request{status,taskId,...}, response{steps[],result{reason,skipped}}, exceptionLog, status "200"}` |
| `get_activity` | `executionId, activityName` | `payload {activityName, state, status ("in_progress"/"complete"), assignedTo, outcome ("REFER"/"APPROVED"/"ELIGIBLE")}` |
| `assign_activity` | `taskId, workspace, activityName` | |
| `update_facts_and_reprocess` | `taskId, activityName, workspace, userId, reason, updatedFacts {authority_limit: "5000"}` | |
| `get_workflow_execution_data`, `get_activitytype` | `executionId` | |

The `executionId` is `<taskId>-<workflowName>`, for example `T20261214-091510-754000-ClaimsOperations_With_Claims`.

## The triage lambda
Workflow creation is triaged every 2 minutes. Each run writes one `triage_task` entry to the task's logs (`get_workflow_logs`).
While the task is `open` or `validation_error`, a run answers HTTP 200 with `response.result.skipped = true` ("no workflow was started").
After the task is completed with a valid policy, a later run starts the workflow.

## What happened on the first manual run (14 Dec 2026, task T20261214-091510-754000)
Upload: Validation Error. IDP fix (claim 26209380031, policy PAP-AT-846295) and Submit: success. Complete: workflow created about 9 minutes later by the 2-minute triage.
Policy Verification passed without a reviewer edit (the old guide expected a Refer here). Claim Assessment: REFER (reserve 3,284.75 above authority limit 2,000).
After the Authority Limit edit to 5000: APPROVED, all four stages green.
