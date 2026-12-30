import { getSupabaseClient } from './supabaseClient.ts';
import {
  persistentStore,
  type ServerAccountDeletionJob,
  type ServerCloudBackup,
  type ServerConnectorInstallation,
  type ServerCustomConnector,
  type ServerDatabaseApiKeyEntry,
  type ServerDatabaseProject,
  type ServerDatabaseTable,
  type ServerEdgeFunction,
  type ServerEdgeFunctionLog,
  type ServerMcpAuditLog,
  type ServerMcpOAuthClient,
  type ServerMcpOAuthCode,
  type ServerMcpOAuthToken,
  type ServerMigrationJob,
  type ServerRealtimeChannel,
  type ServerServiceUsageRecord,
  type ServerStorageBucket,
  type ServerStorageObject,
  type ServerVectorCollection,
  type ServerVectorEmbedding,
} from '../store.ts';
import type { DurableWriteResult } from './durableStateRepository.ts';

/**
 * VARKYRO EMAIL — Authoritative Supabase PostgreSQL Repository for
 * Database Cloud, Storage Metadata, Connectors, MCP OAuth 2.1, Backups,
 * Migrations, Deletion Jobs, Audit Logs & Firebase FCM Device Tokens.
 *
 * Strictly enforces:
 * - Supabase PostgreSQL is the single source of truth in production.
 * - When REQUIRE_SUPABASE=true or Supabase is configured, write failures
 *   are never silently ignored.
 */

export function isSupabaseRequired(): boolean {
  return process.env.REQUIRE_SUPABASE === 'true';
}

function logPlatformDbError(op: string, err: unknown): string {
  const msg =
    typeof err === 'object' && err !== null && 'message' in err
      ? String((err as { message: unknown }).message)
      : err instanceof Error
      ? err.message
      : String(err);
  console.error(`[PlatformDurableDB:${op}]`, msg);
  return msg;
}

export function assertDurableWriteOk(op: string, result: DurableWriteResult): void {
  if (!result.ok) {
    throw new Error(`Durable database write failed during ${op}: ${result.error || 'unknown error'}`);
  }
  if (result.skipped && isSupabaseRequired()) {
    throw new Error(
      `REQUIRE_SUPABASE=true but Supabase client is unavailable during ${op}. Refusing ephemeral fallback.`
    );
  }
}

const PAGE_SIZE = 1000;

async function fetchAll<T = Record<string, unknown>>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>
): Promise<{ data: T[]; error: unknown }> {
  const out: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await build(offset, offset + PAGE_SIZE - 1);
    if (error) return { data: out, error };
    const page = Array.isArray(data) ? (data as T[]) : [];
    out.push(...page);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  return { data: out, error: null };
}

export interface PlatformHydrationReport {
  ok: boolean;
  skipped?: boolean;
  loaded: Record<string, number>;
  errors: string[];
}

