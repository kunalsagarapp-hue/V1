import {
  getOutboxQueue,
  getOutboxSupabaseStatus,
  getSupabaseClient,
  getSupabaseHealth,
  loadPendingOutboxEventsFromSupabase,
  persistOutboxEventToSupabase,
  resetOutboxSupabaseStatusForTest,
  type OutboxSyncEvent,
} from '../db/supabaseClient.ts';
import { getStoragePersistenceInfo, persistStoreNow } from '../store.ts';

export type FirestoreOutboxWriter = (
  collection: string,
  docId: string,
  action: 'insert' | 'update' | 'delete',
  payload: Record<string, unknown>
) => Promise<boolean>;

export interface SyncHealthReport {
  status: 'operational' | 'idle' | 'degraded' | 'unavailable';
  firestoreConfigured: boolean;
  durable: boolean;
  restartRecoverable: boolean;
  storageMode: 'supabase' | 'local_disk_file' | 'memory_only';
  outboxLastPersistError: string | null;
  pendingCount: number;
  syncedCount: number;
  failedCount: number;
  lastSyncedAtIso: string | null;
  detail: string;
  recentEvents: Array<{
    id: string;
    table: string;
    action: string;
    documentId: string;
    status: string;
    attempts: number;
    nextRetryAtIso?: string;
    lastError?: string;
    createdAtIso: string;
  }>;
}

export interface ProcessOutboxOptions {
  ignoreBackoff?: boolean;
  nowMs?: number;
}

const MAX_SYNC_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 5 * 60_000;

let registeredFirestoreWriter: FirestoreOutboxWriter | null = null;
let lastSyncedAtIso: string | null = null;
let syncedCount = 0;
let failedCount = 0;

const processedIdempotencyKeys = new Set<string>();

function computeIdempotencyKey(event: OutboxSyncEvent): string {
  return (
    event.idempotencyKey ||
    `sync_${event.table}_${event.documentId}_${event.action}_${event.id}`
  );
}

function computeNextRetryAtIso(attempts: number, nowMs: number): string {
  const delayMs = Math.min(MAX_BACKOFF_MS, Math.pow(2, Math.max(1, attempts)) * 1000);
  return new Date(nowMs + delayMs).toISOString();
}

export function setFirestoreOutboxWriter(writer: FirestoreOutboxWriter | null): void {
  registeredFirestoreWriter = writer;
}

export function resetSyncStateForTest(): void {
  registeredFirestoreWriter = null;
  lastSyncedAtIso = null;
  syncedCount = 0;
  failedCount = 0;
  processedIdempotencyKeys.clear();
  resetOutboxSupabaseStatusForTest();
}

/**
 * Restores idempotency keys from persisted synced events and merges pending/failed
 * events from Supabase firestore_sync_outbox when configured.
 */
export async function recoverOutboxStateOnStartup(): Promise<{
  recoveredFromLocal: number;
  recoveredFromSupabase: number;
  supabaseError?: string;
}> {
  const queue = getOutboxQueue();
  let recoveredFromLocal = 0;
  for (const event of queue) {
    const key = computeIdempotencyKey(event);
    event.idempotencyKey = key;
    if (event.status === 'synced') {
      processedIdempotencyKeys.add(key);
      if (event.syncedAtIso && (!lastSyncedAtIso || event.syncedAtIso > lastSyncedAtIso)) {
        lastSyncedAtIso = event.syncedAtIso;
      }
    } else if (event.status === 'pending' || event.status === 'failed') {
      recoveredFromLocal += 1;
    }
  }

  syncedCount = queue.filter((e) => e.status === 'synced').length;
  failedCount = queue.filter((e) => e.status === 'failed').length;

  let recoveredFromSupabase = 0;
  let supabaseError: string | undefined;

  if (getSupabaseClient()) {
    const remote = await loadPendingOutboxEventsFromSupabase();
    if (remote.ok) {
      const existingById = new Map(queue.map((e) => [e.id, e]));
      for (const remoteEvt of remote.events) {
        const local = existingById.get(remoteEvt.id);
        if (!local) {
          queue.push(remoteEvt);
          existingById.set(remoteEvt.id, remoteEvt);
          recoveredFromSupabase += 1;
        } else if (local.status !== 'synced' && remoteEvt.attempts > local.attempts) {
          local.attempts = remoteEvt.attempts;
          local.status = remoteEvt.status;
          local.lastError = remoteEvt.lastError;
        }
      }
      if (recoveredFromSupabase > 0) {
        persistStoreNow();
      }
      failedCount = queue.filter((e) => e.status === 'failed').length;
    } else {
      supabaseError = remote.errorMessage;
    }
  }

  return { recoveredFromLocal, recoveredFromSupabase, supabaseError };
}

