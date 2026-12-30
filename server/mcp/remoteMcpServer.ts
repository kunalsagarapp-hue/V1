import type { Express, NextFunction, Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  persistentStore,
  persistStoreSoon,
  type DatabaseApiScope,
  type ServerDatabaseApiKeyEntry,
  type ServerMcpOAuthToken,
} from '../store.ts';
import {
  MCP_TOOLS,
  findActiveDatabaseApiKey,
  hasDatabaseScope,
} from '../services/databaseCloudService.ts';
import { runCanonicalMcpTool } from './canonicalExecutor.ts';
import {
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  exchangeAuthorizationCodeDurable,
  getCanonicalIssuer,
  issueAuthorizationCode,
  listActiveOAuthGrantsForOwner,
  registerOAuthClient,
  revokeMcpOAuthToken,
  rotateRefreshTokenDurable,
  validateAuthorizationRequest,
  verifyMcpOAuthAccessToken,
} from './oauthServer.ts';

/**
 * VARKYRO EMAIL — Official MCP SDK Remote Server (`/mcp`)
 * Uses `@modelcontextprotocol/sdk` Streamable HTTP transport (`stateless` JSON/SSE mode)
 * with OAuth 2.1 Bearer tokens (`vkmcp_at_*`), Database API keys (`vk_db_*`),
 * or authenticated HttpOnly cookie sessions.
 * Strictly rejects Email API keys (`vk_live_*`/`vk_test_*`) with HTTP 403.
 */

interface McpPrincipal {
  ownerId: string;
  authKind: 'oauth' | 'db_api_key' | 'session';
  scopes: Set<string>;
  keyPrefix?: string;
  dbKey?: ServerDatabaseApiKeyEntry;
  oauthToken?: ServerMcpOAuthToken;
}

function canUseTool(
  principal: McpPrincipal,
  oauthScope: string,
  dbScope: DatabaseApiScope
): boolean {
  if (principal.authKind === 'session') return true;
  if (principal.authKind === 'db_api_key') return hasDatabaseScope(principal.dbKey, dbScope);
  return principal.scopes.has(oauthScope);
}

function makeTextResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function makeDeniedResult(message: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }],
  };
}