export async function hydratePlatformStateFromSupabase(
  clientOverride?: ReturnType<typeof getSupabaseClient>
): Promise<PlatformHydrationReport> {
  const client = clientOverride ?? getSupabaseClient();
  const loaded: Record<string, number> = {};
  const errors: string[] = [];
  if (!client) return { ok: true, skipped: true, loaded, errors };

  const tasks: Array<[string, () => PromiseLike<{ data: unknown[] | null; error: unknown }>, (rows: Record<string, unknown>[]) => void]> = [
    [
      'database_projects',
      () => fetchAll((f, t) => client.from('database_projects').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.dbProjects.some((x) => x.id === id)) continue;
          persistentStore.dbProjects.push({
            id,
            ownerId: String(r.owner_id || ''),
            name: String(r.name || ''),
            slug: String(r.slug || id),
            engine: 'postgresql',
            engineVersion: String(r.engine_version || '16'),
            region: String(r.region || 'ap-south-1'),
            status: String(r.status || 'provisioning') as ServerDatabaseProject['status'],
            storageUsedBytes: Number(r.storage_used_bytes || 0),
            storageLimitBytes: Number(r.storage_limit_bytes || 536870912),
            computeTier: String(r.compute_tier || 'starter'),
            connectionHost: String(r.connection_host || ''),
            connectionPort: Number(r.connection_port || 5432),
            databaseName: String(r.database_name || ''),
            encryptedConnectionUri:
              typeof r.encrypted_connection_uri === 'string' && r.encrypted_connection_uri
                ? r.encrypted_connection_uri
                : undefined,
            readOnlyUsers: Array.isArray(r.read_only_users) ? (r.read_only_users as string[]) : [],
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
            deletedAtIso: typeof r.deleted_at === 'string' ? r.deleted_at : undefined,
          });
        }
        loaded.database_projects = rows.length;
      },
    ],
    [
      'database_tables',
      () => fetchAll((f, t) => client.from('database_tables').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.dbTables.some((x) => x.id === id)) continue;
          persistentStore.dbTables.push({
            id,
            projectId: String(r.project_id || ''),
            ownerId: String(r.owner_id || ''),
            tableName: String(r.table_name || ''),
            columns: Array.isArray(r.columns_json)
              ? (r.columns_json as ServerDatabaseTable['columns'])
              : [],
            rowCount: Number(r.row_count || 0),
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.database_tables = rows.length;
      },
    ],
    [
      'database_api_keys',
      () => fetchAll((f, t) => client.from('database_api_keys').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.dbApiKeys.some((x) => x.id === id)) continue;
          const scopesRaw = Array.isArray(r.scopes_json) ? r.scopes_json : r.scopes;
          const projectIdsRaw = Array.isArray(r.project_ids_json) ? r.project_ids_json : r.project_ids;
          const servicesRaw = Array.isArray(r.services_json) ? r.services_json : r.services;
          persistentStore.dbApiKeys.push({
            id,
            ownerId: String(r.owner_id || ''),
            name: String(r.name || 'Database API Key'),
            prefix: String(r.prefix || 'vk_db_'),
            environment: r.environment === 'test' ? 'test' : 'live',
            hashSha256: String(r.hash_sha256 || ''),
            scopes: Array.isArray(scopesRaw) ? (scopesRaw as ServerDatabaseApiKeyEntry['scopes']) : ['read'],
            projectIds: Array.isArray(projectIdsRaw) ? (projectIdsRaw as string[]) : [],
            services: Array.isArray(servicesRaw) ? (servicesRaw as ServerDatabaseApiKeyEntry['services']) : ['database'],
            rateLimitRpm: Number(r.rate_limit_rpm || 120),
            status: r.status === 'revoked' ? 'revoked' : 'active',
            lastUsedAtIso: typeof r.last_used_at === 'string' ? r.last_used_at : undefined,
            revokedAtIso: typeof r.revoked_at === 'string' ? r.revoked_at : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.database_api_keys = rows.length;
      },
    ],
    [
      'storage_buckets',
      () => fetchAll((f, t) => client.from('storage_buckets').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.storageBuckets.some((x) => x.id === id)) continue;
          const mimesRaw = Array.isArray(r.allowed_mime_types_json)
            ? r.allowed_mime_types_json
            : r.allowed_mime_types;
          persistentStore.storageBuckets.push({
            id,
            ownerId: String(r.owner_id || ''),
            projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
            name: String(r.name || ''),
            visibility: r.visibility === 'public_read' ? 'public_read' : 'private',
            maxFileSizeBytes: Number(r.max_file_size_bytes || 10485760),
            allowedMimeTypes: Array.isArray(mimesRaw) ? (mimesRaw as string[]) : [],
            totalBytes: Number(r.total_bytes || 0),
            objectCount: Number(r.object_count || 0),
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.storage_buckets = rows.length;
      },
    ],
    [
      'storage_objects',
      () => fetchAll((f, t) => client.from('storage_objects').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.storageObjects.some((x) => x.id === id)) continue;
          const metaRaw =
            r.metadata_json && typeof r.metadata_json === 'object'
              ? r.metadata_json
              : r.metadata && typeof r.metadata === 'object'
              ? r.metadata
              : {};
          persistentStore.storageObjects.push({
            id,
            bucketId: String(r.bucket_id || ''),
            ownerId: String(r.owner_id || ''),
            objectPath: String(r.object_path || ''),
            fileName: String(r.file_name || ''),
            mimeType: String(r.mime_type || 'application/octet-stream'),
            sizeBytes: Number(r.size_bytes || 0),
            checksumSha256: String(r.checksum_sha256 || ''),
            storageKey: String(r.storage_key || ''),
            metadata: metaRaw as Record<string, unknown>,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.storage_objects = rows.length;
      },
    ],
    [
      'realtime_channels',
      () => fetchAll((f, t) => client.from('realtime_channels').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.realtimeChannels.some((x) => x.id === id)) continue;
          persistentStore.realtimeChannels.push({
            id,
            ownerId: String(r.owner_id || ''),
            projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
            name: String(r.name || ''),
            visibility:
              r.visibility === 'public' || r.visibility === 'workspace'
                ? r.visibility
                : 'private',
            maxConnections: Number(r.max_connections || 100),
            eventsPublished: Number(r.events_published || 0),
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.realtime_channels = rows.length;
      },
    ],
    [
      'edge_functions',
      () => fetchAll((f, t) => client.from('edge_functions').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.edgeFunctions.some((x) => x.id === id)) continue;
          const encEnvRaw =
            r.encrypted_env_json && typeof r.encrypted_env_json === 'object'
              ? r.encrypted_env_json
              : r.encrypted_env && typeof r.encrypted_env === 'object'
              ? r.encrypted_env
              : {};
          persistentStore.edgeFunctions.push({
            id,
            ownerId: String(r.owner_id || ''),
            projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
            name: String(r.name || ''),
            slug: String(r.slug || id),
            runtime: r.runtime === 'deno_edge' ? 'deno_edge' : 'node_vm_sandbox',
            version: Number(r.version || 1),
            status:
              r.status === 'draft' || r.status === 'disabled' ? r.status : 'active',
            codeSource: String(r.code_source || ''),
            encryptedEnv: encEnvRaw as Record<string, string>,
            envKeyNames: Array.isArray(r.env_key_names)
              ? (r.env_key_names as string[])
              : Object.keys(encEnvRaw as Record<string, unknown>),
            timeoutMs: Number(r.timeout_ms || 2000),
            invocationsCount: Number(r.invocations_count || 0),
            lastInvokedAtIso: typeof r.last_invoked_at === 'string' ? r.last_invoked_at : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.edge_functions = rows.length;
      },
    ],
    [
      'edge_function_logs',
      () => fetchAll((f, t) => client.from('edge_function_logs').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.edgeFunctionLogs.some((x) => x.id === id)) continue;
          persistentStore.edgeFunctionLogs.push({
            id,
            functionId: String(r.function_id || ''),
            ownerId: String(r.owner_id || ''),
            version: Number(r.version || 1),
            status: r.status === 'error' || r.status === 'timeout' ? r.status : 'ok',
            durationMs: Number(r.duration_ms || 0),
            outputSummary: typeof r.output_summary === 'string' ? r.output_summary : undefined,
            errorMessage: typeof r.error_message === 'string' ? r.error_message : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.edge_function_logs = rows.length;
      },
    ],
    [
      'vector_collections',
      () => fetchAll((f, t) => client.from('vector_collections').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.vectorCollections.some((x) => x.id === id)) continue;
          persistentStore.vectorCollections.push({
            id,
            ownerId: String(r.owner_id || ''),
            projectId: typeof r.project_id === 'string' ? r.project_id : undefined,
            name: String(r.name || ''),
            dimensions: Number(r.dimensions || 1536),
            metric:
              r.metric === 'dot' || r.metric === 'euclidean' ? r.metric : 'cosine',
            indexType:
              r.index_type === 'ivfflat' || r.index_type === 'flat' ? r.index_type : 'hnsw',
            embeddingCount: Number(r.embedding_count || 0),
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.vector_collections = rows.length;
      },
    ],
    [
      'vector_embeddings',
      () => fetchAll((f, t) => client.from('vector_embeddings').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.vectorEmbeddings.some((x) => x.id === id)) continue;
          persistentStore.vectorEmbeddings.push({
            id,
            collectionId: String(r.collection_id || ''),
            ownerId: String(r.owner_id || ''),
            externalId: typeof r.external_id === 'string' ? r.external_id : undefined,
            contentText: typeof r.content_text === 'string' ? r.content_text : undefined,
            embedding: Array.isArray(r.embedding_json) ? (r.embedding_json as number[]) : [],
            metadata:
              r.metadata_json && typeof r.metadata_json === 'object'
                ? (r.metadata_json as Record<string, unknown>)
                : {},
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.vector_embeddings = rows.length;
      },
    ],
    [
      'connector_installations',
      () => fetchAll((f, t) => client.from('connector_installations').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.connectorInstallations.some((x) => x.id === id)) continue;
          persistentStore.connectorInstallations.push({
            id,
            ownerId: String(r.owner_id || ''),
            provider: String(r.provider || ''),
            category: String(r.category || 'developer') as ServerConnectorInstallation['category'],
            status: String(r.status || 'disconnected') as ServerConnectorInstallation['status'],
            encryptedCredentials: typeof r.encrypted_credentials === 'string' ? r.encrypted_credentials : undefined,
            credentialHint: typeof r.credential_hint === 'string' ? r.credential_hint : undefined,
            config: r.config_json && typeof r.config_json === 'object' ? (r.config_json as Record<string, unknown>) : {},
            lastTestedAtIso: typeof r.last_tested_at === 'string' ? r.last_tested_at : undefined,
            lastTestStatus: typeof r.last_test_status === 'string' ? r.last_test_status : undefined,
            lastError: typeof r.last_error === 'string' ? r.last_error : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.connector_installations = rows.length;
      },
    ],
    [
      'custom_connectors',
      () => fetchAll((f, t) => client.from('custom_connectors').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.customConnectors.some((x) => x.id === id)) continue;
          persistentStore.customConnectors.push({
            id,
            ownerId: String(r.owner_id || ''),
            name: String(r.name || ''),
            baseUrl: String(r.base_url || ''),
            authType: String(r.auth_type || 'none') as ServerCustomConnector['authType'],
            encryptedSecret: typeof r.encrypted_secret === 'string' ? r.encrypted_secret : undefined,
            secretHint: typeof r.secret_hint === 'string' ? r.secret_hint : undefined,
            headers: r.headers_json && typeof r.headers_json === 'object' ? (r.headers_json as Record<string, string>) : {},
            endpoints: Array.isArray(r.endpoints_json) ? (r.endpoints_json as ServerCustomConnector['endpoints']) : [],
            scopes: Array.isArray(r.scopes_json) ? (r.scopes_json as string[]) : [],
            enabled: Boolean(r.enabled ?? true),
            lastTestedAtIso: typeof r.last_tested_at === 'string' ? r.last_tested_at : undefined,
            lastTestStatus: typeof r.last_test_status === 'string' ? r.last_test_status : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.custom_connectors = rows.length;
      },
    ],
    [
      'cloud_backups',
      () => fetchAll((f, t) => client.from('cloud_backups').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.cloudBackups.some((x) => x.id === id)) continue;
          persistentStore.cloudBackups.push({
            id,
            ownerId: String(r.owner_id || ''),
            resourceType: String(r.resource_type || 'database_project') as ServerCloudBackup['resourceType'],
            resourceId: String(r.resource_id || ''),
            resourceName: String(r.resource_name || ''),
            format: r.format === 'sql' || r.format === 'csv' ? r.format : 'json',
            mode: r.mode === 'scheduled' ? 'scheduled' : 'manual',
            sizeBytes: Number(r.size_bytes || 0),
            checksumSha256: String(r.checksum_sha256 || ''),
            payloadText: typeof r.payload_text === 'string' ? r.payload_text : '',
            status:
              r.status === 'restored' || r.status === 'failed' ? r.status : 'ready',
            restoreTestedAtIso: typeof r.restore_tested_at === 'string' ? r.restore_tested_at : undefined,
            restoreTestStatus: typeof r.restore_test_status === 'string' ? r.restore_test_status : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.cloud_backups = rows.length;
      },
    ],
    [
      'migration_jobs',
      () => fetchAll((f, t) => client.from('migration_jobs').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.migrationJobs.some((x) => x.id === id)) continue;
          persistentStore.migrationJobs.push({
            id,
            ownerId: String(r.owner_id || ''),
            sourceProjectId: String(r.source_project_id || ''),
            sourceProjectName: String(r.source_project_name || r.source_project_id || ''),
            destinationProvider: String(r.destination_provider || 'postgresql'),
            destinationHost: String(r.destination_host || ''),
            encryptedDestinationCreds:
              typeof r.encrypted_destination_creds === 'string' ? r.encrypted_destination_creds : undefined,
            status: String(r.status || 'pending') as ServerMigrationJob['status'],
            progressPercent: Number(r.progress_percent || 0),
            checksumSha256: typeof r.checksum_sha256 === 'string' ? r.checksum_sha256 : undefined,
            report: r.report_json && typeof r.report_json === 'object' ? (r.report_json as Record<string, unknown>) : {},
            errorMessage: typeof r.error_message === 'string' ? r.error_message : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.migration_jobs = rows.length;
      },
    ],
    [
      'account_deletion_jobs',
      () => fetchAll((f, t) => client.from('account_deletion_jobs').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.accountDeletionJobs.some((x) => x.id === id)) continue;
          persistentStore.accountDeletionJobs.push({
            id,
            ownerId: String(r.owner_id || ''),
            userEmail: String(r.user_email || ''),
            status:
              r.status === 'cancelled' || r.status === 'completed' ? r.status : 'scheduled',
            graceHours: Number(r.grace_hours || 48),
            scheduledForIso: String(r.scheduled_for || new Date().toISOString()),
            reason: typeof r.reason === 'string' ? r.reason : undefined,
            billingRecordsRetained: Boolean(r.billing_records_retained ?? true),
            cancelledAtIso: typeof r.cancelled_at === 'string' ? r.cancelled_at : undefined,
            completedAtIso: typeof r.completed_at === 'string' ? r.completed_at : undefined,
            summary: r.summary_json && typeof r.summary_json === 'object' ? (r.summary_json as Record<string, unknown>) : {},
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.account_deletion_jobs = rows.length;
      },
    ],
    [
      'mcp_audit_logs',
      () => fetchAll((f, t) => client.from('mcp_audit_logs').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.mcpAuditLogs.some((x) => x.id === id)) continue;
          persistentStore.mcpAuditLogs.push({
            id,
            ownerId: String(r.owner_id || ''),
            apiKeyPrefix: typeof r.api_key_prefix === 'string' ? r.api_key_prefix : undefined,
            toolName: String(r.tool_name || ''),
            scopeRequired: String(r.scope_required || 'read') as ServerMcpAuditLog['scopeRequired'],
            status: r.status === 'denied' || r.status === 'error' ? r.status : 'ok',
            durationMs: Number(r.duration_ms || 0),
            detail: typeof r.detail === 'string' ? r.detail : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.mcp_audit_logs = rows.length;
      },
    ],
    [
      'service_usage_records',
      () => fetchAll((f, t) => client.from('service_usage_records').select('*').order('created_at', { ascending: false }).range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.serviceUsageRecords.some((x) => x.id === id)) continue;
          persistentStore.serviceUsageRecords.push({
            id,
            ownerId: String(r.owner_id || ''),
            service: String(r.service || 'database_api') as ServerServiceUsageRecord['service'],
            quantity: Number(r.quantity || 1),
            unit:
              r.unit === 'bytes' || r.unit === 'ms' || r.unit === 'connections'
                ? r.unit
                : 'count',
            periodKey: String(r.period_key || new Date().toISOString().slice(0, 7)),
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.service_usage_records = rows.length;
      },
    ],
    [
      'mcp_oauth_clients',
      () => fetchAll((f, t) => client.from('mcp_oauth_clients').select('*').order('client_id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const cid = String(r.client_id || '');
          if (!cid || persistentStore.mcpOAuthClients.some((x) => x.clientId === cid)) continue;
          persistentStore.mcpOAuthClients.push({
            clientId: cid,
            clientName: String(r.client_name || cid),
            redirectUris: Array.isArray(r.redirect_uris_json) ? (r.redirect_uris_json as string[]) : [],
            grantTypes: Array.isArray(r.grant_types_json) ? (r.grant_types_json as string[]) : ['authorization_code', 'refresh_token'],
            tokenEndpointAuthMethod: String(r.token_endpoint_auth_method || 'none') as ServerMcpOAuthClient['tokenEndpointAuthMethod'],
            clientSecretHash: typeof r.client_secret_hash === 'string' ? r.client_secret_hash : undefined,
            isPublic: Boolean(r.is_public ?? true),
            createdByOwnerId: typeof r.created_by_owner_id === 'string' ? r.created_by_owner_id : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
            updatedAtIso: String(r.updated_at || new Date().toISOString()),
          });
        }
        loaded.mcp_oauth_clients = rows.length;
      },
    ],
    [
      'mcp_oauth_auth_codes',
      () => fetchAll((f, t) => client.from('mcp_oauth_auth_codes').select('*').is('consumed_at', null).order('code_hash').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const ch = String(r.code_hash || '');
          if (!ch || persistentStore.mcpOAuthCodes.some((x) => x.codeHash === ch)) continue;
          persistentStore.mcpOAuthCodes.push({
            codeHash: ch,
            clientId: String(r.client_id || ''),
            ownerId: String(r.owner_id || ''),
            redirectUri: String(r.redirect_uri || ''),
            scopes: Array.isArray(r.scopes_json) ? (r.scopes_json as string[]) : [],
            resource: typeof r.resource === 'string' ? r.resource : undefined,
            codeChallenge: String(r.code_challenge || ''),
            codeChallengeMethod: 'S256',
            expiresAtIso: String(r.expires_at || new Date().toISOString()),
            consumedAtIso: typeof r.consumed_at === 'string' ? r.consumed_at : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.mcp_oauth_auth_codes = rows.length;
      },
    ],
    [
      'mcp_oauth_tokens',
      () => fetchAll((f, t) => client.from('mcp_oauth_tokens').select('*').order('id').range(f, t)),
      (rows) => {
        for (const r of rows) {
          const id = String(r.id || '');
          if (!id || persistentStore.mcpOAuthTokens.some((x) => x.id === id)) continue;
          persistentStore.mcpOAuthTokens.push({
            id,
            clientId: String(r.client_id || ''),
            ownerId: String(r.owner_id || ''),
            accessTokenHash: String(r.access_token_hash || ''),
            refreshTokenHash: typeof r.refresh_token_hash === 'string' ? r.refresh_token_hash : undefined,
            tokenFamilyId: String(r.token_family_id || ''),
            scopes: Array.isArray(r.scopes_json) ? (r.scopes_json as string[]) : [],
            resource: typeof r.resource === 'string' ? r.resource : undefined,
            accessExpiresAtIso: String(r.access_expires_at || new Date().toISOString()),
            refreshExpiresAtIso: String(r.refresh_expires_at || new Date().toISOString()),
            revokedAtIso: typeof r.revoked_at === 'string' ? r.revoked_at : undefined,
            lastUsedAtIso: typeof r.last_used_at === 'string' ? r.last_used_at : undefined,
            createdAtIso: String(r.created_at || new Date().toISOString()),
          });
        }
        loaded.mcp_oauth_tokens = rows.length;
      },
    ],
  ];

  for (const [table, runner, apply] of tasks) {
    try {
      const { data, error } = await runner();
      if (error) {
        const msg = logPlatformDbError(`hydrate:${table}`, error);
        if (!msg.includes('does not exist') && !msg.includes('relation')) {
          errors.push(`${table}: ${msg}`);
        }
      } else if (Array.isArray(data)) {
        apply(data as Record<string, unknown>[]);
      }
    } catch (err) {
      errors.push(`${table}: ${logPlatformDbError(`hydrate:${table}`, err)}`);
    }
  }

  return { ok: errors.length === 0, loaded, errors };
}

// ---------------------------------------------------------------------------
// MCP OAuth 2.1 Durable Writers & Atomic RPCs (C-02 / H-04)
// ---------------------------------------------------------------------------

export async function syncMcpOAuthClientToSupabase(clientRec: ServerMcpOAuthClient): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('mcp_oauth_clients').upsert(
      {
        client_id: clientRec.clientId,
        client_name: clientRec.clientName,
        redirect_uris_json: clientRec.redirectUris,
        grant_types_json: clientRec.grantTypes,
        token_endpoint_auth_method: clientRec.tokenEndpointAuthMethod,
        client_secret_hash: clientRec.clientSecretHash ?? null,
        is_public: clientRec.isPublic,
        created_by_owner_id: clientRec.createdByOwnerId ?? null,
        created_at: clientRec.createdAtIso,
        updated_at: clientRec.updatedAtIso,
      },
      { onConflict: 'client_id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncMcpOAuthClient', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncMcpOAuthClient', err) };
  }
}

export async function syncMcpOAuthCodeToSupabase(code: ServerMcpOAuthCode): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('mcp_oauth_auth_codes').upsert(
      {
        code_hash: code.codeHash,
        client_id: code.clientId,
        owner_id: code.ownerId,
        redirect_uri: code.redirectUri,
        scopes_json: code.scopes,
        resource: code.resource ?? null,
        code_challenge: code.codeChallenge,
        code_challenge_method: code.codeChallengeMethod,
        expires_at: code.expiresAtIso,
        consumed_at: code.consumedAtIso ?? null,
        created_at: code.createdAtIso,
      },
      { onConflict: 'code_hash' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncMcpOAuthCode', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncMcpOAuthCode', err) };
  }
}

export async function consumeMcpOAuthCodeAtomicInSupabase(params: {
  codeHash: string;
  clientId: string;
  redirectUri: string;
}): Promise<{ checked: boolean; ok: boolean; record?: Record<string, unknown>; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { checked: false, ok: false };
  try {
    const { data, error } = await client.rpc('varkyro_consume_mcp_oauth_code', {
      p_code_hash: params.codeHash,
      p_client_id: params.clientId,
      p_redirect_uri: params.redirectUri,
    });
    if (error) {
      return { checked: true, ok: false, error: logPlatformDbError('consumeMcpOAuthCodeAtomic', error) };
    }
    const payload = (data || {}) as { ok?: boolean; error?: string } & Record<string, unknown>;
    return { checked: true, ok: Boolean(payload.ok), record: payload, error: payload.error };
  } catch (err) {
    return { checked: true, ok: false, error: logPlatformDbError('consumeMcpOAuthCodeAtomic', err) };
  }
}

export async function syncMcpOAuthTokenToSupabase(token: ServerMcpOAuthToken): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('mcp_oauth_tokens').upsert(
      {
        id: token.id,
        client_id: token.clientId,
        owner_id: token.ownerId,
        access_token_hash: token.accessTokenHash,
        refresh_token_hash: token.refreshTokenHash ?? null,
        token_family_id: token.tokenFamilyId,
        scopes_json: token.scopes,
        resource: token.resource ?? null,
        access_expires_at: token.accessExpiresAtIso,
        refresh_expires_at: token.refreshExpiresAtIso,
        revoked_at: token.revokedAtIso ?? null,
        last_used_at: token.lastUsedAtIso ?? null,
        created_at: token.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncMcpOAuthToken', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncMcpOAuthToken', err) };
  }
}

export async function rotateMcpOAuthTokenAtomicInSupabase(params: {
  refreshTokenHash: string;
  clientId: string;
  newId: string;
  newAccessHash: string;
  newRefreshHash: string;
  accessExpiresAtIso: string;
  refreshExpiresAtIso: string;
}): Promise<{ checked: boolean; ok: boolean; error?: string; record?: Record<string, unknown> }> {
  const client = getSupabaseClient();
  if (!client) return { checked: false, ok: false };
  try {
    const { data, error } = await client.rpc('varkyro_rotate_mcp_oauth_token', {
      p_refresh_token_hash: params.refreshTokenHash,
      p_client_id: params.clientId,
      p_new_id: params.newId,
      p_new_access_hash: params.newAccessHash,
      p_new_refresh_hash: params.newRefreshHash,
      p_access_expires: params.accessExpiresAtIso,
      p_refresh_expires: params.refreshExpiresAtIso,
    });
    if (error) {
      return { checked: true, ok: false, error: logPlatformDbError('rotateMcpOAuthTokenAtomic', error) };
    }
    const payload = (data || {}) as { ok?: boolean; error?: string } & Record<string, unknown>;
    return { checked: true, ok: Boolean(payload.ok), error: payload.error, record: payload };
  } catch (err) {
    return { checked: true, ok: false, error: logPlatformDbError('rotateMcpOAuthTokenAtomic', err) };
  }
}

export async function revokeMcpOAuthFamilyInSupabase(familyId: string, revokedAtIso: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('mcp_oauth_tokens')
      .update({ revoked_at: revokedAtIso })
      .eq('token_family_id', familyId)
      .is('revoked_at', null);
    if (error) return { ok: false, error: logPlatformDbError('revokeMcpOAuthFamily', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('revokeMcpOAuthFamily', err) };
  }
}

export async function recordMcpOAuthConsentToSupabase(params: {
  id: string;
  clientId: string;
  ownerId: string;
  scopes: string[];
}): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('mcp_oauth_consents').insert({
      id: params.id,
      client_id: params.clientId,
      owner_id: params.ownerId,
      scopes_json: params.scopes,
    });
    if (error) return { ok: false, error: logPlatformDbError('recordMcpOAuthConsent', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('recordMcpOAuthConsent', err) };
  }
}

// ---------------------------------------------------------------------------
// Database Cloud, Storage, Connectors, Backups & Usage Sync Helpers
// ---------------------------------------------------------------------------

export async function syncDatabaseProjectToSupabase(p: ServerDatabaseProject): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('database_projects').upsert(
      {
        id: p.id,
        owner_id: p.ownerId,
        name: p.name,
        slug: p.slug,
        engine: p.engine,
        engine_version: p.engineVersion,
        region: p.region,
        status: p.status,
        storage_used_bytes: p.storageUsedBytes,
        storage_limit_bytes: p.storageLimitBytes,
        compute_tier: p.computeTier,
        connection_host: p.connectionHost,
        connection_port: p.connectionPort,
        database_name: p.databaseName,
        encrypted_connection_uri: p.encryptedConnectionUri ?? null,
        read_only_users: p.readOnlyUsers,
        permissions_json: { readOnlyUsers: p.readOnlyUsers },
        created_at: p.createdAtIso,
        updated_at: p.updatedAtIso,
        deleted_at: p.deletedAtIso ?? null,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncDatabaseProject', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncDatabaseProject', err) };
  }
}

export async function syncDatabaseProvisioningEventToSupabase(ev: {
  id: string;
  projectId: string;
  ownerId: string;
  provider: 'neon' | 'supabase_management' | 'external_postgres' | 'unconfigured_sandbox';
  action: string;
  status: 'pending' | 'succeeded' | 'failed';
  detail?: string;
  externalRef?: string;
}): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('database_provisioning_events').insert({
      id: ev.id,
      project_id: ev.projectId,
      owner_id: ev.ownerId,
      provider: ev.provider,
      action: ev.action,
      status: ev.status,
      detail: ev.detail ?? null,
      external_ref: ev.externalRef ?? null,
    });
    if (error) return { ok: false, error: logPlatformDbError('syncProvisioningEvent', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncProvisioningEvent', err) };
  }
}

export async function syncDatabaseTableToSupabase(t: ServerDatabaseTable): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('database_tables').upsert(
      {
        id: t.id,
        project_id: t.projectId,
        owner_id: t.ownerId,
        table_name: t.tableName,
        columns_json: t.columns,
        row_count: t.rowCount,
        created_at: t.createdAtIso,
        updated_at: t.updatedAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncDatabaseTable', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncDatabaseTable', err) };
  }
}

export async function deleteDatabaseTableInSupabase(
  ownerId: string,
  projectId: string,
  tableName: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('database_tables')
      .delete()
      .eq('owner_id', ownerId)
      .eq('project_id', projectId)
      .eq('table_name', tableName.toLowerCase());
    if (error) return { ok: false, error: logPlatformDbError('deleteDatabaseTable', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('deleteDatabaseTable', err) };
  }
}

export async function deleteDatabaseTablesForProjectInSupabase(
  ownerId: string,
  projectId: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('database_tables')
      .delete()
      .eq('owner_id', ownerId)
      .eq('project_id', projectId);
    if (error) return { ok: false, error: logPlatformDbError('deleteDatabaseTablesForProject', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('deleteDatabaseTablesForProject', err) };
  }
}

export async function syncDatabaseApiKeyToSupabase(k: ServerDatabaseApiKeyEntry): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('database_api_keys').upsert(
      {
        id: k.id,
        owner_id: k.ownerId,
        name: k.name,
        prefix: k.prefix,
        environment: k.environment,
        hash_sha256: k.hashSha256,
        scopes_json: k.scopes,
        project_ids_json: k.projectIds,
        services_json: k.services,
        rate_limit_rpm: k.rateLimitRpm,
        status: k.status,
        last_used_at: k.lastUsedAtIso ?? null,
        revoked_at: k.revokedAtIso ?? null,
        created_at: k.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncDatabaseApiKey', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncDatabaseApiKey', err) };
  }
}

export async function deleteDatabaseApiKeyInSupabase(
  ownerId: string,
  keyId: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('database_api_keys')
      .delete()
      .eq('id', keyId)
      .eq('owner_id', ownerId);
    if (error) return { ok: false, error: logPlatformDbError('deleteDatabaseApiKey', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('deleteDatabaseApiKey', err) };
  }
}

export async function syncStorageBucketToSupabase(b: ServerStorageBucket): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('storage_buckets').upsert(
      {
        id: b.id,
        owner_id: b.ownerId,
        project_id: b.projectId ?? null,
        name: b.name,
        visibility: b.visibility,
        max_file_size_bytes: b.maxFileSizeBytes,
        allowed_mime_types_json: b.allowedMimeTypes,
        total_bytes: b.totalBytes,
        object_count: b.objectCount,
        created_at: b.createdAtIso,
        updated_at: b.updatedAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncStorageBucket', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncStorageBucket', err) };
  }
}

export async function syncStorageObjectToSupabase(o: ServerStorageObject): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('storage_objects').upsert(
      {
        id: o.id,
        bucket_id: o.bucketId,
        owner_id: o.ownerId,
        object_path: o.objectPath,
        file_name: o.fileName,
        mime_type: o.mimeType,
        size_bytes: o.sizeBytes,
        checksum_sha256: o.checksumSha256,
        storage_key: o.storageKey,
        metadata_json: o.metadata,
        created_at: o.createdAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncStorageObject', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncStorageObject', err) };
  }
}

export async function deleteStorageObjectInSupabase(ownerId: string, objectId: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('storage_objects')
      .delete()
      .eq('id', objectId)
      .eq('owner_id', ownerId);
    if (error) return { ok: false, error: logPlatformDbError('deleteStorageObject', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('deleteStorageObject', err) };
  }
}

export async function syncConnectorInstallationToSupabase(c: ServerConnectorInstallation): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('connector_installations').upsert(
      {
        id: c.id,
        owner_id: c.ownerId,
        provider: c.provider,
        category: c.category,
        status: c.status,
        encrypted_credentials: c.encryptedCredentials ?? null,
        credential_hint: c.credentialHint ?? null,
        config_json: c.config,
        last_tested_at: c.lastTestedAtIso ?? null,
        last_test_status: c.lastTestStatus ?? null,
        last_error: c.lastError ?? null,
        created_at: c.createdAtIso,
        updated_at: c.updatedAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncConnectorInstallation', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncConnectorInstallation', err) };
  }
}

