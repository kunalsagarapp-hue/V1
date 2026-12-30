import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-master-repairs-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(tempDir, 'cloud-storage');
process.env.AUTH_ENCRYPTION_KEY = 'test-auth-encryption-key-32bytes-ok!';
process.env.API_SIGNING_SECRET = 'test-api-signing-secret-32bytes-ok!!';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, persistStoreNow, resetStoreForTest } = await import('../server/store.ts');
const { createUserSession, hashPasswordArgon2id } = await import('../server/services/authService.ts');
const {
  assertDurableWriteOk,
  hydratePlatformStateFromSupabase,
} = await import('../server/db/platformDurableRepository.ts');
const { hydrateStoreFromSupabase } = await import('../server/db/durableStateRepository.ts');
const { getOAuthProvidersStatus } = await import('../server/services/oauthService.ts');
const { CloudConfigurationError, createDatabaseProjectDurable } = await import(
  '../server/services/databaseCloudService.ts'
);

let server: http.Server;
let testApp: ReturnType<typeof createVarkyroApp>;
let baseUrl = '';
let userACookie = '';
let userACsrf = '';
let userBCookie = '';
let userBCsrf = '';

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
    headers: { 'user-agent': 'master-launch-repairs-test' },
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
  const a = await seedUser('usr_repairs_a', 'repairs-a@varkyro.test', 'StrongPass!123');
  userACookie = a.cookie;
  userACsrf = a.csrf;
  const b = await seedUser('usr_repairs_b', 'repairs-b@varkyro.test', 'StrongPass!456');
  userBCookie = b.cookie;
  userBCsrf = b.csrf;

  testApp = createVarkyroApp({ enableBackgroundWorker: false });
  await new Promise<void>((resolve) => {
    server = testApp.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Master Launch Repairs — C-01/H-01 Database Cloud Provisioning', () => {
  it('fails closed with 503 / CloudConfigurationError in strict production without PG provider', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevNeon = process.env.NEON_API_KEY;
    const prevSupaMgmt = process.env.SUPABASE_MANAGEMENT_TOKEN;
    const prevSupaOrg = process.env.SUPABASE_ORG_ID;
    const prevManaged = process.env.VARKYRO_MANAGED_PG_PROVISION_URL;
    const prevSandbox = process.env.ALLOW_SANDBOX_PG_PROVISIONING;

    delete process.env.NEON_API_KEY;
    delete process.env.SUPABASE_MANAGEMENT_TOKEN;
    delete process.env.SUPABASE_ORG_ID;
    delete process.env.VARKYRO_MANAGED_PG_PROVISION_URL;
    process.env.ALLOW_SANDBOX_PG_PROVISIONING = 'false';
    process.env.NODE_ENV = 'production';

    try {
      await assert.rejects(
        () =>
          createDatabaseProjectDurable({
            ownerId: 'usr_repairs_a',
            name: 'Prod Strict Fail Test',
          }),
        (err: unknown) => err instanceof CloudConfigurationError
      );

      const res = await fetch(`${baseUrl}/api/v1/db/projects`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ name: 'Prod Strict Route Fail' }),
      });
      assert.equal(res.status, 503);
      const data = await res.json();
      assert.equal(data.code, 'configuration_required');
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevNeon !== undefined) process.env.NEON_API_KEY = prevNeon;
      if (prevSupaMgmt !== undefined) process.env.SUPABASE_MANAGEMENT_TOKEN = prevSupaMgmt;
      if (prevSupaOrg !== undefined) process.env.SUPABASE_ORG_ID = prevSupaOrg;
      if (prevManaged !== undefined) process.env.VARKYRO_MANAGED_PG_PROVISION_URL = prevManaged;
      if (prevSandbox === undefined) delete process.env.ALLOW_SANDBOX_PG_PROVISIONING;
      else process.env.ALLOW_SANDBOX_PG_PROVISIONING = prevSandbox;
    }
  });

  it('verifies authenticated PostgreSQL query connectivity when VARKYRO_MANAGED_PG_PROVISION_URL is reachable or unreachable', async () => {
    const prevManaged = process.env.VARKYRO_MANAGED_PG_PROVISION_URL;

    // Minimal real PostgreSQL v3 wire-protocol responder for loopback pg.Pool verification
    const pgWireFrame = (type: string, payload: Buffer): Buffer => {
      const buf = Buffer.alloc(1 + 4 + payload.length);
      buf.write(type, 0, 1, 'ascii');
      buf.writeInt32BE(4 + payload.length, 1);
      payload.copy(buf, 5);
      return buf;
    };
    const encodeCString = (s: string): Buffer => Buffer.from(`${s}\0`, 'utf8');

    const tcpServer = net.createServer((socket) => {
      let startupDone = false;
      let buf = Buffer.alloc(0);
      socket.on('data', (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        while (buf.length >= 4) {
          if (!startupDone) {
            if (buf.length >= 8 && buf.readInt32BE(0) === 8 && buf.readInt32BE(4) === 80877103) {
              // SSLRequest -> respond 'N' (SSL not supported on loopback)
              buf = buf.subarray(8);
              socket.write(Buffer.from('N', 'ascii'));
              continue;
            }
            const len = buf.readInt32BE(0);
            if (buf.length < len) break;
            buf = buf.subarray(len);
            startupDone = true;
            const authOk = pgWireFrame('R', Buffer.from([0, 0, 0, 0]));
            const ready = pgWireFrame('Z', Buffer.from('I', 'ascii'));
            socket.write(Buffer.concat([authOk, ready]));
            continue;
          }
          if (buf.length < 5) break;
          const msgType = String.fromCharCode(buf[0]);
          const msgLen = buf.readInt32BE(1);
          if (buf.length < 1 + msgLen) break;
          buf = buf.subarray(1 + msgLen);

          if (msgType === 'Q') {
            // Respond to SELECT current_database() AS database_name, version() AS server_version, 1 AS ok
            const col = (name: string) =>
              Buffer.concat([
                encodeCString(name),
                Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 25, 255, 255, 255, 255, 255, 255, 0, 0]),
              ]);
            const rowDescPayload = Buffer.concat([
              Buffer.from([0, 3]),
              col('database_name'),
              col('server_version'),
              col('ok'),
            ]);
            const fieldVal = (v: string) => {
              const b = Buffer.from(v, 'utf8');
              const l = Buffer.alloc(4);
              l.writeInt32BE(b.length, 0);
              return Buffer.concat([l, b]);
            };
            const dataRowPayload = Buffer.concat([
              Buffer.from([0, 3]),
              fieldVal('varkyro_prod'),
              fieldVal('PostgreSQL 16.4 (loopback-wire-verified)'),
              fieldVal('1'),
            ]);
            const cmdComplete = pgWireFrame('C', encodeCString('SELECT 1'));
            const ready = pgWireFrame('Z', Buffer.from('I', 'ascii'));
            socket.write(
              Buffer.concat([
                pgWireFrame('T', rowDescPayload),
                pgWireFrame('D', dataRowPayload),
                cmdComplete,
                ready,
              ])
            );
          } else if (msgType === 'X') {
            socket.end();
          }
        }
      });
    });
    await new Promise<void>((resolve) => tcpServer.listen(0, '127.0.0.1', resolve));
    const addr = tcpServer.address() as net.AddressInfo;

    try {
      process.env.VARKYRO_MANAGED_PG_PROVISION_URL = `postgresql://postgres:secret@127.0.0.1:${addr.port}/varkyro_prod?sslmode=disable`;
      const okRes = await createDatabaseProjectDurable({
        ownerId: 'usr_repairs_a',
        name: 'Verified External PG',
      });
      assert.equal(okRes.project.status, 'active');
      assert.equal(okRes.project.connectionHost, '127.0.0.1');
      assert.equal(okRes.project.connectionPort, addr.port);
      assert.equal(okRes.project.databaseName, 'varkyro_prod');
      assert.equal(okRes.provisioning.verified, true);
      assert.ok((okRes.project as any).encryptedConnectionUri === undefined, 'Sanitized output must omit encryptedConnectionUri');
      assert.ok(!okRes.project.connectionHost.includes('varkyro.internal'));

      const closedPort = addr.port;
      await new Promise<void>((resolve) => tcpServer.close(() => resolve()));
      process.env.VARKYRO_MANAGED_PG_PROVISION_URL = `postgresql://postgres:secret@127.0.0.1:${closedPort}/varkyro_prod?sslmode=disable`;

      await assert.rejects(
        () =>
          createDatabaseProjectDurable({
            ownerId: 'usr_repairs_a',
            name: 'Unreachable External PG',
          }),
        /connect|ECONNREFUSED|connectivity/i
      );
    } finally {
      if (tcpServer.listening) {
        await new Promise<void>((resolve) => tcpServer.close(() => resolve()));
      }
      if (prevManaged === undefined) delete process.env.VARKYRO_MANAGED_PG_PROVISION_URL;
      else process.env.VARKYRO_MANAGED_PG_PROVISION_URL = prevManaged;
    }
  });
});

