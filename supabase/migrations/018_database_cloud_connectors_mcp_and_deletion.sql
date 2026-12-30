-- ============================================================================
-- VARKYRO EMAIL — Migration 018: Database Cloud, Separate Database API Keys,
-- Connectors Marketplace, Custom Connectors, MCP Audit Logs, Backup/Migration,
-- Scheduled Account Deletion, and Independent Service Usage Metering.
--
-- Strictly additive migration. Does NOT overwrite migrations 001–017.
-- Enables pgvector where supported (gracefully skipped on Postgres builds
-- without pgvector installed). Enforces Row Level Security on every table and
-- revokes anon access from all private workspace tables.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
  END IF;
END $$;

-- 1. Managed Database Projects
CREATE TABLE IF NOT EXISTS public.database_projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  engine TEXT NOT NULL DEFAULT 'postgresql' CHECK (engine IN ('postgresql')),
  engine_version TEXT NOT NULL DEFAULT '16',
  region TEXT NOT NULL DEFAULT 'ap-south-1',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('provisioning', 'active', 'paused', 'deleted')),
  storage_used_bytes BIGINT NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0),
  storage_limit_bytes BIGINT NOT NULL DEFAULT 536870912 CHECK (storage_limit_bytes > 0),
  compute_tier TEXT NOT NULL DEFAULT 'starter',
  connection_host TEXT,
  connection_port INTEGER NOT NULL DEFAULT 5432,
  database_name TEXT NOT NULL,
  permissions_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  UNIQUE (owner_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_database_projects_owner ON public.database_projects (owner_id);
ALTER TABLE public.database_projects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.database_projects FROM anon;
DROP POLICY IF EXISTS database_projects_owner_all ON public.database_projects;
CREATE POLICY database_projects_owner_all ON public.database_projects
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 2. Database Tables (schema registry for project tables)
CREATE TABLE IF NOT EXISTS public.database_tables (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES public.database_projects(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  columns_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  row_count BIGINT NOT NULL DEFAULT 0 CHECK (row_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (project_id, table_name)
);

CREATE INDEX IF NOT EXISTS idx_database_tables_owner ON public.database_tables (owner_id);
CREATE INDEX IF NOT EXISTS idx_database_tables_project ON public.database_tables (project_id);
ALTER TABLE public.database_tables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.database_tables FROM anon;
DROP POLICY IF EXISTS database_tables_owner_all ON public.database_tables;
CREATE POLICY database_tables_owner_all ON public.database_tables
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 3. Database API Keys (strictly separate from Email API keys: prefix vk_db_*)
CREATE TABLE IF NOT EXISTS public.database_api_keys (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT 'live' CHECK (environment IN ('live', 'test')),
  hash_sha256 TEXT NOT NULL UNIQUE,
  scopes_json JSONB NOT NULL DEFAULT '["read"]'::jsonb,
  project_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  services_json JSONB NOT NULL DEFAULT '["database","storage","realtime","edge_functions","vector_db","mcp"]'::jsonb,
  rate_limit_rpm INTEGER NOT NULL DEFAULT 120 CHECK (rate_limit_rpm > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_database_api_keys_owner ON public.database_api_keys (owner_id);
CREATE INDEX IF NOT EXISTS idx_database_api_keys_hash ON public.database_api_keys (hash_sha256);
ALTER TABLE public.database_api_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.database_api_keys FROM anon;
DROP POLICY IF EXISTS database_api_keys_owner_all ON public.database_api_keys;
CREATE POLICY database_api_keys_owner_all ON public.database_api_keys
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 4. Storage Buckets & Objects (S3-compatible / local disk metadata)
CREATE TABLE IF NOT EXISTS public.storage_buckets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT REFERENCES public.database_projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public_read')),
  max_file_size_bytes BIGINT NOT NULL DEFAULT 52428800 CHECK (max_file_size_bytes > 0),
  allowed_mime_types_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_bytes BIGINT NOT NULL DEFAULT 0 CHECK (total_bytes >= 0),
  object_count INTEGER NOT NULL DEFAULT 0 CHECK (object_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, name)
);

CREATE INDEX IF NOT EXISTS idx_storage_buckets_owner ON public.storage_buckets (owner_id);
ALTER TABLE public.storage_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storage_buckets FROM anon;
DROP POLICY IF EXISTS storage_buckets_owner_all ON public.storage_buckets;
CREATE POLICY storage_buckets_owner_all ON public.storage_buckets
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.storage_objects (
  id TEXT PRIMARY KEY,
  bucket_id TEXT NOT NULL REFERENCES public.storage_buckets(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  object_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bucket_id, object_path)
);

CREATE INDEX IF NOT EXISTS idx_storage_objects_owner ON public.storage_objects (owner_id);
CREATE INDEX IF NOT EXISTS idx_storage_objects_bucket ON public.storage_objects (bucket_id);
ALTER TABLE public.storage_objects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storage_objects FROM anon;
DROP POLICY IF EXISTS storage_objects_owner_all ON public.storage_objects;
CREATE POLICY storage_objects_owner_all ON public.storage_objects
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 5. Realtime Channels
CREATE TABLE IF NOT EXISTS public.realtime_channels (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT REFERENCES public.database_projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'workspace', 'public')),
  max_connections INTEGER NOT NULL DEFAULT 100 CHECK (max_connections > 0),
  events_published BIGINT NOT NULL DEFAULT 0 CHECK (events_published >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, name)
);

CREATE INDEX IF NOT EXISTS idx_realtime_channels_owner ON public.realtime_channels (owner_id);
ALTER TABLE public.realtime_channels ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.realtime_channels FROM anon;
DROP POLICY IF EXISTS realtime_channels_owner_all ON public.realtime_channels;
CREATE POLICY realtime_channels_owner_all ON public.realtime_channels
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 6. Edge Functions & Execution Logs
CREATE TABLE IF NOT EXISTS public.edge_functions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT REFERENCES public.database_projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  runtime TEXT NOT NULL DEFAULT 'node_vm_sandbox' CHECK (runtime IN ('node_vm_sandbox', 'deno_edge')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'disabled')),
  code_source TEXT NOT NULL,
  encrypted_env_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  timeout_ms INTEGER NOT NULL DEFAULT 2000 CHECK (timeout_ms BETWEEN 100 AND 10000),
  invocations_count BIGINT NOT NULL DEFAULT 0,
  last_invoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_edge_functions_owner ON public.edge_functions (owner_id);
ALTER TABLE public.edge_functions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.edge_functions FROM anon;
DROP POLICY IF EXISTS edge_functions_owner_all ON public.edge_functions;
CREATE POLICY edge_functions_owner_all ON public.edge_functions
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.edge_function_logs (
  id TEXT PRIMARY KEY,
  function_id TEXT NOT NULL REFERENCES public.edge_functions(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'timeout')),
  duration_ms INTEGER NOT NULL DEFAULT 0,
  output_summary TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_edge_function_logs_owner ON public.edge_function_logs (owner_id);
CREATE INDEX IF NOT EXISTS idx_edge_function_logs_fn ON public.edge_function_logs (function_id);
ALTER TABLE public.edge_function_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.edge_function_logs FROM anon;
DROP POLICY IF EXISTS edge_function_logs_owner_all ON public.edge_function_logs;
CREATE POLICY edge_function_logs_owner_all ON public.edge_function_logs
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 7. Vector Collections & Embeddings (pgvector-compatible schema)
CREATE TABLE IF NOT EXISTS public.vector_collections (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  project_id TEXT REFERENCES public.database_projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK (dimensions BETWEEN 1 AND 4096),
  metric TEXT NOT NULL DEFAULT 'cosine' CHECK (metric IN ('cosine', 'dot', 'euclidean')),
  index_type TEXT NOT NULL DEFAULT 'hnsw',
  embedding_count BIGINT NOT NULL DEFAULT 0 CHECK (embedding_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, name)
);

CREATE INDEX IF NOT EXISTS idx_vector_collections_owner ON public.vector_collections (owner_id);
ALTER TABLE public.vector_collections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vector_collections FROM anon;
DROP POLICY IF EXISTS vector_collections_owner_all ON public.vector_collections;
CREATE POLICY vector_collections_owner_all ON public.vector_collections
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.vector_embeddings (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES public.vector_collections(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  external_id TEXT,
  content_text TEXT,
  embedding_json JSONB NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vector_embeddings_owner ON public.vector_embeddings (owner_id);
CREATE INDEX IF NOT EXISTS idx_vector_embeddings_collection ON public.vector_embeddings (collection_id);
ALTER TABLE public.vector_embeddings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vector_embeddings FROM anon;
DROP POLICY IF EXISTS vector_embeddings_owner_all ON public.vector_embeddings;
CREATE POLICY vector_embeddings_owner_all ON public.vector_embeddings
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 8. Connectors Marketplace & Custom Connectors (AES-256-GCM encrypted secrets)
CREATE TABLE IF NOT EXISTS public.connector_installations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ai', 'developer', 'productivity')),
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'error')),
  encrypted_credentials TEXT,
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_connector_installations_owner ON public.connector_installations (owner_id);
ALTER TABLE public.connector_installations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.connector_installations FROM anon;
DROP POLICY IF EXISTS connector_installations_owner_all ON public.connector_installations;
CREATE POLICY connector_installations_owner_all ON public.connector_installations
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.custom_connectors (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  auth_type TEXT NOT NULL CHECK (auth_type IN ('none', 'api_key', 'bearer', 'oauth2_meta', 'custom_headers')),
  encrypted_secret TEXT,
  headers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  endpoints_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  scopes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_tested_at TIMESTAMPTZ,
  last_test_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_connectors_owner ON public.custom_connectors (owner_id);
ALTER TABLE public.custom_connectors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.custom_connectors FROM anon;
DROP POLICY IF EXISTS custom_connectors_owner_all ON public.custom_connectors;
CREATE POLICY custom_connectors_owner_all ON public.custom_connectors
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 9. Cloud Backups & Server-to-Server Migration Jobs
CREATE TABLE IF NOT EXISTS public.cloud_backups (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('database_project', 'storage_bucket', 'vector_collection')),
  resource_id TEXT NOT NULL,
  resource_name TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'json' CHECK (format IN ('sql', 'json', 'csv')),
  mode TEXT NOT NULL DEFAULT 'manual' CHECK (mode IN ('manual', 'scheduled')),
  size_bytes BIGINT NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  storage_key TEXT,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('ready', 'restored', 'failed')),
  restore_tested_at TIMESTAMPTZ,
  restore_test_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cloud_backups_owner ON public.cloud_backups (owner_id);
ALTER TABLE public.cloud_backups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cloud_backups FROM anon;
DROP POLICY IF EXISTS cloud_backups_owner_all ON public.cloud_backups;
CREATE POLICY cloud_backups_owner_all ON public.cloud_backups
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

CREATE TABLE IF NOT EXISTS public.migration_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  source_project_id TEXT NOT NULL,
  destination_provider TEXT NOT NULL,
  destination_host TEXT NOT NULL,
  encrypted_destination_creds TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'failed')),
  progress_percent INTEGER NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  checksum_sha256 TEXT,
  report_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_migration_jobs_owner ON public.migration_jobs (owner_id);
