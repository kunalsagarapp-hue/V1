import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  persistentStore,
  persistStoreSoon,
  type ServerMcpOAuthClient,
  type ServerMcpOAuthCode,
  type ServerMcpOAuthToken,
} from '../store.ts';
import {
  MCP_OAUTH_SCOPES,
  MCP_SCOPE_CATALOG,
  type McpOAuthScope,
} from '../shared/contracts.ts';
import {
  consumeMcpOAuthCodeAtomicInSupabase,
  recordMcpOAuthConsentToSupabase,
  revokeMcpOAuthFamilyInSupabase,
  rotateMcpOAuthTokenAtomicInSupabase,
  syncMcpOAuthClientToSupabase,
  syncMcpOAuthCodeToSupabase,
  syncMcpOAuthTokenToSupabase,
} from '../db/platformDurableRepository.ts';

/**
 * VARKYRO EMAIL — OAuth 2.1 Authorization Server for Remote MCP
 * Implements:
 * - RFC 9728 Protected Resource Metadata (`/.well-known/oauth-protected-resource`)
 * - RFC 8414 Authorization Server Metadata (`/.well-known/oauth-authorization-server`)
 * - RFC 7591 Dynamic Client Registration (`/oauth/register`)
 * - Authorization Code + Mandatory PKCE (S256 only — plain rejected)
 * - Explicit user consent with granular scopes
 * - Rotating refresh tokens with reuse detection (family revocation)
 * - Token revocation (`/oauth/revoke`, RFC 7009)
 * - Zero raw tokens stored in DB (SHA-256 hashed at rest)
 */

const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ALLOWED_SCOPES = new Set<string>(MCP_OAUTH_SCOPES);

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function base64UrlSha256(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

function isSafeRedirectUri(uri: string): boolean {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol === 'https:') return true;
    // Allow loopback redirects for native/desktop MCP clients per RFC 8252
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getCanonicalIssuer(req?: Request): string {
  const configured = process.env.APP_URL?.trim() || process.env.FRONTEND_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || 'varkyro.com';
    return `${proto}://${host}`;
  }
  return 'https://varkyro.com';
}

export function buildProtectedResourceMetadata(req?: Request) {
  const issuer = getCanonicalIssuer(req);
  return {
    resource: `${issuer}/mcp`,
    authorization_servers: [issuer],
    scopes_supported: [...MCP_OAUTH_SCOPES],
    bearer_methods_supported: ['header'],
    resource_documentation: `${issuer}/help`,
  };
}

export function buildAuthorizationServerMetadata(req?: Request) {
  const issuer = getCanonicalIssuer(req);
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    registration_endpoint: `${issuer}/oauth/register`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    scopes_supported: [...MCP_OAUTH_SCOPES],
    service_documentation: `${issuer}/help`,
  };
}

export function registerOAuthClient(params: {
  clientName: string;
  redirectUris: string[];
  tokenEndpointAuthMethod?: 'none' | 'client_secret_post';
  createdByOwnerId?: string;
}): { client: Omit<ServerMcpOAuthClient, 'clientSecretHash'>; clientSecret?: string } {
  const name = String(params.clientName || 'MCP Client').trim().slice(0, 80);
  const uris = (Array.isArray(params.redirectUris) ? params.redirectUris : [])
    .map((u) => String(u || '').trim())
    .filter(isSafeRedirectUri);
  if (uris.length === 0) {
    throw new Error('At least one valid HTTPS or loopback http://localhost redirect_uri is required.');
  }
  const authMethod = params.tokenEndpointAuthMethod === 'client_secret_post' ? 'client_secret_post' : 'none';
  const isPublic = authMethod === 'none';
  const clientSecret = isPublic ? undefined : `vkmcs_${crypto.randomBytes(24).toString('base64url')}`;
  const now = new Date().toISOString();
  const client: ServerMcpOAuthClient = {
    clientId: `vkmc_${crypto.randomBytes(12).toString('hex')}`,
    clientName: name,
    redirectUris: uris.slice(0, 10),
    grantTypes: ['authorization_code', 'refresh_token'],
    tokenEndpointAuthMethod: authMethod,
    clientSecretHash: clientSecret ? hashToken(clientSecret) : undefined,
    isPublic,
    createdByOwnerId: params.createdByOwnerId,
    createdAtIso: now,
    updatedAtIso: now,
  };
  persistentStore.mcpOAuthClients.push(client);
  persistStoreSoon();
  void syncMcpOAuthClientToSupabase(client);
  const { clientSecretHash: _omit, ...publicClient } = client;
  void _omit;
  return { client: publicClient, clientSecret };
}

export function findOAuthClient(clientId: string): ServerMcpOAuthClient | undefined {
  return persistentStore.mcpOAuthClients.find((c) => c.clientId === clientId);
}