export async function processOutboxSyncTick(
  firestoreWriter?: FirestoreOutboxWriter,
  options?: ProcessOutboxOptions
): Promise<{
  processed: number;
  errors: number;
  skipped: number;
  backoffDeferred: number;
  status: 'processed' | 'idle' | 'degraded' | 'unavailable';
}> {
  const queue = getOutboxQueue();
  const pending = queue.filter((e) => e.status === 'pending');
  if (pending.length === 0) {
    return {
      processed: 0,
      errors: 0,
      skipped: 0,
      backoffDeferred: 0,
      status: firestoreWriter || registeredFirestoreWriter ? 'idle' : 'unavailable',
    };
  }

  const writer = firestoreWriter ?? registeredFirestoreWriter;
  if (!writer) {
    // Never silently mark unsent events as synced when no Firestore writer is configured.
    return {
      processed: 0,
      errors: 0,
      skipped: pending.length,
      backoffDeferred: 0,
      status: 'unavailable',
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const ignoreBackoff = options?.ignoreBackoff === true;
  let processed = 0;
  let errors = 0;
  let backoffDeferred = 0;
  let mutated = false;

  for (const event of pending) {
    const idempotencyKey = computeIdempotencyKey(event);
    event.idempotencyKey = idempotencyKey;

    if (processedIdempotencyKeys.has(idempotencyKey)) {
      event.status = 'synced';
      event.nextRetryAtIso = undefined;
      event.syncedAtIso = event.syncedAtIso || new Date(nowMs).toISOString();
      mutated = true;
      if (getSupabaseClient()) {
        await persistOutboxEventToSupabase(event);
      }
      continue;
    }

    if (!ignoreBackoff && event.nextRetryAtIso) {
      const nextRetryMs = Date.parse(event.nextRetryAtIso);
      if (Number.isFinite(nextRetryMs) && nextRetryMs > nowMs) {
        backoffDeferred += 1;
        continue;
      }
    }

    event.attempts += 1;
    mutated = true;
    try {
      const ok = await writer(event.table, event.documentId, event.action, event.payload);
      if (ok === true) {
        event.status = 'synced';
        event.lastError = undefined;
        event.nextRetryAtIso = undefined;
        event.syncedAtIso = new Date(nowMs).toISOString();
        lastSyncedAtIso = event.syncedAtIso;
        syncedCount += 1;
        processed += 1;
        processedIdempotencyKeys.add(idempotencyKey);
        if (processedIdempotencyKeys.size > 2000) {
          const firstKey = processedIdempotencyKeys.values().next().value;
          if (firstKey) processedIdempotencyKeys.delete(firstKey);
        }
      } else {
        event.lastError = 'Secondary Firestore writer returned false.';
        errors += 1;
        if (event.attempts >= MAX_SYNC_ATTEMPTS) {
          event.status = 'failed';
          event.nextRetryAtIso = undefined;
          event.lastError = 'Max retry attempts exceeded for secondary Firestore replica.';
          failedCount += 1;
        } else {
          event.nextRetryAtIso = computeNextRetryAtIso(event.attempts, nowMs);
        }
      }
    } catch (err) {
      event.lastError = err instanceof Error ? err.message.slice(0, 200) : 'Unknown sync error';
      errors += 1;
      if (event.attempts >= MAX_SYNC_ATTEMPTS) {
        event.status = 'failed';
        event.nextRetryAtIso = undefined;
        failedCount += 1;
      } else {
        event.nextRetryAtIso = computeNextRetryAtIso(event.attempts, nowMs);
      }
    }

    if (getSupabaseClient()) {
      await persistOutboxEventToSupabase(event);
    }
  }

  if (mutated) {
    persistStoreNow();
  }

  const status =
    errors > 0
      ? 'degraded'
      : processed > 0
      ? 'processed'
      : backoffDeferred > 0
      ? 'degraded'
      : 'idle';

  return {
    processed,
    errors,
    skipped: 0,
    backoffDeferred,
    status,
  };
}

export function getSyncHealthReport(): SyncHealthReport {
  const queue = getOutboxQueue();
  const pending = queue.filter((e) => e.status === 'pending').length;
  const failed = queue.filter((e) => e.status === 'failed').length;
  const synced = queue.filter((e) => e.status === 'synced').length;
  const firestoreConfigured = Boolean(registeredFirestoreWriter);

  const persistence = getStoragePersistenceInfo();
  const supabaseHealth = getSupabaseHealth();
  const supabaseOutbox = getOutboxSupabaseStatus();

  const supabaseOutboxHealthy =
    supabaseHealth.connected &&
    supabaseOutbox.lastPersistOk &&
    !supabaseOutbox.lastPersistError;

  const storageMode: SyncHealthReport['storageMode'] = supabaseOutboxHealthy
    ? 'supabase'
    : persistence.backend === 'local_disk_file'
    ? 'local_disk_file'
    : 'memory_only';

  const durable = storageMode === 'supabase';
  const restartRecoverable =
    storageMode === 'supabase' ||
    (storageMode === 'local_disk_file' && persistence.storeFileWritable);
  const outboxLastPersistError =
    supabaseOutbox.lastPersistError || persistence.lastPersistError || null;

  let status: SyncHealthReport['status'] = 'idle';
  let detail = '';

  const storageSummary =
    storageMode === 'supabase'
      ? 'Supabase firestore_sync_outbox table'
      : storageMode === 'local_disk_file'
      ? persistence.isRenderRuntime
        ? 'ephemeral Render local file (NOT durable across redeploys)'
        : 'local JSON file fallback (restart-recoverable locally, NOT durable for cloud/multi-instance)'
      : 'memory only (data lost on restart)';

  if (failed > 0) {
    status = 'degraded';
    detail = `${failed} outbox event(s) failed sync after retries; retained in ${storageSummary}.`;
  } else if (outboxLastPersistError) {
    status = 'degraded';
    detail = `Outbox persistence reported an error (${outboxLastPersistError}); active storage: ${storageSummary}.`;
  } else if (!firestoreConfigured && pending > 0) {
    status = 'degraded';
    detail = `No server-side Firestore writer is configured; ${pending} pending event(s) retained unsent in ${storageSummary}.`;
  } else if (!firestoreConfigured) {
    status = 'unavailable';
    detail = `No server-side Firestore writer is configured. Outbox storage: ${storageSummary}.`;
  } else if (pending > 0) {
    status = 'operational';
    detail = `${pending} outbox event(s) queued for secondary Firestore sync (${storageSummary}).`;
  } else {
    detail = `Firestore outbox writer is configured and idle (${storageSummary}).`;
  }

  return {
    status,
    firestoreConfigured,
    durable,
    restartRecoverable,
    storageMode,
    outboxLastPersistError,
    pendingCount: pending,
    syncedCount: Math.max(syncedCount, synced),
    failedCount: failed,
    lastSyncedAtIso,
    detail,
    recentEvents: queue.slice(0, 15).map((e) => ({
      id: e.id,
      table: e.table,
      action: e.action,
      documentId: e.documentId,
      status: e.status,
      attempts: e.attempts,
      nextRetryAtIso: e.nextRetryAtIso,
      lastError: e.lastError,
      createdAtIso: e.createdAtIso,
    })),
  };
}

export async function reconcileSync(
  firestoreWriter?: FirestoreOutboxWriter,
  options?: { ignoreBackoff?: boolean; nowMs?: number }
): Promise<{
  reconciledCount: number;
  processed: number;
  errors: number;
  skipped: number;
  backoffDeferred: number;
  status: 'processed' | 'idle' | 'degraded' | 'unavailable';
}> {
  const writer = firestoreWriter ?? registeredFirestoreWriter;
  if (!writer) {
    const pendingCount = getOutboxQueue().filter((e) => e.status === 'pending').length;
    return {
      reconciledCount: 0,
      processed: 0,
      errors: 0,
      skipped: pendingCount,
      backoffDeferred: 0,
      status: 'unavailable',
    };
  }

  const queue = getOutboxQueue();
  let count = 0;
  for (const event of queue) {
    if (event.status === 'failed') {
      event.status = 'pending';
      event.attempts = 0;
      event.nextRetryAtIso = undefined;
      event.lastError = undefined;
      count += 1;
      if (getSupabaseClient()) {
        await persistOutboxEventToSupabase(event);
      }
    }
  }
  if (count > 0) {
    persistStoreNow();
  }
  const tickResult = await processOutboxSyncTick(writer, {
    ignoreBackoff: options?.ignoreBackoff ?? true,
    nowMs: options?.nowMs,
  });
  return {
    reconciledCount: count,
    ...tickResult,
  };
}