describe('Master Launch Repairs — C-02/H-02 Authoritative Persistence', () => {
  it('assertDurableWriteOk throws when REQUIRE_SUPABASE=true and write was skipped or failed', () => {
    const prevReq = process.env.REQUIRE_SUPABASE;
    process.env.REQUIRE_SUPABASE = 'true';
    try {
      assert.throws(
        () => assertDurableWriteOk('test_op', { ok: true, skipped: true }),
        /REQUIRE_SUPABASE=true/
      );
      assert.throws(
        () => assertDurableWriteOk('test_op', { ok: false, error: 'db down' }),
        /db down/
      );
      assert.doesNotThrow(() => assertDurableWriteOk('test_op', { ok: true, skipped: false }));
    } finally {
      if (prevReq === undefined) delete process.env.REQUIRE_SUPABASE;
      else process.env.REQUIRE_SUPABASE = prevReq;
    }
  });

  it('persists Database Cloud and store entities cleanly to disk snapshot across resets', () => {
    const beforeCount = persistentStore.dbProjects.length;
    assert.ok(beforeCount >= 1);
    persistStoreNow();
    const saved = JSON.parse(fs.readFileSync(process.env.VARKYRO_STORE_FILE!, 'utf8'));
    assert.ok(Array.isArray(saved.dbProjects));
    assert.equal(saved.dbProjects.length, beforeCount);
  });
});

