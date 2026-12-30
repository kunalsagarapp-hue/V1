import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import type { Response } from 'express';
import {
  persistentStore,
  persistStoreSoon,
  persistStoreNow,
  type DatabaseApiScope,
  type DatabaseCloudServiceName,
  type ServerAccountDeletionJob,
  type ServerCloudBackup,
  type ServerConnectorInstallation,
  type ServerCustomConnector,
  type ServerCustomConnectorEndpoint,
  type ServerDatabaseApiKeyEntry,
  type ServerDatabaseProject,
  type ServerDatabaseTable,
  type ServerDatabaseTableColumn,
  type ServerEdgeFunction,
  type ServerEdgeFunctionLog,
  type ServerMcpAuditLog,
  type ServerMigrationJob,
  type ServerRealtimeChannel,
  type ServerRealtimeEvent,
  type ServerStorageBucket,
  type ServerStorageObject,
  type ServerVectorCollection,
  type ServerVectorEmbedding,
  type UsageServiceKey,
} from '../store.ts';
import {
  deleteAndAnonymizeUserAccount,
  encryptTotpSecret,
  decryptTotpSecret,
  revokeAllUserSessions,
} from './authService.ts';
import {
  resolveSafeWebhookTarget,
  validateWebhookTargetUrl,
  type WebhookDnsLookupFn,
} from './safeWebhookHttp.ts';
import {
  assertDurableWriteOk,
  deleteCustomConnectorInSupabase,
  deleteDatabaseApiKeyInSupabase,
  deleteDatabaseTableInSupabase,
  deleteDatabaseTablesForProjectInSupabase,
  deleteStorageObjectInSupabase,
  isSupabaseRequired,
  purgeOwnerPlatformDataInSupabase,
  syncAccountDeletionJobToSupabase,
  syncCloudBackupToSupabase,
  syncConnectorInstallationToSupabase,
  syncCustomConnectorToSupabase,
  syncDatabaseApiKeyToSupabase,
  syncDatabaseProjectToSupabase,
  syncDatabaseProvisioningEventToSupabase,
  syncDatabaseTableToSupabase,
  syncEdgeFunctionLogToSupabase,
  syncEdgeFunctionToSupabase,
  syncMcpAuditLogToSupabase,
  syncMigrationJobToSupabase,
  syncRealtimeChannelToSupabase,
  syncServiceUsageToSupabase,
  syncStorageBucketToSupabase,
  syncStorageObjectToSupabase,
  syncVectorCollectionToSupabase,
  syncVectorEmbeddingToSupabase,
} from '../db/platformDurableRepository.ts';
import {
  getActiveProvisioningProvider,
  provisionRealPostgresProject,
  type ProvisionedPgResult,
} from './databaseProvisioningAdapter.ts';
import {
  PostgresConfigurationError,
  closeProjectPgPool,
  createPostgresTableOnServer,
  executePostgresSqlOnServer,
  exportPostgresProjectTables,
  hasTestPgPoolFactory,
  importPostgresProjectTables,
  introspectPostgresTables,
  queryPostgresProjectSizeBytes,
  verifyPostgresConnectionWithQuery,
} from './postgresProjectExecutor.ts';
import {
  redactConnectorSecret,
  verifyConnectorCredentials,
  type ConnectorVerificationResult,
} from './connectorAuthVerifier.ts';
import {
  deleteObjectFromCompatibleStorage,
  getObjectFromCompatibleStorage,
  getObjectStorageConfig,
  putObjectToCompatibleStorage,
} from '../inbound/objectStorage.ts';
import { detectHeuristicThreat } from '../inbound/attachmentScanner.ts';

export class CloudConfigurationError extends Error {
  statusCode = 503;
  code = 'configuration_required';
  constructor(message: string) {
    super(message);
    this.name = 'CloudConfigurationError';
  }
}

export class ConnectorAuthError extends Error {
  statusCode = 422;
  code = 'connector_authentication_failed';
  installation?: ReturnType<typeof sanitizeConnectorInstallation>;
  verification?: ConnectorVerificationResult;
  constructor(
    message: string,
    installation?: ReturnType<typeof sanitizeConnectorInstallation>,
    verification?: ConnectorVerificationResult
  ) {
    super(message);
    this.name = 'ConnectorAuthError';
    this.installation = installation;
    this.verification = verification;
  }
}

// ---------------------------------------------------------------------------
// Constants & Helpers
// ---------------------------------------------------------------------------

const IDENTIFIER_RE = /^[a-z_][a-z0-9_]{0,62}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}$/i;
const VALID_COLUMN_TYPES = new Set<ServerDatabaseTableColumn['type']>([
  'text',
  'integer',
  'numeric',
  'boolean',
  'jsonb',
  'timestamptz',
]);
const VALID_SERVICES: DatabaseCloudServiceName[] = [
  'database',
  'storage',
  'realtime',
  'edge_functions',
  'vector_db',
  'mcp',
];

const MAX_OBJECT_BYTES = 10 * 1024 * 1024; // 10 MB per API upload
const DEFAULT_STORAGE_DIR = path.resolve(
  process.cwd(),
  process.env.VARKYRO_CLOUD_STORAGE_DIR || 'data/cloud-storage'
);

