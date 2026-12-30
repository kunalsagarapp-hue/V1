import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import {
  getStoragePersistenceInfo,
  persistentStore,
  persistStoreNow,
  type ServerOutboxSyncEvent,
} from '../store.ts';

const SUPABASE_URL = process.env.SUPABASE_URL?.trim() || null;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  process.env.SUPABASE_ANON_KEY?.trim() ||
  null;

let supabaseInstance: SupabaseClient | null = null;
let supabaseInitError: string | null = null;
if (SUPABASE_URL && SUPABASE_KEY && !SUPABASE_URL.includes('your-project')) {
  try {
    supabaseInstance = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  } catch (err) {
    supabaseInitError = err instanceof Error ? err.message.slice(0, 160) : 'Initialization failed';
    console.warn('[Varkyro Supabase] Failed to initialize client:', supabaseInitError);
    supabaseInstance = null;
  }
}

export type SupabaseHealthState =
  | 'unconfigured'
  | 'configured'
  | 'connected'
  | 'unavailable'
  | 'error';

export interface SupabaseWriteResult {
  ok: boolean;
  status: 'persisted' | 'skipped_unconfigured' | 'error';
  operation: string;
  profileId?: string;
  recordId?: string;
  deduplicated?: boolean;
  errorCode?: string;
  errorMessage?: string;
  retryable: boolean;
}

export interface ProfileResolutionResult {
  ok: boolean;
  profileId?: string;
  status: 'resolved' | 'not_found' | 'duplicate' | 'skipped_unconfigured' | 'error';
  errorCode?: string;
  errorMessage?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PROFILE_CACHE_ENTRIES = 2000;
const profileIdCache = new Map<string, string>();

export function isValidUuid(value: string | null | undefined): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

function cacheProfileIdMapping(externalUid: string, profileId: string): void {
  const cleanExternal = externalUid.trim();
  const cleanUuid = profileId.trim();
  if (!cleanExternal || !isValidUuid(cleanUuid)) return;
  if (profileIdCache.size >= MAX_PROFILE_CACHE_ENTRIES && !profileIdCache.has(cleanExternal)) {
    const oldestKey = profileIdCache.keys().next().value;
    if (oldestKey) profileIdCache.delete(oldestKey);
  }
  profileIdCache.set(cleanExternal, cleanUuid);
}

export function clearProfileIdCacheForTest(): void {
  profileIdCache.clear();
}

export function getCachedProfileId(externalUid: string): string | undefined {
  return profileIdCache.get(externalUid.trim());
}

const MAX_DOMAIN_CACHE_ENTRIES = 2000;
const domainIdCache = new Map<string, string>();

function makeDomainCacheKey(ownerId: string, domainOrAlias: string): string {
  return `${ownerId.trim()}::${domainOrAlias.trim().toLowerCase()}`;
}

export function cacheDomainIdMapping(
  ownerId: string,
  domainUuid: string,
  aliases: { domainName?: string; externalId?: string }
): void {
  const cleanUuid = (domainUuid || '').trim();
  if (!ownerId.trim() || !isValidUuid(cleanUuid)) return;
  const keys = [
    aliases.domainName ? makeDomainCacheKey(ownerId, aliases.domainName) : null,
    aliases.externalId ? makeDomainCacheKey(ownerId, aliases.externalId) : null,
  ].filter((k): k is string => Boolean(k));
  for (const key of keys) {
    if (domainIdCache.size >= MAX_DOMAIN_CACHE_ENTRIES && !domainIdCache.has(key)) {
      const oldestKey = domainIdCache.keys().next().value;
      if (oldestKey) domainIdCache.delete(oldestKey);
    }
    domainIdCache.set(key, cleanUuid);
  }
}

export function getCachedDomainId(ownerId: string, domainOrAlias: string): string | undefined {
  return domainIdCache.get(makeDomainCacheKey(ownerId, domainOrAlias));
}

function evictDomainIdMapping(
  ownerId: string,
  aliases: { domainName?: string; externalId?: string; id?: string }
): void {
  if (aliases.domainName) domainIdCache.delete(makeDomainCacheKey(ownerId, aliases.domainName));
  if (aliases.externalId) domainIdCache.delete(makeDomainCacheKey(ownerId, aliases.externalId));
  if (aliases.id) domainIdCache.delete(makeDomainCacheKey(ownerId, aliases.id));
}

export function clearDomainIdCacheForTest(): void {
  domainIdCache.clear();
}

export interface SupabaseHealthStatus {
  state: SupabaseHealthState;
  configured: boolean;
  connected: boolean;
  durable: boolean;
  url: string | null;
  provider: 'supabase' | 'ephemeral_disk' | 'memory_only';
  lastCheckedAtIso: string | null;
  latencyMs?: number;
  errorMessage?: string;
  lastWriteOkAtIso: string | null;
  lastWriteError: string | null;
  lastWriteErrorAtIso: string | null;
  failedWriteCount: number;
  detail: string;
}

let cachedSupabaseState: SupabaseHealthState = supabaseInitError
  ? 'error'
  : supabaseInstance && SUPABASE_URL
  ? 'configured'
  : 'unconfigured';
let cachedLastCheckedAtIso: string | null = null;
let cachedLatencyMs: number | undefined;
let cachedErrorMessage: string | undefined = supabaseInitError || undefined;

let lastWriteOkAtIso: string | null = null;
let lastWriteError: string | null = null;
let lastWriteErrorAtIso: string | null = null;
let failedWriteCount = 0;

function sanitizeSupabaseUrl(rawUrl: string | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return rawUrl.replace(/:[^@]+@/, '@').split('?')[0];
  }
}

export function sanitizeSupabaseError(err: unknown, fallback = 'Database operation failed'): {
  code?: string;
  message: string;
  retryable: boolean;
} {
  let code: string | undefined;
  let rawMessage = fallback;
  if (typeof err === 'object' && err !== null) {
    if ('code' in err && (typeof (err as { code?: unknown }).code === 'string' || typeof (err as { code?: unknown }).code === 'number')) {
      code = String((err as { code?: unknown }).code).slice(0, 40);
    }
    if ('message' in err && typeof (err as { message?: unknown }).message === 'string' && (err as { message: string }).message.trim()) {
      rawMessage = (err as { message: string }).message;
    }
  } else if (err instanceof Error && err.message.trim()) {
    rawMessage = err.message;
  } else if (typeof err === 'string' && err.trim()) {
    rawMessage = err;
  }

  let clean = rawMessage
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[jwt-redacted]')
    .replace(/(apikey|api_key|token|secret|password|key)=([^\s&]+)/gi, '$1=[redacted]')
    .replace(/:\/\/[^/\s:@]+:[^/\s@]+@/g, '://[redacted]@')
    .slice(0, 200);

  if (SUPABASE_KEY && SUPABASE_KEY.length >= 8 && clean.includes(SUPABASE_KEY)) {
    clean = clean.split(SUPABASE_KEY).join('[redacted]');
  }

  const nonRetryableCodes = new Set(['22P02', '23502', '23503', '23505', '42501', '42P01', 'PGRST116', 'PGRST204', 'PGRST301']);
  const retryable = code ? !nonRetryableCodes.has(code) : /timeout|network|fetch|unavailable|503|502|504|ECONN/i.test(clean);

  return { code, message: clean || fallback, retryable };
}

