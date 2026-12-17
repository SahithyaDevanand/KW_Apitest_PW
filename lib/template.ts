import * as fs from 'fs';
import * as path from 'path';
import { settings } from './config';
import { sampleByName, sampleDocuments, sampleField, SampleKind } from './samples';

/**
 * The {name} placeholders of the workbook.
 *   {data.policy}          a row of the Data sheet (the column of the environment wins over "Default")
 *   {task_id}              something an earlier step kept (the "Keep" column)
 *   {workspace} {me} {env} {new_task_id}      built in
 *   {file:test-data/x.pdf} the file as base64         {filename:test-data/x.pdf}   its name
 *   "{samples}" "{samples:ve}" "{samples:review}"   the sample documents of the environment's storage, as a list (see samples.ts)
 *   "{sample:name.pdf}"   one named sample document (a list of one)
 *   {sample_bucket} {sample_object} {sample_name}   the first sample document
 * Placeholders can be nested: {file:{data.document}}.
 */
export interface FillContext {
  vars: Map<string, string>;
  data: Map<string, string>;
  builtin(name: string): Promise<string | undefined>;
}

export const TOKEN = /\{(file:[^{}]+|filename:[^{}]+|[A-Za-z_][A-Za-z0-9_.]*)\}/g;
export const BUILTIN_NAMES = ['workspace', 'me', 'env', 'new_task_id', 'sample_bucket', 'sample_object', 'sample_name'];
const SAMPLE_LIST = /"\{(?:samples(?::(ve|review))?|sample:([^{}"]+))\}"/g;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

function projectFile(relative: string): string {
  const root = process.cwd();
  const full = path.resolve(root, relative);
  const rel = path.relative(root, full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`The file "${relative}" is outside the project folder. Put test documents in the test-data folder.`);
  }
  if (!fs.existsSync(full)) throw new Error(`The file "${relative}" was not found. Put it in the test-data folder and use that name.`);
  return full;
}

const s3Cache = new Map<string, string>();

/** A document kept in S3 (what the team's sample documents are): s3://bucket/key, or s3:key with samples_bucket from the config. */
async function fromS3(ref: string): Promise<string> {
  const hit = s3Cache.get(ref);
  if (hit) return hit;
  const m = /^s3:(?:\/\/([^/]+)\/)?(.+)$/.exec(ref);
  if (!m) throw new Error(`Cannot read the S3 location "${ref}". Write it as s3://bucket/key or s3:key.`);
  const st = settings();
  const bucket = m[1] || st.samplesBucket;
  if (!bucket) throw new Error(`"${ref}" needs a bucket: write s3://bucket/key, or set samples_bucket in the environment config file.`);
  let sdk: any;
  try { sdk = require('@aws-sdk/client-s3'); } catch {
    throw new Error('Reading documents from S3 needs one extra package. Run once:  npm install @aws-sdk/client-s3');
  }
  if (st.awsProfile && !process.env.AWS_PROFILE) process.env.AWS_PROFILE = st.awsProfile; // your own AWS sign-in on this computer
  const client = new sdk.S3Client(st.awsRegion ? { region: st.awsRegion } : {});
  try {
    const res = await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: m[2] }));
    const bytes: Buffer = Buffer.from(await res.Body.transformToByteArray());
    if (bytes.length > MAX_FILE_BYTES) throw new Error('larger than 25 MB');
    const text = bytes.toString('base64');
    s3Cache.set(ref, text);
    return text;
  } catch (e) {
    const why = e instanceof Error ? e.message : 'error';
    throw new Error(`Could not read "${ref}" from S3 (${why}). Is your AWS sign-in active (for example: aws sso login --profile <name>)?`);
  }
}

async function resolveToken(name: string, ctx: FillContext): Promise<string> {
  if (name.startsWith('file:s3:')) return fromS3(name.slice(5).trim());
  if (name.startsWith('file:')) {
    const full = projectFile(name.slice(5).trim());
    if (fs.statSync(full).size > MAX_FILE_BYTES) throw new Error(`The file "${name.slice(5)}" is larger than 25 MB.`);
    return fs.readFileSync(full).toString('base64');
  }
  if (name.startsWith('filename:')) return path.basename(name.slice(9).trim());
  if (name.startsWith('data.')) {
    const v = ctx.data.get(name.slice(5));
    if (v === undefined) throw new Error(`The Data sheet has no row named "${name.slice(5)}" (used as {${name}}).`);
    return v;
  }
  if (name === 'sample_bucket') return sampleField('bucket');
  if (name === 'sample_object') return sampleField('object');
  if (name === 'sample_name') return sampleField('name');
  const kept = ctx.vars.get(name);
  if (kept !== undefined) return kept;
  const built = await ctx.builtin(name);
  if (built !== undefined) return built;
  throw new Error(`The value {${name}} is not known here: nothing kept it in an earlier step, and it is not built in.`);
}

/** Replaces every {name} in the text. With jsonEscape the values are made safe to sit inside a JSON string. */
export async function fill(text: string, ctx: FillContext, jsonEscape: boolean): Promise<string> {
  let current = text;
  for (let round = 0; round < 6; round++) {
    if (jsonEscape) {
      for (const m of [...current.matchAll(SAMPLE_LIST)].reverse()) {
        const docs = m[2] !== undefined ? [await sampleByName(m[2].trim())] : await sampleDocuments((m[1] as SampleKind | undefined) ?? 'default');
        current = current.slice(0, m.index) + JSON.stringify(docs) + current.slice((m.index ?? 0) + m[0].length);
      }
    }
    const found = [...current.matchAll(TOKEN)];
    if (found.length === 0) return current;
    let out = '';
    let last = 0;
    for (const m of found) {
      const value = await resolveToken(m[1], ctx);
      out += current.slice(last, m.index) + (jsonEscape ? JSON.stringify(value).slice(1, -1) : value);
      last = (m.index ?? 0) + m[0].length;
    }
    current = out + current.slice(last);
  }
  return current;
}
