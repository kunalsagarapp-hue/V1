-- Migration 006: Domain Health Reports, Hardened OTP Challenges, Webhook Events, WhatsApp Opt-In, and System Notifications
BEGIN;

CREATE TABLE IF NOT EXISTS public.domain_health_reports (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  domain_id TEXT,
  domain TEXT NOT NULL,
  overall_score INTEGER NOT NULL,
  grade TEXT NOT NULL,
  summary TEXT NOT NULL,
  checks JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
  dns_timings_ms INTEGER NOT NULL DEFAULT 0,
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_domain_health_owner_domain ON public.domain_health_reports (owner_id, domain, scanned_at DESC);

CREATE TABLE IF NOT EXISTS public.otp_challenges (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  recipient TEXT NOT NULL,
  channel TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'verification',
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  delivery_status TEXT NOT NULL DEFAULT 'Dispatched',
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_challenges_owner ON public.otp_challenges (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.webhook_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  masked_recipient TEXT NOT NULL,
  email_id TEXT,
  status_code INTEGER NOT NULL DEFAULT 200,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_webhook_events_owner ON public.webhook_events (owner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.system_email_notifications (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  event_type TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL,
  provider TEXT NOT NULL,
  dedup_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.whatsapp_consents (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  opted_in BOOLEAN NOT NULL DEFAULT TRUE,
  source TEXT NOT NULL DEFAULT 'dashboard',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, phone_e164)
);

COMMIT;
