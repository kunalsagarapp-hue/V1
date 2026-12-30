import crypto from 'node:crypto';
import { getSupabaseClient, isValidUuid, resolveProfileIdByExternalUid } from '../db/supabaseClient.ts';
import type { ServerBackgroundJobItem } from '../store.ts';

export interface DistributedQueueStatus {
  mode: 'postgres_skip_locked' | 'single_node_local';
  postgresEnabled: boolean;
  postgresConnected: boolean;
  workerId: string;
  note: string;
}

const WORKER_INSTANCE_ID =
  process.env.VARKYRO_WORKER_ID?.trim() ||
  `wkr_${process.pid}_${crypto.randomBytes(3).toString('hex')}`;

export function getWorkerInstanceId(): string {
  return WORKER_INSTANCE_ID;
}

export function isDistributedPostgresQueueEnabled(): boolean {
  return (
    process.env.DISTRIBUTED_QUEUE_BACKEND === 'postgres' ||
    (process.env.NODE_ENV === 'production' &&
      Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) &&
      process.env.DISTRIBUTED_QUEUE_BACKEND !== 'local')
  );
}

export function getDistributedQueueStatus(): DistributedQueueStatus {
  const client = getSupabaseClient();
  const enabled = isDistributedPostgresQueueEnabled();
  const active = Boolean(enabled && client);
  return {
    mode: active ? 'postgres_skip_locked' : 'single_node_local',
    postgresEnabled: enabled,
    postgresConnected: Boolean(client),
    workerId: WORKER_INSTANCE_ID,
    note: active
      ? 'Distributed PostgreSQL job queue active (atomic FOR UPDATE SKIP LOCKED via claim_next_job RPC).'
      : 'Single-node local queue active. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and apply migration 011 for multi-worker distributed locking.',
  };
}

export async function enqueueJobToPostgres(
  job: ServerBackgroundJobItem
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !isDistributedPostgresQueueEnabled()) {
    return { ok: false, error: 'Distributed PostgreSQL queue is not active.' };
  }

  let ownerUuid: string | null = null;
  if (isValidUuid(job.ownerId)) {
    ownerUuid = job.ownerId;
  } else {
    const resolved = await resolveProfileIdByExternalUid(job.ownerId);
    if (resolved.ok && resolved.profileId) ownerUuid = resolved.profileId;
  }

  const { error } = await client.from('job_queue').upsert(
    {
      id: job.id,
      owner_id: ownerUuid,
      job_type: job.jobType,
      status: job.status,
      region: typeof job.payload?.region === 'string' ? job.payload.region : 'ap-northeast-1',
      idempotency_key: job.idempotencyKey || null,
      payload: job.payload || {},
      payload_summary: job.payloadSummary || '',
      attempts: job.attempts || 0,
      max_attempts: job.maxAttempts || 5,
      next_run_at: job.scheduledForIso || new Date().toISOString(),
      last_error: job.lastError || null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function claimNextJobFromPostgres(
  lockSeconds = 300
): Promise<ServerBackgroundJobItem | null> {
  const client = getSupabaseClient();
  if (!client || !isDistributedPostgresQueueEnabled()) return null;

  const { data, error } = await client.rpc('claim_next_job', {
    p_worker_id: WORKER_INSTANCE_ID,
    p_lock_seconds: lockSeconds,
  });
  if (error || !Array.isArray(data) || data.length === 0) return null;

  const row = data[0] as Record<string, unknown>;
  return {
    id: String(row.id),
    ownerId: String(row.owner_id || 'system'),
    jobType: row.job_type as ServerBackgroundJobItem['jobType'],
    status: 'processing',
    payloadSummary: String(row.payload_summary || ''),
    payload:
      row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
        ? (row.payload as Record<string, unknown>)
        : {},
    attempts: Number(row.attempts || 1),
    maxAttempts: Number(row.max_attempts || 5),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    scheduledForIso: row.next_run_at ? String(row.next_run_at) : new Date().toISOString(),
    createdAtIso: row.created_at ? String(row.created_at) : new Date().toISOString(),
    updatedAtIso: row.updated_at ? String(row.updated_at) : new Date().toISOString(),
  };
}

export async function finishPostgresJob(params: {
  jobId: string;
  status: 'completed' | 'retrying' | 'failed';
  idempotencyKey?: string;
  ownerId?: string;
  nextRunAtIso?: string;
  lastError?: string;
  deadLetterReason?: string;
}): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !isDistributedPostgresQueueEnabled()) return false;

  const { error } = await client
    .from('job_queue')
    .update({
      status: params.status,
      locked_by: null,
      locked_at: null,
      lock_expires_at: null,
      ...(params.nextRunAtIso ? { next_run_at: params.nextRunAtIso } : {}),
      ...(params.lastError ? { last_error: params.lastError.slice(0, 500) } : {}),
      ...(params.deadLetterReason ? { dead_letter_reason: params.deadLetterReason } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.jobId);

  if (params.status === 'completed' && params.idempotencyKey) {
    const ownerUuid = params.ownerId && isValidUuid(params.ownerId) ? params.ownerId : null;
    await client.from('job_idempotency_keys').upsert(
      {
        idempotency_key: params.idempotencyKey,
        owner_id: ownerUuid,
        channel: 'email',
        status: 'completed',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'idempotency_key' }
    );
  }
  return !error;
}
