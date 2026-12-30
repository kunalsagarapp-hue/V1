-- ============================================================================
-- VARKYRO EMAIL — Migration 019: Remote MCP OAuth 2.1 (PKCE), Consent Records,
-- Token Rotation/Revocation, and Module Architecture Health Registry.
--
-- Strictly additive migration. Does NOT overwrite migrations 001–018.
-- Enables Row Level Security on every table and revokes anon access.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mcp_oauth_clients (
  client_id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  redirect_uris_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  grant_types_json JSONB NOT NULL DEFAULT '["authorization_code","refresh_token"]'::jsonb,
  token_endpoint_auth_method TEXT NOT NULL DEFAULT 'none' CHECK (token_endpoint_auth_method IN ('none', 'client_secret_post', 'client_secret_basic')),
  client_secret_hash TEXT,
  is_public BOOLEAN NOT NULL DEFAULT TRUE,
  created_by_owner_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.mcp_oauth_clients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_clients FROM anon;
DROP POLICY IF EXISTS mcp_oauth_clients_owner_read ON public.mcp_oauth_clients;
CREATE POLICY mcp_oauth_clients_owner_read ON public.mcp_oauth_clients
  FOR SELECT USING (created_by_owner_id IS NULL OR created_by_owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.mcp_oauth_auth_codes (
  code_hash TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES public.mcp_oauth_clients(client_id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  resource TEXT,
  code_challenge TEXT NOT NULL,
  code_challenge_method TEXT NOT NULL CHECK (code_challenge_method IN ('S256')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcp_oauth_codes_owner ON public.mcp_oauth_auth_codes (owner_id);
ALTER TABLE public.mcp_oauth_auth_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_auth_codes FROM anon;
DROP POLICY IF EXISTS mcp_oauth_codes_owner_all ON public.mcp_oauth_auth_codes;
CREATE POLICY mcp_oauth_codes_owner_all ON public.mcp_oauth_auth_codes
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.mcp_oauth_tokens (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES public.mcp_oauth_clients(client_id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  access_token_hash TEXT NOT NULL UNIQUE,
  refresh_token_hash TEXT UNIQUE,
  token_family_id TEXT NOT NULL,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  resource TEXT,
  access_expires_at TIMESTAMPTZ NOT NULL,
  refresh_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_owner ON public.mcp_oauth_tokens (owner_id);
CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_family ON public.mcp_oauth_tokens (token_family_id);
ALTER TABLE public.mcp_oauth_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_tokens FROM anon;
DROP POLICY IF EXISTS mcp_oauth_tokens_owner_all ON public.mcp_oauth_tokens;
CREATE POLICY mcp_oauth_tokens_owner_all ON public.mcp_oauth_tokens
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.service_health_snapshots (
  id TEXT PRIMARY KEY,
  module_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('healthy', 'degraded', 'unavailable')),
  circuit_state TEXT NOT NULL CHECK (circuit_state IN ('closed', 'open', 'half_open')),
  latency_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_health_module ON public.service_health_snapshots (module_key, checked_at DESC);
ALTER TABLE public.service_health_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_health_snapshots FROM anon;
