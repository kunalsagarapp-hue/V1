import { z } from 'zod';

/**
 * VARKYRO EMAIL — Shared Architecture Contracts
 * Canonical contract layer keeping the Modular Monolith cleanly separable
 * without duplicating authentication, portals, or databases.
 */

export const API_CONTRACT_VERSION = '2026-12-v1';

export type HostingTarget =
  | 'render_primary'
  | 'existing_postgresql'
  | 'cloudflare_dns_cdn'
  | 'cloudflare_r2_optional'
  | 'cloudflare_workers_optional'
  | 'github_canonical';

export type ServiceModuleKey =
  | 'auth'
  | 'accounts'
  | 'workspaces'
  | 'email'
  | 'email_api'
  | 'database'
  | 'database_api'
  | 'storage'
  | 'realtime'
  | 'edge_functions'
  | 'vector_database'
  | 'connectors'
  | 'mcp'
  | 'backups'
  | 'billing'
  | 'audit'
  | 'monitoring';

export interface ModuleOwnershipEntry {
  key: ServiceModuleKey;
  label: string;
  hosting: HostingTarget;
  apiBasePath: string;
  authBoundary: 'session_cookie' | 'email_api_key' | 'database_api_key' | 'mcp_oauth_or_db_key' | 'public';
  independentlyDeployable: boolean;
  failureDomain: string;
  sourceLocation: string;
}

export const MODULE_OWNERSHIP_REGISTRY: ModuleOwnershipEntry[] = [
  { key: 'auth', label: 'Authentication', hosting: 'render_primary', apiBasePath: '/api/v1/auth', authBoundary: 'session_cookie', independentlyDeployable: false, failureDomain: 'identity', sourceLocation: 'server/services/authService.ts' },
  { key: 'accounts', label: 'Account Management', hosting: 'render_primary', apiBasePath: '/api/v1/account', authBoundary: 'session_cookie', independentlyDeployable: false, failureDomain: 'identity', sourceLocation: 'server/routes/databaseCloudRoutes.ts' },
  { key: 'workspaces', label: 'Workspaces & Teams', hosting: 'render_primary', apiBasePath: '/api/v1/workspaces', authBoundary: 'session_cookie', independentlyDeployable: false, failureDomain: 'core', sourceLocation: 'server.ts' },
  { key: 'email', label: 'Email Services', hosting: 'render_primary', apiBasePath: '/api/v1/emails', authBoundary: 'email_api_key', independentlyDeployable: false, failureDomain: 'email', sourceLocation: 'server/providers/emailAdapter.ts' },
  { key: 'email_api', label: 'Email API (vk_live_*/vk_test_*)', hosting: 'render_primary', apiBasePath: '/api/v1/apikeys', authBoundary: 'email_api_key', independentlyDeployable: false, failureDomain: 'email', sourceLocation: 'server.ts' },
  { key: 'database', label: 'Database Management', hosting: 'existing_postgresql', apiBasePath: '/api/v1/db/projects', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'database_cloud', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'database_api', label: 'Database API (vk_db_live_*/vk_db_test_*)', hosting: 'render_primary', apiBasePath: '/api/v1/db/api-keys', authBoundary: 'database_api_key', independentlyDeployable: false, failureDomain: 'database_cloud', sourceLocation: 'server/routes/databaseCloudRoutes.ts' },
  { key: 'storage', label: 'Object Storage', hosting: 'cloudflare_r2_optional', apiBasePath: '/api/v1/db/storage', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'storage', sourceLocation: 'server/inbound/objectStorage.ts' },
  { key: 'realtime', label: 'Realtime Gateway (SSE)', hosting: 'render_primary', apiBasePath: '/api/v1/db/realtime', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'realtime', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'edge_functions', label: 'Edge Functions', hosting: 'cloudflare_workers_optional', apiBasePath: '/api/v1/db/functions', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'edge_runtime', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'vector_database', label: 'Vector Database (pgvector)', hosting: 'existing_postgresql', apiBasePath: '/api/v1/db/vector', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'vector', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'connectors', label: 'Connector Marketplace', hosting: 'render_primary', apiBasePath: '/api/v1/db/connectors', authBoundary: 'database_api_key', independentlyDeployable: false, failureDomain: 'connectors', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'mcp', label: 'Remote MCP Server (OAuth 2.1 + SDK)', hosting: 'render_primary', apiBasePath: '/mcp', authBoundary: 'mcp_oauth_or_db_key', independentlyDeployable: true, failureDomain: 'mcp', sourceLocation: 'server/mcp/remoteMcpServer.ts' },
  { key: 'backups', label: 'Backup & Restore Orchestration', hosting: 'render_primary', apiBasePath: '/api/v1/db/backups', authBoundary: 'database_api_key', independentlyDeployable: true, failureDomain: 'backups', sourceLocation: 'server/services/databaseCloudService.ts' },
  { key: 'billing', label: 'Billing & Metering', hosting: 'render_primary', apiBasePath: '/api/v1/billing', authBoundary: 'session_cookie', independentlyDeployable: false, failureDomain: 'billing', sourceLocation: 'server.ts' },
  { key: 'audit', label: 'Audit Logs', hosting: 'render_primary', apiBasePath: '/api/v1/mcp/audit-logs', authBoundary: 'database_api_key', independentlyDeployable: false, failureDomain: 'audit', sourceLocation: 'server/store.ts' },
  { key: 'monitoring', label: 'Monitoring & Health', hosting: 'render_primary', apiBasePath: '/api/v1/architecture/health', authBoundary: 'public', independentlyDeployable: false, failureDomain: 'monitoring', sourceLocation: 'server/services/failureIsolation.ts' },
];

