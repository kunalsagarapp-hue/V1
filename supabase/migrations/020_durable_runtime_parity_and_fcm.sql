-- ============================================================================
-- VARKYRO EMAIL — Migration 020: Durable Runtime Parity, Atomic MCP OAuth
-- 2.1 RPCs, Provisioning Audit Events & Firebase FCM Device Tokens.
--
-- Strictly additive migration. Does NOT overwrite migrations 001–019.
-- Supabase PostgreSQL remains the single authoritative source of truth.
-- Firebase is strictly secondary (FCM push device registration/delivery only).
-- Enables Row Level Security on every table and revokes anon access.
-- ============================================================================

-- 1. Firebase Cloud Messaging (FCM) Device Token Registry (secondary infra)
CREATE TABLE IF NOT EXISTS public.push_device_tokens (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  platform TEXT NOT NULL CHECK (platform IN ('web', 'android', 'ios')),
  fcm_token_hash TEXT NOT NULL UNIQUE,
  fcm_token_encrypted TEXT NOT NULL,
  device_label TEXT,
  preferences_json JSONB NOT NULL DEFAULT '{"deliveryAlerts":true,"securityAlerts":true,"billingAlerts":true}'::jsonb,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_device_tokens_owner ON public.push_device_tokens (owner_id) WHERE revoked_at IS NULL;
ALTER TABLE public.push_device_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_device_tokens FROM anon;
DROP POLICY IF EXISTS push_device_tokens_owner_all ON public.push_device_tokens;
CREATE POLICY push_device_tokens_owner_all ON public.push_device_tokens
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 2. Explicit MCP OAuth 2.1 Consent Records
CREATE TABLE IF NOT EXISTS public.mcp_oauth_consents (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES public.mcp_oauth_clients(client_id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_mcp_oauth_consents_owner ON public.mcp_oauth_consents (owner_id, client_id);
ALTER TABLE public.mcp_oauth_consents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_consents FROM anon;
DROP POLICY IF EXISTS mcp_oauth_consents_owner_all ON public.mcp_oauth_consents;
CREATE POLICY mcp_oauth_consents_owner_all ON public.mcp_oauth_consents
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 3. Database Cloud Real Provisioning Verification Audit Log
CREATE TABLE IF NOT EXISTS public.database_provisioning_events (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('neon', 'supabase_management', 'external_postgres', 'unconfigured_sandbox')),
  action TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
  detail TEXT,
  external_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_db_prov_events_project ON public.database_provisioning_events (project_id, created_at DESC);
ALTER TABLE public.database_provisioning_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.database_provisioning_events FROM anon;
DROP POLICY IF EXISTS db_prov_events_owner_read ON public.database_provisioning_events;
CREATE POLICY db_prov_events_owner_read ON public.database_provisioning_events
  FOR SELECT USING (owner_id = auth.uid()::text);

-- 4. Atomic MCP OAuth 2.1 Authorization Code Consumption (prevents replay/race)
CREATE OR REPLACE FUNCTION public.varkyro_consume_mcp_oauth_code(
  p_code_hash TEXT,
  p_client_id TEXT,
  p_redirect_uri TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.mcp_oauth_auth_codes%ROWTYPE;
BEGIN
  UPDATE public.mcp_oauth_auth_codes
     SET consumed_at = NOW()
   WHERE code_hash = p_code_hash
     AND client_id = p_client_id
     AND redirect_uri = p_redirect_uri
     AND consumed_at IS NULL
     AND expires_at > NOW()
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_or_consumed_code');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'owner_id', v_row.owner_id,
    'client_id', v_row.client_id,
    'redirect_uri', v_row.redirect_uri,
    'scopes_json', v_row.scopes_json,
    'resource', v_row.resource,
    'code_challenge', v_row.code_challenge,
    'code_challenge_method', v_row.code_challenge_method
  );
END;
$$;

REVOKE ALL ON FUNCTION public.varkyro_consume_mcp_oauth_code(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.varkyro_consume_mcp_oauth_code(TEXT, TEXT, TEXT) TO service_role;

-- 5. Atomic MCP OAuth 2.1 Refresh Token Rotation + Family Reuse Revocation
CREATE OR REPLACE FUNCTION public.varkyro_rotate_mcp_oauth_token(
  p_refresh_token_hash TEXT,
  p_client_id TEXT,
  p_new_id TEXT,
  p_new_access_hash TEXT,
  p_new_refresh_hash TEXT,
  p_access_expires TIMESTAMPTZ,
  p_refresh_expires TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.mcp_oauth_tokens%ROWTYPE;
BEGIN
  SELECT * INTO v_old
    FROM public.mcp_oauth_tokens
   WHERE refresh_token_hash = p_refresh_token_hash
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_refresh_token');
  END IF;

  IF v_old.client_id <> p_client_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'client_mismatch');
  END IF;

  -- Reuse detection: revoke entire token family atomically
  IF v_old.revoked_at IS NOT NULL THEN
    UPDATE public.mcp_oauth_tokens
       SET revoked_at = NOW()
     WHERE token_family_id = v_old.token_family_id
       AND revoked_at IS NULL;
    RETURN jsonb_build_object('ok', false, 'error', 'refresh_token_reuse_detected');
  END IF;

  IF v_old.refresh_expires_at <= NOW() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'refresh_token_expired');
  END IF;

  UPDATE public.mcp_oauth_tokens
     SET revoked_at = NOW()
   WHERE id = v_old.id;

  INSERT INTO public.mcp_oauth_tokens (
    id, client_id, owner_id, access_token_hash, refresh_token_hash,
    token_family_id, scopes_json, resource, access_expires_at, refresh_expires_at
  ) VALUES (
    p_new_id, v_old.client_id, v_old.owner_id, p_new_access_hash, p_new_refresh_hash,
    v_old.token_family_id, v_old.scopes_json, v_old.resource, p_access_expires, p_refresh_expires
  );

  RETURN jsonb_build_object(
    'ok', true,
    'id', p_new_id,
    'owner_id', v_old.owner_id,
    'client_id', v_old.client_id,
    'token_family_id', v_old.token_family_id,
    'scopes_json', v_old.scopes_json,
    'resource', v_old.resource
  );
END;
$$;

REVOKE ALL ON FUNCTION public.varkyro_rotate_mcp_oauth_token(TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.varkyro_rotate_mcp_oauth_token(TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ) TO service_role;
