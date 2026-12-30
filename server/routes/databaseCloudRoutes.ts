import type { Express, NextFunction, Request, Response } from 'express';
import {
  persistentStore,
  persistStoreSoon,
  type DatabaseApiScope,
  type ServerDatabaseApiKeyEntry,
} from '../store.ts';
import {
  CONNECTOR_CATALOG,
  CloudConfigurationError,
  ConnectorAuthError,
  MCP_TOOLS,
  assertSafeConnectorUrl,
  assertSafeConnectorUrlWithDns,
  cancelScheduledAccountDeletion,
  cloneDatabaseProject,
  connectCatalogConnectorDurable,
  countRealtimeConnectionsForOwner,
  createCloudBackup,
  createCustomConnector,
  createDatabaseApiKey,
  createDatabaseProjectDurable,
  createDatabaseTable,
  createMigrationJob,
  createRealtimeChannel,
  createSignedStorageToken,
  createStorageBucket,
  createVectorCollection,
  decryptSecret,
  deleteCustomConnectorInSupabase,
  deleteDatabaseApiKeyInSupabase,
  deleteDatabaseProject,
  deleteStorageObjectDurable,
  disconnectCatalogConnector,
  executeAccountDeletionJob,
  executeSafeSql,
  exportProjectData,
  findActiveDatabaseApiKey,
  getLatestDeletionJob,
  getProjectForOwner,
  getServiceUsageSummary,
  hasDatabaseScope,
  importProjectData,
  invokeEdgeFunction,
  logDatabaseApiRequest,
  processDueAccountDeletions,
  publishRealtimeEvent,
  readStorageObjectBufferAsync,
  registerRealtimeSubscriber,
  restoreCloudBackup,
  runMigrationJobVerification,
  sanitizeBackup,
  sanitizeConnectorInstallation,
  sanitizeCustomConnector,
  sanitizeDatabaseApiKey,
  sanitizeDatabaseProject,
  sanitizeEdgeFunction,
  sanitizeMigrationJob,
  scheduleAccountDeletion,
  searchVectorCollection,
  setCatalogConnectorEnabledDurable,
  setCustomConnectorEnabledDurable,
  sha256Hex,
  syncDatabaseApiKeyToSupabase,
  testRestoreCloudBackup,
  testSafeConnectorEndpoint,
  unregisterRealtimeSubscriber,
  uploadStorageObjectDurable,
  upsertEdgeFunction,
  upsertVectorEmbedding,
  verifyDatabaseProjectConnectivity,
  verifySignedStorageToken,
} from '../services/databaseCloudService.ts';
import {
  redactConnectorSecret,
  verifyConnectorCredentials,
} from '../services/connectorAuthVerifier.ts';
import { findUserByUid, verifyPasswordAndUpgradeIfNeeded } from '../services/authService.ts';
import { runCanonicalMcpTool } from '../mcp/canonicalExecutor.ts';

export interface DatabaseCloudRouteDeps {
  resolveCallerSession: (req: Request, res: Response, next: NextFunction) => Promise<void> | void;
  extractBearerToken: (req: Request) => string | null;
  parseCookies: (req: Request) => Record<string, string>;
  sessionCookieName: string;
  checkRateLimit: (key: string, maxPerMin: number) => boolean;
}