export async function syncCustomConnectorToSupabase(c: ServerCustomConnector): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from('custom_connectors').upsert(
      {
        id: c.id,
        owner_id: c.ownerId,
        name: c.name,
        base_url: c.baseUrl,
        auth_type: c.authType,
        encrypted_secret: c.encryptedSecret ?? null,
        secret_hint: c.secretHint ?? null,
        headers_json: c.headers,
        endpoints_json: c.endpoints,
        scopes_json: c.scopes,
        enabled: c.enabled,
        last_tested_at: c.lastTestedAtIso ?? null,
        last_test_status: c.lastTestStatus ?? null,
        created_at: c.createdAtIso,
        updated_at: c.updatedAtIso,
      },
      { onConflict: 'id' }
    );
    if (error) return { ok: false, error: logPlatformDbError('syncCustomConnector', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('syncCustomConnector', err) };
  }
}

export async function deleteCustomConnectorInSupabase(
  ownerId: string,
  connectorId: string
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client
      .from('custom_connectors')
      .delete()
      .eq('id', connectorId)
      .eq('owner_id', ownerId);
    if (error) return { ok: false, error: logPlatformDbError('deleteCustomConnector', error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError('deleteCustomConnector', err) };
  }
}

export async function syncGenericRecord(
  table:
    | 'realtime_channels'
    | 'edge_functions'
    | 'edge_function_logs'
    | 'vector_collections'
    | 'vector_embeddings'
    | 'cloud_backups'
    | 'migration_jobs'
    | 'account_deletion_jobs'
    | 'mcp_audit_logs'
    | 'service_usage_records',
  payload: Record<string, unknown>
): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  try {
    const { error } = await client.from(table).upsert(payload, { onConflict: 'id' });
    if (error) return { ok: false, error: logPlatformDbError(`sync:${table}`, error) };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: logPlatformDbError(`sync:${table}`, err) };
  }
}