export function normalizeRequestedScopes(rawScope?: string | string[]): McpOAuthScope[] {
  const tokens = Array.isArray(rawScope)
    ? rawScope
    : String(rawScope || 'public:read projects:read database:read').split(/[\s,]+/);
  const filtered = tokens
    .map((s) => s.trim())
    .filter((s): s is McpOAuthScope => ALLOWED_SCOPES.has(s));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['public:read'];
}

export function validateAuthorizationRequest(params: {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope?: string;
}) {
  if (params.responseType !== 'code') {
    throw new Error('OAuth 2.1 requires response_type=code.');
  }
  const client = findOAuthClient(params.clientId);
  if (!client) {
    throw new Error('Unknown OAuth client_id.');
  }
  if (!client.redirectUris.includes(params.redirectUri)) {
    throw new Error('redirect_uri does not match registered client redirect URIs.');
  }
  if (params.codeChallengeMethod !== 'S256' || !params.codeChallenge || params.codeChallenge.length < 43) {
    throw new Error('OAuth 2.1 requires PKCE code_challenge_method=S256 with a valid challenge.');
  }
  const scopes = normalizeRequestedScopes(params.scope);
  return {
    client: { clientId: client.clientId, clientName: client.clientName, isPublic: client.isPublic },
    scopes,
    scopeDetails: MCP_SCOPE_CATALOG.filter((s) => scopes.includes(s.scope)),
  };
}

export function issueAuthorizationCode(params: {
  ownerId: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  resource?: string;
  codeChallenge: string;
  codeChallengeMethod: string;
}): string {
  const validated = validateAuthorizationRequest({
    clientId: params.clientId,
    redirectUri: params.redirectUri,
    responseType: 'code',
    codeChallenge: params.codeChallenge,
    codeChallengeMethod: params.codeChallengeMethod,
    scope: params.scopes.join(' '),
  });

  const rawCode = `vkcode_${crypto.randomBytes(24).toString('base64url')}`;
  const now = Date.now();
  const record: ServerMcpOAuthCode = {
    codeHash: hashToken(rawCode),
    clientId: validated.client.clientId,
    ownerId: params.ownerId,
    redirectUri: params.redirectUri,
    scopes: validated.scopes,
    resource: params.resource,
    codeChallenge: params.codeChallenge,
    codeChallengeMethod: 'S256',
    expiresAtIso: new Date(now + AUTH_CODE_TTL_MS).toISOString(),
    createdAtIso: new Date(now).toISOString(),
  };
  persistentStore.mcpOAuthCodes.push(record);
  persistStoreSoon();
  void syncMcpOAuthCodeToSupabase(record);
  void recordMcpOAuthConsentToSupabase({
    id: `mccon_${crypto.randomBytes(10).toString('hex')}`,
    clientId: validated.client.clientId,
    ownerId: params.ownerId,
    scopes: validated.scopes,
  });
  return rawCode;
}

export function exchangeAuthorizationCode(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  clientSecret?: string;
}) {
  const client = findOAuthClient(params.clientId);
  if (!client) throw new Error('Invalid client_id.');
  if (!client.isPublic && client.clientSecretHash) {
    if (!params.clientSecret || hashToken(params.clientSecret) !== client.clientSecretHash) {
      throw new Error('Invalid client_secret.');
    }
  }
  const codeHash = hashToken(String(params.code || ''));
  const entry = persistentStore.mcpOAuthCodes.find((c) => c.codeHash === codeHash);
  if (!entry) throw new Error('Invalid authorization code.');
  if (entry.consumedAtIso) throw new Error('Authorization code has already been used.');
  if (Date.now() > new Date(entry.expiresAtIso).getTime()) {
    throw new Error('Authorization code has expired.');
  }
  if (entry.clientId !== params.clientId || entry.redirectUri !== params.redirectUri) {
    throw new Error('client_id or redirect_uri mismatch.');
  }
  const computedChallenge = base64UrlSha256(String(params.codeVerifier || ''));
  const a = Buffer.from(computedChallenge);
  const b = Buffer.from(entry.codeChallenge);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('PKCE code_verifier validation failed.');
  }
  entry.consumedAtIso = new Date().toISOString();
  void syncMcpOAuthCodeToSupabase(entry);

  const familyId = `mcfam_${crypto.randomBytes(10).toString('hex')}`;
  return mintTokenPair({
    clientId: entry.clientId,
    ownerId: entry.ownerId,
    scopes: entry.scopes,
    resource: entry.resource,
    tokenFamilyId: familyId,
  });
}

