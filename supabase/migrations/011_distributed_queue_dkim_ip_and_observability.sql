-- 011_distributed_queue_dkim_ip_and_observability.sql
-- Additive, backward-compatible production infrastructure migration for Varkyro.
-- Preserves all existing tables, customer records, and UUID profiles.id identity model.

-- 1. Distributed Job Queue (multi-worker safe via FOR UPDATE SKIP LOCKED)
CREATE TABLE IF NOT EXISTS public.job_queue (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'retrying', 'completed', 'failed', 'cancelled')),
  region TEXT NOT NULL DEFAULT 'ap-northeast-1',
  idempotency_key TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_summary TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  locked_by TEXT,
  locked_at TIMESTAMPTZ,
  lock_expires_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  dead_letter_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_queue_claim
  ON public.job_queue (status, next_run_at)
  WHERE status IN ('queued', 'retrying');

CREATE INDEX IF NOT EXISTS idx_job_queue_owner_status
  ON public.job_queue (owner_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_job_queue_idempotency_unique
  ON public.job_queue (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.job_queue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "job_queue_owner_select" ON public.job_queue;
CREATE POLICY "job_queue_owner_select"
  ON public.job_queue FOR SELECT
  USING (auth.uid() = owner_id);

-- Atomic multi-worker claim function using FOR UPDATE SKIP LOCKED
CREATE OR REPLACE FUNCTION public.claim_next_job(
  p_worker_id TEXT,
  p_lock_seconds INTEGER DEFAULT 300
)
RETURNS SETOF public.job_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_id TEXT;
BEGIN
  -- Recover expired locks safely before claiming
  UPDATE public.job_queue
  SET status = CASE WHEN attempts < max_attempts THEN 'retrying' ELSE 'failed' END,
      locked_by = NULL,
      locked_at = NULL,
      lock_expires_at = NULL,
      last_error = CASE
        WHEN attempts < max_attempts THEN 'Recovered expired distributed worker lock'
        ELSE '[Dead-Letter] Distributed worker lock expired repeatedly'
      END,
      dead_letter_reason = CASE
        WHEN attempts >= max_attempts THEN 'lock_expired_max_attempts'
        ELSE NULL
      END,
      updated_at = NOW()
  WHERE status = 'processing'
    AND lock_expires_at IS NOT NULL
    AND lock_expires_at < NOW();

  SELECT id INTO v_job_id
  FROM public.job_queue
  WHERE status IN ('queued', 'retrying')
    AND next_run_at <= NOW()
  ORDER BY next_run_at ASC, created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.job_queue
  SET status = 'processing',
      attempts = attempts + 1,
      locked_by = p_worker_id,
      locked_at = NOW(),
      lock_expires_at = NOW() + make_interval(secs => GREATEST(30, LEAST(p_lock_seconds, 1800))),
      updated_at = NOW()
  WHERE id = v_job_id
  RETURNING *;
END;
$$;

-- 2. Persistent Job Idempotency Ledger (shared across API/worker replicas)
CREATE TABLE IF NOT EXISTS public.job_idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'email',
  provider TEXT,
  status TEXT NOT NULL DEFAULT 'completed',
  external_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_job_idempotency_owner
  ON public.job_idempotency_keys (owner_id, created_at DESC);

ALTER TABLE public.job_idempotency_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "job_idempotency_owner_select" ON public.job_idempotency_keys;
CREATE POLICY "job_idempotency_owner_select"
  ON public.job_idempotency_keys FOR SELECT
  USING (auth.uid() = owner_id);

-- 3. Shared Per-Domain DKIM Keys (AES-256-GCM encrypted private keys at rest)
CREATE TABLE IF NOT EXISTS public.domain_dkim_keys (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  domain_name TEXT NOT NULL,
  selector TEXT NOT NULL DEFAULT 'varkyro',
  algorithm TEXT NOT NULL DEFAULT 'rsa-sha256',
  key_bits INTEGER NOT NULL DEFAULT 2048,
  public_key_base64 TEXT NOT NULL,
  fingerprint_sha256 TEXT NOT NULL,
  private_key_iv TEXT NOT NULL,
  private_key_auth_tag TEXT NOT NULL,
  private_key_ciphertext TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rotated_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_domain_dkim_owner_domain_selector
  ON public.domain_dkim_keys (owner_id, domain_name, selector);

ALTER TABLE public.domain_dkim_keys ENABLE ROW LEVEL SECURITY;

-- Note: private_key_* columns must only be accessed by server-side service role.
DROP POLICY IF EXISTS "domain_dkim_keys_deny_anon" ON public.domain_dkim_keys;
CREATE POLICY "domain_dkim_keys_deny_anon"
  ON public.domain_dkim_keys FOR ALL
  USING (false);

-- 4. Dedicated IP Pools & Warm-Up Schedules
CREATE TABLE IF NOT EXISTS public.ip_pools (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT 'us-east-1',
  pool_type TEXT NOT NULL DEFAULT 'dedicated'
    CHECK (pool_type IN ('shared', 'dedicated', 'warmup')),
  isolation_level TEXT NOT NULL DEFAULT 'tenant'
    CHECK (isolation_level IN ('tenant', 'shared')),
  paused BOOLEAN NOT NULL DEFAULT false,
  pause_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.dedicated_ips (
  id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL REFERENCES public.ip_pools(id) ON DELETE CASCADE,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_address INET NOT NULL UNIQUE,
  ptr_hostname TEXT,
  region TEXT NOT NULL DEFAULT 'us-east-1',
  provider TEXT NOT NULL DEFAULT 'smtp',
  status TEXT NOT NULL DEFAULT 'warming'
    CHECK (status IN ('provisioning', 'warming', 'active', 'paused', 'retired')),
  warmup_enabled BOOLEAN NOT NULL DEFAULT true,
  warmup_day INTEGER NOT NULL DEFAULT 1,
  daily_limit INTEGER NOT NULL DEFAULT 50,
  sent_today INTEGER NOT NULL DEFAULT 0,
  bounce_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 0,
  complaint_rate_pct NUMERIC(5,3) NOT NULL DEFAULT 0,
  last_health_check_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dedicated_ips_pool
  ON public.dedicated_ips (pool_id, status);

ALTER TABLE public.ip_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dedicated_ips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ip_pools_owner_select" ON public.ip_pools;
CREATE POLICY "ip_pools_owner_select"
  ON public.ip_pools FOR SELECT
  USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "dedicated_ips_owner_select" ON public.dedicated_ips;
CREATE POLICY "dedicated_ips_owner_select"
  ON public.dedicated_ips FOR SELECT
  USING (auth.uid() = owner_id);

-- 5. Attachment Object Storage & Antivirus Scan Ledger
CREATE TABLE IF NOT EXISTS public.attachment_objects (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  sha256 TEXT NOT NULL,
  storage_backend TEXT NOT NULL DEFAULT 'local_confined'
    CHECK (storage_backend IN ('local_confined', 's3', 'r2', 'supabase_storage')),
  object_key TEXT NOT NULL,
  scan_engine TEXT NOT NULL DEFAULT 'heuristic_only',
  scan_status TEXT NOT NULL DEFAULT 'clean'
    CHECK (scan_status IN ('pending', 'clean', 'quarantined', 'error')),
  quarantine_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attachment_objects_owner
  ON public.attachment_objects (owner_id, message_id);

ALTER TABLE public.attachment_objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "attachment_objects_owner_select" ON public.attachment_objects;
CREATE POLICY "attachment_objects_owner_select"
  ON public.attachment_objects FOR SELECT
  USING (auth.uid() = owner_id);

-- 6. Provider Health Events & Suppression Reconciliation Log
CREATE TABLE IF NOT EXISTS public.provider_health_events (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('email', 'whatsapp', 'sms')),
  provider_id TEXT NOT NULL,
  region TEXT,
  event_type TEXT NOT NULL,
  error_class TEXT,
  latency_ms INTEGER,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_provider_health_events_lookup
  ON public.provider_health_events (category, provider_id, created_at DESC);

ALTER TABLE public.provider_health_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "provider_health_events_deny_anon" ON public.provider_health_events;
CREATE POLICY "provider_health_events_deny_anon"
  ON public.provider_health_events FOR ALL
  USING (false);