export async function syncRealtimeChannelToSupabase(c: ServerRealtimeChannel) {
  return syncGenericRecord('realtime_channels', {
    id: c.id,
    owner_id: c.ownerId,
    project_id: c.projectId ?? null,
    name: c.name,
    visibility: c.visibility,
    max_connections: c.maxConnections,
    events_published: c.eventsPublished,
    created_at: c.createdAtIso,
    updated_at: c.updatedAtIso,
  });
}

export async function syncEdgeFunctionToSupabase(f: ServerEdgeFunction) {
  return syncGenericRecord('edge_functions', {
    id: f.id,
    owner_id: f.ownerId,
    project_id: f.projectId ?? null,
    name: f.name,
    slug: f.slug,
    runtime: f.runtime,
    version: f.version,
    status: f.status,
    code_source: f.codeSource,
    encrypted_env_json: f.encryptedEnv,
    env_key_names: f.envKeyNames,
    timeout_ms: f.timeoutMs,
    invocations_count: f.invocationsCount,
    last_invoked_at: f.lastInvokedAtIso ?? null,
    created_at: f.createdAtIso,
    updated_at: f.updatedAtIso,
  });
}

export async function syncEdgeFunctionLogToSupabase(l: ServerEdgeFunctionLog) {
  return syncGenericRecord('edge_function_logs', {
    id: l.id,
    function_id: l.functionId,
    owner_id: l.ownerId,
    version: l.version,
    status: l.status,
    duration_ms: l.durationMs,
    output_summary: l.outputSummary ?? null,
    error_message: l.errorMessage ?? null,
    created_at: l.createdAtIso,
  });
}