export function createAuthorizedMcpServer(principal: McpPrincipal): McpServer {
  const server = new McpServer({
    name: 'varkyro-email-database-cloud-mcp',
    version: '1.0.0',
  });

  const runUnified = async (toolName: string, args: Record<string, unknown> = {}) => {
    const res = await runCanonicalMcpTool({
      ownerId: principal.ownerId,
      toolName,
      args,
      allowWrite: canUseTool(principal, 'database:write', 'write'),
      apiKeyPrefix: principal.keyPrefix,
      isAuthorized: (oauthScope, dbScope) => canUseTool(principal, oauthScope, dbScope),
    });
    if (res.status === 'ok') return makeTextResult(res.output);
    return makeDeniedResult(res.errorMessage || 'MCP tool execution failed.');
  };

  // Public platform info (safe non-private docs)
  server.tool(
    'get_public_platform_info',
    'Return public VARKYRO EMAIL platform architecture, routes, and API separation policy.',
    {},
    async () => runUnified('get_public_platform_info', {})
  );

  // 1. list_projects
  server.tool('list_projects', 'List active database projects for the authorized workspace.', {}, async () =>
    runUnified('list_projects', {})
  );

  // 2. get_project_details
  server.tool(
    'get_project_details',
    'Fetch metadata and storage usage for a database project (never returns passwords).',
    { projectId: z.string().min(1) },
    async ({ projectId }) => runUnified('get_project_details', { projectId })
  );

  // 3. list_tables
  server.tool(
    'list_tables',
    'List all tables inside a database project.',
    { projectId: z.string().min(1) },
    async ({ projectId }) => runUnified('list_tables', { projectId })
  );

  // 4. get_table_schema
  server.tool(
    'get_table_schema',
    'Inspect columns and row count for a specific table.',
    { projectId: z.string().min(1), tableName: z.string().min(1) },
    async ({ projectId, tableName }) => runUnified('get_table_schema', { projectId, tableName })
  );

  // 5. query_database
  server.tool(
    'query_database',
    'Execute a safe SQL query. SELECT uses database:read; writes require database:write.',
    { projectId: z.string().min(1), sql: z.string().min(1) },
    async ({ projectId, sql }) => runUnified('query_database', { projectId, sql })
  );

  // 6. create_table
  server.tool(
    'create_table',
    'Create a new table inside a database project (requires database:write).',
    {
      projectId: z.string().min(1),
      tableName: z.string().min(1),
      columns: z.array(
        z.object({
          name: z.string().min(1),
          type: z.enum(['text', 'integer', 'numeric', 'boolean', 'jsonb', 'timestamptz']),
          nullable: z.boolean().optional(),
          primaryKey: z.boolean().optional(),
        })
      ),
    },
    async ({ projectId, tableName, columns }) =>
      runUnified('create_table', { projectId, tableName, columns })
  );

  // 7. search_files
  server.tool(
    'search_files',
    'Search stored objects across workspace buckets.',
    { query: z.string().optional(), bucketId: z.string().optional() },
    async ({ query, bucketId }) => runUnified('search_files', { query, bucketId })
  );

  // 8. upload_file
  server.tool(
    'upload_file',
    'Upload a base64-encoded file into an authorized storage bucket (requires storage:write).',
    {
      bucketId: z.string().min(1),
      fileName: z.string().min(1),
      mimeType: z.string().optional(),
      contentBase64: z.string().min(1),
    },
    async ({ bucketId, fileName, mimeType, contentBase64 }) =>
      runUnified('upload_file', { bucketId, fileName, mimeType, contentBase64 })
  );

  // 9. download_file
  server.tool(
    'download_file',
    'Download an authorized storage object as base64 content (requires storage:read).',
    { objectId: z.string().min(1) },
    async ({ objectId }) => runUnified('download_file', { objectId })
  );

  // 10. get_storage_usage
  server.tool('get_storage_usage', 'Return bucket count and storage bytes used.', {}, async () =>
    runUnified('get_storage_usage', {})
  );

  // 11. run_edge_function
  server.tool(
    'run_edge_function',
    'Execute an active edge function inside the isolated sandbox (requires edge:invoke).',
    { functionId: z.string().min(1), input: z.record(z.string(), z.unknown()).optional() },
    async ({ functionId, input }) => runUnified('run_edge_function', { functionId, input })
  );

  // 12. vector_search
  server.tool(
    'vector_search',
    'Run similarity search against a Vector DB collection (requires vector:read).',
    {
      collectionId: z.string().min(1),
      queryEmbedding: z.array(z.number()),
      topK: z.number().int().min(1).max(100).optional(),
      metadataFilter: z.record(z.string(), z.unknown()).optional(),
    },
    async ({ collectionId, queryEmbedding, topK, metadataFilter }) =>
      runUnified('vector_search', { collectionId, queryEmbedding, topK, metadataFilter })
  );

  // 13. get_database_usage
  server.tool(
    'get_database_usage',
    'Return separated Email API vs Database Cloud usage metrics.',
    {},
    async () => runUnified('get_database_usage', {})
  );

  // 14. list_backups
  server.tool('list_backups', 'List workspace backup snapshots and restore-test states.', {}, async () =>
    runUnified('list_backups', {})
  );

  // 15. create_backup
  server.tool(
    'create_backup',
    'Create a verified backup snapshot (requires backups:write).',
    {
      resourceType: z.enum(['database_project', 'storage_bucket', 'vector_collection']),
      resourceId: z.string().min(1),
      format: z.enum(['json', 'sql', 'csv']).optional(),
    },
    async ({ resourceType, resourceId, format }) =>
      runUnified('create_backup', { resourceType, resourceId, format })
  );

  return server;
}

