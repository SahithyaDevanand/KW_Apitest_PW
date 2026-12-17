import { settings } from './config';

/**
 * Which of the three gateway APIs answers which service. The list is read from the "Services" sheet of the scenarios
 * workbook (a new service = one new row, no code). The built-in sets below are only the fallback for the services the
 * older code-written scenario uses.
 */
export type Api = 'kwingestion' | 'kwtool' | 'kwinsights';

const KWINGESTION = new Set([
  'create_task', 'get_audit_logs', 'load_task_info', 'load_task_list_info',
  'update_analysis_output', 'submit_document', 'process_task', 'load_document_info',
]);
const KWTOOL = new Set(['get_specific_group', 'load_all_specification_list', 'load_specification']);
// everything else (assign_activity, get_activity, get_workflow_list_for_task, get_workflow_list_for_workspace,
// get_workflow_logs, update_facts_and_reprocess ...) is kwinsights

const fromSheet = new Map<string, Api>();

/** Called with the rows of the Services sheet. */
export function registerServices(rows: Array<{ service: string; api: Api }>): void {
  fromSheet.clear();
  for (const r of rows) fromSheet.set(r.service, r.api);
}

/** True when the service is known (the sheet, or the built-in list). */
export function isKnownService(service: string): boolean {
  return fromSheet.has(service) || KWINGESTION.has(service) || KWTOOL.has(service) || BUILT_IN_INSIGHTS.has(service);
}

const BUILT_IN_INSIGHTS = new Set([
  'assign_activity', 'get_activity', 'get_workflow_list_for_task', 'get_workflow_list_for_workspace',
  'get_workflow_logs', 'update_facts_and_reprocess',
]);

export function apiOf(service: string): Api {
  const listed = fromSheet.get(service);
  if (listed) return listed;
  if (KWINGESTION.has(service)) return 'kwingestion';
  if (KWTOOL.has(service)) return 'kwtool';
  return 'kwinsights';
}

/** The address to send `service` to. */
export function urlFor(service: string): string {
  const s = settings();
  const api = apiOf(service);
  const url = api === 'kwingestion' ? s.ingestionUrl : api === 'kwtool' ? s.toolUrl : s.insightsUrl;
  if (url) return url;
  // not configured: derive from api_endpoint, which looks like https://<gateway>/<api>/api/orchestrator
  return s.ingestionUrl.replace(/\/(kwinsights|kwingestion|kwtool)\/api\/orchestrator$/, `/${api}/api/orchestrator`);
}
