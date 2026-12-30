import { persistentStore, type DatabaseApiScope } from '../store.ts';
import {
  MCP_TOOLS,
  createCloudBackup,
  createDatabaseTable,
  executeSafeSql,
  getProjectForOwner,
  getServiceUsageSummary,
  invokeEdgeFunction,
  readStorageObjectBufferAsync,
  recordMcpAudit,
  sanitizeBackup,
  sanitizeDatabaseProject,
  searchVectorCollection,
  uploadStorageObjectDurable,
} from '../services/databaseCloudService.ts';
import { executeWithIsolation } from '../services/failureIsolation.ts';
import { PUBLIC_PLATFORM_INFO } from '../shared/contracts.ts';

/**
 * VARKYRO EMAIL — Unified Canonical MCP Tool Execution Layer
 * Single execution engine shared by `/mcp` (@modelcontextprotocol/sdk Streamable HTTP)
 * and `/api/v1/mcp` (legacy JSON-RPC 2.0 endpoint) so tool availability,
 * timeout/circuit-breaker isolation, and audit logging never drift.
 */

export interface CanonicalMcpInvocation {
  ownerId: string;
  toolName: string;
  args: Record<string, unknown>;
  allowWrite: boolean;
  apiKeyPrefix?: string;
  isAuthorized: (oauthScope: string, dbScope: DatabaseApiScope) => boolean;
}

export interface CanonicalMcpResult {
  status: 'ok' | 'denied' | 'error' | 'unknown_tool';
  output?: unknown;
  errorMessage?: string;
  requiredOauthScope?: string;
  requiredDbScope?: DatabaseApiScope;
}

export function resolveMcpToolEffectiveScopes(
  toolName: string,
  args: Record<string, unknown>
): { oauthScope: string; dbScope: DatabaseApiScope } | null {
  const def = MCP_TOOLS.find((t) => t.name === toolName);
  if (!def) return null;
  if (toolName === 'query_database' && !/^\s*SELECT\b/i.test(String(args.sql || ''))) {
    return { oauthScope: 'database:write', dbScope: 'write' };
  }
  return { oauthScope: def.oauthScope, dbScope: def.scopeRequired };
}

export async function runCanonicalMcpTool(
  invocation: CanonicalMcpInvocation
): Promise<CanonicalMcpResult> {
  const { ownerId, toolName, args, allowWrite, apiKeyPrefix, isAuthorized } = invocation;
  const scopes = resolveMcpToolEffectiveScopes(toolName, args);
  if (!scopes) {
    return {
      status: 'unknown_tool',
      errorMessage: `Unknown MCP tool: ${toolName}`,
    };
  }

  const started = Date.now();
  if (!isAuthorized(scopes.oauthScope, scopes.dbScope)) {
    recordMcpAudit({
      ownerId,
      apiKeyPrefix,
      toolName,
      scopeRequired: scopes.dbScope,
      status: 'denied',
      durationMs: Date.now() - started,
      detail: `Denied: requires ${scopes.oauthScope} / ${scopes.dbScope}`,
    });
    return {
      status: 'denied',
      requiredOauthScope: scopes.oauthScope,
      requiredDbScope: scopes.dbScope,
      errorMessage: `Forbidden: scope "${scopes.oauthScope}" (${scopes.dbScope}) is required for "${toolName}".`,
    };
  }

  try {
    const output =
      toolName === 'get_public_platform_info'
        ? PUBLIC_PLATFORM_INFO
        : await executeWithIsolation(
            'mcp',
            async () => executeCanonicalToolBody(ownerId, toolName, args, allowWrite),
            {
              timeoutMs: 8000,
              retries: 0,
              shouldCountFailure: (err) => {
                if (!(err instanceof Error)) return true;
                if (err.name === 'TimeoutError') return true;
                const msg = err.message.toLowerCase();
                if (
                  msg.includes('not found') ||
                  msg.includes('already exists') ||
                  msg.includes('no encrypted postgresql connection uri') ||
                  msg.includes('invalid') ||
                  msg.includes('missing') ||
                  msg.includes('forbidden') ||
                  msg.includes('required') ||
                  msg.includes('write operations') ||
                  msg.includes('read-only') ||
                  err.name === 'CloudConfigurationError'
                ) {
                  return false;
                }
                return true;
              },
            }
          );

    recordMcpAudit({
      ownerId,
      apiKeyPrefix,
      toolName,
      scopeRequired: scopes.dbScope,
      status: 'ok',
      durationMs: Date.now() - started,
    });
    return { status: 'ok', output };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Tool execution error.';
    recordMcpAudit({
      ownerId,
      apiKeyPrefix,
      toolName,
      scopeRequired: scopes.dbScope,
      status: 'error',
      durationMs: Date.now() - started,
      detail: msg.slice(0, 180),
    });
    return { status: 'error', errorMessage: msg };
  }
}