export interface RemoteMcpRouteDeps {
  resolveCallerSession: (req: Request, res: Response, next: NextFunction) => Promise<void> | void;
  extractBearerToken: (req: Request) => string | null;
  parseCookies: (req: Request) => Record<string, string>;
  sessionCookieName: string;
  checkRateLimit: (key: string, maxPerMin: number) => boolean;
}

export function registerRemoteMcpAndOAuthRoutes(app: Express, deps: RemoteMcpRouteDeps): void {
  const { resolveCallerSession, extractBearerToken, parseCookies, sessionCookieName, checkRateLimit } = deps;

  // --- OAuth 2.1 Discovery Metadata (RFC 9728 + RFC 8414) ---
  app.get('/.well-known/oauth-protected-resource', (req: Request, res: Response) => {
    res.json(buildProtectedResourceMetadata(req));
  });
  app.get('/.well-known/oauth-protected-resource/mcp', (req: Request, res: Response) => {
    res.json(buildProtectedResourceMetadata(req));
  });
  app.get('/.well-known/oauth-authorization-server', (req: Request, res: Response) => {
    res.json(buildAuthorizationServerMetadata(req));
  });

  // --- RFC 7591 Dynamic Client Registration ---
  app.post('/oauth/register', (req: Request, res: Response) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`oauth_register:${clientIp}`, 10)) {
      res.status(429).json({
        error: 'too_many_requests',
        error_description: 'Too many OAuth client registration requests. Please retry later.',
      });
      return;
    }
    try {
      const registered = registerOAuthClient({
        clientName: req.body?.client_name || req.body?.clientName || 'AI MCP Client',
        redirectUris: req.body?.redirect_uris || req.body?.redirectUris || [],
        tokenEndpointAuthMethod: req.body?.token_endpoint_auth_method,
      });
      res.status(201).json({
        client_id: registered.client.clientId,
        client_secret: registered.clientSecret,
        client_name: registered.client.clientName,
        redirect_uris: registered.client.redirectUris,
        grant_types: registered.client.grantTypes,
        token_endpoint_auth_method: registered.client.tokenEndpointAuthMethod,
      });
    } catch (err) {
      res.status(400).json({ error: 'invalid_client_metadata', error_description: err instanceof Error ? err.message : 'Invalid client metadata.' });
    }
  });

  // --- OAuth 2.1 Consent Inspection & Authorization ---
  app.get('/oauth/authorize', (req: Request, res: Response) => {
    try {
      const info = validateAuthorizationRequest({
        clientId: String(req.query.client_id || ''),
        redirectUri: String(req.query.redirect_uri || ''),
        responseType: String(req.query.response_type || 'code'),
        codeChallenge: String(req.query.code_challenge || ''),
        codeChallengeMethod: String(req.query.code_challenge_method || ''),
        scope: typeof req.query.scope === 'string' ? req.query.scope : undefined,
      });
      // Redirect browser users into the unified VARKYRO consent UI route
      const acceptsHtml = String(req.headers.accept || '').includes('text/html');
      if (acceptsHtml) {
        const qs = new URLSearchParams(req.query as Record<string, string>).toString();
        res.redirect(302, `/mcp/consent?${qs}`);
        return;
      }
      res.json(info);
    } catch (err) {
      res.status(400).json({ error: 'invalid_request', error_description: err instanceof Error ? err.message : 'Invalid authorize request.' });
    }
  });

  app.post('/oauth/authorize/approve', resolveCallerSession, (req: Request, res: Response) => {
    try {
      const ownerId = String(res.locals.workspaceUid || '');
      const clientId = String(req.body?.client_id || '');
      const redirectUri = String(req.body?.redirect_uri || '');
      const state = typeof req.body?.state === 'string' ? req.body.state : '';
      const expectedResource = `${getCanonicalIssuer(req)}/mcp`;
      if (typeof req.body?.resource === 'string') {
        const requestedResource = req.body.resource.trim().replace(/\/+$/, '');
        if (requestedResource && requestedResource !== expectedResource) {
          res.status(400).json({
            error: 'invalid_target',
            error_description: `OAuth resource must match ${expectedResource}.`,
          });
          return;
        }
      }
      const resource = expectedResource;
      const code = issueAuthorizationCode({
        ownerId,
        clientId,
        redirectUri,
        scopes: Array.isArray(req.body?.scopes) ? req.body.scopes : String(req.body?.scope || '').split(/\s+/).filter(Boolean),
        resource,
        codeChallenge: String(req.body?.code_challenge || ''),
        codeChallengeMethod: String(req.body?.code_challenge_method || ''),
      });
      const redirect = new URL(redirectUri);
      redirect.searchParams.set('code', code);
      if (state) redirect.searchParams.set('state', state);
      res.json({ code, redirectUrl: redirect.toString() });
    } catch (err) {
      res.status(400).json({ error: 'invalid_request', error_description: err instanceof Error ? err.message : 'Approval failed.' });
    }
  });

  // --- OAuth 2.1 Token Exchange & Refresh Rotation ---
  app.post('/oauth/token', async (req: Request, res: Response) => {
    const grantType = String(req.body?.grant_type || '');
    try {
      if (grantType === 'authorization_code') {
        const tokens = await exchangeAuthorizationCodeDurable({
          code: String(req.body?.code || ''),
          clientId: String(req.body?.client_id || ''),
          redirectUri: String(req.body?.redirect_uri || ''),
          codeVerifier: String(req.body?.code_verifier || ''),
          clientSecret: typeof req.body?.client_secret === 'string' ? req.body.client_secret : undefined,
        });
        res.json(tokens);
        return;
      }
      if (grantType === 'refresh_token') {
        const tokens = await rotateRefreshTokenDurable({
          refreshToken: String(req.body?.refresh_token || ''),
          clientId: String(req.body?.client_id || ''),
          clientSecret: typeof req.body?.client_secret === 'string' ? req.body.client_secret : undefined,
        });
        res.json(tokens);
        return;
      }
      res.status(400).json({ error: 'unsupported_grant_type' });
    } catch (err) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: err instanceof Error ? err.message : 'Token exchange failed.',
      });
    }
  });

  // --- RFC 7009 Token Revocation ---
  app.post('/oauth/revoke', (req: Request, res: Response) => {
    const token = String(req.body?.token || '');
    if (token) revokeMcpOAuthToken(token);
    res.status(200).json({ revoked: true });
  });

  // --- Authenticated Customer Grant Management ---
  app.get('/api/v1/mcp/oauth/grants', resolveCallerSession, (_req: Request, res: Response) => {
    const ownerId = String(res.locals.workspaceUid || '');
    res.json({ grants: listActiveOAuthGrantsForOwner(ownerId) });
  });

  app.delete('/api/v1/mcp/oauth/grants/:id', resolveCallerSession, (req: Request, res: Response) => {
    const ownerId = String(res.locals.workspaceUid || '');
    const revoked = revokeMcpOAuthToken(req.params.id, ownerId);
    if (!revoked) {
      res.status(404).json({ error: 'OAuth grant not found.' });
      return;
    }
    res.json({ revoked: true, id: req.params.id });
  });

  // --- Resolve Principal for `/mcp` (OAuth 2.1 Bearer OR `vk_db_*` OR Cookie Session) ---
  const resolveMcpPrincipal = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const issuer = getCanonicalIssuer(req);
    const wwwAuth = `Bearer resource_metadata="${issuer}/.well-known/oauth-protected-resource"`;
    const bearer = extractBearerToken(req);
    const cookies = parseCookies(req);
    const cookieToken = typeof cookies[sessionCookieName] === 'string' ? cookies[sessionCookieName].trim() : '';

    if (bearer) {
      // Strictly reject Email API keys
      if (bearer.startsWith('vk_') && !bearer.startsWith('vk_db_')) {
        res.status(403).json({
          error: 'Email API keys (vk_live_*/vk_test_*) cannot access /mcp. Use OAuth 2.1 or a Database API key (vk_db_*).',
          code: 'wrong_api_system',
        });
        return;
      }

      if (bearer.startsWith('vkmcp_at_')) {
        const token = verifyMcpOAuthAccessToken(bearer);
        const expectedResource = `${issuer}/mcp`;
        const tokenResource =
          typeof token?.resource === 'string' ? token.resource.trim().replace(/\/+$/, '') : '';
        if (!token || tokenResource !== expectedResource) {
          res.setHeader('WWW-Authenticate', wwwAuth);
          res.status(401).json({ error: 'Invalid or expired MCP OAuth 2.1 token.', code: 'invalid_token' });
          return;
        }
        if (!checkRateLimit(`mcp_oauth:${token.id}`, 120)) {
          res.status(429).json({ error: 'Rate limit exceeded.' });
          return;
        }
        res.locals.mcpPrincipal = {
          ownerId: token.ownerId,
          authKind: 'oauth',
          scopes: new Set(token.scopes),
          keyPrefix: `oauth:${token.clientId.slice(0, 10)}`,
          oauthToken: token,
        } satisfies McpPrincipal;
        next();
        return;
      }

      if (bearer.startsWith('vk_db_')) {
        const dbKey = findActiveDatabaseApiKey(bearer);
        if (!dbKey) {
          res.setHeader('WWW-Authenticate', wwwAuth);
          res.status(401).json({ error: 'Invalid or revoked Database API key.', code: 'invalid_database_api_key' });
          return;
        }
        if (!checkRateLimit(`mcp_key:${dbKey.id}`, dbKey.rateLimitRpm)) {
          res.status(429).json({ error: 'Rate limit exceeded.' });
          return;
        }
        dbKey.lastUsedAtIso = new Date().toISOString();
        persistStoreSoon();
        res.locals.mcpPrincipal = {
          ownerId: dbKey.ownerId,
          authKind: 'db_api_key',
          scopes: new Set(dbKey.scopes),
          keyPrefix: dbKey.prefix,
          dbKey,
        } satisfies McpPrincipal;
        next();
        return;
      }
    }

    if (cookieToken.length >= 6) {
      await resolveCallerSession(req, res, () => {
        res.locals.mcpPrincipal = {
          ownerId: String(res.locals.workspaceUid || ''),
          authKind: 'session',
          scopes: new Set(['*']),
          keyPrefix: 'session',
        } satisfies McpPrincipal;
        next();
      });
      return;
    }

    res.setHeader('WWW-Authenticate', wwwAuth);
    res.status(401).json({
      error: 'Authentication required. Use OAuth 2.1 Bearer token or Database API key (vk_db_*).',
      code: 'auth_required',
    });
  };

  // --- Official `@modelcontextprotocol/sdk` Streamable HTTP Endpoint at `/mcp` ---
  app.post('/mcp', resolveMcpPrincipal, async (req: Request, res: Response) => {
    const principal = res.locals.mcpPrincipal as McpPrincipal;
    const mcpServer = createAuthorizedMcpServer(principal);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Stateless HTTP transport ideal for Render / zero-cost scaling
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : 'Internal MCP server error',
          },
          id: null,
        });
      }
    }
  });

  app.get('/mcp/health', (_req: Request, res: Response) => {
    res.json({
      status: 'operational',
      sdk: '@modelcontextprotocol/sdk',
      transport: 'streamable-http',
      auth: ['oauth2.1_pkce_s256', 'database_api_key_vk_db', 'session_cookie'],
      endpoint: '/mcp',
      legacyEndpoint: '/api/v1/mcp',
      toolCount: MCP_TOOLS.length,
    });
  });

  // Public GET /mcp returns protocol metadata when unauthenticated instead of serving index.html
  app.get('/mcp', (req: Request, res: Response, next: NextFunction) => {
    const acceptsHtml = String(req.headers.accept || '').includes('text/html');
    // Let browser navigation to `/mcp` load the unified VARKYRO React dashboard
    if (acceptsHtml && !req.headers.authorization) {
      next();
      return;
    }
    res.status(405).json({
      error: 'Use POST /mcp with Streamable HTTP JSON-RPC or visit /mcp in a browser for configuration.',
    });
  });
}