export async function syncVectorCollectionToSupabase(v: ServerVectorCollection) {
  return syncGenericRecord('vector_collections', {
    id: v.id,
    owner_id: v.ownerId,
    project_id: v.projectId ?? null,
    name: v.name,
    dimensions: v.dimensions,
    metric: v.metric,
    index_type: v.indexType,
    embedding_count: v.embeddingCount,
    created_at: v.createdAtIso,
    updated_at: v.updatedAtIso,
  });
}

export async function syncVectorEmbeddingToSupabase(e: ServerVectorEmbedding) {
  return syncGenericRecord('vector_embeddings', {
    id: e.id,
    collection_id: e.collectionId,
    owner_id: e.ownerId,
    external_id: e.externalId ?? null,
    content_text: e.contentText ?? null,
    embedding_json: e.embedding,
    metadata_json: e.metadata,
    created_at: e.createdAtIso,
    updated_at: e.updatedAtIso,
  });
}

export async function syncCloudBackupToSupabase(b: ServerCloudBackup) {
  return syncGenericRecord('cloud_backups', {
    id: b.id,
    owner_id: b.ownerId,
    resource_type: b.resourceType,
    resource_id: b.resourceId,
    resource_name: b.resourceName,
    format: b.format,
    mode: b.mode,
    size_bytes: b.sizeBytes,
    checksum_sha256: b.checksumSha256,
    payload_text: b.payloadText,
    status: b.status,
    restore_tested_at: b.restoreTestedAtIso ?? null,
    restore_test_status: b.restoreTestStatus ?? null,
    created_at: b.createdAtIso,
  });
}

