import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-db-cloud-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(tempDir, 'cloud-storage');
process.env.AUTH_ENCRYPTION_KEY = 'test-auth-encryption-key-32bytes-ok!';
process.env.API_SIGNING_SECRET = 'test-api-signing-secret-32bytes-ok!!';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { createUserSession, hashPasswordArgon2id } = await import('../server/services/authService.ts');
const { executeAccountDeletionJob } = await import('../server/services/databaseCloudService.ts');
const { setPgPoolFactoryForTest, closeAllProjectPgPools } = await import(
  '../server/services/postgresProjectExecutor.ts'
);
const { createTestPgPoolFactory } = await import('./helpers/testPgPool.ts');

let server: http.Server;
let testApp: ReturnType<typeof createVarkyroApp>;
let baseUrl = '';
let userACookie = '';
let userACsrf = '';
let userBCookie = '';
let userBCsrf = '';
let userAUid = 'usr_cloud_a';
let userBUid = 'usr_cloud_b';
let emailApiKey = '';
let dbWriteKey = '';
let dbReadKey = '';
let revokedDbKey = '';

function authHeaders(cookie: string, csrf: string, json = true) {
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    Cookie: cookie,
    Origin: 'http://localhost:3000',
    'X-CSRF-Token': csrf,
  };
}

async function seedUser(uid: string, email: string, password: string) {
  const passwordHash = await hashPasswordArgon2id(password);
  const now = new Date().toISOString();
  persistentStore.authUsers[uid] = {
    uid,
    email,
    displayName: uid,
    workspaceName: `${uid}-ws`,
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
  const user = persistentStore.authUsers[uid];
  const fakeReq = {
    headers: { 'user-agent': 'test-suite' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  const session = createUserSession(user, fakeReq, 'password');
  const csrf = crypto.randomBytes(16).toString('hex');
  return {
    cookie: `varkyro_session=${session.sessionToken}; varkyro_csrf=${csrf}`,
    csrf,
  };
}

before(async () => {
  resetStoreForTest();
  setPgPoolFactoryForTest(createTestPgPoolFactory());
  const a = await seedUser(userAUid, 'alpha@varkyro.test', 'StrongPass!123');
  userACookie = a.cookie;
  userACsrf = a.csrf;
  const b = await seedUser(userBUid, 'beta@varkyro.test', 'StrongPass!456');
  userBCookie = b.cookie;
  userBCsrf = b.csrf;

  // Seed a legal billing invoice for user A to verify retention after account deletion
  persistentStore.billingInvoicesStore.push({
    id: 'inv_legal_a',
    ownerId: userAUid,
    paymentId: 'pay_legal_a',
    invoiceNumber: 'VK-2026-0001',
    planName: 'Pro',
    billingCycle: 'monthly',
    amountMinor: 199900,
    amountFormatted: '₹1,999.00',
    currency: 'INR',
    status: 'paid',
    issuedAtIso: new Date().toISOString(),
  });

  testApp = createVarkyroApp({ enableBackgroundWorker: false });
  server = testApp.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;

  // Create Email API key (vk_live_*)
  const emailKeyRes = await fetch(`${baseUrl}/api/v1/apikeys`, {
    method: 'POST',
    headers: authHeaders(userACookie, userACsrf),
    body: JSON.stringify({ name: 'Email Key', permission: 'full_access' }),
  });
  assert.ok(emailKeyRes.status === 200 || emailKeyRes.status === 201);
  const emailKeyJson = (await emailKeyRes.json()) as {
    fullSecret?: string;
    apiKey?: string;
  };
  emailApiKey = emailKeyJson.fullSecret || emailKeyJson.apiKey || '';
  assert.ok(emailApiKey.startsWith('vk_') && !emailApiKey.startsWith('vk_db_'));

  // Create Database write key (vk_db_live_*)
  const dbKeyRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
    method: 'POST',
    headers: authHeaders(userACookie, userACsrf),
    body: JSON.stringify({ name: 'DB Write Key', environment: 'live', scopes: ['read', 'write'] }),
  });
  assert.equal(dbKeyRes.status, 201);
  dbWriteKey = ((await dbKeyRes.json()) as { apiKey: string }).apiKey;
  assert.ok(dbWriteKey.startsWith('vk_db_live_'));

  // Create Database read-only key (vk_db_test_*)
  const dbReadRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
    method: 'POST',
    headers: authHeaders(userACookie, userACsrf),
    body: JSON.stringify({ name: 'DB Read Key', environment: 'test', scopes: ['read'] }),
  });
  assert.equal(dbReadRes.status, 201);
  dbReadKey = ((await dbReadRes.json()) as { apiKey: string }).apiKey;
  assert.ok(dbReadKey.startsWith('vk_db_test_'));

  // Create and immediately revoke a Database key
  const revRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
    method: 'POST',
    headers: authHeaders(userACookie, userACsrf),
    body: JSON.stringify({ name: 'To Revoke', scopes: ['read'] }),
  });
  const revJson = (await revRes.json()) as { key: { id: string }; apiKey: string };
  revokedDbKey = revJson.apiKey;
  const doRev = await fetch(`${baseUrl}/api/v1/db/api-keys/${revJson.key.id}/revoke`, {
    method: 'POST',
    headers: authHeaders(userACookie, userACsrf),
  });
  assert.equal(doRev.status, 200);
});