async function executeCanonicalToolBody(
  ownerId: string,
  toolName: string,
  args: Record<string, unknown>,
  allowWrite: boolean
): Promise<unknown> {
  switch (toolName) {
    case 'get_public_platform_info':
      return PUBLIC_PLATFORM_INFO;

    case 'list_projects':
      return persistentStore.dbProjects
        .filter((p) => p.ownerId === ownerId && p.status !== 'deleted')
        .map(sanitizeDatabaseProject);

    case 'get_project_details': {
      const proj = getProjectForOwner(ownerId, String(args.projectId || ''));
      if (!proj) throw new Error('Project not found.');
      return sanitizeDatabaseProject(proj);
    }

    case 'list_tables':
      return persistentStore.dbTables.filter(
        (t) => t.ownerId === ownerId && t.projectId === String(args.projectId || '')
      );

    case 'get_table_schema': {
      const table = persistentStore.dbTables.find(
        (t) =>
          t.ownerId === ownerId &&
          t.projectId === String(args.projectId || '') &&
          t.tableName === String(args.tableName || '').toLowerCase()
      );
      if (!table) throw new Error('Table not found.');
      return table;
    }

    case 'create_table':
      return createDatabaseTable({
        ownerId,
        projectId: String(args.projectId || ''),
        tableName: String(args.tableName || ''),
        columns: Array.isArray(args.columns) ? args.columns : [],
      });

    case 'query_database':
      return executeSafeSql({
        ownerId,
        projectId: String(args.projectId || ''),
        sql: String(args.sql || ''),
        allowWrite,
      });

    case 'search_files': {
      const q = String(args.query || '').toLowerCase();
      return persistentStore.storageObjects.filter(
        (o) =>
          o.ownerId === ownerId &&
          (!args.bucketId || o.bucketId === String(args.bucketId)) &&
          (!q || o.fileName.toLowerCase().includes(q) || o.objectPath.toLowerCase().includes(q))
      );
    }

    case 'upload_file':
      return uploadStorageObjectDurable({
        ownerId,
        bucketId: String(args.bucketId || ''),
        fileName: String(args.fileName || ''),
        mimeType: typeof args.mimeType === 'string' ? args.mimeType : undefined,
        contentBase64: String(args.contentBase64 || ''),
      });

    case 'download_file': {
      const obj = persistentStore.storageObjects.find(
        (o) => o.ownerId === ownerId && o.id === String(args.objectId || '')
      );
      if (!obj) throw new Error('Storage object not found.');
      const buf = await readStorageObjectBufferAsync(obj);
      if (!buf) throw new Error('Storage file bytes missing.');
      return {
        id: obj.id,
        fileName: obj.fileName,
        mimeType: obj.mimeType,
        sizeBytes: obj.sizeBytes,
        checksumSha256: obj.checksumSha256,
        contentBase64: buf.toString('base64'),
      };
    }

    case 'get_storage_usage': {
      const buckets = persistentStore.storageBuckets.filter((b) => b.ownerId === ownerId);
      return {
        bucketCount: buckets.length,
        totalBytes: buckets.reduce((acc, b) => acc + b.totalBytes, 0),
        objectCount: buckets.reduce((acc, b) => acc + b.objectCount, 0),
      };
    }

    case 'run_edge_function':
      return invokeEdgeFunction({
        ownerId,
        functionId: String(args.functionId || ''),
        input: args.input ?? {},
      });

    case 'vector_search':
      return searchVectorCollection({
        ownerId,
        collectionId: String(args.collectionId || ''),
        queryEmbedding: Array.isArray(args.queryEmbedding)
          ? args.queryEmbedding.filter((n): n is number => typeof n === 'number')
          : [],
        topK: typeof args.topK === 'number' ? args.topK : undefined,
        metadataFilter:
          args.metadataFilter && typeof args.metadataFilter === 'object' && !Array.isArray(args.metadataFilter)
            ? (args.metadataFilter as Record<string, unknown>)
            : undefined,
      });

    case 'get_database_usage':
      return getServiceUsageSummary(ownerId);

    case 'list_backups':
      return persistentStore.cloudBackups
        .filter((b) => b.ownerId === ownerId)
        .map(sanitizeBackup);

    case 'create_backup':
      return sanitizeBackup(
        await createCloudBackup({
          ownerId,
          resourceType: (args.resourceType as 'database_project' | 'storage_bucket' | 'vector_collection') || 'database_project',
          resourceId: String(args.resourceId || ''),
          format: args.format as 'json' | 'sql' | 'csv' | undefined,
        })
      );

    default:
      throw new Error(`Unsupported MCP tool: ${toolName}`);
  }
}