export async function syncMigrationJobToSupabase(m: ServerMigrationJob) {
  return syncGenericRecord('migration_jobs', {
    id: m.id,
    owner_id: m.ownerId,
    source_project_id: m.sourceProjectId,
    source_project_name: m.sourceProjectName,
    destination_provider: m.destinationProvider,
    destination_host: m.destinationHost,
    encrypted_destination_creds: m.encryptedDestinationCreds ?? null,
    status: m.status,
    progress_percent: m.progressPercent,
    checksum_sha256: m.checksumSha256 ?? null,
    report_json: m.report,
    error_message: m.errorMessage ?? null,
    created_at: m.createdAtIso,
    updated_at: m.updatedAtIso,
  });
}

export async function syncAccountDeletionJobToSupabase(j: ServerAccountDeletionJob) {
  return syncGenericRecord('account_deletion_jobs', {
    id: j.id,
    owner_id: j.ownerId,
    user_email: j.userEmail,
    status: j.status,
    grace_hours: j.graceHours,
    scheduled_for: j.scheduledForIso,
    reason: j.reason ?? null,
    billing_records_retained: j.billingRecordsRetained,
    cancelled_at: j.cancelledAtIso ?? null,
    completed_at: j.completedAtIso ?? null,
    summary_json: j.summary,
    created_at: j.createdAtIso,
    updated_at: j.updatedAtIso,
  });
}