describe('Master Launch Repairs — H-03/H-10 R2/S3 Storage & Malware/Magic Validation', () => {
  it('rejects empty/placeholder uploads, MIME spoofing, and EICAR test signatures on /api/v1/storage/upload', async () => {
    const missingContent = await fetch(`${baseUrl}/api/v1/storage/upload`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({
        fileName: 'logo.png',
        category: 'user_upload',
        mimeType: 'image/png',
      }),
    });
    assert.equal(missingContent.status, 400);

    const emptyBase64 = await fetch(`${baseUrl}/api/v1/storage/upload`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({
        fileName: 'empty.png',
        category: 'user_upload',
        mimeType: 'image/png',
        contentBase64: '   ',
      }),
    });
    assert.equal(emptyBase64.status, 400);

    const spoofedPng = await fetch(`${baseUrl}/api/v1/storage/upload`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({
        fileName: 'evil.png',
        category: 'user_upload',
        mimeType: 'image/png',
        contentBase64: Buffer.from('NOT_A_PNG_FILE').toString('base64'),
      }),
    });
    assert.equal(spoofedPng.status, 400);

    const eicarSvg = await fetch(`${baseUrl}/api/v1/storage/upload`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({
        fileName: 'eicar.svg',
        category: 'user_upload',
        mimeType: 'image/svg+xml',
        contentBase64: Buffer.from(
          'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
        ).toString('base64'),
      }),
    });
    assert.equal(eicarSvg.status, 400);
  });

  it('fails closed 503 without R2/S3 in strict mode and signs SigV4 PUT/DELETE to R2 when configured', async () => {
    const prevReq = process.env.REQUIRE_SUPABASE;
    const prevEph = process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES;
    const prevR2Endpoint = process.env.R2_ENDPOINT;
    const prevR2Bucket = process.env.R2_BUCKET;
    const prevR2Key = process.env.R2_ACCESS_KEY_ID;
    const prevR2Sec = process.env.R2_SECRET_ACCESS_KEY;
    const prevS3Region = process.env.S3_REGION;
    const prevFetch = testApp.locals.objectStorageFetch;

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

    try {
      process.env.REQUIRE_SUPABASE = 'true';
      delete process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES;
      delete process.env.R2_ENDPOINT;

      const blockedRes = await fetch(`${baseUrl}/api/v1/storage/upload`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({
          fileName: 'badge.png',
          category: 'user_upload',
          mimeType: 'image/png',
          contentBase64: validPng.toString('base64'),
        }),
      });
      assert.equal(blockedRes.status, 503);

      // Now configure Cloudflare R2 and capture SigV4 request via injectable fetch seam
      process.env.REQUIRE_SUPABASE = 'false';
      process.env.R2_ENDPOINT = 'https://acct123.r2.cloudflarestorage.com';
      process.env.R2_BUCKET = 'varkyro-prod-assets';
      process.env.R2_ACCESS_KEY_ID = 'r2_test_key_id';
      process.env.R2_SECRET_ACCESS_KEY = 'r2_test_secret_access_key';
      process.env.S3_REGION = 'auto';

      const capturedCalls: Array<{ method: string; url: string; auth: string }> = [];
      testApp.locals.objectStorageFetch = async (url: string | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        capturedCalls.push({
          method: String(init?.method || 'GET'),
          url: String(url),
          auth: headers.get('authorization') || '',
        });
        return new Response(null, { status: 200, headers: { etag: '"r2-etag-999"' } });
      };

      const uploadRes = await fetch(`${baseUrl}/api/v1/storage/upload`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({
          fileName: 'badge.png',
          category: 'user_upload',
          mimeType: 'image/png',
          contentBase64: validPng.toString('base64'),
        }),
      });
      assert.equal(uploadRes.status, 201);
      const uploaded = await uploadRes.json();
      assert.equal(uploaded.asset.storageBackend, 'r2');
      assert.equal(uploaded.asset.etag, '"r2-etag-999"');
      assert.ok(uploaded.asset.objectKey.startsWith('assets/usr_repairs_a/'));
      assert.equal(capturedCalls.length, 1);
      assert.equal(capturedCalls[0].method, 'PUT');
      assert.ok(capturedCalls[0].auth.startsWith('AWS4-HMAC-SHA256 Credential=r2_test_key_id/'));
      assert.ok(capturedCalls[0].auth.includes('/auto/s3/aws4_request'));

      // Verify R2 PUT upstream error propagates cleanly as 502
      testApp.locals.objectStorageFetch = async () => new Response('R2 unavailable', { status: 500 });
      const failRes = await fetch(`${baseUrl}/api/v1/storage/upload`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({
          fileName: 'badge2.png',
          category: 'user_upload',
          mimeType: 'image/png',
          contentBase64: validPng.toString('base64'),
        }),
      });
      assert.equal(failRes.status, 502);

      // Verify bucket object upload rejects EICAR malware
      const bucketRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ name: 'repairs-bucket' }),
      });
      assert.equal(bucketRes.status, 201);
      const bucketData = await bucketRes.json();

      const eicarBucketRes = await fetch(
        `${baseUrl}/api/v1/db/storage/buckets/${bucketData.bucket.id}/objects`,
        {
          method: 'POST',
          headers: authHeaders(userACookie, userACsrf),
          body: JSON.stringify({
            fileName: 'eicar.txt',
            mimeType: 'text/plain',
            contentBase64: Buffer.from(
              'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'
            ).toString('base64'),
          }),
        }
      );
      assert.equal(eicarBucketRes.status, 400);
    } finally {
      testApp.locals.objectStorageFetch = prevFetch;
      if (prevReq === undefined) delete process.env.REQUIRE_SUPABASE;
      else process.env.REQUIRE_SUPABASE = prevReq;
      if (prevEph === undefined) delete process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES;
      else process.env.ALLOW_EPHEMERAL_PRODUCTION_WRITES = prevEph;
      if (prevR2Endpoint === undefined) delete process.env.R2_ENDPOINT;
      else process.env.R2_ENDPOINT = prevR2Endpoint;
      if (prevR2Bucket === undefined) delete process.env.R2_BUCKET;
      else process.env.R2_BUCKET = prevR2Bucket;
      if (prevR2Key === undefined) delete process.env.R2_ACCESS_KEY_ID;
      else process.env.R2_ACCESS_KEY_ID = prevR2Key;
      if (prevR2Sec === undefined) delete process.env.R2_SECRET_ACCESS_KEY;
      else process.env.R2_SECRET_ACCESS_KEY = prevR2Sec;
      if (prevS3Region === undefined) delete process.env.S3_REGION;
      else process.env.S3_REGION = prevS3Region;
    }
  });
});

