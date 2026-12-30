import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-unified-e2e-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(tempDir, 'cloud-storage');
process.env.AUTH_ENCRYPTION_KEY = 'unified-e2e-auth-enc-key-32bytes-ok!';
process.env.AUTH_SESSION_SECRET = 'unified-e2e-session-secret-32b-ok!';
process.env.API_SIGNING_SECRET = 'unified-e2e-api-sign-key-32bytes-ok!';
process.env.PROVIDER_WEBHOOK_SECRET = 'unified-e2e-provider-webhook-sec!';
process.env.INBOUND_WEBHOOK_SECRET = 'unified-e2e-inbound-webhook-sec!';
process.env.INBOUND_SMTP_ACCEPT_ALL_DEV = 'true';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { MCP_TOOLS } = await import('../server/services/databaseCloudService.ts');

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

describe('Unified Varkyro Platform End-to-End Journey & Multi-Tenant Isolation', () => {
  it('completes Auth -> Email Send -> Delivery/Bounce Webhooks -> Suppression -> Inbound -> Mailbox -> Unified MCP 16 tools -> Tenant Isolation -> Logout/Relogin', async () => {
    const jarA: CookieJar = {};
    const emailA = 'founder.e2e@varkyro.test';
    const passA = 'UnifiedE2E!Pass#2026';

    // 1. User A Signup
    const regA = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: emailA,
        password: passA,
        displayName: 'E2E Founder',
        workspaceName: 'e2e-alpha-ws',
      }),
    });
    assert.equal(regA.status, 201);
    parseSetCookies(regA.headers, jarA);
    assert.ok(jarA.sessionToken && jarA.csrfToken);

    const sessionRes = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: jarHeaders(jarA, false),
    });
    assert.equal(sessionRes.status, 200);
    const sessionJson = (await sessionRes.json()) as { authenticated: boolean; workspaceUid: string };
    assert.equal(sessionJson.authenticated, true);

    // 2. Domain Setup + Email API Key + Email Send -> Delivery Webhook -> Bounce Webhook -> Suppression Block
    const domainRes = await fetch(`${baseUrl}/api/v1/domains`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ domainName: 'e2e-alpha.example', region: 'ap-south-1' }),
    });
    assert.ok(domainRes.status === 200 || domainRes.status === 201);

    const emailKeyRes = await fetch(`${baseUrl}/api/v1/apikeys`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'E2E Email Key', permission: 'full_access' }),
    });
    assert.ok(emailKeyRes.status === 200 || emailKeyRes.status === 201);
    const emailApiKey = ((await emailKeyRes.json()) as { fullSecret: string }).fullSecret;

    // Sending from an unverified custom domain must be rejected (403)
    const blockedUnverified = await fetch(`${baseUrl}/api/v1/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${emailApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'ops@e2e-alpha.example',
        to: 'recipient-e2e@example.com',
        subject: 'Should Be Blocked',
        text: 'Domain is not verified yet',
      }),
    });
    assert.equal(blockedUnverified.status, 403);

    // Sending via authorized sandbox sender succeeds in Sandbox mode
    const sendRes = await fetch(`${baseUrl}/api/v1/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${emailApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: 'sandbox@varkyro.app',
        to: 'recipient-e2e@example.com',
        subject: 'Unified E2E Test',
        text: 'Hello from unified Varkyro test',
      }),
    });
    assert.equal(sendRes.status, 200);
    const sent = (await sendRes.json()) as { id: string; status: string };
    assert.equal(sent.status, 'Queued (Sandbox)');

    // Delivery webhook updates status -> Delivered
    const deliveredPayload = JSON.stringify({
      id: 'evt_deliv_1',
      event: 'email.delivered',
      data: { email_id: sent.id, to: 'recipient-e2e@example.com' },
    });
    // Match exact email id in store if externalMessageId differs
    const rec = persistentStore.emailRecords.find((e) => e.id === sent.id)!;
    rec.externalMessageId = sent.id;

    const delivSig = crypto
      .createHmac('sha256', process.env.PROVIDER_WEBHOOK_SECRET!)
      .update(deliveredPayload)
      .digest('hex');
    const delivHook = await fetch(`${baseUrl}/api/v1/webhooks/provider/brevo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-signature': delivSig,
      },
      body: deliveredPayload,
    });
    assert.equal(delivHook.status, 200);
    assert.equal(rec.status, 'Delivered');

    // Bounce webhook updates status -> Bounced + creates suppression
    const bouncePayload = JSON.stringify({
      id: 'evt_bounce_1',
      event: 'email.bounced',
      data: { email_id: sent.id, to: 'recipient-e2e@example.com' },
    });
    const bounceSig = crypto
      .createHmac('sha256', process.env.PROVIDER_WEBHOOK_SECRET!)
      .update(bouncePayload)
      .digest('hex');
    const bounceHook = await fetch(`${baseUrl}/api/v1/webhooks/provider/brevo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-signature': bounceSig,
      },
      body: bouncePayload,
    });
    assert.equal(bounceHook.status, 200);
    assert.equal(rec.status, 'Bounced');
    assert.ok(
      persistentStore.suppressions.some(
        (s) => s.ownerId === sessionJson.workspaceUid && s.email === 'recipient-e2e@example.com'
      ),
      'Hard bounce webhook must automatically add recipient to suppression list'
    );

    // 3. Verify domain enables receiving & deliver Inbound Email Webhook -> Mailbox Inbox -> Read/Star
    const createdDomain = persistentStore.domains.find(
      (d) => d.ownerId === sessionJson.workspaceUid && d.domainName === 'e2e-alpha.example'
    );
    assert.ok(createdDomain);
    createdDomain.status = 'verified';
    createdDomain.enableReceiving = true;

    const inboundBody = JSON.stringify({
      from: 'customer@partner.example',
      to: ['support@e2e-alpha.example'],
      subject: 'Support Reply E2E',
      text: 'Checking inbound mailbox flow.',
    });
    const inboundSig = crypto
      .createHmac('sha256', process.env.INBOUND_WEBHOOK_SECRET!)
      .update(inboundBody)
      .digest('hex');
    const inboundRes = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': `sha256=${inboundSig}`,
      },
      body: inboundBody,
    });
    assert.equal(inboundRes.status, 202);

    const inboxRes = await fetch(`${baseUrl}/api/v1/mailbox/messages?folder=inbox`, {
      headers: jarHeaders(jarA, false),
    });
    assert.equal(inboxRes.status, 200);
    const inboxJson = (await inboxRes.json()) as { messages: Array<{ id: string; subject: string }> };
    assert.ok(inboxJson.messages.some((m) => m.subject === 'Support Reply E2E'));
    const msgId = inboxJson.messages[0].id;

    const starRes = await fetch(`${baseUrl}/api/v1/mailbox/messages/${msgId}`, {
      method: 'PATCH',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ isRead: true, isStarred: true }),
    });
    assert.equal(starRes.status, 200);

    // 4. Unified MCP Gateway (/mcp + /api/v1/mcp parity) + OAuth 2.1 PKCE
    assert.equal(MCP_TOOLS.length, 16);

    const healthMcp = await fetch(`${baseUrl}/mcp/health`).then((r) => r.json() as Promise<any>);
    assert.equal(healthMcp.toolCount, 16);

    const dbKeyRes = await fetch(`${baseUrl}/api/v1/db/api-keys`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'E2E DB Key', environment: 'live', scopes: ['read', 'write'] }),
    });
    assert.equal(dbKeyRes.status, 201);
    const dbKey = ((await dbKeyRes.json()) as { apiKey: string }).apiKey;

    const bucketRes = await fetch(`${baseUrl}/api/v1/db/storage/buckets`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({ name: 'e2e-bucket', visibility: 'private' }),
    });
    assert.equal(bucketRes.status, 201);
    const bucketId = ((await bucketRes.json()) as { bucket: { id: string } }).bucket.id;

    // Legacy /api/v1/mcp now exposes all 16 tools and shares upload_file / get_public_platform_info
    const legacyList = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    }).then((r) => r.json() as Promise<{ result: { tools: Array<{ name: string }> } }>);
    assert.equal(legacyList.result.tools.length, 16);

    const legacyUpload = await fetch(`${baseUrl}/api/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${dbKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'upload_file',
          arguments: {
            bucketId,
            fileName: 'unified.txt',
            mimeType: 'text/plain',
            contentBase64: Buffer.from('Unified Gateway Works').toString('base64'),
          },
        },
      }),
    });
    assert.equal(legacyUpload.status, 200);
    const uploadedObjId = ((await legacyUpload.json()) as { result: { data: { id: string } } }).result.data.id;

    // OAuth 2.1 PKCE read via official `/mcp` endpoint reads the exact same file uploaded via `/api/v1/mcp`
    const regClient = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'E2E Client', redirect_uris: ['http://127.0.0.1:9876/cb'] }),
    }).then((r) => r.json() as Promise<{ client_id: string }>);

    const pkce = makePkce();
    const approve = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: jarHeaders(jarA),
      body: JSON.stringify({
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9876/cb',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        scopes: ['public:read', 'storage:read'],
      }),
    }).then((r) => r.json() as Promise<{ code: string }>);

    const tok = await fetch(`${baseUrl}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        code: approve.code,
        client_id: regClient.client_id,
        redirect_uri: 'http://127.0.0.1:9876/cb',
        code_verifier: pkce.verifier,
      }),
    }).then((r) => r.json() as Promise<{ access_token: string }>);

    const officialDl = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'download_file', arguments: { objectId: uploadedObjId } },
      }),
    });
    assert.equal(officialDl.status, 200);
    const dlBody = (await officialDl.json()) as { result: { content: Array<{ text: string }> } };
    const decoded = JSON.parse(dlBody.result.content[0].text) as { contentBase64: string };
    assert.equal(Buffer.from(decoded.contentBase64, 'base64').toString('utf8'), 'Unified Gateway Works');

    // 5. Multi-User Tenant Isolation (User B)
    const jarB: CookieJar = {};
    const regB = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'userb.e2e@varkyro.test',
        password: 'UserB!Pass#2026',
        displayName: 'User B',
        workspaceName: 'e2e-beta-ws',
      }),
    });
    assert.equal(regB.status, 201);
    parseSetCookies(regB.headers, jarB);

    const bEmails = await fetch(`${baseUrl}/api/v1/emails`, { headers: jarHeaders(jarB, false) }).then(
      (r) => r.json() as Promise<{ emails: unknown[] }>
    );
    assert.equal(bEmails.emails.length, 0);

    const bMailboxPatch = await fetch(`${baseUrl}/api/v1/mailbox/messages/${msgId}`, {
      method: 'PATCH',
      headers: jarHeaders(jarB),
      body: JSON.stringify({ isRead: false }),
    });
    assert.equal(bMailboxPatch.status, 404);

    const bStorageSign = await fetch(`${baseUrl}/api/v1/db/storage/objects/${uploadedObjId}/signed-url`, {
      method: 'POST',
      headers: jarHeaders(jarB),
      body: JSON.stringify({ expiresInSec: 60 }),
    });
    assert.equal(bStorageSign.status, 404);

    // 6. Logout revokes session -> protected call returns 401 -> Login again succeeds
    const logoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: jarHeaders(jarA),
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutSession = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: jarHeaders(jarA, false),
    });
    assert.equal(afterLogoutSession.status, 401);

    const jarA2: CookieJar = {};
    const relogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password: passA }),
    });
    assert.equal(relogin.status, 200);
    parseSetCookies(relogin.headers, jarA2);
    assert.ok(jarA2.sessionToken);

    const reloginSession = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: jarHeaders(jarA2, false),
    });
    assert.equal(reloginSession.status, 200);
  });
});
