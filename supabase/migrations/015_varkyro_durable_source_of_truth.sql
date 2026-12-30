-- =============================================================================
-- Migration 015: Varkyro Durable Source of Truth, Atomic Billing/Quota RPCs,
--                Provider Daily Usage Counters & Persistent Auth Mail Retry Queue
-- Strictly additive & non-destructive. Zero DROP TABLE / TRUNCATE / DELETE.
-- Apply after 014_varkyro_native_auth_mailboxes_storage.sql.
-- =============================================================================

-- 1. Profiles: track one-time welcome email delivery
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS welcome_email_sent_at TIMESTAMPTZ;

-- 2. Auth action tokens: persistent brute-force attempt counter & metadata
ALTER TABLE public.auth_tokens
  ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS meta JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Durable API keys mirror (hashed secrets only — never plaintext)
CREATE TABLE IF NOT EXISTS public.api_keys_durable (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  permission TEXT NOT NULL DEFAULT 'sending_access',
  domain_scope TEXT,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_api_keys_durable_owner ON public.api_keys_durable (owner_id);

-- 4. Durable Billing Payments, Refunds, Subscriptions (authoritative records)
CREATE TABLE IF NOT EXISTS public.durable_subscriptions (
  owner_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL UNIQUE,
  id TEXT NOT NULL,
  plan_slug TEXT NOT NULL DEFAULT 'free',
  plan_name TEXT NOT NULL DEFAULT 'Free',
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'active',
  razorpay_subscription_id TEXT,
  razorpay_plan_id TEXT,
  emails_limit INTEGER,
  emails_used INTEGER NOT NULL DEFAULT 0,
  daily_limit INTEGER,
  sandbox_used_today INTEGER NOT NULL DEFAULT 0,
  sandbox_usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  sandbox_only BOOLEAN NOT NULL DEFAULT true,
  domains_limit INTEGER,
  mailboxes_limit INTEGER,
  storage_limit_bytes BIGINT,
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.durable_billing_payments (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  plan_slug TEXT NOT NULL,
  plan_name TEXT NOT NULL,
  razorpay_order_id TEXT NOT NULL,
  razorpay_payment_id TEXT NOT NULL UNIQUE,
  amount_minor INTEGER NOT NULL,
  amount_formatted TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'captured',
  signature_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_durable_billing_payments_owner ON public.durable_billing_payments (owner_id);

CREATE TABLE IF NOT EXISTS public.durable_billing_refunds (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  payment_id TEXT NOT NULL REFERENCES public.durable_billing_payments(id),
  razorpay_refund_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  amount_formatted TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'pending', 'processed', 'rejected', 'failed')),
  approved_by TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_durable_billing_refunds_payment ON public.durable_billing_refunds (payment_id);

-- 5. Durable OTP Challenges, Consents & Suppressions
CREATE TABLE IF NOT EXISTS public.durable_otp_challenges (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  external_owner_uid TEXT NOT NULL,
  recipient TEXT NOT NULL,
  channel TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  delivery_status TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_durable_otp_challenges_owner ON public.durable_otp_challenges (external_owner_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS public.durable_consents (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'sms', 'email')),
  contact_value TEXT NOT NULL,
  opted_in BOOLEAN NOT NULL DEFAULT true,
  source TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (external_owner_uid, channel, contact_value)
);

CREATE TABLE IF NOT EXISTS public.durable_suppressions (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (external_owner_uid, email)
);
CREATE INDEX IF NOT EXISTS idx_durable_suppressions_email ON public.durable_suppressions (lower(email));

-- 6. Authoritative Provider Daily Usage Counters (independent of capped email_records)
CREATE TABLE IF NOT EXISTS public.provider_daily_usage (
  provider TEXT NOT NULL,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, usage_date)
);

-- 7. Persistent Retry Queue for Auth/OTP Emails (never sends expired OTPs)
CREATE TABLE IF NOT EXISTS public.auth_mail_retry_queue (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  external_owner_uid TEXT NOT NULL,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'auth',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'expired', 'failed')),
  last_error TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_mail_retry_pending
  ON public.auth_mail_retry_queue (status, next_attempt_at)
  WHERE status = 'pending';