export function registerDatabaseCloudRoutes(app: Express, deps: DatabaseCloudRouteDeps): void {
  const {
    resolveCallerSession,
    extractBearerToken,
    parseCookies,
    sessionCookieName,
    checkRateLimit,
  } = deps;

  /**
   * Strict Database API authentication middleware:
   * - Accepts Database API keys (`vk_db_live_*` / `vk_db_test_*`)
   * - Accepts HttpOnly cookie session (or session bearer via resolveCallerSession)
   * - STRICTLY REJECTS Email API keys (`vk_live_*` / `vk_test_*`) with HTTP 403 (`wrong_api_system`)
   */
  const resolveDatabaseApiCaller = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const started = Date.now();
    const bearer = extractBearerToken(req);
    const cookies = parseCookies(req);
    const cookieToken = typeof cookies[sessionCookieName] === 'string' ? cookies[sessionCookieName].trim() : '';
    const token = bearer || (cookieToken.length >= 6 ? cookieToken : null);

    if (!token) {
      res.status(401).json({
        error: 'Database API key (vk_db_...) or authenticated Varkyro session required.',
        code: 'auth_required',
      });
      return;
    }

    // Strict separation: Email API keys must NEVER access Database Cloud or MCP endpoints.
    if (token.startsWith('vk_') && !token.startsWith('vk_db_')) {
      res.status(403).json({
        error:
          'Email API keys (vk_live_.../vk_test_...) cannot access Database Cloud or MCP endpoints. Create a separate Database API key (vk_db_...).',
        code: 'wrong_api_system',
      });
      return;
    }

    if (token.startsWith('vk_db_')) {
      const entry = findActiveDatabaseApiKey(token);
      if (!entry) {
        res.status(401).json({
          error: 'Invalid or revoked Database API key.',
          code: 'invalid_database_api_key',
        });
        return;
      }
      if (!checkRateLimit(`dbkey:${entry.id}`, entry.rateLimitRpm)) {
        res.status(429).json({
          error: 'Rate limit exceeded for this Database API key.',
          code: 'rate_limit_exceeded',
        });
        return;
      }
      entry.lastUsedAtIso = new Date().toISOString();
      res.locals.workspaceUid = entry.ownerId;
      res.locals.workspaceEmail = `db-api-key:${entry.prefix}`;
      res.locals.dbApiKeyEntry = entry;
      res.locals.isAdmin = false;
      persistStoreSoon();

      res.on('finish', () => {
        const segment = req.path.split('/')[4] || 'database';
        const svc =
          segment === 'storage' ||
          segment === 'realtime' ||
          segment === 'backups' ||
          segment === 'connectors'
            ? segment
            : segment === 'api-keys'
            ? 'api_keys'
            : segment === 'functions'
            ? 'edge_functions'
            : segment === 'vector'
            ? 'vector_db'
            : 'database';
        logDatabaseApiRequest({
          ownerId: entry.ownerId,
          apiKeyPrefix: entry.prefix,
          service: svc,
          method: req.method,
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - started,
        });
      });

      next();
      return;
    }

    await resolveCallerSession(req, res, next);
  };

  const getOwner = (res: Response): string => String(res.locals.workspaceUid || '');
  const getDbKey = (res: Response): ServerDatabaseApiKeyEntry | undefined =>
    res.locals.dbApiKeyEntry as ServerDatabaseApiKeyEntry | undefined;

  const ensureScope = (res: Response, scope: DatabaseApiScope): boolean => {
    const key = getDbKey(res);
    if (!hasDatabaseScope(key, scope)) {
      res.status(403).json({
        error: `Database API key lacks required "${scope}" scope.`,
        code: 'insufficient_scope',
      });
      return false;
    }
    return true;
  };

  const ensureProjectAllowed = (res: Response, projectId: string): boolean => {
    const key = getDbKey(res);
    if (key && key.projectIds.length > 0 && !key.projectIds.includes(projectId)) {
      res.status(403).json({
        error: 'Database API key is not authorized for this project.',
        code: 'project_scope_denied',
      });
      return false;
    }
    return true;
  };

  const safeDownloadFileName = (raw: string, fallback = 'download.bin'): string => {
    const base = String(raw || '').split(/[\\/]/).pop() || '';
    const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 120);
    return cleaned || fallback;
  };

  const ACTIVE_DOWNLOAD_MIME_RE =
    /^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/javascript|application\/javascript|text\/xml|application\/xml)(?:;|$)/i;

  const resolveSafeDownloadMimeType = (rawMime?: string): string => {
    const clean = String(rawMime || '').trim().toLowerCase();
    if (!clean || ACTIVE_DOWNLOAD_MIME_RE.test(clean)) {
      return 'application/octet-stream';
    }
    return clean;
  };

  // =========================================================================
  // 1. Separate Database API Keys & Usage
  // =========================================================================

  app.get('/api/v1/db/api-keys', resolveCallerSession, (req: Request, res: Response) => {
    void req;
    const ownerId = getOwner(res);
    const keys = persistentStore.dbApiKeys
      .filter((k) => k.ownerId === ownerId)
      .map(sanitizeDatabaseApiKey);
    res.json({ keys, prefixScheme: 'vk_db_live_ / vk_db_test_' });
  });

  app.post('/api/v1/db/api-keys', resolveCallerSession, (req: Request, res: Response) => {
    try {
      const ownerId = getOwner(res);
      const created = createDatabaseApiKey({
        ownerId,
        name: req.body?.name,
        environment: req.body?.environment,
        scopes: req.body?.scopes,
        projectIds: req.body?.projectIds,
        services: req.body?.services,
        rateLimitRpm: req.body?.rateLimitRpm,
      });
      res.status(201).json({
        key: created.key,
        apiKey: created.rawKey, // Shown once only
        warning: 'Copy this Database API key now. It will never be shown again.',
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create Database API key.' });
    }
  });

  app.post('/api/v1/db/api-keys/:id/revoke', resolveCallerSession, (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const entry = persistentStore.dbApiKeys.find(
      (k) => k.ownerId === ownerId && k.id === req.params.id
    );
    if (!entry) {
      res.status(404).json({ error: 'Database API key not found.' });
      return;
    }
    entry.status = 'revoked';
    entry.revokedAtIso = new Date().toISOString();
    void syncDatabaseApiKeyToSupabase(entry);
    persistStoreSoon();
    res.json({ key: sanitizeDatabaseApiKey(entry) });
  });

  app.post('/api/v1/db/api-keys/:id/regenerate', resolveCallerSession, (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const oldEntry = persistentStore.dbApiKeys.find(
      (k) => k.ownerId === ownerId && k.id === req.params.id
    );
    if (!oldEntry) {
      res.status(404).json({ error: 'Database API key not found.' });
      return;
    }
    oldEntry.status = 'revoked';
    oldEntry.revokedAtIso = new Date().toISOString();
    void syncDatabaseApiKeyToSupabase(oldEntry);
    const regenerated = createDatabaseApiKey({
      ownerId,
      name: oldEntry.name,
      environment: oldEntry.environment,
      scopes: oldEntry.scopes,
      projectIds: oldEntry.projectIds,
      services: oldEntry.services,
      rateLimitRpm: oldEntry.rateLimitRpm,
    });
    res.status(201).json({
      revokedKeyId: oldEntry.id,
      key: regenerated.key,
      apiKey: regenerated.rawKey,
    });
  });

  app.delete('/api/v1/db/api-keys/:id', resolveCallerSession, (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const idx = persistentStore.dbApiKeys.findIndex(
      (k) => k.ownerId === ownerId && k.id === req.params.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Database API key not found.' });
      return;
    }
    persistentStore.dbApiKeys.splice(idx, 1);
    void deleteDatabaseApiKeyInSupabase(req.params.id, ownerId);
    persistStoreSoon();
    res.json({ deleted: true, id: req.params.id });
  });

  app.get('/api/v1/db/api-logs', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    void req;
    const ownerId = getOwner(res);
    const logs = persistentStore.dbApiLogs.filter((l) => l.ownerId === ownerId).slice(0, 100);
    res.json({ logs });
  });

  app.get('/api/v1/db/usage', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const period = typeof req.query.period === 'string' ? req.query.period : undefined;
    res.json(getServiceUsageSummary(ownerId, period));
  });

  // =========================================================================
  // 2. Database Projects, Tables, Safe SQL Runner, Export/Import/Clone
  // =========================================================================

  app.get('/api/v1/db/projects', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const key = getDbKey(res);
    const projects = persistentStore.dbProjects
      .filter((p) => {
        if (p.ownerId !== ownerId || p.status === 'deleted') return false;
        if (key && key.projectIds.length > 0 && !key.projectIds.includes(p.id)) return false;
        return true;
      })
      .map(sanitizeDatabaseProject);
    res.json({ projects });
  });

  app.post('/api/v1/db/projects', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const result = await createDatabaseProjectDurable({
        ownerId: getOwner(res),
        name: req.body?.name,
        region: req.body?.region,
        computeTier: req.body?.computeTier,
      });
      res.status(201).json({ project: result.project, provisioning: result.provisioning });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create project.' });
    }
  });

  app.post('/api/v1/db/projects/:id/verify-connectivity', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const result = await verifyDatabaseProjectConnectivity(getOwner(res), req.params.id);
      res.status(result.ok ? 200 : 503).json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Database project not found.' });
    }
  });

  app.get('/api/v1/db/projects/:id', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    const project = getProjectForOwner(getOwner(res), req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Database project not found.' });
      return;
    }
    const tables = persistentStore.dbTables.filter(
      (t) => t.ownerId === getOwner(res) && t.projectId === project.id
    );
    res.json({
      project: sanitizeDatabaseProject(project),
      tables,
      connectionHint: {
        host: project.connectionHost,
        port: project.connectionPort,
        database: project.databaseName,
        sslMode: 'require',
        note: 'Passwords are never exposed through API responses.',
      },
    });
  });

  app.delete('/api/v1/db/projects/:id', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const result = await deleteDatabaseProject(
        getOwner(res),
        req.params.id,
        String(req.body?.confirmName || req.query.confirmName || '')
      );
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete project.' });
    }
  });

  app.get('/api/v1/db/projects/:id/tables', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    const project = getProjectForOwner(getOwner(res), req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Database project not found.' });
      return;
    }
    const tables = persistentStore.dbTables.filter(
      (t) => t.ownerId === getOwner(res) && t.projectId === project.id
    );
    res.json({ tables });
  });

  app.post('/api/v1/db/projects/:id/tables', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const table = await createDatabaseTable({
        ownerId: getOwner(res),
        projectId: req.params.id,
        tableName: req.body?.tableName,
        columns: Array.isArray(req.body?.columns) ? req.body.columns : [],
      });
      res.status(201).json({ table });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create table.' });
    }
  });

  app.post('/api/v1/db/projects/:id/query', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const result = await executeSafeSql({
        ownerId: getOwner(res),
        projectId: req.params.id,
        sql: String(req.body?.sql || ''),
        allowWrite: hasDatabaseScope(getDbKey(res), 'write'),
      });
      res.json(result);
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      const msg = err instanceof Error ? err.message : 'SQL execution error.';
      const status = /write scope required/i.test(msg) ? 403 : 400;
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/v1/db/projects/:id/export', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const format =
        req.query.format === 'sql' || req.query.format === 'csv' ? req.query.format : 'json';
      const exported = await exportProjectData(getOwner(res), req.params.id, format);
      res.setHeader('Content-Type', exported.mimeType);
      res.setHeader('X-Content-SHA256', exported.checksumSha256);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeDownloadFileName(exported.fileName, 'project-export.json')}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(exported.content);
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Export failed.' });
    }
  });

  app.post('/api/v1/db/projects/:id/import', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const result = await importProjectData({
        ownerId: getOwner(res),
        projectId: req.params.id,
        payload: req.body?.payload || req.body,
        confirmOverwrite: req.body?.confirmOverwrite === true,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Import failed.' });
    }
  });

  app.post('/api/v1/db/projects/:id/clone', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (!ensureProjectAllowed(res, req.params.id)) return;
    try {
      const cloned = await cloneDatabaseProject(getOwner(res), req.params.id, req.body?.name);
      res.status(201).json({ project: cloned });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Clone failed.' });
    }
  });

  // =========================================================================
  // 3. Storage Buckets, Objects & Signed Expiring Downloads
  // =========================================================================

  app.get('/api/v1/db/storage/buckets', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      buckets: persistentStore.storageBuckets.filter((b) => b.ownerId === ownerId),
    });
  });

  app.post('/api/v1/db/storage/buckets', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const bucket = createStorageBucket({
        ownerId: getOwner(res),
        name: req.body?.name,
        projectId: req.body?.projectId,
        visibility: req.body?.visibility,
        maxFileSizeBytes: req.body?.maxFileSizeBytes,
      });
      res.status(201).json({ bucket });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create bucket.' });
    }
  });

  app.get('/api/v1/db/storage/buckets/:id/objects', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const bucket = persistentStore.storageBuckets.find(
      (b) => b.ownerId === ownerId && b.id === req.params.id
    );
    if (!bucket) {
      res.status(404).json({ error: 'Storage bucket not found.' });
      return;
    }
    const objects = persistentStore.storageObjects.filter(
      (o) => o.ownerId === ownerId && o.bucketId === bucket.id
    );
    res.json({ bucket, objects });
  });

  app.post('/api/v1/db/storage/buckets/:id/objects', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const obj = await uploadStorageObjectDurable({
        ownerId: getOwner(res),
        bucketId: req.params.id,
        fileName: req.body?.fileName,
        objectPath: req.body?.objectPath,
        mimeType: req.body?.mimeType,
        contentBase64: req.body?.contentBase64,
        metadata: req.body?.metadata,
        fetchFn: req.app.locals.objectStorageFetch,
      });
      res.status(201).json({ object: obj });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
    }
  });

  app.delete('/api/v1/db/storage/objects/:id', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const removed = await deleteStorageObjectDurable(
        getOwner(res),
        req.params.id,
        req.app.locals.objectStorageFetch
      );
      if (!removed) {
        res.status(404).json({ error: 'Storage object not found.' });
        return;
      }
      res.json({ deleted: true, id: req.params.id });
    } catch (err) {
      console.error('[Varkyro DB Storage Delete Error]', err instanceof Error ? err.message : 'delete_failed');
      res.status(500).json({ error: 'Failed to delete storage object.' });
    }
  });

  app.post('/api/v1/db/storage/objects/:id/signed-url', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const obj = persistentStore.storageObjects.find(
      (o) => o.ownerId === ownerId && o.id === req.params.id
    );
    if (!obj) {
      res.status(404).json({ error: 'Storage object not found.' });
      return;
    }
    const ttl = Number(req.body?.expiresInSec) || 300;
    const signed = createSignedStorageToken(obj.id, ownerId, ttl);
    res.json({
      url: `/api/v1/db/storage/signed/${signed.token}/download`,
      token: signed.token,
      expiresAtIso: signed.expiresAtIso,
    });
  });

  app.get('/api/v1/db/storage/signed/:token/download', async (req: Request, res: Response) => {
    const verified = verifySignedStorageToken(req.params.token);
    if (!verified) {
      res.status(403).json({ error: 'Signed download URL is invalid or expired.' });
      return;
    }
    const obj = persistentStore.storageObjects.find(
      (o) => o.ownerId === verified.ownerId && o.id === verified.objectId
    );
    if (!obj) {
      res.status(404).json({ error: 'Storage object not found.' });
      return;
    }
    const buf = await readStorageObjectBufferAsync(obj, req.app.locals.objectStorageFetch);
    if (!buf) {
      res.status(404).json({ error: 'Storage file bytes missing.' });
      return;
    }
    res.setHeader('Content-Type', resolveSafeDownloadMimeType(obj.mimeType));
    res.setHeader('X-Content-SHA256', obj.checksumSha256);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeDownloadFileName(obj.fileName, 'object.bin')}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  });

  app.get('/api/v1/db/storage/buckets/:id/export', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const bucket = persistentStore.storageBuckets.find(
      (b) => b.ownerId === ownerId && b.id === req.params.id
    );
    if (!bucket) {
      res.status(404).json({ error: 'Storage bucket not found.' });
      return;
    }
    const objects = persistentStore.storageObjects.filter(
      (o) => o.ownerId === ownerId && o.bucketId === bucket.id
    );
    res.json({
      bucket,
      objectCount: objects.length,
      manifest: objects.map((o) => ({
        id: o.id,
        objectPath: o.objectPath,
        fileName: o.fileName,
        mimeType: o.mimeType,
        sizeBytes: o.sizeBytes,
        checksumSha256: o.checksumSha256,
        createdAtIso: o.createdAtIso,
      })),
    });
  });

  // =========================================================================
  // 4. Realtime Channels & Live SSE Streaming
  // =========================================================================

  app.get('/api/v1/db/realtime/channels', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      channels: persistentStore.realtimeChannels.filter((c) => c.ownerId === ownerId),
      activeConnections: countRealtimeConnectionsForOwner(ownerId),
    });
  });

  app.post('/api/v1/db/realtime/channels', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const channel = createRealtimeChannel({
        ownerId: getOwner(res),
        name: req.body?.name,
        projectId: req.body?.projectId,
        visibility: req.body?.visibility,
      });
      res.status(201).json({ channel });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create channel.' });
    }
  });

  app.post('/api/v1/db/realtime/channels/:id/publish', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const out = publishRealtimeEvent({
        ownerId: getOwner(res),
        channelId: req.params.id,
        eventType: req.body?.eventType || 'message',
        payload: req.body?.payload || {},
      });
      res.status(201).json(out);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Publish failed.' });
    }
  });

  app.get('/api/v1/db/realtime/stats', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      activeConnections: countRealtimeConnectionsForOwner(ownerId),
      channelsCount: persistentStore.realtimeChannels.filter((c) => c.ownerId === ownerId).length,
      recentEvents: persistentStore.realtimeEvents.filter((e) => e.ownerId === ownerId).slice(0, 30),
    });
  });

  app.get('/api/v1/db/realtime/stream', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const channelId = String(req.query.channelId || '');
    const channel = persistentStore.realtimeChannels.find(
      (c) => c.ownerId === ownerId && c.id === channelId
    );
    if (!channel) {
      res.status(404).json({ error: 'Realtime channel not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ channelId: channel.id, channelName: channel.name })}\n\n`);

    const subId = registerRealtimeSubscriber(ownerId, channel.id, res);
    req.on('close', () => {
      unregisterRealtimeSubscriber(subId);
    });
  });

  // =========================================================================
  // 5. Edge Functions (node:vm sandbox + encrypted secrets)
  // =========================================================================

  app.get('/api/v1/db/functions', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      functions: persistentStore.edgeFunctions
        .filter((f) => f.ownerId === ownerId)
        .map(sanitizeEdgeFunction),
      runtimeNote:
        'Local development runtime executes inside an isolated node:vm sandbox without require/fs/process. Production multi-tenant deployments should connect an isolated Deno/Firecracker runtime.',
    });
  });

  app.post('/api/v1/db/functions', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const fn = upsertEdgeFunction({
        ownerId: getOwner(res),
        name: req.body?.name,
        projectId: req.body?.projectId,
        codeSource: req.body?.codeSource,
        envVars: req.body?.envVars,
        timeoutMs: req.body?.timeoutMs,
        status: req.body?.status,
      });
      res.status(201).json({ function: sanitizeEdgeFunction(fn) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create function.' });
    }
  });

  app.post('/api/v1/db/functions/:id/deploy', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const fn = upsertEdgeFunction({
        id: req.params.id,
        ownerId: getOwner(res),
        name: req.body?.name,
        codeSource: req.body?.codeSource,
        envVars: req.body?.envVars,
        timeoutMs: req.body?.timeoutMs,
        status: req.body?.status,
      });
      res.json({ function: sanitizeEdgeFunction(fn) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Deploy failed.' });
    }
  });

  app.post('/api/v1/db/functions/:id/invoke', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const out = invokeEdgeFunction({
        ownerId: getOwner(res),
        functionId: req.params.id,
        input: req.body?.input ?? {},
      });
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invocation failed.' });
    }
  });

  app.get('/api/v1/db/functions/:id/logs', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const logs = persistentStore.edgeFunctionLogs
      .filter((l) => l.ownerId === ownerId && l.functionId === req.params.id)
      .slice(0, 100);
    res.json({ logs });
  });

  app.delete('/api/v1/db/functions/:id', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    const ownerId = getOwner(res);
    const idx = persistentStore.edgeFunctions.findIndex(
      (f) => f.ownerId === ownerId && f.id === req.params.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Edge function not found.' });
      return;
    }
    persistentStore.edgeFunctions.splice(idx, 1);
    persistentStore.edgeFunctionLogs = persistentStore.edgeFunctionLogs.filter(
      (l) => l.functionId !== req.params.id
    );
    persistStoreSoon();
    res.json({ deleted: true, id: req.params.id });
  });

  // =========================================================================
  // 6. Vector Database (real cosine / dot / euclidean search)
  // =========================================================================

  app.get('/api/v1/db/vector/collections', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      collections: persistentStore.vectorCollections.filter((c) => c.ownerId === ownerId),
    });
  });

  app.post('/api/v1/db/vector/collections', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const collection = createVectorCollection({
        ownerId: getOwner(res),
        name: req.body?.name,
        dimensions: Number(req.body?.dimensions),
        metric: req.body?.metric,
        indexType: req.body?.indexType,
        projectId: req.body?.projectId,
      });
      res.status(201).json({ collection });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create collection.' });
    }
  });

  app.post(
    '/api/v1/db/vector/collections/:id/embeddings',
    resolveDatabaseApiCaller,
    (req: Request, res: Response) => {
      if (!ensureScope(res, 'write')) return;
      try {
        const embedding = upsertVectorEmbedding({
          ownerId: getOwner(res),
          collectionId: req.params.id,
          externalId: req.body?.externalId,
          contentText: req.body?.contentText,
          embedding: req.body?.embedding,
          metadata: req.body?.metadata,
        });
        res.status(201).json({ embedding });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to insert embedding.' });
      }
    }
  );

  app.post(
    '/api/v1/db/vector/collections/:id/search',
    resolveDatabaseApiCaller,
    (req: Request, res: Response) => {
      if (!ensureScope(res, 'read')) return;
      try {
        const result = searchVectorCollection({
          ownerId: getOwner(res),
          collectionId: req.params.id,
          queryEmbedding: req.body?.queryEmbedding,
          topK: req.body?.topK,
          metadataFilter: req.body?.metadataFilter,
        });
        res.json(result);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Vector search failed.' });
      }
    }
  );

  app.get(
    '/api/v1/db/vector/collections/:id/export',
    resolveDatabaseApiCaller,
    (req: Request, res: Response) => {
      if (!ensureScope(res, 'read')) return;
      const ownerId = getOwner(res);
      const collection = persistentStore.vectorCollections.find(
        (c) => c.ownerId === ownerId && c.id === req.params.id
      );
      if (!collection) {
        res.status(404).json({ error: 'Vector collection not found.' });
        return;
      }
      const embeddings = persistentStore.vectorEmbeddings.filter(
        (e) => e.ownerId === ownerId && e.collectionId === collection.id
      );
      const payload = JSON.stringify({ collection, embeddings }, null, 2);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('X-Content-SHA256', sha256Hex(payload));
      res.send(payload);
    }
  );

  // =========================================================================
  // 7. Connectors Marketplace & Custom Connector Builder
  // =========================================================================

  app.get('/api/v1/db/connectors/catalog', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    res.json({ catalog: CONNECTOR_CATALOG });
  });

  app.get('/api/v1/db/connectors', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      installations: persistentStore.connectorInstallations
        .filter((c) => c.ownerId === ownerId)
        .map(sanitizeConnectorInstallation),
      customConnectors: persistentStore.customConnectors
        .filter((c) => c.ownerId === ownerId)
        .map(sanitizeCustomConnector),
    });
  });

  app.get('/api/v1/db/connectors/logs', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    const logs = persistentStore.dbApiLogs
      .filter((l) => l.ownerId === ownerId && l.service === 'connectors')
      .slice(0, 50);
    res.json({ logs });
  });

  app.post(
    '/api/v1/db/connectors/:provider/connect',
    resolveDatabaseApiCaller,
    async (req: Request, res: Response) => {
      if (!ensureScope(res, 'write')) return;
      const started = Date.now();
      const ownerId = getOwner(res);
      try {
        const result = await connectCatalogConnectorDurable({
          ownerId,
          provider: req.params.provider,
          secretToken: req.body?.secretToken,
          config: req.body?.config,
          fetchFn: req.app.locals.connectorVerifyFetch,
          lookupFn: req.app.locals.connectorDnsLookup,
        });
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/connectors/${req.params.provider}/connect`,
          statusCode: 200,
          durationMs: Date.now() - started,
        });
        res.json({
          installation: sanitizeConnectorInstallation(result.installation),
          verification: result.verification,
        });
      } catch (err) {
        const statusCode =
          err instanceof ConnectorAuthError ? 422 : err instanceof CloudConfigurationError ? 503 : 400;
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/connectors/${req.params.provider}/connect`,
          statusCode,
          durationMs: Date.now() - started,
        });
        if (err instanceof ConnectorAuthError) {
          res.status(422).json({
            error: err.message,
            code: err.code,
            installation: err.installation,
            verification: err.verification,
          });
          return;
        }
        if (err instanceof CloudConfigurationError) {
          res.status(503).json({ error: err.message, code: err.code });
          return;
        }
        res.status(400).json({ error: err instanceof Error ? err.message : 'Connection failed.' });
      }
    }
  );

  app.post(
    '/api/v1/db/connectors/:provider/test',
    resolveDatabaseApiCaller,
    async (req: Request, res: Response) => {
      if (!ensureScope(res, 'write')) return;
      const started = Date.now();
      const ownerId = getOwner(res);
      const item = persistentStore.connectorInstallations.find(
        (c) => c.ownerId === ownerId && c.provider === req.params.provider
      );
      if (item && item.config?.enabled === false) {
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/connectors/${req.params.provider}/test`,
          statusCode: 409,
          durationMs: Date.now() - started,
        });
        res.status(409).json({
          error: `Connector plugin "${req.params.provider}" is disabled. Enable it before testing.`,
          code: 'CONNECTOR_DISABLED',
        });
        return;
      }
      const catalog = CONNECTOR_CATALOG.find((c) => c.provider === req.params.provider);
      const customUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const decrypted = item?.encryptedCredentials ? decryptSecret(item.encryptedCredentials) || '' : '';

      try {
        // When testing a known catalog connector without an override URL, run the provider-specific verifier
        // so Gemini (x-goog-api-key), Anthropic (x-api-key), Notion (Notion-Version), GitHub (User-Agent), etc.
        // receive the exact headers they require.
        if (!customUrl && catalog && catalog.provider !== 'custom_rest') {
          const verification = await verifyConnectorCredentials({
            provider: catalog.provider,
            secretToken: decrypted,
            config: item?.config,
            assertSafeUrl: assertSafeConnectorUrl,
            assertSafeUrlAsync: (u) => assertSafeConnectorUrlWithDns(u, req.app.locals.connectorDnsLookup),
            fetchFn: req.app.locals.connectorVerifyFetch,
          });
          if (item) {
            item.lastTestedAtIso = new Date().toISOString();
            item.lastTestStatus = verification.ok ? 'ok' : 'failed';
            item.lastError = verification.ok ? undefined : redactConnectorSecret(verification.message, decrypted);
            if (verification.ok) item.status = 'connected';
            persistStoreSoon();
          }
          logDatabaseApiRequest({
            ownerId,
            apiKeyPrefix: getDbKey(res)?.prefix || 'session',
            service: 'connectors',
            method: 'POST',
            path: `/api/v1/db/connectors/${req.params.provider}/test`,
            statusCode: verification.ok ? 200 : 422,
            durationMs: Date.now() - started,
          });
          res.json({
            ok: verification.ok,
            status: verification.httpStatus,
            verifiedVia: verification.verifiedVia,
            accountHint: verification.accountHint,
            message: redactConnectorSecret(verification.message, decrypted),
          });
          return;
        }

        const targetUrl = String(
          customUrl || item?.config?.webhookUrl || item?.config?.baseUrl || catalog?.defaultTestUrl || ''
        ).trim();
        if (!targetUrl) {
          res.status(400).json({ error: 'Provide a test URL or configure the connector endpoint first.' });
          return;
        }
        const headers: Record<string, string> = {};
        if (decrypted) {
          if (req.params.provider === 'gemini') headers['x-goog-api-key'] = decrypted;
          else if (req.params.provider === 'anthropic') {
            headers['x-api-key'] = decrypted;
            headers['anthropic-version'] = '2023-06-01';
          } else {
            headers.Authorization = `Bearer ${decrypted}`;
            if (req.params.provider === 'notion') headers['Notion-Version'] = '2022-06-28';
            if (req.params.provider === 'github') headers['User-Agent'] = 'Varkyro-Platform/1.0';
          }
        }
        const probe = await testSafeConnectorEndpoint({
          url: targetUrl,
          authHeader: headers,
          fetchFn: req.app.locals.connectorVerifyFetch,
          lookupFn: req.app.locals.connectorDnsLookup,
          secretToRedact: decrypted,
        });
        if (item) {
          item.lastTestedAtIso = new Date().toISOString();
          item.lastTestStatus = probe.ok ? 'ok' : 'failed';
          item.lastError = probe.ok ? undefined : redactConnectorSecret(probe.message, decrypted);
          persistStoreSoon();
        }
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/connectors/${req.params.provider}/test`,
          statusCode: probe.ok ? 200 : 422,
          durationMs: Date.now() - started,
        });
        res.json(probe);
      } catch (err) {
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/connectors/${req.params.provider}/test`,
          statusCode: 400,
          durationMs: Date.now() - started,
        });
        res.status(400).json({
          error: redactConnectorSecret(
            err instanceof Error ? err.message : 'SSRF validation rejected URL.',
            decrypted
          ),
        });
      }
    }
  );

  const handleToggleCatalogConnector = async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json({ error: 'Request body must include boolean "enabled".' });
      return;
    }
    try {
      const ownerId = getOwner(res);
      const updated = await setCatalogConnectorEnabledDurable(
        ownerId,
        req.params.provider,
        req.body.enabled
      );
      logDatabaseApiRequest({
        ownerId,
        apiKeyPrefix: getDbKey(res)?.prefix || 'session',
        service: 'connectors',
        method: req.method,
        path: `/api/v1/db/connectors/${req.params.provider}/toggle`,
        statusCode: 200,
        durationMs: 0,
      });
      res.json({
        installation: sanitizeConnectorInstallation(updated),
        enabled: req.body.enabled,
      });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Connector plugin not found.' });
    }
  };

  app.post('/api/v1/db/connectors/:provider/toggle', resolveDatabaseApiCaller, handleToggleCatalogConnector);
  app.patch('/api/v1/db/connectors/:provider', resolveDatabaseApiCaller, handleToggleCatalogConnector);

  app.post(
    '/api/v1/db/connectors/:provider/disconnect',
    resolveDatabaseApiCaller,
    (req: Request, res: Response) => {
      if (!ensureScope(res, 'write')) return;
      const ownerId = getOwner(res);
      const ok = disconnectCatalogConnector(
        ownerId,
        req.params.provider,
        req.body?.deleteRecord === true
      );
      if (!ok) {
        res.status(404).json({ error: 'Connector installation not found.' });
        return;
      }
      logDatabaseApiRequest({
        ownerId,
        apiKeyPrefix: getDbKey(res)?.prefix || 'session',
        service: 'connectors',
        method: 'POST',
        path: `/api/v1/db/connectors/${req.params.provider}/disconnect`,
        statusCode: 200,
        durationMs: 0,
      });
      res.json({ disconnected: true, provider: req.params.provider });
    }
  );

  app.post('/api/v1/db/custom-connectors', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const connector = createCustomConnector({
        ownerId: getOwner(res),
        name: req.body?.name,
        baseUrl: req.body?.baseUrl,
        authType: req.body?.authType,
        secret: req.body?.secret,
        headers: req.body?.headers,
        endpoints: req.body?.endpoints,
        scopes: req.body?.scopes,
      });
      res.status(201).json({ connector: sanitizeCustomConnector(connector) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save custom connector.' });
    }
  });

  app.post(
    '/api/v1/db/custom-connectors/:id/test',
    resolveDatabaseApiCaller,
    async (req: Request, res: Response) => {
      if (!ensureScope(res, 'write')) return;
      const started = Date.now();
      const ownerId = getOwner(res);
      const connector = persistentStore.customConnectors.find(
        (c) => c.ownerId === ownerId && c.id === req.params.id
      );
      if (!connector) {
        res.status(404).json({ error: 'Custom connector not found.' });
        return;
      }
      if (!connector.enabled) {
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/custom-connectors/${req.params.id}/test`,
          statusCode: 409,
          durationMs: Date.now() - started,
        });
        res.status(409).json({
          error: `Custom connector "${connector.name}" is disabled. Enable it before testing.`,
          code: 'CONNECTOR_DISABLED',
        });
        return;
      }
      const plain = connector.encryptedSecret ? decryptSecret(connector.encryptedSecret) || '' : '';
      try {
        const headers: Record<string, string> = { ...connector.headers };
        if (plain && connector.authType === 'bearer') headers.Authorization = `Bearer ${plain}`;
        if (plain && connector.authType === 'api_key') headers['x-api-key'] = plain;
        const result = await testSafeConnectorEndpoint({
          url: connector.baseUrl,
          authHeader: headers,
          fetchFn: req.app.locals.connectorVerifyFetch,
          lookupFn: req.app.locals.connectorDnsLookup,
          secretToRedact: plain,
        });
        connector.lastTestedAtIso = new Date().toISOString();
        connector.lastTestStatus = result.ok ? 'ok' : 'failed';
        persistStoreSoon();
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/custom-connectors/${req.params.id}/test`,
          statusCode: result.ok ? 200 : 422,
          durationMs: Date.now() - started,
        });
        res.json(result);
      } catch (err) {
        logDatabaseApiRequest({
          ownerId,
          apiKeyPrefix: getDbKey(res)?.prefix || 'session',
          service: 'connectors',
          method: 'POST',
          path: `/api/v1/db/custom-connectors/${req.params.id}/test`,
          statusCode: 400,
          durationMs: Date.now() - started,
        });
        res.status(400).json({
          error: redactConnectorSecret(
            err instanceof Error ? err.message : 'Test blocked.',
            plain
          ),
        });
      }
    }
  );

  app.post('/api/v1/db/custom-connectors/:id/toggle', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    if (typeof req.body?.enabled !== 'boolean') {
      res.status(400).json({ error: 'Request body must include boolean "enabled".' });
      return;
    }
    const updated = await setCustomConnectorEnabledDurable(getOwner(res), req.params.id, req.body.enabled);
    if (!updated) {
      res.status(404).json({ error: 'Custom connector not found.' });
      return;
    }
    res.json({ connector: sanitizeCustomConnector(updated), enabled: req.body.enabled });
  });

  app.delete('/api/v1/db/custom-connectors/:id', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    const ownerId = getOwner(res);
    const idx = persistentStore.customConnectors.findIndex(
      (c) => c.ownerId === ownerId && c.id === req.params.id
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Custom connector not found.' });
      return;
    }
    persistentStore.customConnectors.splice(idx, 1);
    void deleteCustomConnectorInSupabase(ownerId, req.params.id);
    persistStoreSoon();
    res.json({ deleted: true, id: req.params.id });
  });

  // =========================================================================
  // 8. Backups, Tested Restore & Server-to-Server Migration Center
  // =========================================================================

  app.get('/api/v1/db/backups', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      backups: persistentStore.cloudBackups
        .filter((b) => b.ownerId === ownerId)
        .map(sanitizeBackup),
    });
  });

  app.post('/api/v1/db/backups', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const backup = await createCloudBackup({
        ownerId: getOwner(res),
        resourceType: req.body?.resourceType || 'database_project',
        resourceId: req.body?.resourceId,
        format: req.body?.format,
        mode: req.body?.mode,
      });
      res.status(201).json({ backup: sanitizeBackup(backup) });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  app.get('/api/v1/db/backups/:id/download', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const backup = persistentStore.cloudBackups.find(
      (b) => b.ownerId === getOwner(res) && b.id === req.params.id
    );
    if (!backup) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    res.setHeader(
      'Content-Type',
      backup.format === 'sql'
        ? 'application/sql'
        : backup.format === 'csv'
        ? 'text/csv'
        : 'application/json'
    );
    res.setHeader('X-Content-SHA256', backup.checksumSha256);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeDownloadFileName(`${backup.id}.${backup.format}`, 'backup.json')}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(backup.payloadText);
  });

  app.post('/api/v1/db/backups/:id/test-restore', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const result = testRestoreCloudBackup(getOwner(res), req.params.id);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore test failed.' });
    }
  });

  app.post('/api/v1/db/backups/:id/restore', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const result = await restoreCloudBackup({
        ownerId: getOwner(res),
        backupId: req.params.id,
        targetProjectId: req.body?.targetProjectId,
        confirmOverwrite: req.body?.confirmOverwrite === true,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.get('/api/v1/db/migrations', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      migrations: persistentStore.migrationJobs
        .filter((m) => m.ownerId === ownerId)
        .map(sanitizeMigrationJob),
    });
  });

  app.post('/api/v1/db/migrations', resolveDatabaseApiCaller, (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const job = createMigrationJob({
        ownerId: getOwner(res),
        sourceProjectId: req.body?.sourceProjectId,
        destinationProvider: req.body?.destinationProvider,
        destinationHost: req.body?.destinationHost,
        destinationCredentials: req.body?.destinationCredentials,
      });
      res.status(201).json({ migration: sanitizeMigrationJob(job) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create migration job.' });
    }
  });

  app.post('/api/v1/db/migrations/:id/run', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    if (!ensureScope(res, 'write')) return;
    try {
      const job = await runMigrationJobVerification(getOwner(res), req.params.id);
      res.json({ migration: job });
    } catch (err) {
      if (err instanceof CloudConfigurationError) {
        res.status(503).json({ error: err.message, code: err.code });
        return;
      }
      res.status(400).json({ error: err instanceof Error ? err.message : 'Migration verification failed.' });
    }
  });

  // =========================================================================
  // 9. Production-Grade MCP Server (JSON-RPC 2.0 + Audit Logs)
  // =========================================================================

  app.get('/api/v1/mcp/tools', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    res.json({ tools: MCP_TOOLS });
  });

  app.get('/api/v1/mcp/audit-logs', resolveDatabaseApiCaller, (_req: Request, res: Response) => {
    if (!ensureScope(res, 'read')) return;
    const ownerId = getOwner(res);
    res.json({
      logs: persistentStore.mcpAuditLogs.filter((l) => l.ownerId === ownerId).slice(0, 100),
    });
  });

  app.post('/api/v1/mcp', resolveDatabaseApiCaller, async (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const key = getDbKey(res);
    const rpcId = req.body?.id ?? null;
    const method = String(req.body?.method || '');
    const params = req.body?.params && typeof req.body.params === 'object' ? req.body.params : {};

    const rpcResult = (result: unknown) => res.json({ jsonrpc: '2.0', id: rpcId, result });
    const rpcError = (code: number, message: string, httpStatus = 200) =>
      res.status(httpStatus).json({ jsonrpc: '2.0', id: rpcId, error: { code, message } });

    if (method === 'initialize') {
      rpcResult({
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'varkyro-database-cloud-mcp', version: '1.0.0' },
        capabilities: { tools: { listChanged: false } },
      });
      return;
    }

    if (method === 'tools/list') {
      rpcResult({ tools: MCP_TOOLS });
      return;
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '');
      const args = params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
      const result = await runCanonicalMcpTool({
        ownerId,
        toolName,
        args,
        allowWrite: hasDatabaseScope(key, 'write'),
        apiKeyPrefix: key?.prefix,
        isAuthorized: (_oauthScope, dbScope) => hasDatabaseScope(key, dbScope),
      });

      if (result.status === 'unknown_tool') {
        rpcError(-32601, result.errorMessage || `Unknown MCP tool: ${toolName}`);
        return;
      }
      if (result.status === 'denied') {
        rpcError(
          -32003,
          `Forbidden: "${result.requiredDbScope || 'write'}" scope required for tool "${toolName}".`,
          403
        );
        return;
      }
      if (result.status === 'error') {
        rpcError(-32000, result.errorMessage || 'Tool execution error.', 400);
        return;
      }
      rpcResult({
        content: [{ type: 'text', text: JSON.stringify(result.output, null, 2) }],
        data: result.output,
      });
      return;
    }

    rpcError(-32601, `Method not found: ${method}`);
  });

  // =========================================================================
  // 10. Scheduled Account Deletion (24–48h Grace Window + Cancel + Execute)
  // =========================================================================

  app.get('/api/v1/account/deletion', resolveCallerSession, (_req: Request, res: Response) => {
    const ownerId = getOwner(res);
    res.json({
      job: getLatestDeletionJob(ownerId),
      retentionNotice:
        'Scheduled account deletion waits 24–48 hours before revoking all sessions, API keys, connectors, emails, and Database Cloud resources. Legally required billing invoices and payment records are retained.',
    });
  });

  app.post('/api/v1/account/deletion/schedule', resolveCallerSession, async (req: Request, res: Response) => {
    const ownerId = getOwner(res);
    const user = findUserByUid(ownerId);
    const confirmText = String(req.body?.confirmation || '').trim().toUpperCase();
    if (confirmText !== 'DELETE MY ACCOUNT') {
      res.status(400).json({ error: 'Type "DELETE MY ACCOUNT" exactly to confirm deletion scheduling.' });
      return;
    }
    if (user?.passwordHash) {
      const password = String(req.body?.password || '');
      if (!password) {
        res.status(400).json({ error: 'Password re-confirmation is required to schedule account deletion.' });
        return;
      }
      const valid = await verifyPasswordAndUpgradeIfNeeded(user, password);
      if (!valid) {
        res.status(403).json({ error: 'Incorrect password confirmation.' });
        return;
      }
    }
    const job = scheduleAccountDeletion({
      ownerId,
      userEmail: user?.email || String(res.locals.workspaceEmail || ownerId),
      graceHours: Number(req.body?.graceHours) || 48,
      reason: req.body?.reason,
    });
    res.status(201).json({ job });
  });

  app.post('/api/v1/account/deletion/cancel', resolveCallerSession, (_req: Request, res: Response) => {
    const cancelled = cancelScheduledAccountDeletion(getOwner(res));
    if (!cancelled) {
      res.status(404).json({ error: 'No active scheduled account deletion found.' });
      return;
    }
    res.json({ job: cancelled });
  });

  app.post('/api/v1/account/deletion/execute-due', resolveCallerSession, async (_req: Request, res: Response) => {
    if (!res.locals.isAdmin) {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }
    const processed = await processDueAccountDeletions();
    res.json({ processed });
  });

  // Expose helper on app locals for clean direct testing
  app.locals.executeAccountDeletionJob = executeAccountDeletionJob;
}
