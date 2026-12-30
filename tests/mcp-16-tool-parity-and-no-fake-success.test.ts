import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-mcp16-parity-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(tempDir, 'cloud-storage');
process.env.AUTH_ENCRYPTION_KEY = 'mcp16-parity-auth-enc-key-32bytes!';
process.env.AUTH_SESSION_SECRET = 'mcp16-parity-session-secret-32b!';
process.env.API_SIGNING_SECRET = 'mcp16-parity-api-sign-key-32bytes!';
process.env.ALLOW_SANDBOX_PG_PROVISIONING = 'true';

const { createVarkyroApp } = await import('../server.ts');
const { resetStoreForTest } = await import('../server/store.ts');
const { MCP_TOOLS } = await import('../server/services/databaseCloudService.ts');
const { simulateSandboxSend } = await import('../src/lib/apiClient.ts');

let server: http.Server;
let baseUrl = '';

interface CookieJar {
  sessionToken?: string;
  refreshToken?: string;
  csrfToken?: string;
}

function parseSetCookies(headers: Headers, jar: CookieJar): CookieJar {
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const rawList = typeof getSetCookie === 'function' ? getSetCookie.call(headers) : [];
  for (const raw of rawList) {
    const first = raw.split(';')[0] || '';
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const val = decodeURIComponent(first.slice(eq + 1).trim());
    if (name === 'varkyro_session') jar.sessionToken = val;
    if (name === 'varkyro_refresh') jar.refreshToken = val;
    if (name === 'varkyro_csrf') jar.csrfToken = val;
  }
  return jar;
}

function jarHeaders(jar: CookieJar, json = true): Record<string, string> {
  const pairs: string[] = [];
  if (jar.sessionToken) pairs.push(`varkyro_session=${encodeURIComponent(jar.sessionToken)}`);
  if (jar.refreshToken) pairs.push(`varkyro_refresh=${encodeURIComponent(jar.refreshToken)}`);
  if (jar.csrfToken) pairs.push(`varkyro_csrf=${encodeURIComponent(jar.csrfToken)}`);
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(pairs.length > 0 ? { Cookie: pairs.join('; ') } : {}),
    Origin: 'http://localhost:3000',
    ...(jar.csrfToken ? { 'X-CSRF-Token': jar.csrfToken } : {}),
  };
}

function makePkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({ enableBackgroundWorker: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('MCP 16-Tool Canonical Parity (/mcp & /api/v1/mcp) + No Fake Success', () => {
  it('executes all 16 MCP tools through both /mcp and /api/v1/mcp with authz & tenant isolation', async () => {
    const jarA: CookieJar = {};
    const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'mcp16.a@varkyro.test',
        password: 'Mcp16!Password#2026',
        displayName: 'MCP A',
        workspaceName: 'mcp16-a-ws',
      }),
    });
    assert.equal(regA.status, 201);
    parseSetCookies(regA.headers, jarA);

    // Setup DB API keys (full write + read-only)
    const writeKeyRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'MCP16 Write', environment: 'live', scopes: ['read', 'write'] }),
    });
    assert.equal(writeKeyRes.status, 201);
    const writeKey = ((await writeKeyRes.json()) as { apiKey: string }).apiKey;

    const readKeyRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'MCP16 ReadOnly', environment: 'live', scopes: ['read'] }),
    });
    assert.equal(readKeyRes.status, 201);
    const readKey = ((await readKeyRes.json()) as { apiKey: string }).apiKey;

    // Seed workspace resources (project, bucket, edge function, vector collection)
    const projRes = await fetch(`${baseUrl}/api/v1/db/projects`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'mcp16-proj', region: 'ap-south-1' }),
    });
    assert.equal(projRes.status, 201);
    const projectId = ((await projRes.json()) as { project: { id: string } }).project.id;

    const bucketRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'mcp16-bucket', visibility: 'private' }),
    });
    assert.equal(bucketRes.status, 201);
    const bucketId = ((await bucketRes.json()) as { bucket: { id: string } }).bucket.id;

    const edgeRes = await fetch(`${baseUrl}/api/v1/db/functions`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({
        name: 'mcp16-echo',
        projectId,
        codeSource: 'return { echoed: input.msg || "ok" };',
        status: 'active',
      }),
    });
    assert.equal(edgeRes.status, 201);
    const functionId = ((await edgeRes.json()) as { function: { id: string } }).function.id;

    const vecColRes = await fetch(`${baseUrl}/api/v1/db/vector/collections`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'mcp16-vec', dimensions: 3, metric: 'cosine' }),
    });
    assert.equal(vecColRes.status, 201);
    const collectionId = ((await vecColRes.json()) as { collection: { id: string } }).collection.id;

    await fetch(`${baseUrl}/api/v1/db/vector/collections/${collectionId}/embeddings`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ externalId: 'doc-1', contentText: 'hello', embedding: [1, 0, 0] }),
    });

    // Issue full-scope OAuth 2.1 PKCE token for /mcp
    const allScopes = Array.from(new Set(MCP_TOOLS.map((t) => t.oauthScope).concat(['database:write'])));
    const regClient = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'MCP16 Parity Client', redirect_uris: ['http://127.0.0.1:9911/cb'] }),
    }).then((r) => r.json() as Promise<{ client_id: string }>);

    const pkce = makePkce();
    const approve = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9911/cb',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        scopes: allScopes,
      }),
    }).then((r) => r.json() as Promise<{ code: string }>);

    const tok = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code: approve.code,
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9911/cb',
        code_verifier: pkce.verifier,
      }),
    }).then((r) => r.json() as Promise<{ access_token: string }>);

    const callLegacy = async (name: string, args: Record<string, unknown>, key = writeKey) => {
      const res = await fetch(`${baseUrl}/api/v1/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const json = (await res.json()) as { result?: { data: any }; error?: { code: number; message: string } };
      return { status: res.status, json };
    };

    const callOfficial = async (name: string, args: Record<string, unknown>, token = tok.access_token) => {
      const res = await fetch(`${baseUrl}/mcp`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      });
      const json = (await res.json()) as { result?: { isError?: boolean; content: Array<{ text: string }> } };
      return { status: res.status, json };
    };

    // Confirm exact 16 tools registered in BOTH interfaces
    assert.equal(MCP_TOOLS.length, 16);
    const officialList = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }).then((r) => r.json() as Promise<{ result: { tools: Array<{ name: string }> } }>);
    const legacyList = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${writeKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }).then((r) => r.json() as Promise<{ result: { tools: Array<{ name: string }> } }>);

    const officialNames = officialList.result.tools.map((t) => t.name).sort();
    const legacyNames = legacyList.result.tools.map((t) => t.name).sort();
    assert.deepEqual(officialNames, legacyNames);
    assert.equal(officialNames.length, 16);

    // Execute every single one of the 16 tools on BOTH endpoints
    const called = new Set<string>();
    const mark = (name: string) => called.add(name);

    // 1. get_public_platform_info
    const p1L = await callLegacy('get_public_platform_info', {});
    const p1O = await callOfficial('get_public_platform_info', {});
    assert.equal(p1L.status, 200);
    assert.equal(p1O.json.result?.isError, undefined);
    mark('get_public_platform_info');

    // 2. list_projects
    assert.equal((await callLegacy('list_projects', {})).status, 200);
    assert.equal((await callOfficial('list_projects', {})).json.result?.isError, undefined);
    mark('list_projects');

    // 3. get_project_details
    assert.equal((await callLegacy('get_project_details', { projectId })).status, 200);
    assert.equal((await callOfficial('get_project_details', { projectId })).json.result?.isError, undefined);
    mark('get_project_details');

    // 4. create_table (no live PostgreSQL attached -> BOTH interfaces must fail closed with identical error)
    const ctLegacy = await callLegacy('create_table', {
      projectId,
      tableName: 'tbl_legacy',
      columns: [{ name: 'id', type: 'text', primaryKey: true }],
    });
    const ctOfficial = await callOfficial('create_table', {
      projectId,
      tableName: 'tbl_official',
      columns: [{ name: 'id', type: 'text', primaryKey: true }],
    });
    assert.equal(ctLegacy.status, 400);
    assert.equal(ctOfficial.json.result?.isError, true);
    assert.equal(
      ctLegacy.json.error?.message,
      ctOfficial.json.result?.content[0].text,
      'create_table must return identical fail-closed error through both /api/v1/mcp and /mcp'
    );
    // Verify write scope guard on read-only DB key and OAuth token
    assert.equal(
      (
        await callLegacy(
          'create_table',
          { projectId, tableName: 'tbl_denied', columns: [{ name: 'id', type: 'text' }] },
          readKey
        )
      ).status,
      403
    );
    mark('create_table');

    // 5. list_tables
    assert.equal((await callLegacy('list_tables', { projectId })).status, 200);
    assert.equal((await callOfficial('list_tables', { projectId })).json.result?.isError, undefined);
    mark('list_tables');

    // 6. get_table_schema (missing table -> identical not-found error parity)
    const gtsLegacy = await callLegacy('get_table_schema', { projectId, tableName: 'tbl_legacy' });
    const gtsOfficial = await callOfficial('get_table_schema', { projectId, tableName: 'tbl_legacy' });
    assert.equal(gtsLegacy.status, 400);
    assert.equal(gtsOfficial.json.result?.isError, true);
    assert.equal(gtsLegacy.json.error?.message, gtsOfficial.json.result?.content[0].text);
    mark('get_table_schema');

    // 7. query_database (fail-closed PG error parity + privilege escalation guard on non-SELECT)
    const qLegacy = await callLegacy('query_database', { projectId, sql: 'SELECT 1' });
    const qOfficial = await callOfficial('query_database', { projectId, sql: 'SELECT 1' });
    assert.equal(qLegacy.status, 400);
    assert.equal(qOfficial.json.result?.isError, true);
    assert.equal(qLegacy.json.error?.message, qOfficial.json.result?.content[0].text);
    const deniedWriteLegacy = await callLegacy(
      'query_database',
      { projectId, sql: "INSERT INTO tbl_legacy (id) VALUES ('x')" },
      readKey
    );
    assert.equal(deniedWriteLegacy.status, 403);
    mark('query_database');

    // 8. upload_file
    const upLegacy = await callLegacy('upload_file', {
      bucketId,
      fileName: 'legacy.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('legacy').toString('base64'),
    });
    assert.equal(upLegacy.status, 200);
    const legacyObjId = upLegacy.json.result?.data.id as string;

    const upOfficial = await callOfficial('upload_file', {
      bucketId,
      fileName: 'official.txt',
      mimeType: 'text/plain',
      contentBase64: Buffer.from('official').toString('base64'),
    });
    assert.equal(upOfficial.json.result?.isError, undefined);
    const officialObjId = (JSON.parse(upOfficial.json.result!.content[0].text) as { id: string }).id;
    mark('upload_file');

    // 9. search_files
    assert.equal((await callLegacy('search_files', { bucketId })).status, 200);
    assert.equal((await callOfficial('search_files', { bucketId })).json.result?.isError, undefined);
    mark('search_files');

    // 10. download_file
    assert.equal((await callLegacy('download_file', { objectId: officialObjId })).status, 200);
    assert.equal((await callOfficial('download_file', { objectId: legacyObjId })).json.result?.isError, undefined);
    mark('download_file');

    // 11. get_storage_usage
    assert.equal((await callLegacy('get_storage_usage', {})).status, 200);
    assert.equal((await callOfficial('get_storage_usage', {})).json.result?.isError, undefined);
    mark('get_storage_usage');

    // 12. run_edge_function
    assert.equal((await callLegacy('run_edge_function', { functionId, input: { msg: 'L' } })).status, 200);
    assert.equal(
      (await callOfficial('run_edge_function', { functionId, input: { msg: 'O' } })).json.result?.isError,
      undefined
    );
    mark('run_edge_function');

    // 13. vector_search
    assert.equal(
      (await callLegacy('vector_search', { collectionId, queryEmbedding: [1, 0, 0], topK: 1 })).status,
      200
    );
    assert.equal(
      (await callOfficial('vector_search', { collectionId, queryEmbedding: [1, 0, 0], topK: 1 })).json.result?.isError,
      undefined
    );
    mark('vector_search');

    // 14. get_database_usage
    assert.equal((await callLegacy('get_database_usage', {})).status, 200);
    assert.equal((await callOfficial('get_database_usage', {})).json.result?.isError, undefined);
    mark('get_database_usage');

    // 15. create_backup
    assert.equal(
      (await callLegacy('create_backup', { resourceType: 'storage_bucket', resourceId: bucketId, format: 'json' })).status,
      200
    );
    assert.equal(
      (await callOfficial('create_backup', { resourceType: 'storage_bucket', resourceId: bucketId, format: 'json' }))
        .json.result?.isError,
      undefined
    );
    mark('create_backup');

    // 16. list_backups
    assert.equal((await callLegacy('list_backups', {})).status, 200);
    assert.equal((await callOfficial('list_backups', {})).json.result?.isError, undefined);
    mark('list_backups');

    assert.equal(called.size, 16, 'Every single one of the 16 MCP tools must be exercised on both interfaces');

    // Verify OAuth read-only token lacking public:read cannot bypass runCanonicalMcpTool on /mcp
    const limitedPkce = makePkce();
    const limitedApprove = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9911/cb',
        code_challenge: limitedPkce.challenge,
        code_challenge_method: 'S256',
        scopes: ['storage:read'],
      }),
    }).then((r) => r.json() as Promise<{ code: string }>);
    const limitedTok = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code: limitedApprove.code,
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9911/cb',
        code_verifier: limitedPkce.verifier,
      }),
    }).then((r) => r.json() as Promise<{ access_token: string }>);

    const deniedPub = await callOfficial('get_public_platform_info', {}, limitedTok.access_token);
    assert.equal(deniedPub.json.result?.isError, true);

    // Tenant isolation: User B cannot read User A project or object via MCP
    const jarB: CookieJar = {};
    const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'mcp16.b@varkyro.test',
        password: 'Mcp16B!Password#2026',
        displayName: 'MCP B',
        workspaceName: 'mcp16-b-ws',
      }),
    });
    assert.equal(regB.status, 201);
    parseSetCookies(regB.headers, jarB);

    const keyBRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
      method: 'POST',
      headers: jarHeaders(jarB),
      body: JSON.stringify({ name: 'MCP16 B', environment: 'live', scopes: ['read', 'write'] }),
    });
    const keyB = ((await keyBRes.json()) as { apiKey: string }).apiKey;
    const crossTenant = await callLegacy('download_file', { objectId: legacyObjId }, keyB);
    assert.equal(crossTenant.status, 400);
    assert.ok(crossTenant.json.error?.message.includes('not found'));
  });

  it('simulateSandboxSend never fabricates fake success IDs on failure, backend outage, or timeout', async () => {
    const origFetch = globalThis.fetch;
    try {
      // Real sandbox backend confirmation
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            id: 'sbx-real-1234',
            status: 'HTTP 200 (Sandbox)',
            target: 'delivered@varkyro.dev',
            sandbox: true,
            delivered: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;
      const ok = await simulateSandboxSend('delivered@varkyro.dev');
      assert.equal(ok.id, 'sbx-real-1234');
      assert.equal(ok.sandbox, true);
      assert.equal(ok.delivered, false);

      // HTTP 500 error must reject
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: 'Sandbox backend down' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;
      await assert.rejects(() => simulateSandboxSend('delivered@varkyro.dev'), /Sandbox backend down/);

      // Network failure must reject
      globalThis.fetch = (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch;
      await assert.rejects(() => simulateSandboxSend('delivered@varkyro.dev'), /Backend unavailable/);

      // Timeout must reject
      globalThis.fetch = ((_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        })) as typeof fetch;
      await assert.rejects(() => simulateSandboxSend('delivered@varkyro.dev', 30), /Timeout error/);

      // Missing ID in 200 payload must reject
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ status: 'OK' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;
      await assert.rejects(() => simulateSandboxSend('delivered@varkyro.dev'), /Invalid sandbox response/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
