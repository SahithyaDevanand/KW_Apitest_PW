import { settings } from './config';

/**
 * Sample documents that already sit in the environment's storage (S3 or Azure Blob). Like the Python apitest_tool, the
 * documents are NOT downloaded: create_task is given their bucket + object name and the backend reads them.
 *
 * Config (config/<env>.json), each per-workspace value is a string or { "<workspace>": "...", "_default": "..." }:
 *   samples_bucket                  bucket (S3) or container (Azure)
 *   storage_account                 set for Azure Blob (your own `az login`); otherwise S3 with aws_profile / region
 *   samples_object_prefix           folder: one document per object under it (folder mode)
 *   samples_object                  a single document, when there is no folder mode
 *   ve_samples_object_prefix / ve_samples_object      documents that land the task in validation_error
 *   review_samples_object_prefix    documents that park the task for human review
 *
 * Workbook placeholders (use them as the whole value of "documents", quoted, so they become a list):
 *   "{samples}"   "{samples:ve}"   "{samples:review}"
 *   "{sample:FixThenApprove_AT.pdf}"   ONE named document: a name without "/" is looked up in the samples_object_prefix
 *                                       folder, a name with "/" is the full object name. It must exist in the bucket.
 * and as text: {sample_bucket} {sample_object} {sample_name}  (the first document of {samples}).
 */
export type SampleKind = 'default' | 've' | 'review';
export interface SampleObject { name: string; size: number }

const listCache = new Map<string, SampleObject[]>();

function mime(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const known: Record<string, string> = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', tif: 'image/tiff', tiff: 'image/tiff',
    txt: 'text/plain', json: 'application/json', csv: 'text/csv', html: 'text/html', eml: 'message/rfc822',
    msg: 'application/vnd.ms-outlook', doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return known[ext] ?? 'application/octet-stream';
}

function need(pkg: string): any {
  try { return require(pkg); } catch {
    throw new Error(`Listing the sample documents needs the package ${pkg}. Run once:  npm install`);
  }
}

/** Every non-empty object under `prefix` in samples_bucket (listed once per run). */
export async function listObjects(prefix: string): Promise<SampleObject[]> {
  const s = settings();
  const key = `${s.storageAccount}|${s.samplesBucket}|${prefix}`;
  const hit = listCache.get(key);
  if (hit) return hit;
  if (!s.samplesBucket) throw new Error('samples_bucket is empty in ' + s.settingsFile);
  let found: SampleObject[] = [];
  try {
    if (s.storageAccount) {
      const { BlobServiceClient } = need('@azure/storage-blob');
      const { DefaultAzureCredential } = need('@azure/identity');
      const container = new BlobServiceClient(`https://${s.storageAccount}.blob.core.windows.net`, new DefaultAzureCredential())
        .getContainerClient(s.samplesBucket);
      for await (const b of container.listBlobsFlat({ prefix })) {
        found.push({ name: b.name, size: b.properties.contentLength ?? 0 });
      }
    } else {
      const sdk = need('@aws-sdk/client-s3');
      if (s.awsProfile && !process.env.AWS_PROFILE) process.env.AWS_PROFILE = s.awsProfile;
      const client = new sdk.S3Client(s.awsRegion ? { region: s.awsRegion } : {});
      let token: string | undefined;
      do {
        const r = await client.send(new sdk.ListObjectsV2Command({ Bucket: s.samplesBucket, Prefix: prefix, ContinuationToken: token }));
        for (const o of r.Contents ?? []) found.push({ name: o.Key, size: o.Size ?? 0 });
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
    }
  } catch (e) {
    const why = e instanceof Error ? e.message : 'error';
    throw new Error(`Could not list ${s.samplesBucket}/${prefix} (${why}). ` +
      (s.storageAccount ? 'Is your Azure sign-in active (az login)?' : 'Is your AWS sign-in active (aws sso login --profile <name>)?'));
  }
  found = found.filter((o) => !o.name.endsWith('/') && o.size > 0);
  listCache.set(key, found);
  return found;
}

function document(o: SampleObject): Record<string, unknown> {
  const s = settings();
  return {
    documentName: o.name.split('/').pop(),
    contentType: mime(o.name),
    size: String(o.size),
    dataFormat: 'cloudobject',
    body: { service: 'aws-s3', bucketName: s.samplesBucket, objectName: o.name },
  };
}

/** The create_task "documents" for one kind of sample. */
export async function sampleDocuments(kind: SampleKind): Promise<Record<string, unknown>[]> {
  const s = settings();
  const folder = kind === 've' ? s.veSamplesFolder : kind === 'review' ? s.reviewSamplesFolder : s.samplesFolder;
  if (folder) {
    let objects = await listObjects(folder);
    if (kind === 'default') {
      // listings are recursive: the VE folder / VE file inside the main folder is not a normal sample
      objects = objects.filter((o) => !(s.veSamplesFolder && o.name.startsWith(s.veSamplesFolder)) && !(s.veSamplesObject && o.name === s.veSamplesObject));
    }
    if (!objects.length) throw new Error(`No sample documents found under ${s.samplesBucket}/${folder}`);
    return objects.map(document);
  }
  const single = kind === 've' ? s.veSamplesObject : kind === 'default' ? s.samplesObject : '';
  if (!single) {
    const key = kind === 've' ? 've_samples_object(_prefix)' : kind === 'review' ? 'review_samples_object_prefix' : 'samples_object / samples_object_prefix';
    throw new Error(`{samples${kind === 'default' ? '' : ':' + kind}} needs ${key} in ${s.settingsFile} for the workspace ${s.workspace}.`);
  }
  if (!s.samplesBucket) throw new Error('samples_bucket is empty in ' + s.settingsFile);
  return [document({ name: single, size: 5000 })];
}

/** {sample_bucket} / {sample_object} / {sample_name}: the first document of {samples}. */
export async function sampleField(field: 'bucket' | 'object' | 'name'): Promise<string> {
  const first = (await sampleDocuments('default'))[0] as any;
  return field === 'bucket' ? first.body.bucketName : field === 'object' ? first.body.objectName : first.documentName;
}

/** One named document of the bucket, as a create_task document. */
export async function sampleByName(name: string): Promise<Record<string, unknown>> {
  const s = settings();
  const folder = s.samplesFolder && !name.includes('/') ? s.samplesFolder.replace(/\/?$/, '/') : '';
  const full = folder + name;
  const hit = (await listObjects(full)).find((o) => o.name === full);
  if (!hit) throw new Error(`The sample document "${full}" was not found in ${s.samplesBucket}. Upload it there, or fix the name in the Data sheet.`);
  return document(hit);
}