export function getCloudStorageDir(): string {
  return path.resolve(
    process.cwd(),
    process.env.VARKYRO_CLOUD_STORAGE_DIR || DEFAULT_STORAGE_DIR
  );
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function encryptSecret(plaintext: string): string {
  return `enc:${encryptTotpSecret(plaintext)}`;
}

export function decryptSecret(payload: string): string | null {
  if (!payload || !payload.startsWith('enc:')) return null;
  return decryptTotpSecret(payload.slice(4));
}

export function maskSecretHint(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `item-${crypto.randomBytes(3).toString('hex')}`;
}

export function assertValidIdentifier(name: string, label = 'identifier'): string {
  const trimmed = String(name || '').trim();
  if (!IDENTIFIER_RE.test(trimmed)) {
    throw new Error(
      `Invalid ${label} "${trimmed}". Only letters, numbers, and underscores are allowed (must start with a letter or underscore, max 63 chars).`
    );
  }
  return trimmed;
}

export function getSignedUrlSecret(): string {
  const envSecret =
    process.env.API_SIGNING_SECRET ||
    process.env.STORAGE_SIGNING_SECRET ||
    process.env.AUTH_ENCRYPTION_KEY;
  if (envSecret && envSecret.trim().length >= 16) return envSecret.trim();
  // Stable per-process dev fallback so tests work without external secrets.
  if (!fallbackSigningSecret) {
    fallbackSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return fallbackSigningSecret;
}
let fallbackSigningSecret: string | null = null;

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function recordServiceUsage(
  ownerId: string,
  service: UsageServiceKey,
  quantity = 1,
  unit: 'count' | 'bytes' | 'ms' | 'connections' = 'count'
): void {
  const qty = Number.isFinite(quantity) ? Math.max(0, Math.floor(quantity)) : 0;
  if (qty <= 0) return;
  const rec = {
    id: newId('usg'),
    ownerId,
    service,
    quantity: qty,
    unit,
    periodKey: currentPeriodKey(),
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.serviceUsageRecords.push(rec);
  if (persistentStore.serviceUsageRecords.length > 10000) {
    persistentStore.serviceUsageRecords.splice(0, persistentStore.serviceUsageRecords.length - 10000);
  }
  void syncServiceUsageToSupabase(rec);
  persistStoreSoon();
}

export function getServiceUsageSummary(ownerId: string, periodKey?: string) {
  const targetPeriod = periodKey || currentPeriodKey();
  const services: Record<UsageServiceKey, { total: number; unit: string; events: number }> = {
    email_api: { total: 0, unit: 'count', events: 0 },
    database_api: { total: 0, unit: 'count', events: 0 },
    database_storage: { total: 0, unit: 'bytes', events: 0 },
    database_compute: { total: 0, unit: 'ms', events: 0 },
    realtime_connections: { total: 0, unit: 'connections', events: 0 },
    edge_executions: { total: 0, unit: 'count', events: 0 },
    vector_storage: { total: 0, unit: 'bytes', events: 0 },
    backup_storage: { total: 0, unit: 'bytes', events: 0 },
    connector_calls: { total: 0, unit: 'count', events: 0 },
  };
  for (const rec of persistentStore.serviceUsageRecords) {
    if (rec.ownerId !== ownerId || rec.periodKey !== targetPeriod) continue;
    const bucket = services[rec.service];
    if (bucket) {
      bucket.total += rec.quantity;
      bucket.unit = rec.unit;
      bucket.events += 1;
    }
  }
  // Compute current live storage gauges
  const dbStorageBytes = persistentStore.dbProjects
    .filter((p) => p.ownerId === ownerId && p.status !== 'deleted')
    .reduce((acc, p) => acc + p.storageUsedBytes, 0);
  const bucketStorageBytes = persistentStore.storageBuckets
    .filter((b) => b.ownerId === ownerId)
    .reduce((acc, b) => acc + b.totalBytes, 0);
  const vectorCount = persistentStore.vectorEmbeddings.filter((e) => e.ownerId === ownerId).length;
  const backupBytes = persistentStore.cloudBackups
    .filter((b) => b.ownerId === ownerId)
    .reduce((acc, b) => acc + b.sizeBytes, 0);
  const emailRequestsCount = persistentStore.emailRecords.filter((e) => e.ownerId === ownerId).length;

  return {
    periodKey: targetPeriod,
    services,
    liveGauges: {
      emailRecordsTotal: emailRequestsCount,
      databaseProjectsActive: persistentStore.dbProjects.filter(
        (p) => p.ownerId === ownerId && p.status !== 'deleted'
      ).length,
      databaseStorageBytes: dbStorageBytes,
      storageBucketsCount: persistentStore.storageBuckets.filter((b) => b.ownerId === ownerId).length,
      storageBytesUsed: bucketStorageBytes,
      realtimeChannelsCount: persistentStore.realtimeChannels.filter((c) => c.ownerId === ownerId).length,
      realtimeActiveConnections: countRealtimeConnectionsForOwner(ownerId),
      edgeFunctionsCount: persistentStore.edgeFunctions.filter((f) => f.ownerId === ownerId).length,
      vectorCollectionsCount: persistentStore.vectorCollections.filter((c) => c.ownerId === ownerId).length,
      vectorEmbeddingsCount: vectorCount,
      backupsCount: persistentStore.cloudBackups.filter((b) => b.ownerId === ownerId).length,
      backupStorageBytes: backupBytes,
      connectorsConnected: persistentStore.connectorInstallations.filter(
        (c) => c.ownerId === ownerId && c.status === 'connected'
      ).length,
      customConnectorsCount: persistentStore.customConnectors.filter((c) => c.ownerId === ownerId).length,
    },
    separationNote:
      'Email API usage and Database Cloud usage are metered and billed independently. No single failure or quota exhaustion in one system blocks authentication in the other.',
  };
}

// ---------------------------------------------------------------------------
// Separate Database API Keys (vk_db_live_ / vk_db_test_)
// ---------------------------------------------------------------------------

export function sanitizeDatabaseApiKey(entry: ServerDatabaseApiKeyEntry) {
  return {
    id: entry.id,
    ownerId: entry.ownerId,
    name: entry.name,
    prefix: entry.prefix,
    environment: entry.environment,
    scopes: entry.scopes,
    projectIds: entry.projectIds,
    services: entry.services,
    rateLimitRpm: entry.rateLimitRpm,
    status: entry.status,
    lastUsedAtIso: entry.lastUsedAtIso,
    revokedAtIso: entry.revokedAtIso,
    createdAtIso: entry.createdAtIso,
  };
}

export function createDatabaseApiKey(params: {
  ownerId: string;
  name: string;
  environment?: 'live' | 'test';
  scopes?: DatabaseApiScope[];
  projectIds?: string[];
  services?: DatabaseCloudServiceName[];
  rateLimitRpm?: number;
}) {
  const env = params.environment === 'test' ? 'test' : 'live';
  const rawSecret = `vk_db_${env}_${crypto.randomBytes(20).toString('hex')}`;
  const prefix = rawSecret.slice(0, 18);
  const allowedScopes = new Set<DatabaseApiScope>(['read', 'write', 'admin']);
  const defaultScopes: DatabaseApiScope[] = ['read', 'write'];
  const scopes = (params.scopes && params.scopes.length > 0 ? params.scopes : defaultScopes).filter(
    (s): s is DatabaseApiScope => allowedScopes.has(s)
  );
  const services = (
    params.services && params.services.length > 0 ? params.services : VALID_SERVICES
  ).filter((s): s is DatabaseCloudServiceName => VALID_SERVICES.includes(s));

  const entry: ServerDatabaseApiKeyEntry = {
    id: newId('dbk'),
    ownerId: params.ownerId,
    name: String(params.name || 'Database API Key').trim().slice(0, 80),
    prefix,
    environment: env,
    hashSha256: sha256Hex(rawSecret),
    scopes: scopes.length > 0 ? scopes : ['read'],
    projectIds: Array.isArray(params.projectIds)
      ? params.projectIds.filter((id) => typeof id === 'string' && id.trim().length > 0).slice(0, 50)
      : [],
    services: services.length > 0 ? services : VALID_SERVICES,
    rateLimitRpm: Math.min(Math.max(Number(params.rateLimitRpm) || 120, 10), 2000),
    status: 'active',
    createdAtIso: new Date().toISOString(),
  };

  persistentStore.dbApiKeys.push(entry);
  void syncDatabaseApiKeyToSupabase(entry);
  persistStoreSoon();
  return { key: sanitizeDatabaseApiKey(entry), rawKey: rawSecret };
}

export function findActiveDatabaseApiKey(rawToken: string): ServerDatabaseApiKeyEntry | null {
  if (!rawToken.startsWith('vk_db_')) return null;
  const hash = sha256Hex(rawToken);
  const found = persistentStore.dbApiKeys.find((k) => k.hashSha256 === hash);
  if (!found || found.status !== 'active') return null;
  return found;
}

export function logDatabaseApiRequest(params: {
  ownerId: string;
  apiKeyPrefix: string;
  service: DatabaseCloudServiceName | 'api_keys' | 'backups' | 'connectors';
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
}) {
  persistentStore.dbApiLogs.unshift({
    id: newId('dblog'),
    ownerId: params.ownerId,
    apiKeyPrefix: params.apiKeyPrefix,
    service: params.service,
    method: params.method,
    path: params.path,
    statusCode: params.statusCode,
    durationMs: Math.max(0, Math.round(params.durationMs)),
    createdAtIso: new Date().toISOString(),
  });
  if (persistentStore.dbApiLogs.length > 500) {
    persistentStore.dbApiLogs.length = 500;
  }
  recordServiceUsage(params.ownerId, 'database_api', 1, 'count');
  persistStoreSoon();
}

export function hasDatabaseScope(
  apiKey: ServerDatabaseApiKeyEntry | undefined,
  required: DatabaseApiScope
): boolean {
  // Cookie/session owners have full workspace access.
  if (!apiKey) return true;
  if (apiKey.scopes.includes('admin')) return true;
  if (required === 'read') return apiKey.scopes.includes('read') || apiKey.scopes.includes('write');
  if (required === 'write') return apiKey.scopes.includes('write');
  return false;
}

// ---------------------------------------------------------------------------
// Database Projects, Tables & Real PostgreSQL SQL Runner (pg)
// ---------------------------------------------------------------------------

export function sanitizeDatabaseProject(project: ServerDatabaseProject) {
  const {
    encryptedConnectionUri: _omittedUri,
    readOnlyUsers: _omittedUsers,
    ...safe
  } = project;
  void _omittedUri;
  void _omittedUsers;
  return safe;
}

function rethrowMappedPgError(err: unknown): never {
  if (err instanceof PostgresConfigurationError) {
    throw new CloudConfigurationError(err.message);
  }
  throw err;
}

export function createDatabaseProject(params: {
  ownerId: string;
  name: string;
  region?: string;
  computeTier?: string;
}): ServerDatabaseProject {
  const name = String(params.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Project name is required.');
  const baseSlug = slugify(name);
  let slug = baseSlug;
  let counter = 1;
  while (
    persistentStore.dbProjects.some(
      (p) => p.ownerId === params.ownerId && p.slug === slug && p.status !== 'deleted'
    )
  ) {
    counter += 1;
    slug = `${baseSlug}-${counter}`.slice(0, 56);
  }
  const id = newId('dbp');
  const now = new Date().toISOString();
  const project: ServerDatabaseProject = {
    id,
    ownerId: params.ownerId,
    name,
    slug,
    engine: 'postgresql',
    engineVersion: '16',
    region: String(params.region || 'ap-south-1').trim().slice(0, 32),
    status: 'active',
    storageUsedBytes: 0,
    storageLimitBytes: 512 * 1024 * 1024,
    computeTier: String(params.computeTier || 'starter').trim().slice(0, 32),
    connectionHost: process.env.VARKYRO_MANAGED_PG_HOST || 'localhost',
    connectionPort: Number(process.env.VARKYRO_MANAGED_PG_PORT || 5432),
    databaseName: `vk_${slug.replace(/-/g, '_').slice(0, 40)}`,
    readOnlyUsers: [],
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.dbProjects.push(project);
  void syncDatabaseProjectToSupabase(project);
  persistStoreSoon();
  return project;
}

/**
 * Production-authoritative Database Project creation (C-01 / H-01).
 * Invokes a real pluggable PostgreSQL provisioning adapter (Neon, Supabase Management API,
 * or verified external PG endpoint) and fails closed in production when unconfigured.
 */
export async function createDatabaseProjectDurable(params: {
  ownerId: string;
  name: string;
  region?: string;
  computeTier?: string;
}): Promise<{
  project: ReturnType<typeof sanitizeDatabaseProject>;
  provisioning: ProvisionedPgResult | { provider: 'local_sandbox'; verified: false; detail: string };
}> {
  const name = String(params.name || '').trim().slice(0, 80);
  if (!name) throw new Error('Project name is required.');
  const baseSlug = slugify(name);
  let slug = baseSlug;
  let counter = 1;
  while (
    persistentStore.dbProjects.some(
      (p) => p.ownerId === params.ownerId && p.slug === slug && p.status !== 'deleted'
    )
  ) {
    counter += 1;
    slug = `${baseSlug}-${counter}`.slice(0, 56);
  }

  const id = newId('dbp');
  const now = new Date().toISOString();
  const region = String(params.region || 'ap-south-1').trim().slice(0, 32);
  const databaseName = `vk_${slug.replace(/-/g, '_').slice(0, 40)}`;
  const providerCheck = getActiveProvisioningProvider();

  if (providerCheck.configured) {
    const prov = await provisionRealPostgresProject({
      name,
      slug,
      region,
      databaseName,
      encryptSecret,
    });
    await syncDatabaseProvisioningEventToSupabase({
      id: newId('pev'),
      projectId: id,
      ownerId: params.ownerId,
      provider: prov.provider,
      action: 'provision_project',
      status: prov.ok ? 'succeeded' : 'failed',
      detail: prov.ok ? prov.detail : prov.error,
      externalRef: prov.externalProjectRef,
    });
    if (!prov.ok) {
      throw new Error(prov.error || 'PostgreSQL provisioning failed.');
    }
    const project: ServerDatabaseProject = {
      id,
      ownerId: params.ownerId,
      name,
      slug,
      engine: 'postgresql',
      engineVersion: '16',
      region,
      status: prov.status === 'active' ? 'active' : 'provisioning',
      storageUsedBytes: 0,
      storageLimitBytes: 512 * 1024 * 1024,
      computeTier: String(params.computeTier || 'starter').trim().slice(0, 32),
      connectionHost: prov.connectionHost,
      connectionPort: prov.connectionPort,
      databaseName: prov.databaseName,
      encryptedConnectionUri: prov.encryptedConnectionUri,
      readOnlyUsers: [],
      createdAtIso: now,
      updatedAtIso: now,
    };
    assertDurableWriteOk('database_projects.insert', await syncDatabaseProjectToSupabase(project));
    persistentStore.dbProjects.push(project);
    persistStoreSoon();
    const { encryptedConnectionUri: _omitted, ...safeProvisioning } = prov;
    void _omitted;
    return { project: sanitizeDatabaseProject(project), provisioning: safeProvisioning };
  }

  const isProdStrict =
    (process.env.NODE_ENV === 'production' || isSupabaseRequired()) &&
    process.env.ALLOW_SANDBOX_PG_PROVISIONING !== 'true';
  if (isProdStrict) {
    await syncDatabaseProvisioningEventToSupabase({
      id: newId('pev'),
      projectId: id,
      ownerId: params.ownerId,
      provider: 'unconfigured_sandbox',
      action: 'provision_project',
      status: 'failed',
      detail: 'Blocked in production: no external PostgreSQL provisioning provider configured.',
    });
    throw new CloudConfigurationError(
      'Database provisioning provider is not configured for production. Set NEON_API_KEY, SUPABASE_MANAGEMENT_TOKEN + SUPABASE_ORG_ID, or VARKYRO_MANAGED_PG_PROVISION_URL.'
    );
  }

  // Non-production local development metadata entry (no fake active PG URI)
  const project: ServerDatabaseProject = {
    id,
    ownerId: params.ownerId,
    name,
    slug,
    engine: 'postgresql',
    engineVersion: '16',
    region,
    status: 'active',
    storageUsedBytes: 0,
    storageLimitBytes: 512 * 1024 * 1024,
    computeTier: String(params.computeTier || 'starter').trim().slice(0, 32),
    connectionHost: process.env.VARKYRO_MANAGED_PG_HOST || 'localhost',
    connectionPort: Number(process.env.VARKYRO_MANAGED_PG_PORT || 5432),
    databaseName,
    readOnlyUsers: [],
    createdAtIso: now,
    updatedAtIso: now,
  };
  assertDurableWriteOk('database_projects.insert', await syncDatabaseProjectToSupabase(project));
  persistentStore.dbProjects.push(project);
  persistStoreSoon();
  return {
    project: sanitizeDatabaseProject(project),
    provisioning: {
      provider: 'local_sandbox',
      verified: false,
      detail: 'Local non-production project record (SQL execution requires a real encrypted PostgreSQL URI or test pool).',
    },
  };
}

export async function verifyDatabaseProjectConnectivity(ownerId: string, projectId: string) {
  const project = getProjectForOwner(ownerId, projectId);
  if (!project) throw new Error('Database project not found.');

  const decryptedUri = project.encryptedConnectionUri
    ? decryptSecret(project.encryptedConnectionUri)
    : hasTestPgPoolFactory()
    ? `postgresql://test_user:test_pass@${project.connectionHost || '127.0.0.1'}:${project.connectionPort || 5432}/${project.databaseName}?sslmode=disable`
    : null;

  if (!decryptedUri) {
    return {
      ok: false,
      verified: false,
      status: project.status,
      message:
        'Project has no encrypted PostgreSQL connection URI. Configure NEON_API_KEY, SUPABASE_MANAGEMENT_TOKEN + SUPABASE_ORG_ID, or VARKYRO_MANAGED_PG_PROVISION_URL.',
    };
  }

  const pgCheck = await verifyPostgresConnectionWithQuery(decryptedUri, { timeoutMs: 5000 });
  const reachable = pgCheck.ok;
  if (reachable && project.status === 'provisioning') {
    project.status = 'active';
    project.updatedAtIso = new Date().toISOString();
    assertDurableWriteOk('database_projects.verify', await syncDatabaseProjectToSupabase(project));
    persistStoreSoon();
  }

  await syncDatabaseProvisioningEventToSupabase({
    id: newId('pev'),
    projectId: project.id,
    ownerId,
    provider: getActiveProvisioningProvider().provider || 'external_postgres',
    action: 'verify_connectivity',
    status: reachable ? 'succeeded' : 'failed',
    detail: reachable
      ? `Authenticated PostgreSQL SELECT query succeeded on ${project.connectionHost}:${project.connectionPort} (${pgCheck.latencyMs}ms)`
      : `PostgreSQL query verification failed for ${project.connectionHost}:${project.connectionPort}: ${pgCheck.error || 'unknown error'}`,
  });

  return {
    ok: reachable,
    verified: reachable,
    status: project.status,
    host: project.connectionHost,
    port: project.connectionPort,
    database: pgCheck.databaseName || project.databaseName,
    serverVersion: pgCheck.serverVersion,
    latencyMs: pgCheck.latencyMs,
    message: reachable
      ? 'PostgreSQL authentication and SELECT connectivity verified.'
      : pgCheck.error || 'Could not authenticate or query remote PostgreSQL instance.',
  };
}

export function getProjectForOwner(ownerId: string, projectId: string): ServerDatabaseProject | undefined {
  return persistentStore.dbProjects.find(
    (p) => p.ownerId === ownerId && p.id === projectId && p.status !== 'deleted'
  );
}

async function syncProjectTablesMetadataFromServer(project: ServerDatabaseProject): Promise<void> {
  const liveTables = await introspectPostgresTables(project, decryptSecret);
  const now = new Date().toISOString();
  const existingForProject = persistentStore.dbTables.filter((t) => t.projectId === project.id);
  const liveNames = new Set(liveTables.map((t) => t.tableName.toLowerCase()));

  // Remove dropped tables locally and in Supabase
  for (const oldTbl of existingForProject) {
    if (!liveNames.has(oldTbl.tableName.toLowerCase())) {
      persistentStore.dbTables = persistentStore.dbTables.filter((t) => t.id !== oldTbl.id);
      void deleteDatabaseTableInSupabase(project.ownerId, project.id, oldTbl.tableName);
    }
  }

  for (const live of liveTables) {
    const existing = persistentStore.dbTables.find(
      (t) => t.projectId === project.id && t.tableName.toLowerCase() === live.tableName.toLowerCase()
    );
    if (existing) {
      existing.columns = live.columns;
      existing.rowCount = live.rowCount;
      existing.updatedAtIso = now;
      void syncDatabaseTableToSupabase(existing);
    } else {
      const created: ServerDatabaseTable = {
        id: newId('dbt'),
        projectId: project.id,
        ownerId: project.ownerId,
        tableName: live.tableName,
        columns: live.columns,
        rowCount: live.rowCount,
        createdAtIso: now,
        updatedAtIso: now,
      };
      persistentStore.dbTables.push(created);
      void syncDatabaseTableToSupabase(created);
    }
  }

  const pgBytes = await queryPostgresProjectSizeBytes(project, decryptSecret);
  if (pgBytes !== null) {
    project.storageUsedBytes = pgBytes;
  } else {
    project.storageUsedBytes = liveTables.reduce(
      (acc, t) => acc + Buffer.byteLength(JSON.stringify(t.columns), 'utf8') + t.rowCount * 128,
      0
    );
  }
  project.updatedAtIso = now;
  void syncDatabaseProjectToSupabase(project);
}

export async function recalcProjectStorage(project: ServerDatabaseProject): Promise<void> {
  try {
    await syncProjectTablesMetadataFromServer(project);
  } catch {
    const tables = persistentStore.dbTables.filter(
      (t) => t.ownerId === project.ownerId && t.projectId === project.id
    );
    project.storageUsedBytes = tables.reduce(
      (acc, t) => acc + Buffer.byteLength(JSON.stringify(t.columns), 'utf8') + t.rowCount * 128,
      0
    );
    project.updatedAtIso = new Date().toISOString();
  }
}

export async function createDatabaseTable(params: {
  ownerId: string;
  projectId: string;
  tableName: string;
  columns: ServerDatabaseTableColumn[];
}): Promise<ServerDatabaseTable> {
  const project = getProjectForOwner(params.ownerId, params.projectId);
  if (!project) throw new Error('Database project not found.');
  const tableName = assertValidIdentifier(params.tableName, 'table name').toLowerCase();
  if (
    persistentStore.dbTables.some(
      (t) => t.projectId === project.id && t.tableName.toLowerCase() === tableName
    )
  ) {
    throw new Error(`Table "${tableName}" already exists in this project.`);
  }

  let normalizedCols: ServerDatabaseTableColumn[];
  try {
    normalizedCols = await createPostgresTableOnServer({
      project,
      tableName,
      columns: params.columns || [],
      decryptSecret,
    });
  } catch (err) {
    rethrowMappedPgError(err);
  }

  const now = new Date().toISOString();
  const table: ServerDatabaseTable = {
    id: newId('dbt'),
    projectId: project.id,
    ownerId: params.ownerId,
    tableName,
    columns: normalizedCols,
    rowCount: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.dbTables.push(table);
  await recalcProjectStorage(project);
  assertDurableWriteOk('database_tables.insert', await syncDatabaseTableToSupabase(table));
  void syncDatabaseProjectToSupabase(project);
  persistStoreSoon();
  return table;
}

export async function executeSafeSql(params: {
  ownerId: string;
  projectId: string;
  sql: string;
  allowWrite: boolean;
}) {
  const project = getProjectForOwner(params.ownerId, params.projectId);
  if (!project) throw new Error('Database project not found.');

  let result;
  try {
    result = await executePostgresSqlOnServer({
      project,
      sql: params.sql,
      allowWrite: params.allowWrite,
      decryptSecret,
    });
  } catch (err) {
    rethrowMappedPgError(err);
  }

  if (/^\s*(CREATE|DROP|ALTER)\s+TABLE\b/i.test(params.sql)) {
    await syncProjectTablesMetadataFromServer(project).catch(() => undefined);
  } else if (/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/i.test(params.sql)) {
    await recalcProjectStorage(project);
  }

  recordServiceUsage(params.ownerId, 'database_compute', result.durationMs, 'ms');
  persistStoreSoon();
  return result;
}

export async function exportProjectData(
  ownerId: string,
  projectId: string,
  format: 'json' | 'sql' | 'csv' = 'json'
): Promise<{ content: string; mimeType: string; fileName: string; checksumSha256: string }> {
  const project = getProjectForOwner(ownerId, projectId);
  if (!project) throw new Error('Database project not found.');

  let tableData;
  try {
    tableData = await exportPostgresProjectTables(project, decryptSecret);
  } catch (err) {
    rethrowMappedPgError(err);
  }

  if (format === 'sql') {
    const lines: string[] = [
      `-- VARKYRO EMAIL Database Cloud Export`,
      `-- Project: ${project.name} (${project.slug})`,
      `-- Exported: ${new Date().toISOString()}`,
      '',
    ];
    for (const t of tableData) {
      const colDefs = t.columns
        .map((c) => `  "${c.name}" ${c.type.toUpperCase()}${c.primaryKey ? ' PRIMARY KEY' : ''}${c.nullable ? '' : ' NOT NULL'}`)
        .join(',\n');
      lines.push(`CREATE TABLE IF NOT EXISTS "${t.tableName}" (\n${colDefs}\n);`);
      for (const r of t.rows) {
        const cols = Object.keys(r);
        const vals = cols.map((k) => {
          const v = r[k];
          if (v === null || v === undefined) return 'NULL';
          if (typeof v === 'number' || typeof v === 'boolean') return String(v);
          const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
          return `'${s.replace(/'/g, "''")}'`;
        });
        lines.push(`INSERT INTO "${t.tableName}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${vals.join(', ')});`);
      }
      lines.push('');
    }
    const content = lines.join('\n');
    return {
      content,
      mimeType: 'application/sql',
      fileName: `${project.slug}-export.sql`,
      checksumSha256: sha256Hex(content),
    };
  }

  if (format === 'csv') {
    const sections: string[] = [];
    for (const t of tableData) {
      const headers = t.columns.map((c) => c.name);
      sections.push(`# TABLE: ${t.tableName}`);
      sections.push(headers.join(','));
      for (const r of t.rows) {
        sections.push(
          headers
            .map((h) => {
              const v = r[h];
              const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
              return `"${s.replace(/"/g, '""')}"`;
            })
            .join(',')
        );
      }
      sections.push('');
    }
    const content = sections.join('\n');
    return {
      content,
      mimeType: 'text/csv',
      fileName: `${project.slug}-export.csv`,
      checksumSha256: sha256Hex(content),
    };
  }

  const content = JSON.stringify(
    {
      varkyroExportVersion: 1,
      resourceType: 'database_project',
      exportedAtIso: new Date().toISOString(),
      project: { name: project.name, slug: project.slug, region: project.region, engine: project.engine },
      tables: tableData,
    },
    null,
    2
  );
  return {
    content,
    mimeType: 'application/json',
    fileName: `${project.slug}-export.json`,
    checksumSha256: sha256Hex(content),
  };
}

export async function importProjectData(params: {
  ownerId: string;
  projectId: string;
  payload: {
    tables?: Array<{
      tableName: string;
      columns?: ServerDatabaseTableColumn[];
      rows?: Array<Record<string, unknown>>;
    }>;
  };
  confirmOverwrite: boolean;
}) {
  if (!params.confirmOverwrite) {
    throw new Error('Explicit confirmOverwrite=true is required to import data into an existing database project.');
  }
  const project = getProjectForOwner(params.ownerId, params.projectId);
  if (!project) throw new Error('Database project not found.');
  const incomingTables = Array.isArray(params.payload?.tables) ? params.payload.tables : [];
  if (incomingTables.length === 0) {
    throw new Error('Import payload must include a non-empty "tables" array.');
  }

  let imported;
  try {
    imported = await importPostgresProjectTables({
      project,
      tables: incomingTables,
      decryptSecret,
    });
  } catch (err) {
    rethrowMappedPgError(err);
  }

  await syncProjectTablesMetadataFromServer(project).catch(() => undefined);
  persistStoreSoon();
  return { ...imported, projectId: project.id };
}

export async function cloneDatabaseProject(ownerId: string, sourceProjectId: string, newName?: string) {
  const source = getProjectForOwner(ownerId, sourceProjectId);
  if (!source) throw new Error('Source database project not found.');
  const exportedRaw = await exportProjectData(ownerId, source.id, 'json');
  const exported = JSON.parse(exportedRaw.content);
  const created = await createDatabaseProjectDurable({
    ownerId,
    name: newName?.trim() || `${source.name} Clone`,
    region: source.region,
    computeTier: source.computeTier,
  });
  const cloned = getProjectForOwner(ownerId, created.project.id)!;
  if (!cloned.encryptedConnectionUri && source.encryptedConnectionUri && !hasTestPgPoolFactory()) {
    throw new CloudConfigurationError(
      'Cloning requires a real provisioning provider (NEON_API_KEY, SUPABASE_MANAGEMENT_TOKEN + SUPABASE_ORG_ID, or VARKYRO_MANAGED_PG_PROVISION_URL) to isolate the cloned PostgreSQL database.'
    );
  }
  await importProjectData({
    ownerId,
    projectId: cloned.id,
    payload: exported,
    confirmOverwrite: true,
  });
  return sanitizeDatabaseProject(getProjectForOwner(ownerId, cloned.id)!);
}

export async function deleteDatabaseProject(ownerId: string, projectId: string, confirmName: string) {
  const project = getProjectForOwner(ownerId, projectId);
  if (!project) throw new Error('Database project not found.');
  if (confirmName.trim() !== project.name) {
    throw new Error(`Confirmation name mismatch. Type "${project.name}" exactly to permanently delete this database project.`);
  }
  await closeProjectPgPool(project.id);
  const tables = persistentStore.dbTables.filter((t) => t.projectId === project.id);
  persistentStore.dbTables = persistentStore.dbTables.filter((t) => t.projectId !== project.id);
  project.status = 'deleted';
  project.deletedAtIso = new Date().toISOString();
  project.storageUsedBytes = 0;
  await deleteDatabaseTablesForProjectInSupabase(ownerId, project.id);
  await syncDatabaseProjectToSupabase(project);
  persistStoreSoon();
  return { deleted: true, projectId: project.id, name: project.name, tablesRemoved: tables.length };
}

// ---------------------------------------------------------------------------
// Storage Buckets, File Persistence & Signed URLs
// ---------------------------------------------------------------------------

function resolveSafeDiskPath(storageKey: string): string {
  const base = getCloudStorageDir();
  const target = path.resolve(base, storageKey);
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Blocked unsafe storage path traversal attempt.');
  }
  return target;
}

export function createStorageBucket(params: {
  ownerId: string;
  name: string;
  projectId?: string;
  visibility?: 'private' | 'public_read';
  maxFileSizeBytes?: number;
}): ServerStorageBucket {
  const name = slugify(params.name);
  if (!SLUG_RE.test(name)) {
    throw new Error('Bucket name must be 2–63 lowercase letters, numbers, or hyphens.');
  }
  if (persistentStore.storageBuckets.some((b) => b.ownerId === params.ownerId && b.name === name)) {
    throw new Error(`Bucket "${name}" already exists.`);
  }
  const now = new Date().toISOString();
  const bucket: ServerStorageBucket = {
    id: newId('bkt'),
    ownerId: params.ownerId,
    projectId: params.projectId,
    name,
    visibility: params.visibility === 'public_read' ? 'public_read' : 'private',
    maxFileSizeBytes: Math.min(Math.max(Number(params.maxFileSizeBytes) || MAX_OBJECT_BYTES, 1024), 50 * 1024 * 1024),
    allowedMimeTypes: [],
    totalBytes: 0,
    objectCount: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.storageBuckets.push(bucket);
  void syncStorageBucketToSupabase(bucket);
  persistStoreSoon();
  return bucket;
}

export function uploadStorageObject(params: {
  ownerId: string;
  bucketId: string;
  fileName: string;
  objectPath?: string;
  mimeType?: string;
  contentBase64: string;
  metadata?: Record<string, unknown>;
}): ServerStorageObject {
  const bucket = persistentStore.storageBuckets.find(
    (b) => b.ownerId === params.ownerId && b.id === params.bucketId
  );
  if (!bucket) throw new Error('Storage bucket not found.');
  const rawB64 = String(params.contentBase64 || '').trim();
  if (!rawB64) {
    throw new Error('Non-empty contentBase64 payload is required.');
  }
  const buffer = Buffer.from(rawB64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded object cannot be empty (0 bytes).');
  }
  if (buffer.length > bucket.maxFileSizeBytes || buffer.length > MAX_OBJECT_BYTES) {
    throw new Error(`File exceeds allowed max size (${bucket.maxFileSizeBytes} bytes).`);
  }
  const cleanFileName =
    path
      .basename(String(params.fileName || 'file.bin'))
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'file.bin';
  const mimeType = String(params.mimeType || 'application/octet-stream').slice(0, 120);
  const threat = detectHeuristicThreat(buffer, cleanFileName, mimeType);
  if (threat) {
    throw new Error(threat);
  }
  const rawPath = String(params.objectPath || cleanFileName)
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.+/g, '')
    .slice(0, 240);
  const objectId = newId('obj');
  const storageKey = path.join(params.ownerId, bucket.id, `${objectId}-${cleanFileName}`);
  const fullPath = resolveSafeDiskPath(storageKey);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, buffer);

  const obj: ServerStorageObject = {
    id: objectId,
    bucketId: bucket.id,
    ownerId: params.ownerId,
    objectPath: rawPath || cleanFileName,
    fileName: cleanFileName,
    mimeType,
    sizeBytes: buffer.length,
    checksumSha256: sha256Hex(buffer),
    storageKey,
    metadata: {
      ...(params.metadata && typeof params.metadata === 'object' ? params.metadata : {}),
      storageBackend: 'local_confined',
    },
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.storageObjects.push(obj);
  bucket.totalBytes += buffer.length;
  bucket.objectCount += 1;
  bucket.updatedAtIso = new Date().toISOString();
  recordServiceUsage(params.ownerId, 'database_storage', buffer.length, 'bytes');
  void syncStorageObjectToSupabase(obj);
  void syncStorageBucketToSupabase(bucket);
  persistStoreSoon();
  return obj;
}

export async function uploadStorageObjectDurable(params: {
  ownerId: string;
  bucketId: string;
  fileName: string;
  objectPath?: string;
  mimeType?: string;
  contentBase64: string;
  metadata?: Record<string, unknown>;
  fetchFn?: typeof fetch;
}): Promise<ServerStorageObject> {
  const bucket = persistentStore.storageBuckets.find(
    (b) => b.ownerId === params.ownerId && b.id === params.bucketId
  );
  if (!bucket) throw new Error('Storage bucket not found.');
  const rawB64 = String(params.contentBase64 || '').trim();
  if (!rawB64) {
    throw new Error('Non-empty contentBase64 payload is required.');
  }
  const buffer = Buffer.from(rawB64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded object cannot be empty (0 bytes).');
  }
  if (buffer.length > bucket.maxFileSizeBytes || buffer.length > MAX_OBJECT_BYTES) {
    throw new Error(`File exceeds allowed max size (${bucket.maxFileSizeBytes} bytes).`);
  }
  const cleanFileName =
    path
      .basename(String(params.fileName || 'file.bin'))
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'file.bin';
  const mimeType = String(params.mimeType || 'application/octet-stream').slice(0, 120);
  const threat = detectHeuristicThreat(buffer, cleanFileName, mimeType);
  if (threat) {
    throw new Error(threat);
  }

  const rawPath = String(params.objectPath || cleanFileName)
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\.\.+/g, '')
    .slice(0, 240);
  const objectId = newId('obj');
  const storageKey = `${params.ownerId}/${bucket.id}/${objectId}-${cleanFileName}`;
  const objCfg = getObjectStorageConfig();
  let storageBackend: 's3' | 'r2' | 'local_confined' = 'local_confined';
  let etag: string | undefined;

  if (objCfg.configured) {
    const putRes = await putObjectToCompatibleStorage({
      objectKey: storageKey,
      content: buffer,
      contentType: mimeType,
      fetchFn: params.fetchFn,
    });
    if (!putRes.ok) {
      throw new CloudConfigurationError(putRes.error || 'Object storage PUT failed.');
    }
    storageBackend = putRes.backend;
    etag = putRes.etag;
  } else {
    const requireRemoteStorage =
      (process.env.NODE_ENV === 'production' || isSupabaseRequired()) &&
      process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES !== 'true';
    if (requireRemoteStorage) {
      throw new CloudConfigurationError(
        'Cloudflare R2 / S3 object storage is not configured for production. Set R2_ENDPOINT/R2_BUCKET/R2_ACCESS_KEY_ID/R2_SECRET_ACCESS_KEY (or S3_*).'
      );
    }
    const fullPath = resolveSafeDiskPath(storageKey);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
  }

  const obj: ServerStorageObject = {
    id: objectId,
    bucketId: bucket.id,
    ownerId: params.ownerId,
    objectPath: rawPath || cleanFileName,
    fileName: cleanFileName,
    mimeType,
    sizeBytes: buffer.length,
    checksumSha256: sha256Hex(buffer),
    storageKey,
    metadata: {
      ...(params.metadata && typeof params.metadata === 'object' ? params.metadata : {}),
      storageBackend,
      ...(etag ? { etag } : {}),
    },
    createdAtIso: new Date().toISOString(),
  };

  assertDurableWriteOk('storage_objects.insert', await syncStorageObjectToSupabase(obj));
  persistentStore.storageObjects.push(obj);
  bucket.totalBytes += buffer.length;
  bucket.objectCount += 1;
  bucket.updatedAtIso = new Date().toISOString();
  assertDurableWriteOk('storage_buckets.update', await syncStorageBucketToSupabase(bucket));
  recordServiceUsage(params.ownerId, 'database_storage', buffer.length, 'bytes');
  persistStoreSoon();
  return obj;
}

export function readStorageObjectBuffer(obj: ServerStorageObject): Buffer | null {
  try {
    const fullPath = resolveSafeDiskPath(obj.storageKey);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  } catch {
    return null;
  }
}

export async function readStorageObjectBufferAsync(
  obj: ServerStorageObject,
  fetchFn?: typeof fetch
): Promise<Buffer | null> {
  if (getObjectStorageConfig().configured) {
    const remote = await getObjectFromCompatibleStorage({
      objectKey: obj.storageKey.replace(/\\/g, '/'),
      fetchFn,
    });
    if (remote) return remote;
  }
  return readStorageObjectBuffer(obj);
}

export function deleteStorageObject(ownerId: string, objectId: string): boolean {
  const idx = persistentStore.storageObjects.findIndex((o) => o.ownerId === ownerId && o.id === objectId);
  if (idx === -1) return false;
  const obj = persistentStore.storageObjects[idx];
  try {
    const fullPath = resolveSafeDiskPath(obj.storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore unlink race
  }
  persistentStore.storageObjects.splice(idx, 1);
  const bucket = persistentStore.storageBuckets.find((b) => b.id === obj.bucketId);
  if (bucket) {
    bucket.totalBytes = Math.max(0, bucket.totalBytes - obj.sizeBytes);
    bucket.objectCount = Math.max(0, bucket.objectCount - 1);
    bucket.updatedAtIso = new Date().toISOString();
    void syncStorageBucketToSupabase(bucket);
  }
  void deleteStorageObjectInSupabase(ownerId, objectId);
  persistStoreSoon();
  return true;
}

export async function deleteStorageObjectDurable(
  ownerId: string,
  objectId: string,
  fetchFn?: typeof fetch
): Promise<boolean> {
  const idx = persistentStore.storageObjects.findIndex((o) => o.ownerId === ownerId && o.id === objectId);
  if (idx === -1) return false;
  const obj = persistentStore.storageObjects[idx];
  try {
    const fullPath = resolveSafeDiskPath(obj.storageKey);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore unlink race
  }
  if (getObjectStorageConfig().configured) {
    await deleteObjectFromCompatibleStorage({
      objectKey: obj.storageKey.replace(/\\/g, '/'),
      fetchFn,
    });
  }
  assertDurableWriteOk('storage_objects.delete', await deleteStorageObjectInSupabase(ownerId, objectId));
  persistentStore.storageObjects.splice(idx, 1);
  const bucket = persistentStore.storageBuckets.find((b) => b.id === obj.bucketId);
  if (bucket) {
    bucket.totalBytes = Math.max(0, bucket.totalBytes - obj.sizeBytes);
    bucket.objectCount = Math.max(0, bucket.objectCount - 1);
    bucket.updatedAtIso = new Date().toISOString();
    assertDurableWriteOk('storage_buckets.update', await syncStorageBucketToSupabase(bucket));
  }
  persistStoreSoon();
  return true;
}

export function createSignedStorageToken(objectId: string, ownerId: string, expiresInSec = 300): {
  token: string;
  expiresAtIso: string;
} {
  const exp = Math.floor(Date.now() / 1000) + Math.min(Math.max(expiresInSec, 30), 86400);
  const payload = Buffer.from(JSON.stringify({ oid: objectId, uid: ownerId, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSignedUrlSecret()).update(payload).digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAtIso: new Date(exp * 1000).toISOString(),
  };
}

export function verifySignedStorageToken(token: string): { objectId: string; ownerId: string } | null {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', getSignedUrlSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      oid?: string;
      uid?: string;
      exp?: number;
    };
    if (!parsed.oid || !parsed.uid || !parsed.exp) return null;
    if (Math.floor(Date.now() / 1000) > parsed.exp) return null;
    return { objectId: parsed.oid, ownerId: parsed.uid };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Realtime Channels & Live SSE Hub
// ---------------------------------------------------------------------------

interface RealtimeSubscriber {
  id: string;
  ownerId: string;
  channelId: string;
  res: Response;
}

const realtimeSubscribers = new Map<string, RealtimeSubscriber>();

export function countRealtimeConnectionsForOwner(ownerId: string): number {
  let count = 0;
  for (const sub of realtimeSubscribers.values()) {
    if (sub.ownerId === ownerId) count += 1;
  }
  return count;
}

export function registerRealtimeSubscriber(ownerId: string, channelId: string, res: Response): string {
  const id = newId('sub');
  realtimeSubscribers.set(id, { id, ownerId, channelId, res });
  recordServiceUsage(ownerId, 'realtime_connections', 1, 'connections');
  return id;
}

export function unregisterRealtimeSubscriber(id: string): void {
  realtimeSubscribers.delete(id);
}

export function createRealtimeChannel(params: {
  ownerId: string;
  name: string;
  projectId?: string;
  visibility?: 'private' | 'workspace' | 'public';
}): ServerRealtimeChannel {
  const name = slugify(params.name);
  if (persistentStore.realtimeChannels.some((c) => c.ownerId === params.ownerId && c.name === name)) {
    throw new Error(`Realtime channel "${name}" already exists.`);
  }
  const now = new Date().toISOString();
  const channel: ServerRealtimeChannel = {
    id: newId('rtc'),
    ownerId: params.ownerId,
    projectId: params.projectId,
    name,
    visibility:
      params.visibility === 'public' || params.visibility === 'workspace' ? params.visibility : 'private',
    maxConnections: 100,
    eventsPublished: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.realtimeChannels.push(channel);
  void syncRealtimeChannelToSupabase(channel);
  persistStoreSoon();
  return channel;
}

export function publishRealtimeEvent(params: {
  ownerId: string;
  channelId: string;
  eventType: string;
  payload: Record<string, unknown>;
}): { event: ServerRealtimeEvent; deliveredCount: number } {
  const channel = persistentStore.realtimeChannels.find(
    (c) => c.ownerId === params.ownerId && c.id === params.channelId
  );
  if (!channel) throw new Error('Realtime channel not found.');
  const event: ServerRealtimeEvent = {
    id: newId('rte'),
    channelId: channel.id,
    channelName: channel.name,
    ownerId: params.ownerId,
    eventType: String(params.eventType || 'message').slice(0, 80),
    payload: params.payload && typeof params.payload === 'object' ? params.payload : {},
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.realtimeEvents.unshift(event);
  if (persistentStore.realtimeEvents.length > 500) persistentStore.realtimeEvents.length = 500;
  channel.eventsPublished += 1;
  channel.updatedAtIso = event.createdAtIso;
  void syncRealtimeChannelToSupabase(channel);
  persistStoreSoon();

  let deliveredCount = 0;
  const frame = `event: ${event.eventType}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const sub of realtimeSubscribers.values()) {
    if (sub.ownerId === params.ownerId && sub.channelId === channel.id) {
      try {
        sub.res.write(frame);
        deliveredCount += 1;
      } catch {
        realtimeSubscribers.delete(sub.id);
      }
    }
  }
  return { event, deliveredCount };
}

// ---------------------------------------------------------------------------
// Edge Functions (node:vm sandbox + encrypted secrets)
// ---------------------------------------------------------------------------

export function sanitizeEdgeFunction(fn: ServerEdgeFunction) {
  return {
    id: fn.id,
    ownerId: fn.ownerId,
    projectId: fn.projectId,
    name: fn.name,
    slug: fn.slug,
    runtime: fn.runtime,
    version: fn.version,
    status: fn.status,
    codeSource: fn.codeSource,
    envKeyNames: fn.envKeyNames, // Never return encrypted values or decrypted secrets
    timeoutMs: fn.timeoutMs,
    invocationsCount: fn.invocationsCount,
    lastInvokedAtIso: fn.lastInvokedAtIso,
    createdAtIso: fn.createdAtIso,
    updatedAtIso: fn.updatedAtIso,
  };
}

export function upsertEdgeFunction(params: {
  id?: string;
  ownerId: string;
  name: string;
  projectId?: string;
  codeSource: string;
  envVars?: Record<string, string>;
  timeoutMs?: number;
  status?: 'draft' | 'active' | 'disabled';
}): ServerEdgeFunction {
  const now = new Date().toISOString();
  const timeoutMs = Math.min(Math.max(Number(params.timeoutMs) || 2000, 100), 5000);
  const existing = params.id
    ? persistentStore.edgeFunctions.find((f) => f.ownerId === params.ownerId && f.id === params.id)
    : undefined;

  if (existing) {
    existing.name = String(params.name || existing.name).trim().slice(0, 80);
    existing.codeSource = String(params.codeSource ?? existing.codeSource);
    existing.version += 1;
    existing.timeoutMs = timeoutMs;
    if (params.status) existing.status = params.status;
    if (params.envVars && typeof params.envVars === 'object') {
      for (const [k, v] of Object.entries(params.envVars)) {
        if (!IDENTIFIER_RE.test(k)) continue;
        if (v === '') {
          delete existing.encryptedEnv[k];
        } else {
          existing.encryptedEnv[k] = encryptSecret(String(v));
        }
      }
      existing.envKeyNames = Object.keys(existing.encryptedEnv);
    }
    existing.updatedAtIso = now;
    void syncEdgeFunctionToSupabase(existing);
    persistStoreSoon();
    return existing;
  }

  const slug = slugify(params.name);
  if (persistentStore.edgeFunctions.some((f) => f.ownerId === params.ownerId && f.slug === slug)) {
    throw new Error(`Edge function with slug "${slug}" already exists.`);
  }
  const encryptedEnv: Record<string, string> = {};
  if (params.envVars && typeof params.envVars === 'object') {
    for (const [k, v] of Object.entries(params.envVars)) {
      if (!IDENTIFIER_RE.test(k) || !String(v)) continue;
      encryptedEnv[k] = encryptSecret(String(v));
    }
  }
  const fn: ServerEdgeFunction = {
    id: newId('fn'),
    ownerId: params.ownerId,
    projectId: params.projectId,
    name: String(params.name || 'Edge Function').trim().slice(0, 80),
    slug,
    runtime: 'node_vm_sandbox',
    version: 1,
    status: params.status || 'active',
    codeSource: String(
      params.codeSource ||
        'return { ok: true, echo: input, timestamp: new Date().toISOString() };'
    ),
    encryptedEnv,
    envKeyNames: Object.keys(encryptedEnv),
    timeoutMs,
    invocationsCount: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.edgeFunctions.push(fn);
  void syncEdgeFunctionToSupabase(fn);
  persistStoreSoon();
  return fn;
}

export function invokeEdgeFunction(params: {
  ownerId: string;
  functionId: string;
  input: unknown;
}): { result?: unknown; log: ServerEdgeFunctionLog } {
  const fn = persistentStore.edgeFunctions.find(
    (f) => f.ownerId === params.ownerId && f.id === params.functionId
  );
  if (!fn) throw new Error('Edge function not found.');
  if (fn.status === 'disabled') throw new Error('Edge function is disabled.');

  const decryptedEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(fn.encryptedEnv || {})) {
    const plain = decryptSecret(v);
    if (plain !== null) decryptedEnv[k] = plain;
  }

  const started = Date.now();
  const capturedLogs: string[] = [];
  const sandbox = vm.createContext(
    Object.freeze({
      input: params.input ?? {},
      env: Object.freeze(decryptedEnv),
      console: Object.freeze({
        log: (...args: unknown[]) => capturedLogs.push(args.map((a) => String(a)).join(' ')),
        warn: (...args: unknown[]) => capturedLogs.push(`[warn] ${args.map((a) => String(a)).join(' ')}`),
        error: (...args: unknown[]) => capturedLogs.push(`[error] ${args.map((a) => String(a)).join(' ')}`),
      }),
      JSON,
      Math,
      Date,
      Array,
      Object,
      String,
      Number,
      Boolean,
      RegExp,
      // Explicitly omit require, process, global, Buffer, fs, fetch for isolation
    })
  );

  let status: ServerEdgeFunctionLog['status'] = 'ok';
  let result: unknown = undefined;
  let errorMessage: string | undefined;

  try {
    const wrapped = `(function() {\n${fn.codeSource}\n})()`;
    const script = new vm.Script(wrapped, { filename: `${fn.slug}.js` });
    result = script.runInContext(sandbox, { timeout: fn.timeoutMs });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    status = /timed out/i.test(msg) ? 'timeout' : 'error';
    errorMessage = msg.slice(0, 300);
  }

  const durationMs = Date.now() - started;
  fn.invocationsCount += 1;
  fn.lastInvokedAtIso = new Date().toISOString();

  const log: ServerEdgeFunctionLog = {
    id: newId('fnl'),
    functionId: fn.id,
    ownerId: params.ownerId,
    version: fn.version,
    status,
    durationMs,
    outputSummary:
      status === 'ok'
        ? JSON.stringify({ result, console: capturedLogs.slice(0, 10) }).slice(0, 400)
        : undefined,
    errorMessage,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.edgeFunctionLogs.unshift(log);
  if (persistentStore.edgeFunctionLogs.length > 500) persistentStore.edgeFunctionLogs.length = 500;
  void syncEdgeFunctionLogToSupabase(log);
  void syncEdgeFunctionToSupabase(fn);
  recordServiceUsage(params.ownerId, 'edge_executions', 1, 'count');
  persistStoreSoon();
  return { result, log };
}

// ---------------------------------------------------------------------------
// Vector Database (real cosine / dot / euclidean similarity search)
// ---------------------------------------------------------------------------

export function createVectorCollection(params: {
  ownerId: string;
  name: string;
  dimensions: number;
  metric?: 'cosine' | 'dot' | 'euclidean';
  indexType?: 'hnsw' | 'ivfflat' | 'flat';
  projectId?: string;
}): ServerVectorCollection {
  const name = slugify(params.name);
  const dimensions = Number(params.dimensions);
  if (!Number.isInteger(dimensions) || dimensions < 1 || dimensions > 4096) {
    throw new Error('Vector dimensions must be an integer between 1 and 4096.');
  }
  if (persistentStore.vectorCollections.some((c) => c.ownerId === params.ownerId && c.name === name)) {
    throw new Error(`Vector collection "${name}" already exists.`);
  }
  const now = new Date().toISOString();
  const collection: ServerVectorCollection = {
    id: newId('vec'),
    ownerId: params.ownerId,
    projectId: params.projectId,
    name,
    dimensions,
    metric: params.metric === 'dot' || params.metric === 'euclidean' ? params.metric : 'cosine',
    indexType:
      params.indexType === 'ivfflat' || params.indexType === 'flat' ? params.indexType : 'hnsw',
    embeddingCount: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.vectorCollections.push(collection);
  void syncVectorCollectionToSupabase(collection);
  persistStoreSoon();
  return collection;
}

export function upsertVectorEmbedding(params: {
  ownerId: string;
  collectionId: string;
  externalId?: string;
  contentText?: string;
  embedding: number[];
  metadata?: Record<string, unknown>;
}): ServerVectorEmbedding {
  const collection = persistentStore.vectorCollections.find(
    (c) => c.ownerId === params.ownerId && c.id === params.collectionId
  );
  if (!collection) throw new Error('Vector collection not found.');
  if (!Array.isArray(params.embedding) || params.embedding.length !== collection.dimensions) {
    throw new Error(
      `Embedding length (${Array.isArray(params.embedding) ? params.embedding.length : 0}) must match collection dimensions (${collection.dimensions}).`
    );
  }
  const vec = params.embedding.map((n) => Number(n));
  if (vec.some((n) => !Number.isFinite(n))) {
    throw new Error('Embedding values must be finite numbers.');
  }
  const now = new Date().toISOString();
  const existing = params.externalId
    ? persistentStore.vectorEmbeddings.find(
        (e) =>
          e.ownerId === params.ownerId &&
          e.collectionId === collection.id &&
          e.externalId === params.externalId
      )
    : undefined;
  if (existing) {
    existing.contentText = params.contentText;
    existing.embedding = vec;
    existing.metadata = params.metadata && typeof params.metadata === 'object' ? params.metadata : {};
    existing.updatedAtIso = now;
    void syncVectorEmbeddingToSupabase(existing);
    persistStoreSoon();
    return existing;
  }
  const item: ServerVectorEmbedding = {
    id: newId('emb'),
    collectionId: collection.id,
    ownerId: params.ownerId,
    externalId: params.externalId,
    contentText: params.contentText ? String(params.contentText).slice(0, 8000) : undefined,
    embedding: vec,
    metadata: params.metadata && typeof params.metadata === 'object' ? params.metadata : {},
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.vectorEmbeddings.push(item);
  collection.embeddingCount += 1;
  collection.updatedAtIso = now;
  void syncVectorEmbeddingToSupabase(item);
  void syncVectorCollectionToSupabase(collection);
  recordServiceUsage(params.ownerId, 'vector_storage', vec.length * 8, 'bytes');
  persistStoreSoon();
  return item;
}

function vectorScore(a: number[], b: number[], metric: ServerVectorCollection['metric']): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  let distSq = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
    const d = a[i] - b[i];
    distSq += d * d;
  }
  if (metric === 'dot') return dot;
  if (metric === 'euclidean') return -Math.sqrt(distSq); // higher = closer
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function searchVectorCollection(params: {
  ownerId: string;
  collectionId: string;
  queryEmbedding: number[];
  topK?: number;
  metadataFilter?: Record<string, unknown>;
}) {
  const collection = persistentStore.vectorCollections.find(
    (c) => c.ownerId === params.ownerId && c.id === params.collectionId
  );
  if (!collection) throw new Error('Vector collection not found.');
  if (!Array.isArray(params.queryEmbedding) || params.queryEmbedding.length !== collection.dimensions) {
    throw new Error(`Query embedding must have length ${collection.dimensions}.`);
  }
  const topK = Math.min(Math.max(Number(params.topK) || 5, 1), 100);
  const filter = params.metadataFilter && typeof params.metadataFilter === 'object' ? params.metadataFilter : null;

  const candidates = persistentStore.vectorEmbeddings.filter((e) => {
    if (e.ownerId !== params.ownerId || e.collectionId !== collection.id) return false;
    if (filter) {
      for (const [k, v] of Object.entries(filter)) {
        if (e.metadata[k] !== v) return false;
      }
    }
    return true;
  });

  const scored = candidates
    .map((e) => {
      const score = vectorScore(params.queryEmbedding, e.embedding, collection.metric);
      return {
        id: e.id,
        externalId: e.externalId,
        contentText: e.contentText,
        metadata: e.metadata,
        score: Number(score.toFixed(6)),
        metric: collection.metric,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return {
    collectionId: collection.id,
    collectionName: collection.name,
    metric: collection.metric,
    totalScanned: candidates.length,
    matches: scored,
  };
}

// ---------------------------------------------------------------------------
// Connectors Marketplace & Custom Connector Builder (SSRF-guarded)
// ---------------------------------------------------------------------------

export interface ConnectorCatalogItem {
  provider: string;
  name: string;
  category: 'ai' | 'developer' | 'productivity';
  description: string;
  authMode: 'api_key' | 'oauth2_token' | 'webhook_or_token' | 'custom';
  defaultTestUrl?: string;
  setupDocsNote: string;
  costTier: 'free_tier_available' | 'byo_paid_api' | 'free_open_standard';
  costNote: string;
  requiredScopes: string;
  implementedStatus: 'implemented' | 'partial_webhook';
  setupUrl?: string;
}

export const CONNECTOR_CATALOG: ConnectorCatalogItem[] = [
  {
    provider: 'openai',
    name: 'OpenAI',
    category: 'ai',
    description: 'Connect your own OpenAI API key for embeddings and model workflows.',
    authMode: 'api_key',
    defaultTestUrl: 'https://api.openai.com/v1/models',
    setupDocsNote: 'Bring your own API key (encrypted with AES-256-GCM on server). No official partnership implied.',
    costTier: 'byo_paid_api',
    costNote: 'Connector software is free; OpenAI API usage requires your own billed OpenAI API account.',
    requiredScopes: 'Models read (verification via /v1/models)',
    implementedStatus: 'implemented',
    setupUrl: 'https://platform.openai.com/api-keys',
  },
  {
    provider: 'gemini',
    name: 'Google Gemini',
    category: 'ai',
    description: 'Connect your own Gemini API key for text, structured output, and embeddings.',
    authMode: 'api_key',
    defaultTestUrl: 'https://generativelanguage.googleapis.com/v1beta/models',
    setupDocsNote: 'Bring your own Gemini API key. Sent via x-goog-api-key header and stored encrypted server-side only.',
    costTier: 'free_tier_available',
    costNote: 'Connector is free; Google AI Studio offers a limited free tier with paid quotas available.',
    requiredScopes: 'Models list read (verification via /v1beta/models)',
    implementedStatus: 'implemented',
    setupUrl: 'https://aistudio.google.com/apikey',
  },
  {
    provider: 'anthropic',
    name: 'Anthropic Claude',
    category: 'ai',
    description: 'Connect your own Anthropic API key for automated workflow integrations.',
    authMode: 'api_key',
    defaultTestUrl: 'https://api.anthropic.com/v1/models',
    setupDocsNote: 'Bring your own Anthropic API key. Sent via x-api-key header and stored encrypted server-side only.',
    costTier: 'byo_paid_api',
    costNote: 'Connector software is free; Anthropic API usage requires your own billed Anthropic account.',
    requiredScopes: 'Models read (verification via /v1/models)',
    implementedStatus: 'implemented',
    setupUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    provider: 'github',
    name: 'GitHub',
    category: 'developer',
    description: 'Connect a fine-grained GitHub personal access token for repository and release triggers.',
    authMode: 'oauth2_token',
    defaultTestUrl: 'https://api.github.com/user',
    setupDocsNote: 'Use a fine-grained GitHub token with minimal scopes (verified via /user).',
    costTier: 'free_tier_available',
    costNote: 'Connector is free; GitHub provides free accounts and API rate limits per token.',
    requiredScopes: 'Read access to user profile (minimal scope)',
    implementedStatus: 'implemented',
    setupUrl: 'https://github.com/settings/personal-access-tokens',
  },
  {
    provider: 'google_drive',
    name: 'Google Drive',
    category: 'productivity',
    description: 'Store backup export references or sync documents using your Google OAuth token.',
    authMode: 'oauth2_token',
    defaultTestUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
    setupDocsNote: 'Requires your own Google Cloud OAuth token (verified via userinfo endpoint).',
    costTier: 'free_tier_available',
    costNote: 'Connector is free; Google Drive offers standard free storage quotas per account.',
    requiredScopes: 'openid, email, drive.file (least privilege)',
    implementedStatus: 'implemented',
    setupUrl: 'https://console.cloud.google.com/apis/credentials',
  },
  {
    provider: 'notion',
    name: 'Notion',
    category: 'productivity',
    description: 'Sync workspace databases and documentation pages using a Notion integration token.',
    authMode: 'oauth2_token',
    defaultTestUrl: 'https://api.notion.com/v1/users/me',
    setupDocsNote: 'Create an internal integration in Notion and supply its secret token (verified via /v1/users/me).',
    costTier: 'free_tier_available',
    costNote: 'Connector is free; Notion offers a free workspace tier with standard API rate limits.',
    requiredScopes: 'Read user info + explicitly shared pages only',
    implementedStatus: 'implemented',
    setupUrl: 'https://www.notion.so/profile/integrations',
  },
  {
    provider: 'slack',
    name: 'Slack',
    category: 'productivity',
    description: 'Route database alerts and email delivery warnings using a Bot Token or Incoming Webhook.',
    authMode: 'webhook_or_token',
    defaultTestUrl: 'https://slack.com/api/auth.test',
    setupDocsNote: 'Bot Tokens (xoxb-*) are verified live via auth.test; Incoming Webhook URLs undergo host/DNS check only (no ping sent).',
    costTier: 'free_tier_available',
    costNote: 'Connector is free; Slack offers a free tier with app/webhook limits. Native OAuth app install is not bundled.',
    requiredScopes: 'chat:write (for bot token) or single-channel webhook',
    implementedStatus: 'partial_webhook',
    setupUrl: 'https://api.slack.com/apps',
  },
  {
    provider: 'custom_rest',
    name: 'Custom REST API',
    category: 'developer',
    description: 'Build reusable authenticated REST connectors for any public HTTPS service.',
    authMode: 'custom',
    setupDocsNote: 'Protected with execution-time DNS & SSRF checks blocking private, loopback, and metadata IPs.',
    costTier: 'free_open_standard',
    costNote: 'Built-in open HTTPS connector at no extra Varkyro fee; target API billing depends on your provider.',
    requiredScopes: 'Configurable Bearer / API Key / None (HTTPS only)',
    implementedStatus: 'implemented',
  },
];

export function sanitizeConnectorInstallation(item: ServerConnectorInstallation) {
  return {
    id: item.id,
    provider: item.provider,
    category: item.category,
    status: item.status,
    enabled: item.config?.enabled !== false,
    hasCredentials: Boolean(item.encryptedCredentials),
    credentialHint: item.credentialHint,
    config: item.config,
    lastTestedAtIso: item.lastTestedAtIso,
    lastTestStatus: item.lastTestStatus,
    lastError: item.lastError,
    createdAtIso: item.createdAtIso,
    updatedAtIso: item.updatedAtIso,
  };
}

export function sanitizeCustomConnector(item: ServerCustomConnector) {
  return {
    id: item.id,
    name: item.name,
    baseUrl: item.baseUrl,
    authType: item.authType,
    hasSecret: Boolean(item.encryptedSecret),
    secretHint: item.secretHint,
    headers: item.headers,
    endpoints: item.endpoints,
    scopes: item.scopes,
    enabled: item.enabled,
    lastTestedAtIso: item.lastTestedAtIso,
    lastTestStatus: item.lastTestStatus,
    createdAtIso: item.createdAtIso,
    updatedAtIso: item.updatedAtIso,
  };
}

export function assertSafeConnectorUrl(rawUrl: string): string {
  const check = validateWebhookTargetUrl(rawUrl);
  if (!check.valid) {
    throw new Error(`Blocked unsafe URL (SSRF protection): ${check.reason || 'invalid target URL'}`);
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'metadata.google.internal' ||
    host === '169.254.169.254' ||
    host === '0.0.0.0' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    throw new Error('Blocked unsafe URL (SSRF protection): internal/metadata host is not permitted.');
  }
  return rawUrl;
}

/**
 * Execution-time SSRF guard that also resolves DNS and rejects private,
 * loopback, link-local, or cloud-metadata IP targets (mitigates DNS rebinding).
 */
export async function assertSafeConnectorUrlWithDns(
  rawUrl: string,
  lookupFn?: WebhookDnsLookupFn
): Promise<string> {
  assertSafeConnectorUrl(rawUrl);
  const resolved = await resolveSafeWebhookTarget(rawUrl, lookupFn);
  if (!resolved.valid) {
    throw new Error(
      `Blocked unsafe URL (SSRF/DNS protection): ${resolved.reason || 'target IP is not permitted'}`
    );
  }
  return rawUrl;
}

export function connectCatalogConnector(params: {
  ownerId: string;
  provider: string;
  secretToken?: string;
  config?: Record<string, unknown>;
}): ServerConnectorInstallation {
  const catalog = CONNECTOR_CATALOG.find((c) => c.provider === params.provider);
  if (!catalog) throw new Error(`Unknown connector provider "${params.provider}".`);
  if (params.config?.webhookUrl && typeof params.config.webhookUrl === 'string') {
    assertSafeConnectorUrl(params.config.webhookUrl);
  }
  if (params.config?.baseUrl && typeof params.config.baseUrl === 'string') {
    assertSafeConnectorUrl(params.config.baseUrl);
  }
  const now = new Date().toISOString();
  let item = persistentStore.connectorInstallations.find(
    (c) => c.ownerId === params.ownerId && c.provider === params.provider
  );
  const secret = String(params.secretToken || '').trim();
  if (item) {
    item.status = 'connected';
    if (secret) {
      item.encryptedCredentials = encryptSecret(secret);
      item.credentialHint = maskSecretHint(secret);
    }
    item.config = params.config && typeof params.config === 'object' ? params.config : item.config;
    item.lastError = undefined;
    item.updatedAtIso = now;
  } else {
    item = {
      id: newId('con'),
      ownerId: params.ownerId,
      provider: catalog.provider,
      category: catalog.category,
      status: 'connected',
      encryptedCredentials: secret ? encryptSecret(secret) : undefined,
      credentialHint: secret ? maskSecretHint(secret) : undefined,
      config: params.config && typeof params.config === 'object' ? params.config : {},
      createdAtIso: now,
      updatedAtIso: now,
    };
    persistentStore.connectorInstallations.push(item);
  }
  recordServiceUsage(params.ownerId, 'connector_calls', 1, 'count');
  void syncConnectorInstallationToSupabase(item);
  persistStoreSoon();
  return item;
}

/**
 * Production-authoritative connector installation (H-05).
 * Authenticates credentials against the real provider identity/models/auth.test endpoint
 * BEFORE marking the connector as `connected`. Never accepts fake credentials blindly.
 */
export async function connectCatalogConnectorDurable(params: {
  ownerId: string;
  provider: string;
  secretToken?: string;
  config?: Record<string, unknown>;
  fetchFn?: typeof fetch;
  lookupFn?: WebhookDnsLookupFn;
}): Promise<{ installation: ServerConnectorInstallation; verification: ConnectorVerificationResult }> {
  const catalog = CONNECTOR_CATALOG.find((c) => c.provider === params.provider);
  if (!catalog) throw new Error(`Unknown connector provider "${params.provider}".`);
  if (params.config?.webhookUrl && typeof params.config.webhookUrl === 'string') {
    assertSafeConnectorUrl(params.config.webhookUrl);
  }
  if (params.config?.baseUrl && typeof params.config.baseUrl === 'string') {
    assertSafeConnectorUrl(params.config.baseUrl);
  }

  const secret = String(params.secretToken || '').trim();
  const verification = await verifyConnectorCredentials({
    provider: params.provider,
    secretToken: secret,
    config: params.config,
    assertSafeUrl: assertSafeConnectorUrl,
    assertSafeUrlAsync: (url) => assertSafeConnectorUrlWithDns(url, params.lookupFn),
    fetchFn: params.fetchFn,
  });

  const now = new Date().toISOString();
  let item = persistentStore.connectorInstallations.find(
    (c) => c.ownerId === params.ownerId && c.provider === params.provider
  );

  if (!verification.ok) {
    if (item) {
      item.status = 'error';
      item.lastTestedAtIso = now;
      item.lastTestStatus = 'failed';
      item.lastError = verification.message;
      item.updatedAtIso = now;
    } else {
      item = {
        id: newId('con'),
        ownerId: params.ownerId,
        provider: catalog.provider,
        category: catalog.category,
        status: 'error',
        config: params.config && typeof params.config === 'object' ? params.config : {},
        lastTestedAtIso: now,
        lastTestStatus: 'failed',
        lastError: verification.message,
        createdAtIso: now,
        updatedAtIso: now,
      };
      persistentStore.connectorInstallations.push(item);
    }
    void syncConnectorInstallationToSupabase(item);
    persistStoreSoon();
    throw new ConnectorAuthError(
      verification.message,
      sanitizeConnectorInstallation(item),
      verification
    );
  }

  const mergedConfig: Record<string, unknown> = {
    ...(item?.config || {}),
    ...(params.config && typeof params.config === 'object' ? params.config : {}),
    ...(verification.accountHint ? { verifiedAccount: verification.accountHint } : {}),
  };

  if (item) {
    item.status = 'connected';
    if (secret) {
      item.encryptedCredentials = encryptSecret(secret);
      item.credentialHint = maskSecretHint(secret);
    }
    item.config = mergedConfig;
    item.lastTestedAtIso = now;
    item.lastTestStatus = 'ok';
    item.lastError = undefined;
    item.updatedAtIso = now;
  } else {
    item = {
      id: newId('con'),
      ownerId: params.ownerId,
      provider: catalog.provider,
      category: catalog.category,
      status: 'connected',
      encryptedCredentials: secret ? encryptSecret(secret) : undefined,
      credentialHint: secret ? maskSecretHint(secret) : undefined,
      config: mergedConfig,
      lastTestedAtIso: now,
      lastTestStatus: 'ok',
      createdAtIso: now,
      updatedAtIso: now,
    };
    persistentStore.connectorInstallations.push(item);
  }

  assertDurableWriteOk('connector_installations.upsert', await syncConnectorInstallationToSupabase(item));
  recordServiceUsage(params.ownerId, 'connector_calls', 1, 'count');
  persistStoreSoon();
  return { installation: item, verification };
}

export async function setCatalogConnectorEnabledDurable(
  ownerId: string,
  provider: string,
  enabled: boolean
): Promise<ServerConnectorInstallation> {
  const catalog = CONNECTOR_CATALOG.find((c) => c.provider === provider);
  if (!catalog) {
    throw new Error(`Unknown connector provider "${provider}".`);
  }
  const now = new Date().toISOString();
  let item = persistentStore.connectorInstallations.find(
    (c) => c.ownerId === ownerId && c.provider === provider
  );
  if (item) {
    item.config = { ...(item.config || {}), enabled };
    item.updatedAtIso = now;
  } else {
    item = {
      id: newId('con'),
      ownerId,
      provider: catalog.provider,
      category: catalog.category,
      status: 'disconnected',
      config: { enabled },
      createdAtIso: now,
      updatedAtIso: now,
    };
    persistentStore.connectorInstallations.push(item);
  }
  await syncConnectorInstallationToSupabase(item);
  persistStoreSoon();
  return item;
}

export async function setCustomConnectorEnabledDurable(
  ownerId: string,
  connectorId: string,
  enabled: boolean
): Promise<ServerCustomConnector | null> {
  const connector = persistentStore.customConnectors.find(
    (c) => c.ownerId === ownerId && c.id === connectorId
  );
  if (!connector) return null;
  connector.enabled = enabled;
  connector.updatedAtIso = new Date().toISOString();
  await syncCustomConnectorToSupabase(connector);
  persistStoreSoon();
  return connector;
}

export function disconnectCatalogConnector(ownerId: string, provider: string, hardDelete = false) {
  const idx = persistentStore.connectorInstallations.findIndex(
    (c) => c.ownerId === ownerId && c.provider === provider
  );
  if (idx === -1) return false;
  if (hardDelete) {
    persistentStore.connectorInstallations.splice(idx, 1);
  } else {
    const item = persistentStore.connectorInstallations[idx];
    item.status = 'disconnected';
    item.encryptedCredentials = undefined;
    item.credentialHint = undefined;
    item.updatedAtIso = new Date().toISOString();
    void syncConnectorInstallationToSupabase(item);
  }
  persistStoreSoon();
  return true;
}

export async function testSafeConnectorEndpoint(params: {
  url: string;
  authHeader?: Record<string, string>;
  fetchFn?: typeof fetch;
  lookupFn?: WebhookDnsLookupFn;
  secretToRedact?: string;
}): Promise<{ ok: boolean; status?: number; message: string }> {
  const safeUrl = await assertSafeConnectorUrlWithDns(params.url, params.lookupFn);
  const fetchImpl = params.fetchFn || globalThis.fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetchImpl(safeUrl, {
      method: 'GET',
      redirect: 'manual', // Prevent SSRF via 30x redirect to private network
      headers: {
        Accept: 'application/json',
        ...(params.authHeader || {}),
      },
      signal: controller.signal,
    });
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, status: res.status, message: 'Redirect blocked by SSRF policy.' };
    }
    return {
      ok: res.ok,
      status: res.status,
      message: res.ok ? `Endpoint responded HTTP ${res.status}.` : `Remote endpoint returned HTTP ${res.status}.`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Network test failed.';
    return {
      ok: false,
      message: redactConnectorSecret(rawMsg, params.secretToRedact),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function createCustomConnector(params: {
  ownerId: string;
  name: string;
  baseUrl: string;
  authType: ServerCustomConnector['authType'];
  secret?: string;
  headers?: Record<string, string>;
  endpoints?: ServerCustomConnectorEndpoint[];
  scopes?: string[];
}): ServerCustomConnector {
  const safeUrl = assertSafeConnectorUrl(params.baseUrl);
  const now = new Date().toISOString();
  const secret = String(params.secret || '').trim();
  const connector: ServerCustomConnector = {
    id: newId('ccn'),
    ownerId: params.ownerId,
    name: String(params.name || 'Custom Connector').trim().slice(0, 80),
    baseUrl: safeUrl,
    authType: params.authType || 'none',
    encryptedSecret: secret ? encryptSecret(secret) : undefined,
    secretHint: secret ? maskSecretHint(secret) : undefined,
    headers: params.headers && typeof params.headers === 'object' ? params.headers : {},
    endpoints: Array.isArray(params.endpoints) ? params.endpoints.slice(0, 30) : [],
    scopes: Array.isArray(params.scopes) ? params.scopes.slice(0, 20) : ['read'],
    enabled: true,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.customConnectors.push(connector);
  void syncCustomConnectorToSupabase(connector);
  persistStoreSoon();
  return connector;
}

// ---------------------------------------------------------------------------
// Backups, Tested Restore & Server-to-Server Migrations
// ---------------------------------------------------------------------------

export function sanitizeBackup(b: ServerCloudBackup) {
  return {
    id: b.id,
    ownerId: b.ownerId,
    resourceType: b.resourceType,
    resourceId: b.resourceId,
    resourceName: b.resourceName,
    format: b.format,
    mode: b.mode,
    sizeBytes: b.sizeBytes,
    checksumSha256: b.checksumSha256,
    status: b.status,
    restoreTestedAtIso: b.restoreTestedAtIso,
    restoreTestStatus: b.restoreTestStatus,
    createdAtIso: b.createdAtIso,
  };
}

export async function createCloudBackup(params: {
  ownerId: string;
  resourceType: ServerCloudBackup['resourceType'];
  resourceId: string;
  format?: 'json' | 'sql' | 'csv';
  mode?: 'manual' | 'scheduled';
}): Promise<ServerCloudBackup> {
  let resourceName = '';
  let payloadText = '';
  const format = params.format === 'sql' || params.format === 'csv' ? params.format : 'json';

  if (params.resourceType === 'database_project') {
    const project = getProjectForOwner(params.ownerId, params.resourceId);
    if (!project) throw new Error('Database project not found.');
    resourceName = project.name;
    payloadText = (await exportProjectData(params.ownerId, project.id, format)).content;
  } else if (params.resourceType === 'storage_bucket') {
    const bucket = persistentStore.storageBuckets.find(
      (b) => b.ownerId === params.ownerId && b.id === params.resourceId
    );
    if (!bucket) throw new Error('Storage bucket not found.');
    resourceName = bucket.name;
    const objects = persistentStore.storageObjects.filter(
      (o) => o.ownerId === params.ownerId && o.bucketId === bucket.id
    );
    payloadText = JSON.stringify(
      {
        varkyroExportVersion: 1,
        resourceType: 'storage_bucket',
        bucket: { id: bucket.id, name: bucket.name, visibility: bucket.visibility },
        objects: objects.map((o) => ({
          objectPath: o.objectPath,
          fileName: o.fileName,
          mimeType: o.mimeType,
          sizeBytes: o.sizeBytes,
          checksumSha256: o.checksumSha256,
        })),
      },
      null,
      2
    );
  } else {
    const collection = persistentStore.vectorCollections.find(
      (c) => c.ownerId === params.ownerId && c.id === params.resourceId
    );
    if (!collection) throw new Error('Vector collection not found.');
    resourceName = collection.name;
    const embeddings = persistentStore.vectorEmbeddings.filter(
      (e) => e.ownerId === params.ownerId && e.collectionId === collection.id
    );
    payloadText = JSON.stringify(
      {
        varkyroExportVersion: 1,
        resourceType: 'vector_collection',
        collection: {
          name: collection.name,
          dimensions: collection.dimensions,
          metric: collection.metric,
          indexType: collection.indexType,
        },
        embeddings: embeddings.map((e) => ({
          externalId: e.externalId,
          contentText: e.contentText,
          embedding: e.embedding,
          metadata: e.metadata,
        })),
      },
      null,
      2
    );
  }

  const sizeBytes = Buffer.byteLength(payloadText, 'utf8');
  const backup: ServerCloudBackup = {
    id: newId('bkp'),
    ownerId: params.ownerId,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    resourceName,
    format,
    mode: params.mode === 'scheduled' ? 'scheduled' : 'manual',
    sizeBytes,
    checksumSha256: sha256Hex(payloadText),
    payloadText,
    status: 'ready',
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.cloudBackups.unshift(backup);
  recordServiceUsage(params.ownerId, 'backup_storage', sizeBytes, 'bytes');
  void syncCloudBackupToSupabase(backup);
  persistStoreSoon();
  return backup;
}

export function testRestoreCloudBackup(ownerId: string, backupId: string) {
  const backup = persistentStore.cloudBackups.find(
    (b) => b.ownerId === ownerId && b.id === backupId
  );
  if (!backup) throw new Error('Backup not found.');
  const recomputed = sha256Hex(backup.payloadText);
  if (recomputed !== backup.checksumSha256) {
    backup.restoreTestedAtIso = new Date().toISOString();
    backup.restoreTestStatus = 'checksum_mismatch';
    void syncCloudBackupToSupabase(backup);
    persistStoreSoon();
    throw new Error('Backup checksum verification failed! Archive may be corrupted.');
  }
  let verifiedTables = 0;
  let verifiedRecords = 0;
  if (backup.format === 'json') {
    const parsed = JSON.parse(backup.payloadText) as {
      tables?: Array<{ rows?: unknown[] }>;
      objects?: unknown[];
      embeddings?: unknown[];
    };
    if (Array.isArray(parsed.tables)) {
      verifiedTables = parsed.tables.length;
      verifiedRecords = parsed.tables.reduce((acc, t) => acc + (Array.isArray(t.rows) ? t.rows.length : 0), 0);
    } else if (Array.isArray(parsed.objects)) {
      verifiedRecords = parsed.objects.length;
    } else if (Array.isArray(parsed.embeddings)) {
      verifiedRecords = parsed.embeddings.length;
    }
  } else {
    verifiedRecords = backup.payloadText.split('\n').filter(Boolean).length;
  }
  backup.restoreTestedAtIso = new Date().toISOString();
  backup.restoreTestStatus = 'passed';
  void syncCloudBackupToSupabase(backup);
  persistStoreSoon();
  return {
    backupId: backup.id,
    checksumVerified: true,
    restoreTestStatus: 'passed',
    restoreTestedAtIso: backup.restoreTestedAtIso,
    verifiedTables,
    verifiedRecords,
  };
}

export async function restoreCloudBackup(params: {
  ownerId: string;
  backupId: string;
  targetProjectId?: string;
  confirmOverwrite: boolean;
}) {
  const backup = persistentStore.cloudBackups.find(
    (b) => b.ownerId === params.ownerId && b.id === params.backupId
  );
  if (!backup) throw new Error('Backup not found.');
  if (backup.resourceType !== 'database_project' || backup.format !== 'json') {
    throw new Error('Direct one-click restore supports JSON database_project backups. Download SQL/CSV or storage/vector archives to import externally.');
  }
  if (sha256Hex(backup.payloadText) !== backup.checksumSha256) {
    throw new Error('Backup integrity check failed.');
  }
  const parsed = JSON.parse(backup.payloadText);
  let targetId = params.targetProjectId;
  if (!targetId) {
    const created = await createDatabaseProjectDurable({
      ownerId: params.ownerId,
      name: `${backup.resourceName} Restored`,
    });
    targetId = created.project.id;
  }
  const imported = await importProjectData({
    ownerId: params.ownerId,
    projectId: targetId,
    payload: parsed,
    confirmOverwrite: params.confirmOverwrite,
  });
  backup.status = 'restored';
  backup.restoreTestedAtIso = new Date().toISOString();
  backup.restoreTestStatus = 'passed';
  void syncCloudBackupToSupabase(backup);
  persistStoreSoon();
  return { backupId: backup.id, targetProjectId: targetId, ...imported };
}

export function sanitizeMigrationJob(j: ServerMigrationJob) {
  return {
    id: j.id,
    ownerId: j.ownerId,
    sourceProjectId: j.sourceProjectId,
    sourceProjectName: j.sourceProjectName,
    destinationProvider: j.destinationProvider,
    destinationHost: j.destinationHost,
    hasEncryptedCredentials: Boolean(j.encryptedDestinationCreds),
    status: j.status,
    progressPercent: j.progressPercent,
    checksumSha256: j.checksumSha256,
    report: j.report,
    errorMessage: j.errorMessage,
    createdAtIso: j.createdAtIso,
    updatedAtIso: j.updatedAtIso,
  };
}

export function createMigrationJob(params: {
  ownerId: string;
  sourceProjectId: string;
  destinationProvider: string;
  destinationHost: string;
  destinationCredentials?: string;
}): ServerMigrationJob {
  const source = getProjectForOwner(params.ownerId, params.sourceProjectId);
  if (!source) throw new Error('Source database project not found.');
  const host = String(params.destinationHost || '').trim();
  if (!host || /\s/.test(host)) throw new Error('Valid destination host is required.');
  const now = new Date().toISOString();
  const job: ServerMigrationJob = {
    id: newId('mig'),
    ownerId: params.ownerId,
    sourceProjectId: source.id,
    sourceProjectName: source.name,
    destinationProvider: String(params.destinationProvider || 'postgresql').trim().slice(0, 64),
    destinationHost: host.slice(0, 128),
    encryptedDestinationCreds: params.destinationCredentials
      ? encryptSecret(params.destinationCredentials)
      : undefined,
    status: 'pending',
    progressPercent: 0,
    report: {},
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.migrationJobs.unshift(job);
  void syncMigrationJobToSupabase(job);
  persistStoreSoon();
  return job;
}

export async function runMigrationJobVerification(ownerId: string, jobId: string) {
  const job = persistentStore.migrationJobs.find((j) => j.ownerId === ownerId && j.id === jobId);
  if (!job) throw new Error('Migration job not found.');
  const sqlExport = await exportProjectData(ownerId, job.sourceProjectId, 'sql');
  const tables = persistentStore.dbTables.filter(
    (t) => t.ownerId === ownerId && t.projectId === job.sourceProjectId
  );
  const totalRows = tables.reduce((acc, t) => acc + t.rowCount, 0);
  job.status = 'completed';
  job.progressPercent = 100;
  job.checksumSha256 = sqlExport.checksumSha256;
  job.report = {
    mode: 'validated_export_bundle',
    note: 'External direct PostgreSQL wire-level push requires reachable destination credentials and pg_restore/network access. Migration bundle checksum verified and ready for destination import.',
    tablesExported: tables.length,
    rowsExported: totalRows,
    sizeBytes: Buffer.byteLength(sqlExport.content, 'utf8'),
    checksumSha256: sqlExport.checksumSha256,
    completedAtIso: new Date().toISOString(),
  };
  job.updatedAtIso = new Date().toISOString();
  void syncMigrationJobToSupabase(job);
  persistStoreSoon();
  return sanitizeMigrationJob(job);
}

// ---------------------------------------------------------------------------
// Scheduled Account Deletion (24–48h Grace Window + Cancel + Idempotent Wipe)
// ---------------------------------------------------------------------------

export function getLatestDeletionJob(ownerId: string): ServerAccountDeletionJob | null {
  return (
    persistentStore.accountDeletionJobs
      .filter((j) => j.ownerId === ownerId)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))[0] || null
  );
}

export function scheduleAccountDeletion(params: {
  ownerId: string;
  userEmail: string;
  graceHours?: number;
  reason?: string;
}): ServerAccountDeletionJob {
  const existing = persistentStore.accountDeletionJobs.find(
    (j) => j.ownerId === params.ownerId && j.status === 'scheduled'
  );
  if (existing) return existing;

  const graceHours = Math.min(Math.max(Math.round(Number(params.graceHours) || 48), 24), 48);
  const now = new Date();
  const scheduledFor = new Date(now.getTime() + graceHours * 3600 * 1000);
  const job: ServerAccountDeletionJob = {
    id: newId('del'),
    ownerId: params.ownerId,
    userEmail: params.userEmail,
    status: 'scheduled',
    graceHours,
    scheduledForIso: scheduledFor.toISOString(),
    reason: params.reason ? String(params.reason).slice(0, 300) : undefined,
    billingRecordsRetained: true,
    summary: {},
    createdAtIso: now.toISOString(),
    updatedAtIso: now.toISOString(),
  };
  persistentStore.accountDeletionJobs.push(job);
  void syncAccountDeletionJobToSupabase(job);
  persistStoreSoon();
  return job;
}

export function cancelScheduledAccountDeletion(ownerId: string): ServerAccountDeletionJob | null {
  const job = persistentStore.accountDeletionJobs.find(
    (j) => j.ownerId === ownerId && j.status === 'scheduled'
  );
  if (!job) return null;
  job.status = 'cancelled';
  job.cancelledAtIso = new Date().toISOString();
  job.updatedAtIso = job.cancelledAtIso;
  void syncAccountDeletionJobToSupabase(job);
  persistStoreSoon();
  return job;
}

export async function executeAccountDeletionJob(ownerId: string): Promise<{
  completed: boolean;
  summary: Record<string, unknown>;
}> {
  const job = persistentStore.accountDeletionJobs.find(
    (j) => j.ownerId === ownerId && j.status === 'scheduled'
  );
  // Idempotent: if already completed, return cleanly
  const alreadyDone = persistentStore.accountDeletionJobs.find(
    (j) => j.ownerId === ownerId && j.status === 'completed'
  );
  if (!job && alreadyDone) {
    return { completed: true, summary: alreadyDone.summary };
  }

  // Delete all cloud resources for owner
  const ownerProjects = persistentStore.dbProjects.filter((p) => p.ownerId === ownerId);
  const dbProjectsRemoved = ownerProjects.length;
  for (const p of ownerProjects) {
    await closeProjectPgPool(p.id);
  }
  persistentStore.dbProjects = persistentStore.dbProjects.filter((p) => p.ownerId !== ownerId);
  persistentStore.dbTables = persistentStore.dbTables.filter((t) => t.ownerId !== ownerId);

  const dbApiKeysRevoked = persistentStore.dbApiKeys.filter((k) => k.ownerId === ownerId).length;
  persistentStore.dbApiKeys = persistentStore.dbApiKeys.filter((k) => k.ownerId !== ownerId);
  persistentStore.dbApiLogs = persistentStore.dbApiLogs.filter((l) => l.ownerId !== ownerId);

  const objectsToRemove = persistentStore.storageObjects.filter((o) => o.ownerId === ownerId);
  for (const o of objectsToRemove) {
    try {
      const fullPath = resolveSafeDiskPath(o.storageKey);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // ignore missing file
    }
  }
  persistentStore.storageObjects = persistentStore.storageObjects.filter((o) => o.ownerId !== ownerId);
  persistentStore.storageBuckets = persistentStore.storageBuckets.filter((b) => b.ownerId !== ownerId);

  persistentStore.realtimeChannels = persistentStore.realtimeChannels.filter((c) => c.ownerId !== ownerId);
  persistentStore.realtimeEvents = persistentStore.realtimeEvents.filter((e) => e.ownerId !== ownerId);
  persistentStore.edgeFunctions = persistentStore.edgeFunctions.filter((f) => f.ownerId !== ownerId);
  persistentStore.edgeFunctionLogs = persistentStore.edgeFunctionLogs.filter((l) => l.ownerId !== ownerId);
  persistentStore.vectorCollections = persistentStore.vectorCollections.filter((c) => c.ownerId !== ownerId);
  persistentStore.vectorEmbeddings = persistentStore.vectorEmbeddings.filter((e) => e.ownerId !== ownerId);

  const connectorsRemoved =
    persistentStore.connectorInstallations.filter((c) => c.ownerId === ownerId).length +
    persistentStore.customConnectors.filter((c) => c.ownerId === ownerId).length;
  persistentStore.connectorInstallations = persistentStore.connectorInstallations.filter((c) => c.ownerId !== ownerId);
  persistentStore.customConnectors = persistentStore.customConnectors.filter((c) => c.ownerId !== ownerId);

  persistentStore.cloudBackups = persistentStore.cloudBackups.filter((b) => b.ownerId !== ownerId);
  persistentStore.migrationJobs = persistentStore.migrationJobs.filter((m) => m.ownerId !== ownerId);
  persistentStore.mcpAuditLogs = persistentStore.mcpAuditLogs.filter((l) => l.ownerId !== ownerId);

  // Purge durable database cloud tables for owner in Supabase (retaining billing)
  await purgeOwnerPlatformDataInSupabase(ownerId);

  // Revoke all sessions + core Varkyro user/email data while keeping legal billing records
  const sessionsRevoked = revokeAllUserSessions(ownerId);
  const coreResult = deleteAndAnonymizeUserAccount(ownerId);

  const billingRetainedCount =
    persistentStore.billingPaymentsStore.filter((p) => p.ownerId === ownerId).length +
    persistentStore.billingInvoicesStore.filter((i) => i.ownerId === ownerId).length;

  const summary = {
    dbProjectsRemoved,
    dbApiKeysRevoked,
    storageObjectsRemoved: objectsToRemove.length,
    connectorsRemoved,
    sessionsRevoked,
    billingRecordsRetained: billingRetainedCount,
    coreAnonymized: coreResult,
    completedAtIso: new Date().toISOString(),
  };

  if (job) {
    job.status = 'completed';
    job.completedAtIso = summary.completedAtIso;
    job.updatedAtIso = summary.completedAtIso;
    job.summary = summary;
    await syncAccountDeletionJobToSupabase(job);
  }
  persistStoreNow();
  return { completed: true, summary };
}

export async function processDueAccountDeletions(nowMs = Date.now()): Promise<number> {
  let processed = 0;
  const due = persistentStore.accountDeletionJobs.filter(
    (j) => j.status === 'scheduled' && new Date(j.scheduledForIso).getTime() <= nowMs
  );
  for (const job of due) {
    await executeAccountDeletionJob(job.ownerId);
    processed += 1;
  }
  return processed;
}

export { deleteCustomConnectorInSupabase, deleteDatabaseApiKeyInSupabase, syncDatabaseApiKeyToSupabase };

// ---------------------------------------------------------------------------
// MCP Server Tools & Audit Logging
// ---------------------------------------------------------------------------

export interface McpToolDefinition {
  name: string;
  description: string;
  scopeRequired: DatabaseApiScope;
  oauthScope: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_public_platform_info',
    description: 'Return public VARKYRO EMAIL platform architecture, routes, and API separation policy.',
    scopeRequired: 'read',
    oauthScope: 'public:read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_projects',
    description: 'List active managed database projects for the authenticated workspace.',
    scopeRequired: 'read',
    oauthScope: 'projects:read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_project_details',
    description: 'Fetch metadata and storage usage for a database project (never returns passwords).',
    scopeRequired: 'read',
    oauthScope: 'projects:read',
    inputSchema: {
      type: 'object',
      required: ['projectId'],
      properties: { projectId: { type: 'string' } },
    },
  },
  {
    name: 'list_tables',
    description: 'List all tables inside a database project.',
    scopeRequired: 'read',
    oauthScope: 'database:read',
    inputSchema: {
      type: 'object',
      required: ['projectId'],
      properties: { projectId: { type: 'string' } },
    },
  },
  {
    name: 'get_table_schema',
    description: 'Inspect columns and row count for a specific table.',
    scopeRequired: 'read',
    oauthScope: 'database:read',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'tableName'],
      properties: { projectId: { type: 'string' }, tableName: { type: 'string' } },
    },
  },
  {
    name: 'create_table',
    description: 'Create a new table in a database project (requires write scope).',
    scopeRequired: 'write',
    oauthScope: 'database:write',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'tableName', 'columns'],
      properties: {
        projectId: { type: 'string' },
        tableName: { type: 'string' },
        columns: { type: 'array' },
      },
    },
  },
  {
    name: 'query_database',
    description: 'Execute a safe SQL query against a database project. Write queries require write scope.',
    scopeRequired: 'read',
    oauthScope: 'database:read',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'sql'],
      properties: { projectId: { type: 'string' }, sql: { type: 'string' } },
    },
  },
  {
    name: 'search_files',
    description: 'Search stored objects across buckets by filename or path substring.',
    scopeRequired: 'read',
    oauthScope: 'storage:read',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, bucketId: { type: 'string' } },
    },
  },
  {
    name: 'upload_file',
    description: 'Upload a base64-encoded file into an authorized storage bucket (requires write scope).',
    scopeRequired: 'write',
    oauthScope: 'storage:write',
    inputSchema: {
      type: 'object',
      required: ['bucketId', 'fileName', 'contentBase64'],
      properties: {
        bucketId: { type: 'string' },
        fileName: { type: 'string' },
        mimeType: { type: 'string' },
        contentBase64: { type: 'string' },
      },
    },
  },
  {
    name: 'download_file',
    description: 'Download an authorized storage object as base64 content.',
    scopeRequired: 'read',
    oauthScope: 'storage:read',
    inputSchema: {
      type: 'object',
      required: ['objectId'],
      properties: { objectId: { type: 'string' } },
    },
  },
  {
    name: 'get_storage_usage',
    description: 'Return storage bucket counts and bytes used.',
    scopeRequired: 'read',
    oauthScope: 'storage:read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'run_edge_function',
    description: 'Execute an active Edge Function inside the isolated sandbox (requires write scope).',
    scopeRequired: 'write',
    oauthScope: 'edge:invoke',
    inputSchema: {
      type: 'object',
      required: ['functionId'],
      properties: { functionId: { type: 'string' }, input: { type: 'object' } },
    },
  },
  {
    name: 'vector_search',
    description: 'Run similarity search against a Vector DB collection.',
    scopeRequired: 'read',
    oauthScope: 'vector:read',
    inputSchema: {
      type: 'object',
      required: ['collectionId', 'queryEmbedding'],
      properties: {
        collectionId: { type: 'string' },
        queryEmbedding: { type: 'array' },
        topK: { type: 'number' },
        metadataFilter: { type: 'object' },
      },
    },
  },
  {
    name: 'get_database_usage',
    description: 'Return independent Email vs Database Cloud usage metrics.',
    scopeRequired: 'read',
    oauthScope: 'usage:read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_backups',
    description: 'List backups for the authenticated workspace.',
    scopeRequired: 'read',
    oauthScope: 'backups:read',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_backup',
    description: 'Create a verified backup snapshot of a database project, bucket, or vector collection (requires write scope).',
    scopeRequired: 'write',
    oauthScope: 'backups:write',
    inputSchema: {
      type: 'object',
      required: ['resourceType', 'resourceId'],
      properties: {
        resourceType: { type: 'string' },
        resourceId: { type: 'string' },
        format: { type: 'string' },
      },
    },
  },
];

export function recordMcpAudit(entry: Omit<ServerMcpAuditLog, 'id' | 'createdAtIso'>): void {
  const logRec: ServerMcpAuditLog = {
    id: newId('mcp'),
    ...entry,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.mcpAuditLogs.unshift(logRec);
  if (persistentStore.mcpAuditLogs.length > 500) persistentStore.mcpAuditLogs.length = 500;
  void syncMcpAuditLogToSupabase(logRec);
  persistStoreSoon();
}