function recordSupabaseWriteSuccess(): void {
  lastWriteOkAtIso = new Date().toISOString();
  lastWriteError = null;
}

function recordSupabaseWriteFailure(operation: string, err: unknown): SupabaseWriteResult {
  const safe = sanitizeSupabaseError(err, `Supabase ${operation} failed`);
  lastWriteError = safe.message;
  lastWriteErrorAtIso = new Date().toISOString();
  failedWriteCount += 1;
  console.warn(`[Supabase ${operation} Error]`, safe.code ? `(${safe.code})` : '', safe.message);
  return {
    ok: false,
    status: 'error',
    operation,
    ...(safe.code ? { errorCode: safe.code } : {}),
    errorMessage: safe.message,
    retryable: safe.retryable,
  };
}

let testOverrideClient: SupabaseClient | null | undefined = undefined;

function getActiveSupabaseClient(): SupabaseClient | null {
  return testOverrideClient !== undefined ? testOverrideClient : supabaseInstance;
}

/**
 * Allows automated tests to inject a mock Supabase client (or null) without modifying globals.
 */
export function setSupabaseClientForTest(client: SupabaseClient | null | undefined): void {
  testOverrideClient = client;
}

export function getSupabaseClient(): SupabaseClient | null {
  return getActiveSupabaseClient();
}

export function resetSupabaseHealthForTest(): void {
  testOverrideClient = undefined;
  profileIdCache.clear();
  domainIdCache.clear();
  cachedSupabaseState = supabaseInitError
    ? 'error'
    : supabaseInstance && SUPABASE_URL
    ? 'configured'
    : 'unconfigured';
  cachedLastCheckedAtIso = null;
  cachedLatencyMs = undefined;
  cachedErrorMessage = supabaseInitError || undefined;
  lastWriteOkAtIso = null;
  lastWriteError = null;
  lastWriteErrorAtIso = null;
  failedWriteCount = 0;
}

/**
 * Resolves a Firebase Auth UID (profiles.external_uid TEXT) to the single canonical
 * internal Supabase UUID (profiles.id). Never invents UUIDs and rejects duplicates.
 */
export async function resolveProfileIdByExternalUid(
  externalUid: string
): Promise<ProfileResolutionResult> {
  const cleanUid = (externalUid || '').trim();
  if (!cleanUid) {
    return {
      ok: false,
      status: 'not_found',
      errorCode: 'EMPTY_IDENTITY',
      errorMessage: 'Empty user identity cannot be mapped to a Supabase profile UUID.',
    };
  }
  if (cleanUid === 'system') {
    return {
      ok: false,
      status: 'not_found',
      errorCode: 'SYSTEM_IDENTITY',
      errorMessage: 'System actor has no user profile UUID.',
    };
  }
  if (isValidUuid(cleanUid)) {
    return { ok: true, profileId: cleanUid, status: 'resolved' };
  }

  const cached = profileIdCache.get(cleanUid);
  if (cached) {
    return { ok: true, profileId: cached, status: 'resolved' };
  }

  const client = getActiveSupabaseClient();
  if (!client) {
    return { ok: false, status: 'skipped_unconfigured' };
  }

  try {
    const query = client
      .from('profiles')
      .select('id,external_uid')
      .eq('external_uid', cleanUid)
      .limit(2);
    const result = await query;

    if (result?.error) {
      const safe = sanitizeSupabaseError(result.error, 'Failed to resolve profile UUID');
      return {
        ok: false,
        status: 'error',
        errorCode: safe.code,
        errorMessage: safe.message,
      };
    }

    const rows = Array.isArray(result?.data) ? (result.data as Array<{ id?: unknown }>) : [];
    if (rows.length > 1) {
      return {
        ok: false,
        status: 'duplicate',
        errorCode: 'DUPLICATE_EXTERNAL_UID',
        errorMessage: 'Duplicate external_uid rows found in public.profiles; refusing ambiguous write.',
      };
    }
    if (rows.length === 0) {
      return {
        ok: false,
        status: 'not_found',
        errorCode: 'MISSING_PROFILE_MAPPING',
        errorMessage: 'No public.profiles row found for this Firebase external_uid.',
      };
    }

    const resolvedId = typeof rows[0]?.id === 'string' ? rows[0].id.trim() : '';
    if (!isValidUuid(resolvedId)) {
      return {
        ok: false,
        status: 'error',
        errorCode: 'INVALID_PROFILE_UUID',
        errorMessage: 'Resolved public.profiles.id is not a valid UUID.',
      };
    }

    cacheProfileIdMapping(cleanUid, resolvedId);
    return { ok: true, profileId: resolvedId, status: 'resolved' };
  } catch (err) {
    const safe = sanitizeSupabaseError(err, 'Failed to query public.profiles for external_uid');
    return {
      ok: false,
      status: 'error',
      errorCode: safe.code,
      errorMessage: safe.message,
    };
  }
}