ALTER TABLE public.migration_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.migration_jobs FROM anon;
DROP POLICY IF EXISTS migration_jobs_owner_all ON public.migration_jobs;
CREATE POLICY migration_jobs_owner_all ON public.migration_jobs
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 10. Scheduled Account Deletion Jobs (24–48 hour grace window)
CREATE TABLE IF NOT EXISTS public.account_deletion_jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled', 'completed')),
  grace_hours INTEGER NOT NULL DEFAULT 48 CHECK (grace_hours BETWEEN 24 AND 48),
  scheduled_for TIMESTAMPTZ NOT NULL,
  reason TEXT,
  billing_records_retained BOOLEAN NOT NULL DEFAULT TRUE,
  cancelled_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_deletion_jobs_owner ON public.account_deletion_jobs (owner_id);
ALTER TABLE public.account_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_jobs FROM anon;
DROP POLICY IF EXISTS account_deletion_jobs_owner_all ON public.account_deletion_jobs;
CREATE POLICY account_deletion_jobs_owner_all ON public.account_deletion_jobs
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 11. MCP Server Audit Logs
CREATE TABLE IF NOT EXISTS public.mcp_audit_logs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  api_key_prefix TEXT,
  tool_name TEXT NOT NULL,
  scope_required TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'denied', 'error')),
  duration_ms INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_owner ON public.mcp_audit_logs (owner_id);
ALTER TABLE public.mcp_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_audit_logs FROM anon;
DROP POLICY IF EXISTS mcp_audit_logs_owner_all ON public.mcp_audit_logs;
CREATE POLICY mcp_audit_logs_owner_all ON public.mcp_audit_logs
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);

-- 12. Independent Service Usage Records
CREATE TABLE IF NOT EXISTS public.service_usage_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  service TEXT NOT NULL CHECK (service IN (
    'email_api',
    'database_api',
    'database_storage',
    'database_compute',
    'realtime_connections',
    'edge_executions',
    'vector_storage',
    'backup_storage',
    'connector_calls'
  )),
  quantity BIGINT NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT 'count',
  period_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_service_usage_owner_period ON public.service_usage_records (owner_id, period_key);
ALTER TABLE public.service_usage_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_usage_records FROM anon;
DROP POLICY IF EXISTS service_usage_records_owner_all ON public.service_usage_records;
CREATE POLICY service_usage_records_owner_all ON public.service_usage_records
  FOR ALL USING (owner_id = auth.uid()::text) WITH CHECK (owner_id = auth.uid()::text);
