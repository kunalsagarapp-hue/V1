import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-arch-mcp-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(tempDir, 'cloud-storage');
process.env.AUTH_ENCRYPTION_KEY = 'arch-test-auth-enc-key-32bytes-ok!!';
process.env.API_SIGNING_SECRET = 'arch-test-api-sign-key-32bytes-ok!!';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { createUserSession, hashPasswordArgon2id } = await import('../server/services/authService.ts');
const { executeWithIsolation, getCircuitStatus, resetCircuitForTest } = await import(
  '../server/services/failureIsolation.ts'
);

let server: http.Server;
let baseUrl = '';
let userCookie = '';
let userCsrf = '';
let userUid = 'usr_mcp_oauth_a';
let bucketId = '';
let emailApiKey = '';

function authHeaders(json = true) {
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    Cookie: userCookie,
    Origin: 'http://localhost:3000',
    'X-CSRF-Token': userCsrf,
  };
}

function makePkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

before(async () => {
  resetStoreForTest();
  const passwordHash = await hashPasswordArgon2id('OAuthPass!123');
  const now = new Date().toISOString();
  persistentStore.authUsers[userUid] = {
    uid: userUid,
    email: 'mcpowner@varkyro.test',
    displayName: 'MCP Owner',
    workspaceName: 'mcp-ws',
    authProvider: 'email',
    passwordHash,
    emailVerified: true,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [],
    createdAtIso: now,
    updatedAtIso: now,
  };
  const fakeReq = {
    headers: { 'user-agent': 'arch-test' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  const session = createUserSession(persistentStore.authUsers[userUid], fakeReq, 'password');
  userCsrf = crypto.randomBytes(16).toString('hex');
  userCookie = `varkyro_session=${session.sessionToken}; varkyro_csrf=${userCsrf}`;

  const app = createVarkyroApp({ enableBackgroundWorker: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Create Email API key to verify strict rejection on /mcp
  const ekRes = await fetch(`${baseUrl}/api/v1/apikeys`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name: 'Email Only', permission: 'full_access' }),
  });
  emailApiKey = ((await ekRes.json()) as { fullSecret: string }).fullSecret;

  // Create storage bucket for upload_file / download_file MCP tool tests
  const bRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name: 'mcp-files', visibility: 'private' }),
  });
  bucketId = ((await bRes.json()) as { bucket: { id: string } }).bucket.id;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Architecture contracts, health & provider adapters', () => {
  it('exposes module ownership registry, public platform info, and live adapter health', async () => {
    const [plat, contracts, health] = await Promise.all([
      fetch(`${baseUrl}/api/v1/public/platform`).then((r) => r.json() as Promise<any>),
      fetch(`${baseUrl}/api/v1/architecture/contracts`).then((r) => r.json() as Promise<any>),
      fetch(`${baseUrl}/api/v1/architecture/health`).then((r) => r.json() as Promise<any>),
    ]);
    assert.equal(plat.productName, 'VARKYRO EMAIL');
    assert.equal(plat.mcpEndpoint, '/mcp');
    assert.ok(contracts.modules.length >= 15);
    assert.ok(health.adapters.some((a: any) => a.adapter === 'postgres'));
    assert.ok(health.adapters.some((a: any) => a.adapter === 'object_storage'));
    assert.ok(health.adapters.some((a: any) => a.adapter === 'mcp'));
  });

  it('isolates faults with circuit breaker without crashing callers', async () => {
    resetCircuitForTest('test_fault_mod');
    let calls = 0;
    for (let i = 0; i < 3; i += 1) {
      await assert.rejects(() =>
        executeWithIsolation('test_fault_mod', async () => {
          calls += 1;
          throw new Error('simulated upstream failure');
        })
      );
    }
    assert.equal(calls, 3);
    assert.equal(getCircuitStatus('test_fault_mod').state, 'open');

    // Graceful fallback succeeds while circuit is open
    const fallback = await executeWithIsolation(
      'test_fault_mod',
      async () => {
        throw new Error('should not be called');
      },
      { fallback: () => 'degraded-safe' }
    );
    assert.equal(fallback, 'degraded-safe');
    resetCircuitForTest('test_fault_mod');
  });
});