export function getSupabaseHealth(): SupabaseHealthStatus {
  const activeClient = getActiveSupabaseClient();
  const configured = Boolean(activeClient && (SUPABASE_URL || testOverrideClient));
  const connected = configured && cachedSupabaseState === 'connected';
  const persistence = getStoragePersistenceInfo();

  const provider: SupabaseHealthStatus['provider'] = connected
    ? 'supabase'
    : persistence.backend === 'local_disk_file'
    ? 'ephemeral_disk'
    : 'memory_only';

  let detail = '';
  if (cachedSupabaseState === 'connected') {
    detail = lastWriteError
      ? `Supabase endpoint is reachable, but the last write failed: ${lastWriteError}`
      : 'Verified live connectivity to primary Supabase PostgreSQL endpoint.';
  } else if (cachedSupabaseState === 'configured') {
    detail =
      'Supabase environment variables are configured, but live connectivity has not been verified yet. Local fallback is not durable on ephemeral hosts.';
  } else if (cachedSupabaseState === 'unavailable') {
    detail =
      'Supabase is configured but currently unreachable or timed out. Writes fall back to non-durable local storage.';
  } else if (cachedSupabaseState === 'error') {
    detail =
      'Supabase configuration or authentication check returned an error. Verify SUPABASE_URL and key permissions.';
  } else {
    detail = persistence.note;
  }

  return {
    state: cachedSupabaseState,
    configured,
    connected,
    durable: connected && !lastWriteError,
    url: sanitizeSupabaseUrl(SUPABASE_URL),
    provider,
    lastCheckedAtIso: cachedLastCheckedAtIso,
    latencyMs: cachedLatencyMs,
    errorMessage: cachedErrorMessage,
    lastWriteOkAtIso,
    lastWriteError,
    lastWriteErrorAtIso,
    failedWriteCount,
    detail,
  };
}

/**
 * Performs a real bounded-timeout connectivity check against the Supabase REST endpoint.
 * Never logs or exposes API keys or credentials.
 */