-- =============================================================================
-- Row Level Security (RLS) on all new tables
-- Service role bypasses RLS; authenticated clients can only access own rows.
-- =============================================================================
ALTER TABLE public.api_keys_durable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_billing_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_mail_retry_queue ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'api_keys_durable' AND policyname = 'api_keys_durable_owner_all') THEN
    CREATE POLICY api_keys_durable_owner_all ON public.api_keys_durable
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_subscriptions' AND policyname = 'durable_subscriptions_owner_select') THEN
    CREATE POLICY durable_subscriptions_owner_select ON public.durable_subscriptions
      FOR SELECT USING (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_billing_payments' AND policyname = 'durable_billing_payments_owner_select') THEN
    CREATE POLICY durable_billing_payments_owner_select ON public.durable_billing_payments
      FOR SELECT USING (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_billing_refunds' AND policyname = 'durable_billing_refunds_owner_select') THEN
    CREATE POLICY durable_billing_refunds_owner_select ON public.durable_billing_refunds
      FOR SELECT USING (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_otp_challenges' AND policyname = 'durable_otp_challenges_owner_all') THEN
    CREATE POLICY durable_otp_challenges_owner_all ON public.durable_otp_challenges
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_consents' AND policyname = 'durable_consents_owner_all') THEN
    CREATE POLICY durable_consents_owner_all ON public.durable_consents
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'durable_suppressions' AND policyname = 'durable_suppressions_owner_all') THEN
    CREATE POLICY durable_suppressions_owner_all ON public.durable_suppressions
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'auth_mail_retry_queue' AND policyname = 'auth_mail_retry_queue_owner_select') THEN
    CREATE POLICY auth_mail_retry_queue_owner_select ON public.auth_mail_retry_queue
      FOR SELECT USING (auth.uid() = owner_id);
  END IF;
END $$;

-- =============================================================================
-- Atomic Transaction RPC Functions (quota, provider daily cap, refund+downgrade)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.varkyro_reserve_email_quota(
  p_owner_id UUID,
  p_increment INTEGER DEFAULT 1
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_sub public.durable_subscriptions%ROWTYPE;
  v_today DATE := CURRENT_DATE;
BEGIN
  SELECT * INTO v_sub
  FROM public.durable_subscriptions
  WHERE owner_id = p_owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'subscription_not_found');
  END IF;

  IF v_sub.sandbox_usage_date <> v_today THEN
    v_sub.sandbox_usage_date := v_today;
    v_sub.sandbox_used_today := 0;
  END IF;

  IF v_sub.emails_limit IS NOT NULL AND (v_sub.emails_used + p_increment) > v_sub.emails_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'monthly_quota_exceeded', 'emails_used', v_sub.emails_used, 'emails_limit', v_sub.emails_limit);
  END IF;

  IF v_sub.daily_limit IS NOT NULL AND (v_sub.sandbox_used_today + p_increment) > v_sub.daily_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'daily_quota_exceeded', 'daily_used', v_sub.sandbox_used_today, 'daily_limit', v_sub.daily_limit);
  END IF;

  UPDATE public.durable_subscriptions
  SET emails_used = emails_used + p_increment,
      sandbox_used_today = v_sub.sandbox_used_today + p_increment,
      sandbox_usage_date = v_today,
      updated_at = now()
  WHERE owner_id = p_owner_id;

  RETURN jsonb_build_object('allowed', true, 'emails_used', v_sub.emails_used + p_increment, 'daily_used', v_sub.sandbox_used_today + p_increment);
END;
$$;

CREATE OR REPLACE FUNCTION public.varkyro_process_refund_atomic(
  p_payment_id TEXT,
  p_refund_id TEXT,
  p_razorpay_refund_id TEXT,
  p_approved_by TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_pay public.durable_billing_payments%ROWTYPE;
BEGIN
  SELECT * INTO v_pay
  FROM public.durable_billing_payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_not_found');
  END IF;

  IF v_pay.status = 'refunded' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'already_refunded');
  END IF;

  UPDATE public.durable_billing_payments
  SET status = 'refunded'
  WHERE id = p_payment_id;

  UPDATE public.durable_billing_refunds
  SET status = 'processed',
      razorpay_refund_id = p_razorpay_refund_id,
      approved_by = p_approved_by,
      processed_at = now()
  WHERE id = p_refund_id;

  UPDATE public.durable_subscriptions
  SET plan_slug = 'free',
      plan_name = 'Free',
      status = 'canceled',
      razorpay_subscription_id = NULL,
      razorpay_plan_id = NULL,
      emails_limit = 1000,
      daily_limit = 50,
      sandbox_only = true,
      domains_limit = 1,
      mailboxes_limit = 2,
      storage_limit_bytes = 52428800,
      updated_at = now()
  WHERE owner_id = v_pay.owner_id;

  RETURN jsonb_build_object('ok', true, 'owner_id', v_pay.owner_id, 'payment_id', p_payment_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.varkyro_increment_provider_daily_usage(
  p_provider TEXT,
  p_usage_date DATE,
  p_daily_limit INTEGER DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO public.provider_daily_usage (provider, usage_date, count, updated_at)
  VALUES (p_provider, p_usage_date, 0, now())
  ON CONFLICT (provider, usage_date) DO NOTHING;

  SELECT count INTO v_count
  FROM public.provider_daily_usage
  WHERE provider = p_provider AND usage_date = p_usage_date
  FOR UPDATE;

  IF p_daily_limit IS NOT NULL AND v_count >= p_daily_limit THEN
    RETURN jsonb_build_object('allowed', false, 'count', v_count, 'limit', p_daily_limit);
  END IF;

  UPDATE public.provider_daily_usage
  SET count = count + 1, updated_at = now()
  WHERE provider = p_provider AND usage_date = p_usage_date;

  RETURN jsonb_build_object('allowed', true, 'count', v_count + 1, 'limit', p_daily_limit);
END;
$$;