export async function exchangeAuthorizationCodeDurable(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
  clientSecret?: string;
}) {
  const client = findOAuthClient(params.clientId);
  if (!client) throw new Error('Invalid client_id.');
  if (!client.isPublic && client.clientSecretHash) {
    if (!params.clientSecret || hashToken(params.clientSecret) !== client.clientSecretHash) {
      throw new Error('Invalid client_secret.');
    }
  }
  const codeHash = hashToken(String(params.code || ''));
  const atomic = await consumeMcpOAuthCodeAtomicInSupabase({
    codeHash,
    clientId: params.clientId,
    redirectUri: params.redirectUri,
  });
  if (atomic.checked) {
    if (!atomic.ok || !atomic.record) {
      throw new Error('Authorization code is invalid, expired, or already consumed.');
    }
    const challenge = String(atomic.record.code_challenge || '');
    const computed = base64UrlSha256(String(params.codeVerifier || ''));
    const a = Buffer.from(computed);
    const b = Buffer.from(challenge);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Error('PKCE code_verifier validation failed.');
    }
    const local = persistentStore.mcpOAuthCodes.find((c) => c.codeHash === codeHash);
    if (local) local.consumedAtIso = new Date().toISOString();
    const pair = mintTokenPair({
      clientId: String(atomic.record.client_id),
      ownerId: String(atomic.record.owner_id),
      scopes: Array.isArray(atomic.record.scopes_json) ? (atomic.record.scopes_json as string[]) : ['public:read'],
      resource: typeof atomic.record.resource === 'string' ? atomic.record.resource : undefined,
      tokenFamilyId: `mcfam_${crypto.randomBytes(10).toString('hex')}`,
    });
    return pair;
  }
  return exchangeAuthorizationCode(params);
}

function mintTokenPair(params: {
  clientId: string;
  ownerId: string;
  scopes: string[];
  resource?: string;
  tokenFamilyId: string;
}) {
  const now = Date.now();
  const accessToken = `vkmcp_at_${crypto.randomBytes(28).toString('base64url')}`;
  const refreshToken = `vkmcp_rt_${crypto.randomBytes(32).toString('base64url')}`;
  const record: ServerMcpOAuthToken = {
    id: `mctok_${crypto.randomBytes(10).toString('hex')}`,
    clientId: params.clientId,
    ownerId: params.ownerId,
    accessTokenHash: hashToken(accessToken),
    refreshTokenHash: hashToken(refreshToken),
    tokenFamilyId: params.tokenFamilyId,
    scopes: params.scopes,
    resource: params.resource,
    accessExpiresAtIso: new Date(now + ACCESS_TOKEN_TTL_MS).toISOString(),
    refreshExpiresAtIso: new Date(now + REFRESH_TOKEN_TTL_MS).toISOString(),
    createdAtIso: new Date(now).toISOString(),
  };
  persistentStore.mcpOAuthTokens.push(record);
  persistStoreSoon();
  void syncMcpOAuthTokenToSupabase(record);
  return {
    token_type: 'Bearer' as const,
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
    scope: params.scopes.join(' '),
    token_id: record.id,
  };
}

export function rotateRefreshToken(params: {
  refreshToken: string;
  clientId: string;
  clientSecret?: string;
}) {
  const client = findOAuthClient(params.clientId);
  if (!client) throw new Error('Invalid client_id.');
  if (!client.isPublic && client.clientSecretHash) {
    if (!params.clientSecret || hashToken(params.clientSecret) !== client.clientSecretHash) {
      throw new Error('Invalid client_secret.');
    }
  }
  const rtHash = hashToken(String(params.refreshToken || ''));
  const entry = persistentStore.mcpOAuthTokens.find((t) => t.refreshTokenHash === rtHash);
  if (!entry) throw new Error('Invalid refresh token.');

  // Refresh token reuse detection: revoke the entire token family immediately
  if (entry.revokedAtIso) {
    const revokedAt = new Date().toISOString();
    for (const tok of persistentStore.mcpOAuthTokens) {
      if (tok.tokenFamilyId === entry.tokenFamilyId) tok.revokedAtIso = revokedAt;
    }
    persistStoreSoon();
    void revokeMcpOAuthFamilyInSupabase(entry.tokenFamilyId, revokedAt);
    throw new Error('Refresh token reuse detected. Token family revoked for security.');
  }
  if (entry.clientId !== params.clientId) {
    throw new Error('client_id mismatch.');
  }
  if (Date.now() > new Date(entry.refreshExpiresAtIso).getTime()) {
    throw new Error('Refresh token expired.');
  }

  entry.revokedAtIso = new Date().toISOString();
  void syncMcpOAuthTokenToSupabase(entry);
  return mintTokenPair({
    clientId: entry.clientId,
    ownerId: entry.ownerId,
    scopes: entry.scopes,
    resource: entry.resource,
    tokenFamilyId: entry.tokenFamilyId,
  });
}

