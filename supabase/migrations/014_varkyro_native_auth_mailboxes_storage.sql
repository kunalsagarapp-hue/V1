-- =============================================================================
-- Migration 014: Varkyro Native Auth, OAuth Identities, Multi-Device Sessions,
--                2FA/TOTP, Hosted Mailboxes & Durable Attachment Storage
-- Strictly additive & non-destructive. Zero DROP TABLE / TRUNCATE / DELETE.
-- Removes runtime dependency on Firebase Auth; PostgreSQL is authoritative.
-- =============================================================================

-- 1. Extend public.profiles for native credentials, verification, 2FA & lockout
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS totp_secret_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS backup_codes_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 2. Verified OAuth & Credential Identities (Safe account linking, duplicate guard)
CREATE TABLE IF NOT EXISTS public.user_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'github', 'email')),
  provider_subject TEXT NOT NULL,
  provider_email TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subject)
);

CREATE INDEX IF NOT EXISTS idx_user_identities_owner
  ON public.user_identities (owner_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_email
  ON public.user_identities (lower(provider_email));

-- 3. Multi-Device Sessions (HttpOnly Cookie & API Session Tokens)
CREATE TABLE IF NOT EXISTS public.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_label TEXT NOT NULL DEFAULT 'Browser session',
  ip_address TEXT,
  user_agent TEXT,
  auth_method TEXT NOT NULL DEFAULT 'email',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_owner_active
  ON public.user_sessions (owner_id, revoked_at, expires_at DESC);

-- 4. Single-Use Auth Action Tokens (Email verification, password reset, Email OTP)
CREATE TABLE IF NOT EXISTS public.auth_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset', 'email_otp_login', 'pending_2fa')),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_owner_purpose
  ON public.auth_tokens (owner_id, purpose, expires_at DESC);

-- 5. Custom Domain Ownership Challenge Columns
ALTER TABLE public.domains
  ADD COLUMN IF NOT EXISTS ownership_token TEXT,
  ADD COLUMN IF NOT EXISTS ownership_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ownership_verified_at TIMESTAMPTZ;

-- 6. Extend public.mailboxes for aliases, forwarding rules, suspension & quota
ALTER TABLE public.mailboxes
  ADD COLUMN IF NOT EXISTS aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS forward_to JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS suspended BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS storage_used_bytes BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quota_bytes BIGINT NOT NULL DEFAULT 104857600;

-- 7. Extend public.inbound_messages for labels, scheduling & soft-delete timestamp
ALTER TABLE public.inbound_messages
  ADD COLUMN IF NOT EXISTS labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

-- 8. Durable Attachment Metadata & Object Storage Index
CREATE TABLE IF NOT EXISTS public.stored_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.inbound_messages(id) ON DELETE SET NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  storage_rel_path TEXT NOT NULL,
  object_storage_provider TEXT NOT NULL DEFAULT 'local',
  object_storage_key TEXT,
  scan_status TEXT NOT NULL DEFAULT 'clean' CHECK (scan_status IN ('clean', 'quarantined', 'scan_pending')),
  expires_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stored_attachments_owner
  ON public.stored_attachments (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stored_attachments_cleanup
  ON public.stored_attachments (deleted_at, expires_at);

-- =============================================================================
-- Row Level Security (RLS) Policies
-- =============================================================================
ALTER TABLE public.user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stored_attachments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_identities' AND policyname = 'user_identities_owner_all') THEN
    CREATE POLICY user_identities_owner_all ON public.user_identities
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'user_sessions' AND policyname = 'user_sessions_owner_all') THEN
    CREATE POLICY user_sessions_owner_all ON public.user_sessions
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'auth_tokens' AND policyname = 'auth_tokens_owner_all') THEN
    CREATE POLICY auth_tokens_owner_all ON public.auth_tokens
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'stored_attachments' AND policyname = 'stored_attachments_owner_all') THEN
    CREATE POLICY stored_attachments_owner_all ON public.stored_attachments
      FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);
  END IF;
END $$;
