import * as fs from 'fs';
import * as path from 'path';

/**
 * Where the API tests run. Same setup as the Python apitest_tool:
 *
 *   env.json              { "active_config": "kwtest", "active_workspace": "ClaimsOperations" }
 *   config/<active_config>.json   endpoints, api key, auth (clientId / authority / scopes), authType ...
 *
 * To switch environment or workspace: edit env.json (or, for one run, set TEST_ENV / TEST_WORKSPACE in the shell;
 * `bash run-tests.sh stage` does that for you). Copy config/<name>.template.json to config/<name>.json and fill it in.
 * config/*.json (not the templates) is git-ignored because it holds the API key. Secrets may instead come from the
 * shell: API_KEY. Nothing here is ever printed.
 *
 * authType:
 *   azure (default)  api_endpoint is the kwingestion orchestrator address; the other two APIs are used from
 *                    api_tool_endpoint / api_insights_endpoint, or derived from api_endpoint when empty
 *   aws              one address per API (api_endpoint, api_tool_endpoint, api_insights_endpoint) and an api_key
 */
export type EnvType = 'azure' | 'aws';

export interface Settings {
  env: string;
  type: EnvType;
  settingsFile: string;
  ingestionUrl: string;
  toolUrl: string;
  insightsUrl: string;
  authority: string;
  tenantId: string;
  clientId: string;
  scopes: string[];
  workspace: string;
  apiKey: string;
  tokenCache: string;
  timeoutMs: number;
  allowProd: boolean;
  samplesBucket: string;
  storageAccount: string;
  samplesObject: string;
  samplesFolder: string;
  veSamplesObject: string;
  veSamplesFolder: string;
  reviewSamplesFolder: string;
  awsProfile: string;
  awsRegion: string;
}

let cached: Settings | undefined;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function readJson(file: string, what: string): Record<string, any> {
  if (!fs.existsSync(file)) throw new Error(`${what} not found: ${file}`);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${what} is not valid JSON: ${file} (${e instanceof Error ? e.message : e})`);
  }
}

/** A config value for the active workspace: a string, or an object keyed by workspace with an optional "_default". */
function perWorkspace(v: unknown, workspace: string): string {
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return str(o[workspace]) || str(o['_default']);
  }
  return str(v);
}

export function settings(): Settings {
  if (cached) return cached;
  const root = process.cwd();
  const envFile = path.join(root, 'env.json');
  const e = fs.existsSync(envFile) ? readJson(envFile, 'env.json') : {};
  const env = str(process.env.TEST_ENV) || str(e.active_config);
  if (!env) throw new Error('No environment chosen. Set "active_config" in env.json (for example "kwtest").');
  const file = path.join(root, 'config', `${env}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(`config/${env}.json not found. Copy config/${env}.template.json to config/${env}.json and fill it in.`);
  }
  const c = readJson(file, `config/${env}.json`);
  const auth = (c.auth ?? {}) as Record<string, any>;
  const authority = str(auth.authority);
  const tenantId = authority.replace(/\/+$/, '').split('/').pop() ?? '';
  const scopes: string[] = Array.isArray(auth.scopes) ? auth.scopes.map(str).filter(Boolean) : [];
  const t = Number(c.timeout_ms);
  const ingestion = str(c.api_endpoint);
  const workspace = str(process.env.TEST_WORKSPACE) || str(e.active_workspace);
  cached = {
    env,
    type: str(c.authType).toLowerCase() === 'aws' ? 'aws' : 'azure',
    settingsFile: file,
    ingestionUrl: ingestion,
    toolUrl: str(c.api_tool_endpoint) || ingestion,
    insightsUrl: str(c.api_insights_endpoint),
    authority,
    tenantId,
    clientId: str(auth.clientId),
    scopes,
    workspace,
    apiKey: str(process.env.API_KEY) || str(c.api_key),
    tokenCache: str(c.token_cache),
    timeoutMs: t > 0 ? t : 30000,
    allowProd: c.allow_prod === true || str(c.allow_prod).toLowerCase() === 'yes',
    samplesBucket: str(c.samples_bucket),
    storageAccount: str(c.storage_account),
    samplesObject: perWorkspace(c.samples_object, workspace),
    // folder mode (as in the Python tool): a samples_object_prefix is set. Listed from Azure Blob when storage_account
    // is set, otherwise from S3.
    samplesFolder: perWorkspace(c.samples_object_prefix, workspace),
    veSamplesObject: perWorkspace(c.ve_samples_object, workspace),
    veSamplesFolder: perWorkspace(c.ve_samples_object_prefix, workspace),
    reviewSamplesFolder: perWorkspace(c.review_samples_object_prefix, workspace),
    awsProfile: str(process.env.KW_AWS_PROFILE) || str(c.aws_profile),
    awsRegion: str(c.region),
  };
  return cached;
}

/** The names of the required settings that are empty. */
export function missing(s: Settings = settings()): string[] {
  const m: string[] = [];
  if (!s.ingestionUrl) m.push('api_endpoint');
  if (s.type === 'aws') {
    if (!s.insightsUrl) m.push('api_insights_endpoint');
    if (!s.apiKey) m.push('api_key');
  }
  if (!s.authority) m.push('auth.authority');
  if (!s.clientId) m.push('auth.clientId');
  if (!s.scopes.length) m.push('auth.scopes');
  if (!s.workspace) m.push('active_workspace (env.json)');
  return m;
}

export function missingMessage(s: Settings = settings()): string {
  return `These settings are empty in ${s.settingsFile}: ${missing(s).join(', ')}`;
}

/**
 * The tests create tasks and change data, so an environment whose name says "prod" is blocked unless the config
 * says "allow_prod": true. Returns the reason, or '' when the environment may be used.
 */
export function blockedReason(s: Settings = settings()): string {
  if (/prod/i.test(s.env) && !s.allowProd) {
    return `The environment "${s.env}" looks like production and these tests create and change data. ` +
      'They are blocked there. (A deliberate decision with your team: add "allow_prod": true to its config file.)';
  }
  return '';
}