export async function rotateRefreshTokenDurable(params: {
  refreshToken: string;
  clientId: string;
  clientSecret?: string;
}) {
  const client = findOAuthClient(params.clientId);
  if (!client) throw new Error('Invalid client_id.');
  if (!client.isPublic && client.clientSecretHash) {
    if (!params.clientSecret || hashToken(params.clientSecret) !== client.clientSecretHash) {
      throw new Error('Invalid client_secret.');
    }
  }
  const now = Date.now();
  const rtHash = hashToken(String(params.refreshToken || ''));
  const newId = `mctok_${crypto.randomBytes(10).toString('hex')}`;
  const newAccess = `vkmcp_at_${crypto.randomBytes(28).toString('base64url')}`;
  const newRefresh = `vkmcp_rt_${crypto.randomBytes(32).toString('base64url')}`;
  const accessExpiresAtIso = new Date(now + ACCESS_TOKEN_TTL_MS).toISOString();
  const refreshExpiresAtIso = new Date(now + REFRESH_TOKEN_TTL_MS).toISOString();

  const atomic = await rotateMcpOAuthTokenAtomicInSupabase({
    refreshTokenHash: rtHash,
    clientId: params.clientId,
    newId,
    newAccessHash: hashToken(newAccess),
    newRefreshHash: hashToken(newRefresh),
    accessExpiresAtIso,
    refreshExpiresAtIso,
  });
  if (atomic.checked) {
    if (!atomic.ok || !atomic.record) {
      throw new Error(
        atomic.error === 'refresh_token_reuse_detected'
          ? 'Refresh token reuse detected. Token family revoked for security.'
          : atomic.error || 'Refresh token rotation rejected.'
      );
    }
    const scopes = Array.isArray(atomic.record.scopes_json)
      ? (atomic.record.scopes_json as string[])
      : ['public:read'];
    const localOld = persistentStore.mcpOAuthTokens.find((t) => t.refreshTokenHash === rtHash);
    if (localOld) localOld.revokedAtIso = new Date(now).toISOString();
    persistentStore.mcpOAuthTokens.push({
      id: newId,
      clientId: params.clientId,
      ownerId: String(atomic.record.owner_id),
      accessTokenHash: hashToken(newAccess),
      refreshTokenHash: hashToken(newRefresh),
      tokenFamilyId: String(atomic.record.token_family_id),
      scopes,
      resource: typeof atomic.record.resource === 'string' ? atomic.record.resource : undefined,
      accessExpiresAtIso,
      refreshExpiresAtIso,
      createdAtIso: new Date(now).toISOString(),
    });
    persistStoreSoon();
    return {
      token_type: 'Bearer' as const,
      access_token: newAccess,
      refresh_token: newRefresh,
      expires_in: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
      scope: scopes.join(' '),
      token_id: newId,
    };
  }
  return rotateRefreshToken(params);
}

export function verifyMcpOAuthAccessToken(rawToken: string): ServerMcpOAuthToken | null {
  if (!rawToken || !rawToken.startsWith('vkmcp_at_')) return null;
  const hash = hashToken(rawToken);
  const entry = persistentStore.mcpOAuthTokens.find((t) => t.accessTokenHash === hash);
  if (!entry || entry.revokedAtIso) return null;
  if (Date.now() > new Date(entry.accessExpiresAtIso).getTime()) return null;
  entry.lastUsedAtIso = new Date().toISOString();
  persistStoreSoon();
  return entry;
}

export function revokeMcpOAuthToken(rawToken: string, ownerId?: string): boolean {
  const hash = hashToken(String(rawToken || ''));
  const entry = persistentStore.mcpOAuthTokens.find(
    (t) =>
      (t.accessTokenHash === hash || t.refreshTokenHash === hash || t.id === rawToken) &&
      (!ownerId || t.ownerId === ownerId)
  );
  if (!entry) return false;
  const now = new Date().toISOString();
  for (const tok of persistentStore.mcpOAuthTokens) {
    if (tok.tokenFamilyId === entry.tokenFamilyId) tok.revokedAtIso = now;
  }
  persistStoreSoon();
  void revokeMcpOAuthFamilyInSupabase(entry.tokenFamilyId, now);
  return true;
}

export function listActiveOAuthGrantsForOwner(ownerId: string) {
  return persistentStore.mcpOAuthTokens
    .filter((t) => t.ownerId === ownerId && !t.revokedAtIso)
    .map((t) => {
      const client = findOAuthClient(t.clientId);
      return {
        id: t.id,
        clientId: t.clientId,
        clientName: client?.clientName || t.clientId,
        scopes: t.scopes,
        accessExpiresAtIso: t.accessExpiresAtIso,
        refreshExpiresAtIso: t.refreshExpiresAtIso,
        lastUsedAtIso: t.lastUsedAtIso,
        createdAtIso: t.createdAtIso,
      };
    });
}
