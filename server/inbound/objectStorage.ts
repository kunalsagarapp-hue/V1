import crypto from 'node:crypto';

export type ObjectStorageBackend = 's3' | 'r2' | 'local_confined';

export interface ObjectStorageConfig {
  configured: boolean;
  backend: ObjectStorageBackend;
  endpoint: string | null;
  bucket: string | null;
  region: string;
}

export interface ObjectPutResult {
  ok: boolean;
  backend: ObjectStorageBackend;
  objectKey: string;
  etag?: string;
  error?: string;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

export function getObjectStorageConfig(): ObjectStorageConfig {
  const endpoint = process.env.S3_ENDPOINT?.trim() || process.env.R2_ENDPOINT?.trim() || '';
  const bucket = process.env.S3_BUCKET?.trim() || process.env.R2_BUCKET?.trim() || '';
  const accessKey = process.env.S3_ACCESS_KEY_ID?.trim() || process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretKey =
    process.env.S3_SECRET_ACCESS_KEY?.trim() || process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const region = process.env.S3_REGION?.trim() || (endpoint.includes('r2.cloudflarestorage.com') ? 'auto' : 'us-east-1');

  const configured = Boolean(endpoint && bucket && accessKey && secretKey);
  const backend: ObjectStorageBackend = configured
    ? endpoint.includes('r2.cloudflarestorage.com')
      ? 'r2'
      : 's3'
    : 'local_confined';

  return {
    configured,
    backend,
    endpoint: configured ? endpoint.replace(/\/+$/, '') : null,
    bucket: configured ? bucket : null,
    region,
  };
}

function buildS3SigV4Headers(params: {
  method: 'PUT' | 'GET' | 'DELETE';
  url: URL;
  region: string;
  body: Buffer;
  contentType?: string;
  accessKeyId: string;
  secretAccessKey: string;
}): Record<string, string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const canonicalHeadersObj: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    canonicalHeadersObj['content-type'] = params.contentType;
  }
  const sortedKeys = Object.keys(canonicalHeadersObj).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${canonicalHeadersObj[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    ...canonicalHeadersObj,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function getS3Creds() {
  const cfg = getObjectStorageConfig();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim() || process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey =
    process.env.S3_SECRET_ACCESS_KEY?.trim() || process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  return { ...cfg, accessKeyId, secretAccessKey };
}

function sanitizeObjectKey(key: string): string {
  const normalized = key.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.includes('..')) {
    throw new Error('Object key must not contain path traversal segments.');
  }
  return normalized;
}

const DEFAULT_OBJECT_STORAGE_TIMEOUT_MS = 15_000;
const DEFAULT_OBJECT_STORAGE_RETRIES = 2;

async function fetchWithTimeoutAndRetry(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  options?: { timeoutMs?: number; maxRetries?: number }
): Promise<Response> {
  const timeoutMs = Math.max(500, options?.timeoutMs ?? Number(process.env.OBJECT_STORAGE_TIMEOUT_MS || DEFAULT_OBJECT_STORAGE_TIMEOUT_MS));
  const maxRetries = Math.max(0, Math.min(4, options?.maxRetries ?? DEFAULT_OBJECT_STORAGE_RETRIES));
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Object storage request timed out after ${timeoutMs}ms`)), timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if ((res.status >= 500 || res.status === 429) && attempt < maxRetries) {
        const delayMs = 150 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs = 150 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError || 'Object storage request failed'));
}

export async function putObjectToCompatibleStorage(params: {
  objectKey: string;
  content: Buffer;
  contentType: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<ObjectPutResult> {
  const cfg = getS3Creds();
  const safeKey = sanitizeObjectKey(params.objectKey);
  if (!cfg.configured || !cfg.endpoint || !cfg.bucket) {
    return {
      ok: false,
      backend: 'local_confined',
      objectKey: safeKey,
      error: 'S3/R2 object storage credentials are not configured.',
    };
  }

  const url = new URL(`${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${safeKey.split('/').map(encodeURIComponent).join('/')}`);
  const headers = buildS3SigV4Headers({
    method: 'PUT',
    url,
    region: cfg.region,
    body: params.content,
    contentType: params.contentType,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });

  const fetchImpl = params.fetchFn || globalThis.fetch;
  try {
    const res = await fetchWithTimeoutAndRetry(
      fetchImpl,
      url.toString(),
      {
        method: 'PUT',
        headers,
        body: params.content as unknown as BodyInit,
      },
      { timeoutMs: params.timeoutMs, maxRetries: params.maxRetries }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        backend: cfg.backend,
        objectKey: safeKey,
        error: `Object storage PUT rejected (HTTP ${res.status}): ${errText.slice(0, 120)}`,
      };
    }

    return {
      ok: true,
      backend: cfg.backend,
      objectKey: safeKey,
      etag: res.headers.get('etag') || undefined,
    };
  } catch (err) {
    return {
      ok: false,
      backend: cfg.backend,
      objectKey: safeKey,
      error: `Object storage PUT failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function getObjectFromCompatibleStorage(params: {
  objectKey: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<Buffer | null> {
  const cfg = getS3Creds();
  if (!cfg.configured || !cfg.endpoint || !cfg.bucket) return null;
  const safeKey = sanitizeObjectKey(params.objectKey);
  const url = new URL(`${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${safeKey.split('/').map(encodeURIComponent).join('/')}`);
  const headers = buildS3SigV4Headers({
    method: 'GET',
    url,
    region: cfg.region,
    body: Buffer.alloc(0),
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });
  const fetchImpl = params.fetchFn || globalThis.fetch;
  try {
    const res = await fetchWithTimeoutAndRetry(
      fetchImpl,
      url.toString(),
      { method: 'GET', headers },
      { timeoutMs: params.timeoutMs, maxRetries: params.maxRetries }
    );
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch (err) {
    console.error('[ObjectStorage:GET]', err instanceof Error ? err.message : String(err));
    return null;
  }
}

export async function deleteObjectFromCompatibleStorage(params: {
  objectKey: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
}): Promise<boolean> {
  const cfg = getS3Creds();
  if (!cfg.configured || !cfg.endpoint || !cfg.bucket) return false;
  const safeKey = sanitizeObjectKey(params.objectKey);
  const url = new URL(`${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${safeKey.split('/').map(encodeURIComponent).join('/')}`);
  const headers = buildS3SigV4Headers({
    method: 'DELETE',
    url,
    region: cfg.region,
    body: Buffer.alloc(0),
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
  });
  const fetchImpl = params.fetchFn || globalThis.fetch;
  try {
    const res = await fetchWithTimeoutAndRetry(
      fetchImpl,
      url.toString(),
      { method: 'DELETE', headers },
      { timeoutMs: params.timeoutMs, maxRetries: params.maxRetries }
    );
    return res.ok || res.status === 404;
  } catch (err) {
    console.error('[ObjectStorage:DELETE]', err instanceof Error ? err.message : String(err));
    return false;
  }
}

export function createSignedObjectGetUrl(params: {
  objectKey: string;
  expiresInSeconds?: number;
}): { url: string; expiresAtIso: string } | null {
  const cfg = getS3Creds();
  if (!cfg.configured || !cfg.endpoint || !cfg.bucket) return null;
  const safeKey = sanitizeObjectKey(params.objectKey);
  const ttl = Math.min(3600, Math.max(30, Math.floor(params.expiresInSeconds ?? 300)));
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const baseUrl = new URL(
    `${cfg.endpoint}/${encodeURIComponent(cfg.bucket)}/${safeKey.split('/').map(encodeURIComponent).join('/')}`
  );
  const queryParams = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${cfg.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(ttl),
    'X-Amz-SignedHeaders': 'host',
  });
  const sortedEntries = Array.from(queryParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = sortedEntries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  const canonicalRequest = [
    'GET',
    baseUrl.pathname,
    canonicalQuery,
    `host:${baseUrl.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, cfg.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');
  return {
    url: `${baseUrl.origin}${baseUrl.pathname}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    expiresAtIso: new Date(now.getTime() + ttl * 1000).toISOString(),
  };
}

