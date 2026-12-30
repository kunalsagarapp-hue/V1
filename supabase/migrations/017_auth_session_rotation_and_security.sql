-- =============================================================================
-- Migration 017: Refresh Token Rotation, Token Family Reuse Detection,
--                Session Revocation Metadata, Constraints & RLS Hardening
-- Strictly additive & non-destructive. Zero DROP TABLE / TRUNCATE / DELETE.
-- Apply after 016_security_definer_lockdown.sql.
-- =============================================================================

-- 1. Extend public.user_sessions for access/refresh rotation & reuse detection
ALTER TABLE public.user_sessions
  ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS previous_refresh_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS refresh_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS access_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS token_family_id TEXT,
  ADD COLUMN IF NOT EXISTS revoked_reason TEXT,
  ADD COLUMN IF NOT EXISTS revoked_by TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_sessions_refresh_token_hash
  ON public.user_sessions (refresh_token_hash)
  WHERE refresh_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_prev_refresh_token_hash
  ON public.user_sessions (previous_refresh_token_hash)
  WHERE previous_refresh_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_family
  ON public.user_sessions (token_family_id)
  WHERE token_family_id IS NOT NULL;

-- 2. Add defensive CHECK constraints safely (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_sessions_expiry_after_created'
  ) THEN
    ALTER TABLE public.user_sessions
      ADD CONSTRAINT chk_user_sessions_expiry_after_created
      CHECK (expires_at > created_at);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_user_sessions_token_hash_nonempty'
  ) THEN
    ALTER TABLE public.user_sessions
      ADD CONSTRAINT chk_user_sessions_token_hash_nonempty
      CHECK (length(token_hash) >= 64);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_auth_tokens_hash_nonempty'
  ) THEN
    ALTER TABLE public.auth_tokens
      ADD CONSTRAINT chk_auth_tokens_hash_nonempty
      CHECK (length(token_hash) >= 64);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_auth_tokens_expiry_after_created'
  ) THEN
    ALTER TABLE public.auth_tokens
      ADD CONSTRAINT chk_auth_tokens_expiry_after_created
      CHECK (expires_at > created_at);
  END IF;
END $$;

-- 3. Ensure Row Level Security is enabled on all private/tenant-scoped tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stored_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys_durable ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_billing_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.durable_billing_refunds ENABLE ROW LEVEL SECURITY;

-- 4. Lock down anon/public direct reads on sensitive auth tables (service_role bypasses RLS)
REVOKE ALL ON TABLE public.user_sessions FROM anon;
REVOKE ALL ON TABLE public.auth_tokens FROM anon;
REVOKE ALL ON TABLE public.user_identities FROM anon;
REVOKE ALL ON TABLE public.api_keys_durable FROM anon;