describe('Remote MCP Server (official SDK Streamable HTTP) + OAuth 2.1 PKCE', () => {
  it('publishes RFC 9728 / RFC 8414 discovery metadata and rejects unauth / Email keys on /mcp', async () => {
    const prm = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`).then((r) => r.json() as Promise<any>);
    const asm = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`).then((r) => r.json() as Promise<any>);
    assert.ok(prm.resource.endsWith('/mcp'));
    assert.deepEqual(asm.code_challenge_methods_supported, ['S256']);

    const unauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(unauth.status, 401);
    assert.ok(unauth.headers.get('www-authenticate')?.includes('oauth-protected-resource'));

    const wrongKey = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${emailApiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal(wrongKey.status, 403);
    assert.equal(((await wrongKey.json()) as { code?: string }).code, 'wrong_api_system');
  });

  it('completes OAuth 2.1 PKCE flow, calls official MCP tools including upload/download, rotates & revokes tokens', async () => {
    // 1. Dynamic client registration (RFC 7591)
    const regRes = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Test AI Client',
        redirect_uris: ['http://127.0.0.1:9999/callback'],
      }),
    });
    assert.equal(regRes.status, 201);
    const client = (await regRes.json()) as { client_id: string };

    // 2. Reject insecure plain PKCE
    const plainRes = await fetch(
      `${baseUrl}/oauth/authorize?client_id=${client.client_id}&redirect_uri=http://127.0.0.1:9999/callback&response_type=code&code_challenge=short&code_challenge_method=plain`,
      { headers: { Accept: 'application/json' } }
    );
    assert.equal(plainRes.status, 400);

    // 3. Approve with PKCE S256 & granular scopes (read + storage write)
    const pkce = makePkce();
    const approveRes = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9999/callback',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        scopes: ['public:read', 'projects:read', 'storage:read', 'storage:write'],
      }),
    });
    assert.equal(approveRes.status, 200);
    const { code } = (await approveRes.json()) as { code: string };

    // 4. Wrong verifier rejected
    const badExchange = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9999/callback',
        code_verifier: 'wrong-verifier-value',
      }),
    });
    assert.equal(badExchange.status, 400);

    // 5. Valid exchange succeeds
    const tokRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9999/callback',
        code_verifier: pkce.verifier,
      }),
    });
    assert.equal(tokRes.status, 200);
    const tok = (await tokRes.json()) as { access_token: string; refresh_token: string };
    assert.ok(tok.access_token.startsWith('vkmcp_at_'));

    // 6. Code reuse rejected
    const reuseCode = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code,
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9999/callback',
        code_verifier: pkce.verifier,
      }),
    });
    assert.equal(reuseCode.status, 400);

    // 7. Call official @modelcontextprotocol/sdk /mcp endpoint: tools/list
    const mcpList = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(mcpList.status, 200);
    const mcpListJson = (await mcpList.json()) as { result: { tools: Array<{ name: string }> } };
    const names = mcpListJson.result.tools.map((t) => t.name);
    for (const expected of ['list_projects', 'upload_file', 'download_file', 'vector_search', 'create_backup']) {
      assert.ok(names.includes(expected), `Missing MCP tool ${expected}`);
    }

    // 8. Upload & download file via MCP tools
    const upRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'upload_file',
          arguments: {
            bucketId,
            fileName: 'mcp-note.txt',
            mimeType: 'text/plain',
            contentBase64: Buffer.from('Hello via official MCP SDK!').toString('base64'),
          },
        },
      }),
    });
    assert.equal(upRes.status, 200);
    const upData = JSON.parse(
      ((await upRes.json()) as { result: { content: Array<{ text: string }> } }).result.content[0].text
    ) as { id: string };

    const dlRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'download_file', arguments: { objectId: upData.id } },
      }),
    });
    const dlData = JSON.parse(
      ((await dlRes.json()) as { result: { content: Array<{ text: string }> } }).result.content[0].text
    ) as { contentBase64: string };
    assert.equal(Buffer.from(dlData.contentBase64, 'base64').toString('utf8'), 'Hello via official MCP SDK!');

    // 9. Unauthorized scope denied (no database:write granted)
    const deniedWrite = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'create_table', arguments: { projectId: 'p1', tableName: 'hack', columns: [{ name: 'id', type: 'text' }] } },
      }),
    });
    const deniedJson = (await deniedWrite.json()) as { result: { isError?: boolean } };
    assert.equal(deniedJson.result.isError, true);

    // 10. Refresh rotation + reuse detection revokes entire family
    const rotRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: tok.refresh_token,
        client_id: client.client_id,
      }),
    });
    assert.equal(rotRes.status, 200);
    const rotated = (await rotRes.json()) as { access_token: string };

    // Reuse old refresh token → triggers family revocation
    const reuseRes = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'refresh_token',
        refresh_token: tok.refresh_token,
        client_id: client.client_id,
      }),
    });
    assert.equal(reuseRes.status, 400);

    // Rotated access token must now be rejected because entire family was revoked
    const afterRevoke = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${rotated.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/list' }),
    });
    assert.equal(afterRevoke.status, 401);
  });

  it('validates migration 019 SQL is additive with RLS and anon revoked', () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/019_mcp_oauth21_and_architecture_registry.sql'),
      'utf8'
    );
    assert.ok(sql.includes('mcp_oauth_clients'));
    assert.ok(sql.includes('mcp_oauth_auth_codes'));
    assert.ok(sql.includes('mcp_oauth_tokens'));
    assert.ok(sql.includes('service_health_snapshots'));
    assert.equal((sql.match(/ENABLE ROW LEVEL SECURITY/g) || []).length, 4);
    assert.equal((sql.match(/REVOKE ALL ON public\./g) || []).length, 4);
  });
});