export async function checkSupabaseConnectivity(options?: {
  url?: string | null;
  key?: string | null;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  updateCache?: boolean;
}): Promise<SupabaseHealthStatus> {
  const targetUrl = (options?.url !== undefined ? options.url : SUPABASE_URL)?.trim() || null;
  const targetKey = (options?.key !== undefined ? options.key : SUPABASE_KEY)?.trim() || null;
  const timeoutMs = Math.max(200, Math.min(10_000, options?.timeoutMs ?? 3000));
  const fetchFn = options?.fetchFn ?? globalThis.fetch;
  const shouldUpdateCache = options?.updateCache !== false;
  const nowIso = new Date().toISOString();
  const persistence = getStoragePersistenceInfo();

  if (!targetUrl || !targetKey || targetUrl.includes('your-project')) {
    if (shouldUpdateCache) {
      cachedSupabaseState = 'unconfigured';
      cachedLastCheckedAtIso = nowIso;
      cachedLatencyMs = undefined;
      cachedErrorMessage = undefined;
    }
    return {
      state: 'unconfigured',
      configured: false,
      connected: false,
      durable: false,
      url: null,
      provider: persistence.backend === 'local_disk_file' ? 'ephemeral_disk' : 'memory_only',
      lastCheckedAtIso: nowIso,
      lastWriteOkAtIso,
      lastWriteError,
      lastWriteErrorAtIso,
      failedWriteCount,
      detail: persistence.note,
    };
  }

  let baseOrigin: string;
  try {
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Unsupported protocol');
    }
    baseOrigin = `${parsed.protocol}//${parsed.host}`;
  } catch {
    if (shouldUpdateCache) {
      cachedSupabaseState = 'error';
      cachedLastCheckedAtIso = nowIso;
      cachedLatencyMs = undefined;
      cachedErrorMessage = 'Invalid SUPABASE_URL format.';
    }
    return {
      state: 'error',
      configured: true,
      connected: false,
      durable: false,
      url: sanitizeSupabaseUrl(targetUrl),
      provider: persistence.backend === 'local_disk_file' ? 'ephemeral_disk' : 'memory_only',
      lastCheckedAtIso: nowIso,
      errorMessage: 'Invalid SUPABASE_URL format.',
      lastWriteOkAtIso,
      lastWriteError,
      lastWriteErrorAtIso,
      failedWriteCount,
      detail: 'SUPABASE_URL is malformed; live connectivity check could not run.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  let state: SupabaseHealthState = 'unavailable';
  let errorMessage: string | undefined;

  try {
    const res = await fetchFn(`${baseOrigin}/rest/v1/`, {
      method: 'GET',
      headers: {
        apikey: targetKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (res.ok || res.status === 204) {
      state = 'connected';
    } else if (res.status === 401 || res.status === 403 || res.status === 400 || res.status === 404) {
      state = 'error';
      errorMessage = `Supabase endpoint rejected health probe (HTTP ${res.status}).`;
    } else {
      state = 'unavailable';
      errorMessage = `Supabase endpoint unavailable (HTTP ${res.status}).`;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      state = 'unavailable';
      errorMessage = `Supabase connectivity check timed out after ${timeoutMs}ms.`;
    } else {
      state = 'unavailable';
      errorMessage = 'Supabase endpoint could not be reached.';
    }
  } finally {
    clearTimeout(timer);
  }

  const latencyMs = Math.max(1, Date.now() - started);
  if (shouldUpdateCache) {
    cachedSupabaseState = state;
    cachedLastCheckedAtIso = nowIso;
    cachedLatencyMs = latencyMs;
    cachedErrorMessage = errorMessage;
  }

  const connected = state === 'connected';
  return {
    state,
    configured: true,
    connected,
    durable: connected && !lastWriteError,
    url: baseOrigin,
    provider: connected
      ? 'supabase'
      : persistence.backend === 'local_disk_file'
      ? 'ephemeral_disk'
      : 'memory_only',
    lastCheckedAtIso: nowIso,
    latencyMs,
    errorMessage,
    lastWriteOkAtIso,
    lastWriteError,
    lastWriteErrorAtIso,
    failedWriteCount,
    detail: connected
      ? 'Verified live connectivity to primary Supabase PostgreSQL endpoint.'
      : state === 'error'
      ? errorMessage || 'Supabase configuration error.'
      : errorMessage || 'Supabase is unreachable; operating on non-durable local fallback.',
  };
}

// --- Outbox Sync Item (persisted in persistentStore + optional Supabase firestore_sync_outbox) ---
export type OutboxSyncEvent = ServerOutboxSyncEvent;

let lastOutboxSupabasePersistOk = false;
let lastOutboxSupabasePersistError: string | null = null;

export function getOutboxSupabaseStatus(): {
  lastPersistOk: boolean;
  lastPersistError: string | null;
} {
  return {
    lastPersistOk: lastOutboxSupabasePersistOk,
    lastPersistError: lastOutboxSupabasePersistError,
  };
}

export function resetOutboxSupabaseStatusForTest(): void {
  lastOutboxSupabasePersistOk = false;
  lastOutboxSupabasePersistError = null;
}

export async function persistOutboxEventToSupabase(
  event: OutboxSyncEvent
): Promise<SupabaseWriteResult> {
  const client = getActiveSupabaseClient();
  if (!client) {
    lastOutboxSupabasePersistOk = false;
    return {
      ok: false,
      status: 'skipped_unconfigured',
      operation: 'outbox.upsert',
      retryable: true,
    };
  }
  try {
    const resolved = await resolveProfileIdByExternalUid(event.ownerId);
    const rowPayload: Record<string, unknown> = {
      id: event.id,
      owner_id: event.ownerId,
      table_name: event.table,
      action: event.action,
      document_id: event.documentId,
      payload: event.payload,
      status: event.status,
      attempts: event.attempts,
      last_error: event.lastError || null,
      created_at: event.createdAtIso,
      synced_at: event.syncedAtIso || null,
    };
    if (resolved.ok && resolved.profileId) {
      rowPayload.profile_id = resolved.profileId;
    }
    const result = await client.from('firestore_sync_outbox').upsert(rowPayload, { onConflict: 'id' });
    if (result?.error) {
      lastOutboxSupabasePersistOk = false;
      const failure = recordSupabaseWriteFailure('outbox.upsert', result.error);
      lastOutboxSupabasePersistError = failure.errorMessage || 'Outbox upsert rejected by Supabase.';
      return failure;
    }
    lastOutboxSupabasePersistOk = true;
    lastOutboxSupabasePersistError = null;
    recordSupabaseWriteSuccess();
    return { ok: true, status: 'persisted', operation: 'outbox.upsert', retryable: false };
  } catch (err) {
    lastOutboxSupabasePersistOk = false;
    const failure = recordSupabaseWriteFailure('outbox.upsert', err);
    lastOutboxSupabasePersistError = failure.errorMessage || 'Outbox upsert failed.';
    return failure;
  }
}

export async function loadPendingOutboxEventsFromSupabase(): Promise<{
  ok: boolean;
  events: OutboxSyncEvent[];
  errorMessage?: string;
}> {
  const client = getActiveSupabaseClient();
  if (!client) {
    return { ok: false, events: [], errorMessage: 'Supabase client is not configured.' };
  }
  try {
    const result = await client
      .from('firestore_sync_outbox')
      .select('id,owner_id,table_name,action,document_id,payload,status,attempts,last_error,created_at,synced_at')
      .in('status', ['pending', 'failed'])
      .order('created_at', { ascending: true })
      .limit(500);

    if (result?.error) {
      const safe = sanitizeSupabaseError(result.error, 'Failed to load outbox events from Supabase');
      lastOutboxSupabasePersistError = safe.message;
      return { ok: false, events: [], errorMessage: safe.message };
    }

    const rows = Array.isArray(result?.data) ? result.data : [];
    const mapped: OutboxSyncEvent[] = rows.map((row: Record<string, unknown>) => {
      const id = String(row.id || '');
      const table = String(row.table_name || '');
      const action =
        row.action === 'update' || row.action === 'delete' ? row.action : 'insert';
      const documentId = String(row.document_id || '');
      const status =
        row.status === 'synced' || row.status === 'failed' ? row.status : 'pending';
      return {
        id,
        ownerId: String(row.owner_id || 'system'),
        table,
        action,
        documentId,
        payload:
          row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
            ? (row.payload as Record<string, unknown>)
            : {},
        status,
        attempts: typeof row.attempts === 'number' ? row.attempts : Number(row.attempts || 0),
        idempotencyKey: `sync_${table}_${documentId}_${action}_${id}`,
        lastError: row.last_error ? String(row.last_error) : undefined,
        createdAtIso: row.created_at ? String(row.created_at) : new Date().toISOString(),
        syncedAtIso: row.synced_at ? String(row.synced_at) : undefined,
      };
    });
    return { ok: true, events: mapped };
  } catch (err) {
    const safe = sanitizeSupabaseError(err, 'Failed to query outbox events from Supabase');
    lastOutboxSupabasePersistError = safe.message;
    return { ok: false, events: [], errorMessage: safe.message };
  }
}

export function getOutboxQueue(): OutboxSyncEvent[] {
  if (!Array.isArray(persistentStore.outboxQueue)) {
    persistentStore.outboxQueue = [];
  }
  return persistentStore.outboxQueue;
}

export function recordOutboxEvent(
  ownerId: string,
  table: string,
  action: 'insert' | 'update' | 'delete',
  documentId: string,
  payload: Record<string, unknown>
): OutboxSyncEvent {
  const id = `sync_${crypto.randomUUID().slice(0, 12)}`;
  const idempotencyKey = `sync_${table}_${documentId}_${action}_${id}`;
  const evt: OutboxSyncEvent = {
    id,
    ownerId,
    table,
    action,
    documentId,
    payload,
    status: 'pending',
    attempts: 0,
    idempotencyKey,
    createdAtIso: new Date().toISOString(),
  };
  const queue = getOutboxQueue();
  queue.unshift(evt);
  if (queue.length > 500) {
    // Prefer evicting oldest synced events before dropping pending/failed events.
    for (let i = queue.length - 1; i >= 0 && queue.length > 500; i--) {
      if (queue[i]?.status === 'synced') {
        queue.splice(i, 1);
      }
    }
    if (queue.length > 500) {
      queue.length = 500;
    }
  }
  persistStoreNow();
  if (getActiveSupabaseClient()) {
    void persistOutboxEventToSupabase(evt);
  }
  return evt;
}

// --- High-Level Primary Database Operations with Explicit Error Inspection ---

async function executeSupabaseWrite(
  operation: string,
  fn: (client: SupabaseClient) => PromiseLike<{ error?: unknown } | null | undefined>
): Promise<SupabaseWriteResult> {
  const client = getActiveSupabaseClient();
  if (!client) {
    return {
      ok: false,
      status: 'skipped_unconfigured',
      operation,
      retryable: true,
    };
  }
  try {
    const result = await fn(client);
    if (result?.error) {
      return recordSupabaseWriteFailure(operation, result.error);
    }
    recordSupabaseWriteSuccess();
    return { ok: true, status: 'persisted', operation, retryable: false };
  } catch (err) {
    return recordSupabaseWriteFailure(operation, err);
  }
}

async function resolveOwnerUuidForWrite(
  operation: string,
  ownerExternalUid: string
): Promise<{ ok: true; profileId: string } | { ok: false; result: SupabaseWriteResult }> {
  const client = getActiveSupabaseClient();
  if (!client) {
    return {
      ok: false,
      result: {
        ok: false,
        status: 'skipped_unconfigured',
        operation,
        retryable: true,
      },
    };
  }
  const resolved = await resolveProfileIdByExternalUid(ownerExternalUid);
  if (!resolved.ok || !resolved.profileId) {
    return {
      ok: false,
      result: recordSupabaseWriteFailure(operation, {
        code: resolved.errorCode || 'MISSING_PROFILE_MAPPING',
        message:
          resolved.errorMessage ||
          'Unable to map external_uid to public.profiles.id UUID.',
      }),
    };
  }
  return { ok: true, profileId: resolved.profileId };
}

export async function upsertUserProfile(profile: {
  uid: string;
  email: string;
  displayName: string;
  provider: string;
  workspaceName?: string;
}): Promise<SupabaseWriteResult> {
  const nowIso = new Date().toISOString();
  const client = getActiveSupabaseClient();
  let writeResult: SupabaseWriteResult;

  if (!client) {
    writeResult = {
      ok: false,
      status: 'skipped_unconfigured',
      operation: 'profiles.upsert',
      retryable: true,
    };
  } else {
    try {
      const builder = client.from('profiles').upsert(
        {
          external_uid: profile.uid,
          email: profile.email,
          display_name: profile.displayName,
          auth_provider: profile.provider,
          workspace_name: profile.workspaceName || 'varkyro.app',
          updated_at: nowIso,
        },
        { onConflict: 'external_uid' }
      ) as unknown as {
        select?: (cols: string) => {
          maybeSingle?: () => PromiseLike<{ data?: { id?: unknown } | null; error?: unknown }>;
        };
      } & PromiseLike<{ data?: Array<{ id?: unknown }> | { id?: unknown } | null; error?: unknown }>;

      let result: { data?: { id?: unknown } | Array<{ id?: unknown }> | null; error?: unknown };
      if (typeof builder.select === 'function') {
        const selected = builder.select('id');
        result =
          typeof selected.maybeSingle === 'function'
            ? await selected.maybeSingle()
            : await (selected as unknown as PromiseLike<{
                data?: { id?: unknown } | Array<{ id?: unknown }> | null;
                error?: unknown;
              }>);
      } else {
        result = await builder;
      }

      if (result?.error) {
        writeResult = recordSupabaseWriteFailure('profiles.upsert', result.error);
      } else {
        const rawData = result?.data;
        const candidateId = Array.isArray(rawData)
          ? rawData[0]?.id
          : rawData && typeof rawData === 'object'
          ? rawData.id
          : undefined;
        const profileId =
          typeof candidateId === 'string' && isValidUuid(candidateId)
            ? candidateId.trim()
            : undefined;
        if (profileId) {
          cacheProfileIdMapping(profile.uid, profileId);
        }
        recordSupabaseWriteSuccess();
        writeResult = {
          ok: true,
          status: 'persisted',
          operation: 'profiles.upsert',
          ...(profileId ? { profileId } : {}),
          retryable: false,
        };
      }
    } catch (err) {
      writeResult = recordSupabaseWriteFailure('profiles.upsert', err);
    }
  }

  // Record outbox sync event for secondary replica (Firestore)
  recordOutboxEvent(profile.uid, 'users', 'update', profile.uid, {
    uid: profile.uid,
    email: profile.email,
    displayName: profile.displayName,
    provider: profile.provider,
    workspaceName: profile.workspaceName || 'varkyro.app',
    updatedAt: nowIso,
  });

  return writeResult;
}

export async function persistEmailRecord(record: {
  id: string;
  ownerId: string;
  fromAddress: string;
  toAddress: string;
  subject: string;
  status: string;
  provider: string;
  region: string;
  latencyMs: number;
  apiKeyPrefix?: string;
  createdAtIso: string;
}): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('email_logs.insert', record.ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('email_logs.insert', (client) =>
        client.from('email_logs').insert({
          owner_id: ownerCheck.profileId,
          from_address: record.fromAddress,
          to_address: record.toAddress,
          subject: record.subject,
          delivery_status: record.status.includes('Delivered') ? 'Delivered' : 'Queued',
          region: record.region || 'us-east-1',
          latency_ms: record.latencyMs,
        })
      )
    : ownerCheck.result;

  // Outbox event for Firestore secondary replica
  recordOutboxEvent(record.ownerId, 'emailLogs', 'insert', record.id, {
    id: record.id,
    ownerId: record.ownerId,
    ...(ownerCheck.ok ? { profileId: ownerCheck.profileId } : {}),
    fromAddress: record.fromAddress,
    toAddress: record.toAddress,
    subject: record.subject,
    status: record.status,
    region: record.region,
    latencyMs: record.latencyMs,
    createdAt: record.createdAtIso,
  });

  return writeResult;
}

export interface DomainIdResolutionResult {
  ok: boolean;
  domainId?: string;
  status: 'resolved' | 'not_found' | 'duplicate' | 'skipped_unconfigured' | 'error';
  errorCode?: string;
  errorMessage?: string;
}

function extractReturnedId(rawData: unknown): string | undefined {
  const candidateId = Array.isArray(rawData)
    ? (rawData[0] as { id?: unknown } | undefined)?.id
    : rawData && typeof rawData === 'object'
    ? (rawData as { id?: unknown }).id
    : undefined;
  return typeof candidateId === 'string' && isValidUuid(candidateId)
    ? candidateId.trim()
    : undefined;
}

async function awaitSupabaseMutationReturningId(
  builder: unknown
): Promise<{ data?: unknown; error?: unknown }> {
  const b = builder as {
    select?: (cols: string) => {
      maybeSingle?: () => PromiseLike<{ data?: unknown; error?: unknown }>;
    } & PromiseLike<{ data?: unknown; error?: unknown }>;
  } & PromiseLike<{ data?: unknown; error?: unknown }>;
  if (b && typeof b.select === 'function') {
    const selected = b.select('id');
    if (selected && typeof selected.maybeSingle === 'function') {
      return await selected.maybeSingle();
    }
    return await selected;
  }
  return await b;
}

export async function findDomainIdByName(
  ownerExternalUid: string,
  domainName: string,
  resolvedProfileId?: string
): Promise<DomainIdResolutionResult> {
  const client = getActiveSupabaseClient();
  if (!client) {
    return { ok: false, status: 'skipped_unconfigured' };
  }
  const cleanName = (domainName || '').trim().toLowerCase();
  if (!cleanName) {
    return {
      ok: false,
      status: 'not_found',
      errorCode: 'INVALID_DOMAIN_NAME',
      errorMessage: 'Domain name is required to resolve Supabase domain UUID.',
    };
  }

  let profileId = resolvedProfileId;
  if (!profileId) {
    const resolved = await resolveProfileIdByExternalUid(ownerExternalUid);
    if (!resolved.ok || !resolved.profileId) {
      return {
        ok: false,
        status: resolved.status === 'duplicate' ? 'duplicate' : resolved.status === 'skipped_unconfigured' ? 'skipped_unconfigured' : 'error',
        errorCode: resolved.errorCode || 'MISSING_PROFILE_MAPPING',
        errorMessage: resolved.errorMessage || 'Unable to resolve profile UUID for domain lookup.',
      };
    }
    profileId = resolved.profileId;
  }

  try {
    const fromTable = client.from('domains') as unknown as {
      select?: (cols: string) => {
        eq?: (col: string, val: string) => {
          eq?: (col: string, val: string) => {
            limit?: (n: number) => PromiseLike<{ data?: unknown; error?: unknown }>;
          } & PromiseLike<{ data?: unknown; error?: unknown }>;
        } & PromiseLike<{ data?: unknown; error?: unknown }>;
      };
    };
    if (typeof fromTable.select !== 'function') {
      return { ok: false, status: 'not_found' };
    }
    const sel = fromTable.select('id');
    if (!sel || typeof sel.eq !== 'function') {
      return { ok: false, status: 'not_found' };
    }
    const byOwner = sel.eq('owner_id', profileId);
    if (!byOwner || typeof byOwner.eq !== 'function') {
      return { ok: false, status: 'not_found' };
    }
    const byName = byOwner.eq('domain_name', cleanName);
    const result =
      typeof byName.limit === 'function' ? await byName.limit(2) : await byName;

    if (result?.error) {
      const safe = sanitizeSupabaseError(result.error, 'Failed to query existing domain UUID');
      return {
        ok: false,
        status: 'error',
        errorCode: safe.code,
        errorMessage: safe.message,
      };
    }
    const rows = Array.isArray(result?.data) ? (result.data as Array<{ id?: unknown }>) : [];
    if (rows.length > 1) {
      return {
        ok: false,
        status: 'duplicate',
        errorCode: 'DUPLICATE_DOMAIN_MAPPING',
        errorMessage:
          'Multiple public.domains rows match this owner and domain_name; refusing ambiguous write.',
      };
    }
    if (rows.length === 0) {
      return { ok: false, status: 'not_found' };
    }
    const id = typeof rows[0]?.id === 'string' ? rows[0].id.trim() : '';
    if (!isValidUuid(id)) {
      return {
        ok: false,
        status: 'error',
        errorCode: 'INVALID_DOMAIN_UUID',
        errorMessage: 'Existing public.domains.id is not a valid UUID.',
      };
    }
    cacheDomainIdMapping(ownerExternalUid, id, { domainName: cleanName });
    return { ok: true, domainId: id, status: 'resolved' };
  } catch (err) {
    const safe = sanitizeSupabaseError(err, 'Failed to query public.domains for existing domain');
    return {
      ok: false,
      status: 'error',
      errorCode: safe.code,
      errorMessage: safe.message,
    };
  }
}

export async function persistDomainRecord(domain: {
  id: string;
  externalId?: string;
  databaseId?: string;
  ownerId: string;
  domainName: string;
  region: string;
  status: string;
  enableSending: boolean;
  enableReceiving: boolean;
  records: unknown[];
  createdAtIso: string;
  updatedAtIso: string;
}): Promise<SupabaseWriteResult> {
  const cleanDomainName = (domain.domainName || '').trim().toLowerCase();
  const ownerCheck = await resolveOwnerUuidForWrite('domains.upsert', domain.ownerId);

  let writeResult: SupabaseWriteResult;
  if (!ownerCheck.ok) {
    writeResult = ownerCheck.result;
  } else {
    const client = getActiveSupabaseClient();
    if (!client) {
      writeResult = {
        ok: false,
        status: 'skipped_unconfigured',
        operation: 'domains.upsert',
        retryable: true,
      };
    } else {
      try {
        let targetUuid: string | undefined = isValidUuid(domain.databaseId)
          ? domain.databaseId!.trim()
          : isValidUuid(domain.id)
          ? domain.id.trim()
          : getCachedDomainId(domain.ownerId, domain.externalId || domain.id) ||
            getCachedDomainId(domain.ownerId, cleanDomainName);

        let deduplicated = false;
        if (!targetUuid) {
          const existing = await findDomainIdByName(
            domain.ownerId,
            cleanDomainName,
            ownerCheck.profileId
          );
          if (existing.status === 'duplicate' || existing.status === 'error') {
            writeResult = recordSupabaseWriteFailure('domains.upsert', {
              code: existing.errorCode || 'DOMAIN_LOOKUP_FAILED',
              message: existing.errorMessage || 'Failed to resolve existing domain record.',
            });
            recordOutboxEvent(domain.ownerId, 'domains', 'update', domain.id, {
              ...domain,
              syncError: writeResult.errorMessage,
            });
            return writeResult;
          }
          if (existing.ok && existing.domainId) {
            targetUuid = existing.domainId;
            deduplicated = true;
          }
        } else {
          deduplicated = true;
        }

        const rowPayload: Record<string, unknown> = {
          ...(targetUuid ? { id: targetUuid } : {}),
          owner_id: ownerCheck.profileId,
          domain_name: cleanDomainName,
          region: domain.region,
          status: domain.status,
          enable_sending: domain.enableSending,
          enable_receiving: domain.enableReceiving,
          updated_at: domain.updatedAtIso,
        };

        const table = client.from('domains') as unknown as {
          upsert: (values: Record<string, unknown>, opts?: { onConflict?: string }) => unknown;
          insert?: (values: Record<string, unknown>) => unknown;
        };
        const builder =
          !targetUuid && typeof table.insert === 'function'
            ? table.insert(rowPayload)
            : table.upsert(rowPayload, targetUuid ? { onConflict: 'id' } : undefined);

        const result = await awaitSupabaseMutationReturningId(builder);
        if (result?.error) {
          writeResult = recordSupabaseWriteFailure('domains.upsert', result.error);
        } else {
          const returnedId = extractReturnedId(result?.data) || targetUuid;
          if (returnedId && isValidUuid(returnedId)) {
            cacheDomainIdMapping(domain.ownerId, returnedId, {
              domainName: cleanDomainName,
              externalId: domain.externalId || (!isValidUuid(domain.id) ? domain.id : undefined),
            });
          }
          recordSupabaseWriteSuccess();
          writeResult = {
            ok: true,
            status: 'persisted',
            operation: 'domains.upsert',
            profileId: ownerCheck.profileId,
            ...(returnedId ? { recordId: returnedId } : {}),
            ...(deduplicated ? { deduplicated: true } : {}),
            retryable: false,
          };
        }
      } catch (err) {
        writeResult = recordSupabaseWriteFailure('domains.upsert', err);
      }
    }
  }

  const canonicalOutboxId = writeResult.recordId || domain.databaseId || domain.id;
  recordOutboxEvent(
    domain.ownerId,
    'domains',
    writeResult.deduplicated ? 'update' : 'insert',
    canonicalOutboxId,
    {
      ...domain,
      id: canonicalOutboxId,
      ...(domain.externalId || (!isValidUuid(domain.id) ? domain.id : undefined)
        ? { externalId: domain.externalId || domain.id }
        : {}),
      ...(writeResult.recordId ? { databaseId: writeResult.recordId } : {}),
    }
  );
  return writeResult;
}

export async function persistApiKeyRecord(apiKey: {
  id: string;
  ownerId: string;
  name: string;
  prefix: string;
  hashSha256: string;
  permission: string;
  domainScope: string;
  createdAtIso: string;
}): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('api_keys_v2.insert', apiKey.ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('api_keys_v2.insert', (client) =>
        client.from('api_keys_v2').insert({
          id: apiKey.id,
          owner_id: ownerCheck.profileId,
          name: apiKey.name,
          prefix: apiKey.prefix,
          hash_sha256: apiKey.hashSha256,
          permission: apiKey.permission,
          domain_scope: apiKey.domainScope,
          created_at: apiKey.createdAtIso,
        })
      )
    : ownerCheck.result;

  // For Firestore secondary replica: NEVER store hash or plaintext secret; only safe public metadata
  recordOutboxEvent(apiKey.ownerId, 'apiKeys', 'insert', apiKey.id, {
    id: apiKey.id,
    ownerId: apiKey.ownerId,
    ...(ownerCheck.ok ? { profileId: ownerCheck.profileId } : {}),
    name: apiKey.name,
    prefix: apiKey.prefix,
    permission: apiKey.permission,
    domainScope: apiKey.domainScope,
    createdAt: apiKey.createdAtIso,
  });

  return writeResult;
}

export async function deleteDomainRecord(
  domainId: string,
  ownerId: string,
  options?: { databaseId?: string; domainName?: string }
): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('domains.delete', ownerId);
  if (!ownerCheck.ok) {
    recordOutboxEvent(ownerId, 'domains', 'delete', domainId, { id: domainId });
    return ownerCheck.result;
  }

  let targetId =
    options?.databaseId && isValidUuid(options.databaseId)
      ? options.databaseId.trim()
      : isValidUuid(domainId)
      ? domainId.trim()
      : getCachedDomainId(ownerId, domainId) ||
        (options?.domainName ? getCachedDomainId(ownerId, options.domainName) : undefined);

  if (!targetId && options?.domainName) {
    const resolved = await findDomainIdByName(
      ownerId,
      options.domainName,
      ownerCheck.profileId
    );
    if (resolved.ok && resolved.domainId) {
      targetId = resolved.domainId;
    } else if (resolved.status === 'duplicate' || resolved.status === 'error') {
      const failure = recordSupabaseWriteFailure('domains.delete', {
        code: resolved.errorCode || 'DOMAIN_LOOKUP_FAILED',
        message: resolved.errorMessage || 'Failed to resolve domain UUID for deletion.',
      });
      recordOutboxEvent(ownerId, 'domains', 'delete', domainId, { id: domainId });
      return failure;
    } else {
      const failure = recordSupabaseWriteFailure('domains.delete', {
        code: 'INVALID_DOMAIN_UUID',
        message: 'No Supabase UUID mapping found for this domain.',
      });
      recordOutboxEvent(ownerId, 'domains', 'delete', domainId, { id: domainId });
      return failure;
    }
  } else if (!targetId && process.env.NODE_ENV === 'production') {
    const failure = recordSupabaseWriteFailure('domains.delete', {
      code: 'INVALID_DOMAIN_UUID',
      message: 'Refusing to delete domain in production without a valid UUID mapping.',
    });
    recordOutboxEvent(ownerId, 'domains', 'delete', domainId, { id: domainId });
    return failure;
  }

  const deleteKey = targetId || domainId;
  const writeResult = await executeSupabaseWrite('domains.delete', (client) =>
    client.from('domains').delete().eq('id', deleteKey).eq('owner_id', ownerCheck.profileId)
  );
  if (writeResult.ok) {
    evictDomainIdMapping(ownerId, {
      id: deleteKey,
      externalId: domainId,
      domainName: options?.domainName,
    });
  }
  recordOutboxEvent(ownerId, 'domains', 'delete', deleteKey, { id: deleteKey });
  return writeResult;
}

export async function deleteApiKeyRecord(
  keyId: string,
  ownerId: string
): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('api_keys_v2.delete', ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('api_keys_v2.delete', (client) =>
        client.from('api_keys_v2').delete().eq('id', keyId).eq('owner_id', ownerCheck.profileId)
      )
    : ownerCheck.result;
  recordOutboxEvent(ownerId, 'apiKeys', 'delete', keyId, { id: keyId });
  return writeResult;
}

export async function persistTemplateRecord(template: {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  subject: string;
  bodyPreview: string;
  category: 'transactional' | 'otp' | 'digest';
  createdAtIso: string;
  updatedAtIso: string;
}): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('templates.upsert', template.ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('templates.upsert', (client) =>
        client.from('templates').upsert(
          {
            ...(isValidUuid(template.id) ? { id: template.id } : {}),
            owner_id: ownerCheck.profileId,
            name: template.name,
            slug: template.slug,
            subject: template.subject,
            body_preview: template.bodyPreview,
            category: template.category,
            created_at: template.createdAtIso,
            updated_at: template.updatedAtIso,
          },
          { onConflict: 'id' }
        )
      )
    : ownerCheck.result;

  recordOutboxEvent(template.ownerId, 'templates', 'update', template.id, {
    id: template.id,
    ownerId: template.ownerId,
    name: template.name,
    slug: template.slug,
    subject: template.subject,
    category: template.category,
    updatedAtIso: template.updatedAtIso,
  });

  return writeResult;
}

export async function persistWebhookRecord(webhook: {
  id: string;
  ownerId: string;
  url: string;
  events: string[];
  signingPrefix: string;
  active: boolean;
  lastStatusCode: number;
  createdAtIso: string;
  updatedAtIso: string;
}): Promise<SupabaseWriteResult> {
  const ownerCheck = await resolveOwnerUuidForWrite('webhooks.upsert', webhook.ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('webhooks.upsert', (client) =>
        client.from('webhooks').upsert(
          {
            ...(isValidUuid(webhook.id) ? { id: webhook.id } : {}),
            owner_id: ownerCheck.profileId,
            url: webhook.url,
            events: webhook.events,
            signing_prefix: webhook.signingPrefix,
            active: webhook.active,
            last_status_code: webhook.lastStatusCode,
            created_at: webhook.createdAtIso,
            updated_at: webhook.updatedAtIso,
          },
          { onConflict: 'id' }
        )
      )
    : ownerCheck.result;

  recordOutboxEvent(webhook.ownerId, 'webhooks', 'update', webhook.id, {
    id: webhook.id,
    ownerId: webhook.ownerId,
    url: webhook.url,
    events: webhook.events,
    signingPrefix: webhook.signingPrefix,
    active: webhook.active,
    lastStatusCode: webhook.lastStatusCode,
    updatedAtIso: webhook.updatedAtIso,
  });

  return writeResult;
}

export async function deleteWebhookRecord(
  webhookId: string,
  ownerId: string
): Promise<SupabaseWriteResult> {
  if (process.env.NODE_ENV === 'production' && !isValidUuid(webhookId)) {
    const failure = recordSupabaseWriteFailure('webhooks.delete', {
      code: 'INVALID_WEBHOOK_UUID',
      message: 'Refusing to delete webhook in production with non-UUID identifier.',
    });
    recordOutboxEvent(ownerId, 'webhooks', 'delete', webhookId, { id: webhookId });
    return failure;
  }
  const ownerCheck = await resolveOwnerUuidForWrite('webhooks.delete', ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('webhooks.delete', (client) =>
        client.from('webhooks').delete().eq('id', webhookId).eq('owner_id', ownerCheck.profileId)
      )
    : ownerCheck.result;
  recordOutboxEvent(ownerId, 'webhooks', 'delete', webhookId, { id: webhookId });
  return writeResult;
}

export async function deleteTemplateRecord(
  templateId: string,
  ownerId: string
): Promise<SupabaseWriteResult> {
  if (process.env.NODE_ENV === 'production' && !isValidUuid(templateId)) {
    const failure = recordSupabaseWriteFailure('templates.delete', {
      code: 'INVALID_TEMPLATE_UUID',
      message: 'Refusing to delete template in production with non-UUID identifier.',
    });
    recordOutboxEvent(ownerId, 'templates', 'delete', templateId, { id: templateId });
    return failure;
  }
  const ownerCheck = await resolveOwnerUuidForWrite('templates.delete', ownerId);
  const writeResult = ownerCheck.ok
    ? await executeSupabaseWrite('templates.delete', (client) =>
        client.from('templates').delete().eq('id', templateId).eq('owner_id', ownerCheck.profileId)
      )
    : ownerCheck.result;
  recordOutboxEvent(ownerId, 'templates', 'delete', templateId, { id: templateId });
  return writeResult;
}

export async function persistDomainHealthReport(report: {
  id: string;
  ownerId: string;
  domainId?: string;
  domain: string;
  overallScore: number;
  grade: string;
  summary: string;
  checks: unknown[];
  warnings: string[];
  recommendations: string[];
  dnsTimingsMs: number;
  scannedAtIso: string;
}): Promise<SupabaseWriteResult> {
  const resolved = await resolveProfileIdByExternalUid(report.ownerId);
  const writeResult = await executeSupabaseWrite('domain_health_reports.insert', (client) =>
    client.from('domain_health_reports').insert({
      id: report.id,
      owner_id: report.ownerId,
      ...(resolved.ok && resolved.profileId ? { profile_id: resolved.profileId } : {}),
      domain_id: report.domainId || null,
      domain: report.domain,
      overall_score: report.overallScore,
      grade: report.grade,
      summary: report.summary,
      checks: report.checks,
      warnings: report.warnings,
      recommendations: report.recommendations,
      dns_timings_ms: report.dnsTimingsMs,
      scanned_at: report.scannedAtIso,
    })
  );

  recordOutboxEvent(report.ownerId, 'domainHealthReports', 'insert', report.id, {
    id: report.id,
    ownerId: report.ownerId,
    ...(resolved.ok && resolved.profileId ? { profileId: resolved.profileId } : {}),
    domain: report.domain,
    overallScore: report.overallScore,
    grade: report.grade,
    scannedAtIso: report.scannedAtIso,
  });

  return writeResult;
}

// --- Data Export & Backup Tooling ---
export function exportWorkspaceSnapshot(ownerId: string): Record<string, unknown> {
  return {
    exportedAtIso: new Date().toISOString(),
    ownerId,
    domains: persistentStore.domains.filter((d) => d.ownerId === ownerId),
    domainHealthReports: persistentStore.domainHealthReports.filter(
      (r) => r.ownerId === ownerId
    ),
    templates: persistentStore.templates.filter((t) => t.ownerId === ownerId),
    webhooks: persistentStore.webhooks
      .filter((w) => w.ownerId === ownerId)
      .map(({ signingSecret: _omitted, ...safe }) => safe),
    apiKeys: persistentStore.apiKeys
      .filter((k) => k.ownerId === ownerId)
      .map(({ id, name, prefix, permission, domainScope, createdAtIso }) => ({
        id,
        name,
        prefix,
        permission,
        domainScope,
        createdAtIso,
      })),
    emailLogsCount: persistentStore.emailRecords.filter((e) => e.ownerId === ownerId).length,
    contacts: persistentStore.contacts.filter((c) => c.ownerId === ownerId),
    settings: persistentStore.workspaceSettings[ownerId] || null,
  };
}

export function getDatabaseMonitoringSnapshot() {
  const health = getSupabaseHealth();
  return {
    authoritativeDatabase: 'supabase_postgresql',
    requireSupabaseEnv: process.env.REQUIRE_SUPABASE === 'true',
    state: health.state,
    configured: health.configured,
    connected: health.connected,
    durable: health.durable,
    provider: health.provider,
    latencyMs: health.latencyMs ?? null,
    lastCheckedAtIso: health.lastCheckedAtIso,
    lastWriteOkAtIso: health.lastWriteOkAtIso,
    lastWriteErrorAtIso: health.lastWriteErrorAtIso,
    lastWriteError: health.lastWriteError,
    failedWriteCount: health.failedWriteCount,
    detail: health.detail,
    poolRecommendation:
      'Use Supabase Transaction Pooler (PgBouncer port 6543) for stateless API/worker replicas and Direct/Session pooler (port 5432) for running migrations 001–013.',
  };
}