export const StandardErrorEnvelopeSchema = z.object({
  error: z.string(),
  code: z.string(),
  module: z.string().optional(),
  retryable: z.boolean().optional(),
  requestId: z.string().optional(),
  contractVersion: z.string().default(API_CONTRACT_VERSION),
});

export type StandardErrorEnvelope = z.infer<typeof StandardErrorEnvelopeSchema>;

export const MCP_OAUTH_SCOPES = [
  'public:read',
  'projects:read',
  'database:read',
  'database:write',
  'storage:read',
  'storage:write',
  'edge:invoke',
  'vector:read',
  'backups:read',
  'backups:write',
  'usage:read',
] as const;

export type McpOAuthScope = (typeof MCP_OAUTH_SCOPES)[number];

export interface McpScopeDescription {
  scope: McpOAuthScope;
  accessClass: 'public' | 'private_read' | 'private_write';
  label: string;
  description: string;
}

export const MCP_SCOPE_CATALOG: McpScopeDescription[] = [
  { scope: 'public:read', accessClass: 'public', label: 'Public docs & status', description: 'Read public VARKYRO EMAIL product info and API documentation.' },
  { scope: 'projects:read', accessClass: 'private_read', label: 'List database projects', description: 'View active database project names, regions, and storage metrics.' },
  { scope: 'database:read', accessClass: 'private_read', label: 'Read tables & queries', description: 'Inspect schemas and execute read-only SELECT queries.' },
  { scope: 'database:write', accessClass: 'private_write', label: 'Create tables & write SQL', description: 'Create tables and execute INSERT/UPDATE/DELETE statements.' },
  { scope: 'storage:read', accessClass: 'private_read', label: 'Search & download files', description: 'Search storage objects, download authorized files, and view usage.' },
  { scope: 'storage:write', accessClass: 'private_write', label: 'Upload files', description: 'Upload files into workspace storage buckets.' },
  { scope: 'edge:invoke', accessClass: 'private_write', label: 'Run edge functions', description: 'Invoke active serverless edge functions in the isolated sandbox.' },
  { scope: 'vector:read', accessClass: 'private_read', label: 'Vector similarity search', description: 'Query embeddings across authorized Vector DB collections.' },
  { scope: 'backups:read', accessClass: 'private_read', label: 'List backups', description: 'Inspect backup records, checksums, and restore-test statuses.' },
  { scope: 'backups:write', accessClass: 'private_write', label: 'Create backups', description: 'Trigger verified manual backup snapshots.' },
  { scope: 'usage:read', accessClass: 'private_read', label: 'View usage metrics', description: 'Inspect separated Email API vs Database Cloud usage counters.' },
];

export const PUBLIC_PLATFORM_INFO = {
  productName: 'VARKYRO EMAIL',
  canonicalUrl: 'https://varkyro.com',
  architecture: 'Modular Monolith + Provider Adapters + Controlled Independent Deployments',
  apiSeparation: {
    emailApiPrefix: 'vk_live_ / vk_test_',
    databaseApiPrefix: 'vk_db_live_ / vk_db_test_',
    crossSystemRejectionStatus: 403,
  },
  mcpEndpoint: '/mcp',
  mcpLegacyEndpoint: '/api/v1/mcp',
  oauthDiscovery: {
    protectedResource: '/.well-known/oauth-protected-resource',
    authorizationServer: '/.well-known/oauth-authorization-server',
  },
  publicPages: [
    '/',
    '/first-page',
    '/features',
    '/integrations',
    '/trust-scale',
    '/pricing',
    '/services',
    '/about',
    '/founder',
    '/security',
    '/trust',
    '/privacy',
    '/terms',
    '/cookies',
    '/acceptable-use',
    '/contact',
    '/help',
  ],
  freeTierNotice:
    'Initial deployment uses zero-cost compatible architecture. External paid services (dedicated servers, paid Workers, paid R2 overages, or third-party AI model APIs) are NOT required or enabled automatically.',
};