after(async () => {
  setPgPoolFactoryForTest(null);
  await closeAllProjectPgPools();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Strict Email API vs Database API key separation', () => {
  it('rejects Database API key (vk_db_*) on Email API routes with HTTP 403', async () => {
    const res = await fetch(`${baseUrl}/api/v1/domains`, {
      headers: { Authorization: `Bearer ${dbWriteKey}` },
    });
    assert.equal(res.status, 403);
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, 'wrong_api_system');
  });

  it('rejects Email API key (vk_live_*) on Database API and MCP routes with HTTP 403', async () => {
    const dbRes = await fetch(`${baseUrl}/api/v1/db/projects`, {
      headers: { Authorization: `Bearer ${emailApiKey}` },
    });
    assert.equal(dbRes.status, 403);
    assert.equal(((await dbRes.json()) as { code?: string }).code, 'wrong_api_system');

    const mcpRes = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${emailApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(mcpRes.status, 403);
    assert.equal(((await mcpRes.json()) as { code?: string }).code, 'wrong_api_system');
  });

  it('rejects revoked Database API key with HTTP 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/db/projects`, {
      headers: { Authorization: `Bearer ${revokedDbKey}` },
    });
    assert.equal(res.status, 401);
  });
});

describe('Database Cloud: Projects, Safe SQL, Export/Import, Clone & Delete', () => {
  let projectId = '';

  it('creates project, tables, runs CRUD SQL, blocks injection & enforces read-only scope', async () => {
    const createRes = await fetch(`${baseUrl}/api/v1/db/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alpha Prod', region: 'ap-south-1' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { project: { id: string; name: string } };
    projectId = created.project.id;

    // Cross-tenant isolation check
    const crossRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}`, {
      headers: authHeaders(userBCookie, userBCsrf, false),
    });
    assert.equal(crossRes.status, 404);

    // Create table via SQL
    const tblRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql: 'CREATE TABLE contacts (id text PRIMARY KEY, name text, role text);' }),
    });
    assert.equal(tblRes.status, 200);

    // Insert row
    const insRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql: "INSERT INTO contacts (name, role) VALUES ('Aarav', 'admin');" }),
    });
    assert.equal(insRes.status, 200);

    // Read-only key can SELECT
    const selRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql: "SELECT name, role FROM contacts WHERE role = 'admin';" }),
    });
    assert.equal(selRes.status, 200);
    const selJson = (await selRes.json()) as { rows: Array<{ name: string }> };
    assert.equal(selJson.rows.length, 1);
    assert.equal(selJson.rows[0].name, 'Aarav');

    // Read-only key is DENIED on INSERT
    const deniedWrite = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql: "INSERT INTO contacts (name, role) VALUES ('Mallory', 'hacker');" }),
    });
    assert.equal(deniedWrite.status, 403);

    // Stacked SQL injection rejected
    const sqliRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql: 'SELECT * FROM contacts; DROP TABLE contacts;' }),
    });
    assert.equal(sqliRes.status, 400);

    // Export SQL & JSON
    const sqlExp = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/export?format=sql`, {
      headers: { Authorization: `Bearer ${dbReadKey}` },
    });
    assert.equal(sqlExp.status, 200);
    assert.ok((await sqlExp.text()).includes('CREATE TABLE IF NOT EXISTS "contacts"'));

    // Clone project
    const cloneRes = await fetch(`${baseUrl}/api/v1/db/projects/${projectId}/clone`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alpha Clone' }),
    });
    assert.equal(cloneRes.status, 201);
    const clonedId = ((await cloneRes.json()) as { project: { id: string } }).project.id;

    // Delete requires exact name match
    const badDel = await fetch(`${baseUrl}/api/v1/db/projects/${clonedId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmName: 'wrong-name' }),
    });
    assert.equal(badDel.status, 400);
    const okDel = await fetch(`${baseUrl}/api/v1/db/projects/${clonedId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmName: 'Alpha Clone' }),
    });
    assert.equal(okDel.status, 200);
  });

  it('fails closed with HTTP 503 when PostgreSQL connection URI is unconfigured and never leaks encryptedConnectionUri', async () => {
    const project = persistentStore.dbProjects.find((p) => p.ownerId === userAUid && p.status !== 'deleted');
    assert.ok(project, 'Expected active project for user A');
    const prevCipher = project.encryptedConnectionUri;
    project.encryptedConnectionUri = 'v1:mock-encrypted-pg-uri';

    try {
      const listRes = await fetch(`${baseUrl}/api/v1/db/projects`, {
        headers: { Authorization: `Bearer ${dbReadKey}` },
      });
      assert.equal(listRes.status, 200);
      const listText = await listRes.text();
      assert.ok(!listText.includes('mock-encrypted-pg-uri'), 'encryptedConnectionUri must never leak in GET /projects');
      assert.ok(!listText.includes('encryptedConnectionUri'));

      const detailRes = await fetch(`${baseUrl}/api/v1/db/projects/${project.id}`, {
        headers: { Authorization: `Bearer ${dbReadKey}` },
      });
      assert.equal(detailRes.status, 200);
      const detailText = await detailRes.text();
      assert.ok(!detailText.includes('encryptedConnectionUri'));

      const mcpList = await fetch(`${baseUrl}/api/v1/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 99,
          method: 'tools/call',
          params: { name: 'list_projects', arguments: {} },
        }),
      });
      assert.equal(mcpList.status, 200);
      const mcpText = await mcpList.text();
      assert.ok(!mcpText.includes('encryptedConnectionUri'));

      // Disable test pool factory and clear encrypted URI -> SQL endpoints MUST return 503 configuration_required
      project.encryptedConnectionUri = undefined;
      setPgPoolFactoryForTest(null);
      await closeAllProjectPgPools();

      const unconfiguredQuery = await fetch(`${baseUrl}/api/v1/db/projects/${project.id}/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql: 'SELECT 1' }),
      });
      assert.equal(unconfiguredQuery.status, 503);
      assert.equal(((await unconfiguredQuery.json()) as { code?: string }).code, 'configuration_required');

      const unconfiguredTable = await fetch(`${baseUrl}/api/v1/db/projects/${project.id}/tables`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableName: 'fail_closed', columns: [{ name: 'id', type: 'text', primaryKey: true }] }),
      });
      assert.equal(unconfiguredTable.status, 503);

      const unconfiguredExport = await fetch(`${baseUrl}/api/v1/db/projects/${project.id}/export?format=json`, {
        headers: { Authorization: `Bearer ${dbReadKey}` },
      });
      assert.equal(unconfiguredExport.status, 503);
    } finally {
      project.encryptedConnectionUri = prevCipher;
      setPgPoolFactoryForTest(createTestPgPoolFactory());
      await closeAllProjectPgPools();
    }
  });
});

describe('Storage, Realtime, Edge Functions & Vector DB', () => {
  it('uploads/downloads via signed URL and rejects tampered signature', async () => {
    const bRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'assets-a', visibility: 'private' }),
    });
    assert.equal(bRes.status, 201);
    const bucketId = ((await bRes.json()) as { bucket: { id: string } }).bucket.id;

    const upRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets/${bucketId}/objects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'hello.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('VARKYRO STORAGE OK').toString('base64'),
      }),
    });
    assert.equal(upRes.status, 201);
    const objId = ((await upRes.json()) as { object: { id: string } }).object.id;

    // Cross-tenant cannot sign User A object
    const crossSign = await fetch(`${baseUrl}/api/v1/db/storage/objects/${objId}/signed-url`, {
      method: 'POST',
      headers: authHeaders(userBCookie, userBCsrf),
      body: JSON.stringify({ expiresInSec: 120 }),
    });
    assert.equal(crossSign.status, 404);

    const signRes = await fetch(`${baseUrl}/api/v1/db/storage/objects/${objId}/signed-url`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresInSec: 120 }),
    });
    assert.equal(signRes.status, 200);
    const { url } = (await signRes.json()) as { url: string };

    const dlOk = await fetch(`${baseUrl}${url}`);
    assert.equal(dlOk.status, 200);
    assert.equal(await dlOk.text(), 'VARKYRO STORAGE OK');

    const tamperedUrl = url.replace(
      /\/signed\/([^/]+)\/download$/,
      (_m, tok) => `/signed/${tok.slice(0, -1)}${tok.endsWith('X') ? 'Y' : 'X'}/download`
    );
    const dlTampered = await fetch(`${baseUrl}${tamperedUrl}`);
    assert.equal(dlTampered.status, 403);
  });

  it('creates Realtime channel and publishes events', async () => {
    const chRes = await fetch(`${baseUrl}/api/v1/db/realtime/channels`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'orders-live' }),
    });
    assert.equal(chRes.status, 201);
    const chId = ((await chRes.json()) as { channel: { id: string } }).channel.id;

    const pubRes = await fetch(`${baseUrl}/api/v1/db/realtime/channels/${chId}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'order.created', payload: { orderId: 'ord_1' } }),
    });
    assert.equal(pubRes.status, 201);
  });

  it('runs Edge Function in isolated sandbox without leaking secrets or exposing process', async () => {
    const fnRes = await fetch(`${baseUrl}/api/v1/db/functions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'greeter',
        codeSource:
          'return { ok: true, hasProcess: typeof process !== "undefined", keyLen: (env.MY_SECRET || "").length, name: input.name };',
        envVars: { MY_SECRET: 'real-hidden-secret-999' },
      }),
    });
    assert.equal(fnRes.status, 201);
    const fnBody = await fnRes.text();
    assert.ok(!fnBody.includes('real-hidden-secret-999'), 'Encrypted env secret must never be returned');
    const fnParsed = JSON.parse(fnBody) as { function: { id: string; encryptedEnv?: unknown } };
    assert.equal(fnParsed.function.encryptedEnv, undefined);
    const fnId = fnParsed.function.id;

    const invRes = await fetch(`${baseUrl}/api/v1/db/functions/${fnId}/invoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: { name: 'Kunal' } }),
    });
    assert.equal(invRes.status, 200);
    const invJson = (await invRes.json()) as {
      result: { hasProcess: boolean; keyLen: number; name: string };
    };
    assert.equal(invJson.result.hasProcess, false);
    assert.equal(invJson.result.keyLen, 'real-hidden-secret-999'.length);
    assert.equal(invJson.result.name, 'Kunal');
  });

  it('performs real cosine similarity ranking and metadata filtering in Vector DB', async () => {
    const cRes = await fetch(`${baseUrl}/api/v1/db/vector/collections`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'docs-v1', dimensions: 3, metric: 'cosine' }),
    });
    assert.equal(cRes.status, 201);
    const colId = ((await cRes.json()) as { collection: { id: string } }).collection.id;

    await fetch(`${baseUrl}/api/v1/db/vector/collections/${colId}/embeddings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentText: 'Email guide', embedding: [1, 0, 0], metadata: { topic: 'email' } }),
    });
    await fetch(`${baseUrl}/api/v1/db/vector/collections/${colId}/embeddings`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contentText: 'Billing guide', embedding: [0, 1, 0], metadata: { topic: 'billing' } }),
    });

    const searchRes = await fetch(`${baseUrl}/api/v1/db/vector/collections/${colId}/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ queryEmbedding: [0.9, 0.1, 0], topK: 2 }),
    });
    assert.equal(searchRes.status, 200);
    const matches = ((await searchRes.json()) as { matches: Array<{ contentText: string }> }).matches;
    assert.equal(matches[0].contentText, 'Email guide');

    const filteredRes = await fetch(`${baseUrl}/api/v1/db/vector/collections/${colId}/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ queryEmbedding: [0.9, 0.1, 0], topK: 2, metadataFilter: { topic: 'billing' } }),
    });
    const filtered = ((await filteredRes.json()) as { matches: Array<{ contentText: string }> }).matches;
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].contentText, 'Billing guide');
  });
});

describe('Connectors, SSRF Guard, MCP Server, Backups & Scheduled Account Deletion', () => {
  it('authenticates connector credentials against provider, rejects invalid tokens, and blocks SSRF', async () => {
    const prevFetch = testApp.locals.connectorVerifyFetch;
    testApp.locals.connectorVerifyFetch = (async (_url: string, init?: RequestInit) => {
      const auth = String((init?.headers as Record<string, string>)?.Authorization || '');
      if (auth.includes('sk-verified-valid-key-999')) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const badRes = await fetch(`${baseUrl}/api/v1/db/connectors/openai/connect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ secretToken: 'sk-invalid-bad-key-000' }),
      });
      assert.equal(badRes.status, 422);
      const badBody = (await badRes.json()) as { installation?: { status: string } };
      assert.equal(badBody.installation?.status, 'error');

      const connRes = await fetch(`${baseUrl}/api/v1/db/connectors/openai/connect`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ secretToken: 'sk-verified-valid-key-999' }),
      });
      assert.equal(connRes.status, 200);
      const rawText = await connRes.text();
      assert.ok(!rawText.includes('sk-verified-valid-key-999'));
      const parsed = JSON.parse(rawText) as { installation: { status: string } };
      assert.equal(parsed.installation.status, 'connected');
    } finally {
      testApp.locals.connectorVerifyFetch = prevFetch;
    }

    for (const badUrl of [
      'http://127.0.0.1:3000/secret',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/internal',
    ]) {
      const ssrfRes = await fetch(`${baseUrl}/api/v1/db/custom-connectors`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bad SSRF', baseUrl: badUrl, authType: 'none' }),
      });
      assert.equal(ssrfRes.status, 400, `Expected SSRF block for ${badUrl}`);
    }
  });

  it('enforces MCP auth, scopes, and writes audit logs', async () => {
    const unauth = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(unauth.status, 401);

    const listRes = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal(listRes.status, 200);
    const tools = ((await listRes.json()) as { result: { tools: Array<{ name: string }> } }).result.tools;
    assert.ok(tools.length >= 13);

    const deniedCall = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbReadKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'create_table', arguments: { projectId: 'x', tableName: 't', columns: [] } },
      }),
    });
    assert.equal(deniedCall.status, 403);

    const auditRes = await fetch(`${baseUrl}/api/v1/mcp/audit-logs`, {
      headers: { Authorization: `Bearer ${dbReadKey}` },
    });
    const logs = ((await auditRes.json()) as { logs: Array<{ status: string }> }).logs;
    assert.ok(logs.some((l) => l.status === 'denied'));
  });

  it('verifies backup SHA-256 restore test and migration report without leaking creds', async () => {
    const projId = persistentStore.dbProjects.find((p) => p.ownerId === userAUid && p.status !== 'deleted')!.id;
    const bkpRes = await fetch(`${baseUrl}/api/v1/db/backups`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ resourceType: 'database_project', resourceId: projId, format: 'json' }),
    });
    assert.equal(bkpRes.status, 201);
    const bkpId = ((await bkpRes.json()) as { backup: { id: string } }).backup.id;

    const testRes = await fetch(`${baseUrl}/api/v1/db/backups/${bkpId}/test-restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}` },
    });
    assert.equal(testRes.status, 200);
    assert.equal(((await testRes.json()) as { restoreTestStatus: string }).restoreTestStatus, 'passed');

    const migRes = await fetch(`${baseUrl}/api/v1/db/migrations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbWriteKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceProjectId: projId,
        destinationProvider: 'postgresql',
        destinationHost: 'db.target.example.com',
        destinationCredentials: 'postgres://admin:supersecretpw@db.target.example.com/app',
      }),
    });
    assert.equal(migRes.status, 201);
    const migRaw = await migRes.text();
    assert.ok(!migRaw.includes('supersecretpw'), 'Migration credentials must never be returned');
  });

  it('handles scheduled account deletion (password check, cancel, idempotent wipe, billing retention)', async () => {
    const badPw = await fetch(`${baseUrl}/api/v1/account/deletion/schedule`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({ graceHours: 48, password: 'wrong', confirmation: 'DELETE MY ACCOUNT' }),
    });
    assert.equal(badPw.status, 403);

    const sched = await fetch(`${baseUrl}/api/v1/account/deletion/schedule`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({ graceHours: 24, password: 'StrongPass!123', confirmation: 'DELETE MY ACCOUNT' }),
    });
    assert.equal(sched.status, 201);

    const cancel = await fetch(`${baseUrl}/api/v1/account/deletion/cancel`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
    });
    assert.equal(cancel.status, 200);

    // Reschedule and execute completion idempotently
    await fetch(`${baseUrl}/api/v1/account/deletion/schedule`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({ graceHours: 24, password: 'StrongPass!123', confirmation: 'DELETE MY ACCOUNT' }),
    });
    const exec1 = await executeAccountDeletionJob(userAUid);
    assert.equal(exec1.completed, true);
    const exec2 = await executeAccountDeletionJob(userAUid);
    assert.equal(exec2.completed, true);

    assert.equal(persistentStore.dbProjects.filter((p) => p.ownerId === userAUid).length, 0);
    assert.equal(persistentStore.dbApiKeys.filter((k) => k.ownerId === userAUid).length, 0);
    assert.equal(
      persistentStore.billingInvoicesStore.filter((i) => i.ownerId === userAUid).length,
      1,
      'Legally required billing invoice must be retained'
    );
  });

  it('validates migration 018 SQL is additive, enables RLS, revokes anon, and supports pgvector', () => {
    const sql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/018_database_cloud_connectors_mcp_and_deletion.sql'),
      'utf8'
    );
    assert.ok(sql.includes("name = 'vector'"));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.database_projects'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.database_api_keys'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.mcp_audit_logs'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.account_deletion_jobs'));
    const rlsCount = (sql.match(/ENABLE ROW LEVEL SECURITY/g) || []).length;
    const revokeCount = (sql.match(/REVOKE ALL ON public\./g) || []).length;
    assert.ok(rlsCount >= 16, `Expected RLS on all 16+ tables, got ${rlsCount}`);
    assert.ok(revokeCount >= 16, `Expected anon revoke on all 16+ tables, got ${revokeCount}`);
  });
});