export async function syncMcpAuditLogToSupabase(a: ServerMcpAuditLog) {
  return syncGenericRecord('mcp_audit_logs', {
    id: a.id,
    owner_id: a.ownerId,
    api_key_prefix: a.apiKeyPrefix ?? null,
    tool_name: a.toolName,
    scope_required: a.scopeRequired,
    status: a.status,
    duration_ms: a.durationMs,
    detail: a.detail ?? null,
    created_at: a.createdAtIso,
  });
}

export async function syncServiceUsageToSupabase(u: ServerServiceUsageRecord) {
  return syncGenericRecord('service_usage_records', {
    id: u.id,
    owner_id: u.ownerId,
    service: u.service,
    quantity: u.quantity,
    unit: u.unit,
    period_key: u.periodKey,
    created_at: u.createdAtIso,
  });
}

export async function purgeOwnerPlatformDataInSupabase(ownerId: string): Promise<DurableWriteResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: true, skipped: true };
  const ownerTables = [
    'database_tables',
    'database_projects',
    'database_api_keys',
    'storage_objects',
    'storage_buckets',
    'realtime_channels',
    'edge_function_logs',
    'edge_functions',
    'vector_embeddings',
    'vector_collections',
    'connector_installations',
    'custom_connectors',
    'cloud_backups',
    'migration_jobs',
    'mcp_audit_logs',
  ] as const;
  const errors: string[] = [];
  for (const tbl of ownerTables) {
    try {
      const { error } = await client.from(tbl).delete().eq('owner_id', ownerId);
      if (error) errors.push(`${tbl}: ${logPlatformDbError(`purge:${tbl}`, error)}`);
    } catch (err) {
      errors.push(`${tbl}: ${logPlatformDbError(`purge:${tbl}`, err)}`);
    }
  }
  return errors.length === 0 ? { ok: true } : { ok: false, error: errors.join('; ') };
}
