-- ============================================================================
-- VARKYRO EMAIL — Migration 021: Encrypted Project Connection URIs, Backup
-- Payload Durability & Column Alignment for Database Cloud Tables.
--
-- Strictly additive migration. Does NOT overwrite migrations 001–020.
-- Never stores plaintext database passwords: encrypted_connection_uri holds
-- AES-256-GCM encrypted connection strings decrypted strictly server-side.
-- Enables Row Level Security and revokes anon access on all tables added/updated.
-- ============================================================================

-- 1. Database Projects: encrypted PostgreSQL connection URI & read-only user list
ALTER TABLE public.database_projects
  ADD COLUMN IF NOT EXISTS encrypted_connection_uri TEXT,
  ADD COLUMN IF NOT EXISTS read_only_users JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Connectors & Custom Connectors: non-secret masked credential hints
ALTER TABLE public.connector_installations
  ADD COLUMN IF NOT EXISTS credential_hint TEXT;

ALTER TABLE public.custom_connectors
  ADD COLUMN IF NOT EXISTS secret_hint TEXT;

-- 3. Edge Functions: non-secret environment variable key names metadata
ALTER TABLE public.edge_functions
  ADD COLUMN IF NOT EXISTS env_key_names JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 4. Migration Jobs & Cloud Backups: source project name + durable archive payload
ALTER TABLE public.migration_jobs
  ADD COLUMN IF NOT EXISTS source_project_name TEXT;

ALTER TABLE public.cloud_backups
  ADD COLUMN IF NOT EXISTS payload_text TEXT;

-- 5. Re-assert RLS & anon restrictions on updated tables
ALTER TABLE public.database_projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.connector_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.edge_functions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cloud_backups ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.database_projects FROM anon;
REVOKE ALL ON public.connector_installations FROM anon;
REVOKE ALL ON public.custom_connectors FROM anon;
REVOKE ALL ON public.edge_functions FROM anon;
REVOKE ALL ON public.migration_jobs FROM anon;
REVOKE ALL ON public.cloud_backups FROM anon;
