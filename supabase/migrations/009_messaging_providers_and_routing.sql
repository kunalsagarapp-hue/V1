-- Migration 009: Multi-Provider Email/WhatsApp/SMS Routing, Idempotency Ledger & Consent Tables
-- Strictly additive and non-destructive. Aligns with canonical public.profiles(id) UUID identity.

CREATE TABLE IF NOT EXISTS public.provider_routing_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp', 'sms')),
  mode TEXT NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'health_aware', 'cost_aware', 'manual')),
  preferred_provider TEXT NOT NULL,
  secondary_provider TEXT,
  fallback_order TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  allow_varkyro_mta BOOLEAN NOT NULL DEFAULT TRUE,
  allow_fallback BOOLEAN NOT NULL DEFAULT TRUE,
  provider_daily_limits JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_provider_routing_owner_channel
  ON public.provider_routing_configs (owner_id, channel);

CREATE TABLE IF NOT EXISTS public.email_dispatch_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  idempotency_key TEXT,
  routing_decision_id TEXT,
  routing_mode TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (
    outcome IN ('in_flight', 'accepted', 'delivered', 'deferred', 'failed_retryable', 'failed_permanent', 'ambiguous_timeout', 'duplicate_blocked')
  ),
  external_message_id TEXT,
  error_class TEXT,
  error_message TEXT,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_dispatch_attempts_owner_created
  ON public.email_dispatch_attempts (owner_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_email_dispatch_attempts_owner_idem_unique
  ON public.email_dispatch_attempts (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.sms_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL,
  opted_in BOOLEAN NOT NULL DEFAULT FALSE,
  source TEXT NOT NULL DEFAULT 'dashboard',
  country_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, phone_e164)
);

CREATE INDEX IF NOT EXISTS idx_sms_consents_owner_phone
  ON public.sms_consents (owner_id, phone_e164);

CREATE TABLE IF NOT EXISTS public.sms_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  to_phone TEXT NOT NULL,
  body_preview TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'transactional' CHECK (purpose IN ('otp', 'transactional', 'notification')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'delivered', 'failed', 'not_configured', 'blocked')),
  external_message_id TEXT,
  idempotency_key TEXT,
  estimated_cost_usd NUMERIC(12, 6),
  error_code TEXT,
  error_message TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sms_messages_owner_created
  ON public.sms_messages (owner_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_messages_owner_idem_unique
  ON public.sms_messages (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.whatsapp_provider_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL CHECK (
    provider_id IN ('meta', 'aisensy', 'twilio_production', 'dialog360', 'gupshup', 'wati', 'interakt', 'twilio_sandbox')
  ),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  sandbox_only BOOLEAN NOT NULL DEFAULT FALSE,
  webhook_path TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, provider_id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_provider_configs_owner
  ON public.whatsapp_provider_configs (owner_id);

-- Row-Level Security (tenant isolation)
ALTER TABLE public.provider_routing_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_dispatch_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_provider_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS provider_routing_configs_owner_policy ON public.provider_routing_configs;
CREATE POLICY provider_routing_configs_owner_policy
  ON public.provider_routing_configs
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS email_dispatch_attempts_owner_policy ON public.email_dispatch_attempts;
CREATE POLICY email_dispatch_attempts_owner_policy
  ON public.email_dispatch_attempts
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS sms_consents_owner_policy ON public.sms_consents;
CREATE POLICY sms_consents_owner_policy
  ON public.sms_consents
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS sms_messages_owner_policy ON public.sms_messages;
CREATE POLICY sms_messages_owner_policy
  ON public.sms_messages
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS whatsapp_provider_configs_owner_policy ON public.whatsapp_provider_configs;
CREATE POLICY whatsapp_provider_configs_owner_policy
  ON public.whatsapp_provider_configs
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);