describe('Master Launch Repairs — H-04 Migration 020 Schema & Security Integrity', () => {
  it('defines push_device_tokens, mcp_oauth_consents, database_provisioning_events and atomic RPCs with RLS + anon revoked', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/020_durable_runtime_parity_and_fcm.sql'),
      'utf8'
    );
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.push_device_tokens'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.mcp_oauth_consents'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.database_provisioning_events'));
    assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(sql.includes('REVOKE ALL ON public.push_device_tokens FROM anon'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.varkyro_consume_mcp_oauth_code'));
    assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.varkyro_rotate_mcp_oauth_token'));
    assert.ok(sql.includes('SECURITY DEFINER'));
    assert.ok(sql.includes('TO service_role'));
  });
});

describe('Master Launch Repairs — H-05 Connector Live Auth Verification', () => {
  it('rejects invalid GitHub credentials with 422 status=error and connects verified tokens with 200', async () => {
    const prevFetch = testApp.locals.connectorVerifyFetch;
    try {
      testApp.locals.connectorVerifyFetch = async () =>
        new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401 });

      const badRes = await fetch(`${baseUrl}/api/v1/db/connectors/github/connect`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ secretToken: 'ghp_invalid_token_123456' }),
      });
      assert.equal(badRes.status, 422);
      const badJson = await badRes.json();
      assert.equal(badJson.installation.status, 'error');
      assert.ok(!JSON.stringify(badJson).includes('ghp_invalid_token_123456'));

      testApp.locals.connectorVerifyFetch = async () =>
        new Response(JSON.stringify({ login: 'varkyro', id: 42 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      const okRes = await fetch(`${baseUrl}/api/v1/db/connectors/github/connect`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ secretToken: 'ghp_valid_token_987654' }),
      });
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json();
      assert.equal(okJson.installation.status, 'connected');
      assert.equal(okJson.verification.accountHint, '@varkyro');
      assert.ok(!JSON.stringify(okJson).includes('ghp_valid_token_987654'));
    } finally {
      testApp.locals.connectorVerifyFetch = prevFetch;
    }
  });
});

describe('Master Launch Repairs — M-02 Gemini Adapter & Scoped Firebase FCM Boundary', () => {
  it('returns honest 503 not_configured on Gemini routes when GEMINI_API_KEY is unset and validates empty input', async () => {
    const prevGemini = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const statusRes = await fetch(`${baseUrl}/api/v1/ai/status`, {
        headers: authHeaders(userACookie, userACsrf, false),
      });
      assert.equal(statusRes.status, 200);
      const statusJson = await statusRes.json();
      assert.equal(statusJson.configured, false);
      assert.equal(statusJson.apiKeyExposedToClient, false);

      const draftRes = await fetch(`${baseUrl}/api/v1/ai/email-draft`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ prompt: 'Write a billing receipt email.' }),
      });
      assert.equal(draftRes.status, 503);
      const draftJson = await draftRes.json();
      assert.equal(draftJson.code, 'not_configured');

      process.env.GEMINI_API_KEY = 'dummy-non-empty-key-for-input-check';
      const emptyPromptRes = await fetch(`${baseUrl}/api/v1/ai/email-draft`, {
        method: 'POST',
        headers: authHeaders(userACookie, userACsrf),
        body: JSON.stringify({ prompt: '   ' }),
      });
      assert.equal(emptyPromptRes.status, 400);
      const emptyJson = await emptyPromptRes.json();
      assert.equal(emptyJson.code, 'invalid_input');
    } finally {
      if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prevGemini;
    }
  });

  it('enforces scoped FCM push boundary (authEnabled=false, firestoreMirroring=false) and cross-tenant device isolation', async () => {
    const statusRes = await fetch(`${baseUrl}/api/v1/push/status`, {
      headers: authHeaders(userACookie, userACsrf, false),
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.role, 'secondary_push_notifications_only');
    assert.equal(statusJson.authEnabled, false);
    assert.equal(statusJson.firestoreMirroring, false);

    const regRes = await fetch(`${baseUrl}/api/v1/push/devices`, {
      method: 'POST',
      headers: authHeaders(userACookie, userACsrf),
      body: JSON.stringify({
        fcmToken: 'fcm_device_registration_token_sample_1234567890',
        platform: 'web',
        deviceLabel: 'Chrome Workstation',
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.ok(regJson.device.id.startsWith('fcm_'));
    assert.ok(!JSON.stringify(regJson).includes('fcm_device_registration_token_sample_1234567890'));

    const listB = await fetch(`${baseUrl}/api/v1/push/devices`, {
      headers: authHeaders(userBCookie, userBCsrf, false),
    });
    assert.equal(listB.status, 200);
    const listBJson = await listB.json();
    assert.equal(listBJson.devices.length, 0);

    const revokeByB = await fetch(`${baseUrl}/api/v1/push/devices/${regJson.device.id}`, {
      method: 'DELETE',
      headers: authHeaders(userBCookie, userBCsrf, false),
    });
    assert.equal(revokeByB.status, 404);

    const revokeByA = await fetch(`${baseUrl}/api/v1/push/devices/${regJson.device.id}`, {
      method: 'DELETE',
      headers: authHeaders(userACookie, userACsrf, false),
    });
    assert.equal(revokeByA.status, 200);
  });
});

describe('Master Launch Repairs — Deployment, Gitignore & Env Documentation Hygiene', () => {
  it('keeps Cloudflare Pages SPA config, hardened .gitignore, and complete .env.example intact', () => {
    const redirects = fs.readFileSync(path.resolve('public/_redirects'), 'utf8');
    assert.ok(redirects.includes('/* /index.html 200'));

    const wrangler = fs.readFileSync(path.resolve('cloudflare/wrangler.pages.toml'), 'utf8');
    assert.ok(wrangler.includes('pages_build_output_dir = "./dist"'));
    assert.ok(!wrangler.includes('SUPABASE_SERVICE_ROLE_KEY ='));

    const gitignore = fs.readFileSync(path.resolve('.gitignore'), 'utf8');
    for (const pat of ['*.p12', '*.pfx', '*.crt', '*.jks', '.dev.vars', '.wrangler/']) {
      assert.ok(gitignore.includes(pat), `Missing ${pat} in .gitignore`);
    }

    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    for (const key of [
      'REQUIRE_SUPABASE=',
      'S3_REGION=auto',
      'NEON_API_KEY=',
      'FIREBASE_PROJECT_ID=',
      'GEMINI_API_KEY=',
      'GOOGLE_REDIRECT_URI=',
      'GITHUB_REDIRECT_URI=',
      'AUTH_SESSION_SECRET=',
    ]) {
      assert.ok(envExample.includes(key), `Missing ${key} in .env.example`);
    }

    const railwayToml = fs.readFileSync(path.resolve('railway.toml'), 'utf8');
    assert.ok(railwayToml.includes('builder = "DOCKERFILE"'));
    assert.ok(railwayToml.includes('healthcheckPath = "/api/health"'));
    assert.ok(railwayToml.includes('API_ONLY = "false"'));
    assert.ok(railwayToml.includes('REQUIRE_SUPABASE = "true"'));

    const dockerfile = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
    assert.ok(dockerfile.includes('bun install --frozen-lockfile'));
    assert.ok(dockerfile.includes('USER bun'));
    assert.ok(fs.existsSync(path.resolve('.dockerignore')));

    const ciYml = fs.readFileSync(path.resolve('.github/workflows/ci.yml'), 'utf8');
    assert.ok(ciYml.includes('test -f Dockerfile'));
    assert.ok(ciYml.includes('test -f railway.toml'));
    assert.ok(ciYml.includes('test -f .dockerignore'));

    const sitemap = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf8');
    assert.ok(sitemap.includes('https://varkyro.com/trust'));

    const mig021 = fs.readFileSync(
      path.resolve('supabase/migrations/021_real_pg_connections_and_full_hydration.sql'),
      'utf8'
    );
    assert.ok(mig021.includes('encrypted_connection_uri'));
    assert.ok(mig021.includes('payload_text'));
    assert.ok(mig021.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(mig021.includes('REVOKE ALL ON'));
  });

  it('validates explicit varkyro.com Google & GitHub OAuth configuration and full Supabase hydration mapping', async () => {
    const prevApp = process.env.APP_URL;
    const prevGId = process.env.GOOGLE_CLIENT_ID;
    const prevGSec = process.env.GOOGLE_CLIENT_SECRET;
    const prevGRed = process.env.GOOGLE_REDIRECT_URI;
    const prevGhId = process.env.GITHUB_CLIENT_ID;
    const prevGhSec = process.env.GITHUB_CLIENT_SECRET;
    const prevGhRed = process.env.GITHUB_REDIRECT_URI;

    try {
      process.env.APP_URL = 'https://varkyro.com';
      process.env.GOOGLE_CLIENT_ID = 'google-client-id-ok';
      process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret-ok';
      process.env.GOOGLE_REDIRECT_URI = 'https://varkyro.com/auth/google/callback';
      process.env.GITHUB_CLIENT_ID = 'github-client-id-ok';
      process.env.GITHUB_CLIENT_SECRET = 'github-client-secret-ok';
      process.env.GITHUB_REDIRECT_URI = 'https://varkyro.com/auth/github/callback';

      const status = getOAuthProvidersStatus();
      assert.equal(status.appOrigin, 'https://varkyro.com');
      assert.equal(status.google.configured, true);
      assert.equal(status.google.redirectUri, 'https://varkyro.com/auth/google/callback');
      assert.equal(status.github.configured, true);
      assert.equal(status.github.redirectUri, 'https://varkyro.com/auth/github/callback');
    } finally {
      if (prevApp === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevApp;
      if (prevGId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevGId;
      if (prevGSec === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
      else process.env.GOOGLE_CLIENT_SECRET = prevGSec;
      if (prevGRed === undefined) delete process.env.GOOGLE_REDIRECT_URI;
      else process.env.GOOGLE_REDIRECT_URI = prevGRed;
      if (prevGhId === undefined) delete process.env.GITHUB_CLIENT_ID;
      else process.env.GITHUB_CLIENT_ID = prevGhId;
      if (prevGhSec === undefined) delete process.env.GITHUB_CLIENT_SECRET;
      else process.env.GITHUB_CLIENT_SECRET = prevGhSec;
      if (prevGhRed === undefined) delete process.env.GITHUB_REDIRECT_URI;
      else process.env.GITHUB_REDIRECT_URI = prevGhRed;
    }

    const mockRows: Record<string, unknown[]> = {
      domains: [
        {
          id: 'dom_hyd_1',
          owner_id: 'usr_hyd_1',
          domain_name: 'hyd.varkyro.com',
          region: 'ap-south-1',
          status: 'verified',
          enable_sending: true,
          enable_receiving: false,
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      dns_records: [
        {
          id: 'dns_hyd_1',
          domain_id: 'dom_hyd_1',
          category: 'DMARC',
          record_type: 'TXT',
          host_name: '_dmarc.hyd.varkyro.com',
          content: 'v=DMARC1; p=none;',
          ttl: 'Auto',
          status: 'Verified',
        },
      ],
      templates: [
        {
          id: 'tpl_hyd_1',
          owner_id: 'usr_hyd_1',
          name: 'Hydrated Template',
          slug: 'hydrated-template',
          category: 'transactional',
          subject: 'Welcome',
          body_preview: '<p>Hello</p>',
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      webhooks: [
        {
          id: 'whk_hyd_1',
          owner_id: 'usr_hyd_1',
          url: 'https://example.com/hook',
          events: ['email.delivered'],
          active: true,
          signing_prefix: 'whsec_',
          last_status_code: 200,
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      database_projects: [
        {
          id: 'proj_hyd_1',
          owner_id: 'usr_hyd_1',
          name: 'Hydrated PG',
          slug: 'hydrated-pg',
          region: 'ap-south-1',
          plan_tier: 'starter',
          pg_version: '16',
          status: 'active',
          connection_host: 'db.example.com',
          connection_port: 5432,
          database_name: 'varkyro_hyd',
          encrypted_connection_uri: 'enc:uri:hyd',
          storage_limit_bytes: 536870912,
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      database_api_keys: [
        {
          id: 'dbk_hyd_1',
          owner_id: 'usr_hyd_1',
          name: 'Hydrated Key',
          prefix: 'vk_db_live_',
          hash_sha256: 'sha256_hyd',
          environment: 'live',
          status: 'active',
          scopes_json: ['read', 'write'],
          project_ids_json: ['proj_hyd_1'],
          services_json: ['database'],
          rate_limit_rpm: 120,
          created_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      edge_functions: [
        {
          id: 'fn_hyd_1',
          owner_id: 'usr_hyd_1',
          name: 'hydFn',
          slug: 'hydfn',
          code_source: 'return { ok: true };',
          encrypted_env_json: { SECRET: 'enc_val' },
          status: 'deployed',
          created_at: '2026-12-24T00:00:00.000Z',
          updated_at: '2026-12-24T00:00:00.000Z',
        },
      ],
      cloud_backups: [
        {
          id: 'bkp_hyd_1',
          owner_id: 'usr_hyd_1',
          resource_type: 'database_project',
          resource_id: 'proj_hyd_1',
          format: 'json',
          checksum_sha256: 'abc123',
          restore_test_status: 'passed',
          payload_text: '{"tables":[]}',
          created_at: '2026-12-24T00:00:00.000Z',
        },
      ],
    };

    const mockClient = {
      from: (table: string) => {
        const result = Promise.resolve({
          data: mockRows[table] ?? [],
          error: null,
        });
        const builder: any = {
          select: () => builder,
          order: () => builder,
          is: () => builder,
          eq: () => builder,
          range: () => result,
          limit: () => result,
          then: (res: any, rej: any) => result.then(res, rej),
        };
        return builder;
      },
    };

    await hydrateStoreFromSupabase(mockClient as any);
    await hydratePlatformStateFromSupabase(mockClient as any);

    const hydDom = persistentStore.domains.find((d) => d.id === 'dom_hyd_1');
    assert.ok(hydDom && hydDom.records.length === 1);
    assert.ok(persistentStore.templates.some((t) => t.id === 'tpl_hyd_1'));
    assert.ok(persistentStore.webhooks.some((w) => w.id === 'whk_hyd_1'));

    const hydProj = persistentStore.dbProjects.find((p) => p.id === 'proj_hyd_1');
    assert.equal(hydProj?.encryptedConnectionUri, 'enc:uri:hyd');
    const hydKey = persistentStore.dbApiKeys.find((k) => k.id === 'dbk_hyd_1');
    assert.deepEqual(hydKey?.scopes, ['read', 'write']);
    const hydFn = persistentStore.edgeFunctions.find((f) => f.id === 'fn_hyd_1');
    assert.equal(hydFn?.encryptedEnv?.SECRET, 'enc_val');
    const hydBkp = persistentStore.cloudBackups.find((b) => b.id === 'bkp_hyd_1');
    assert.equal(hydBkp?.payloadText, '{"tables":[]}');
  });
});
