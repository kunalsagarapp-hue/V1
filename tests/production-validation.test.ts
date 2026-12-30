import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-prod-val-'));
const attachDir = path.join(tempDir, 'attachments');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = attachDir;
process.env.API_SIGNING_SECRET = 'test-persistent-signing-secret-for-attachments';
process.env.AUTH_ENCRYPTION_KEY = 'test-auth-encryption-key-for-totp';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test-rzp-webhook-secret';
process.env.APP_ENV = 'production';
process.env.APP_URL = 'https://prod-app.example.invalid';
process.env.GOOGLE_CLIENT_ID = 'google-client-test';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret-test';
process.env.GOOGLE_REDIRECT_URI = 'https://prod-app.example.invalid/auth/google/callback';
process.env.GITHUB_CLIENT_ID = 'github-client-test';
process.env.GITHUB_CLIENT_SECRET = 'github-secret-test';
process.env.GITHUB_REDIRECT_URI = 'https://prod-app.example.invalid/auth/github/callback';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, persistStoreNow, reloadStoreFromDisk, resetStoreForTest } = await import(
  '../server/store.ts'
);
const { saveInboundAttachmentAsync } = await import('../server/inbound/attachmentStore.ts');

let server: http.Server;
let baseUrl = '';

interface CookieJar {
  cookieHeader: string;
  csrfToken: string;
}

function parseAuthCookies(headers: Headers): CookieJar {
  const rawSetCookies = headers.getSetCookie?.() || [];
  const pairs: string[] = [];
  let csrfToken = '';
  for (const sc of rawSetCookies) {
    const firstPart = sc.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx === -1) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const value = firstPart.slice(eqIdx + 1).trim();
    if (!value) continue;
    pairs.push(`${name}=${value}`);
    if (name === 'varkyro_csrf') csrfToken = decodeURIComponent(value);
  }
  return { cookieHeader: pairs.join('; '), csrfToken };
}

async function reqJson(
  method: string,
  urlPath: string,
  auth?: CookieJar | string,
  body?: unknown
): Promise<{ status: number; headers: Headers; data: any }> {
  const headers: Record<string, string> = {};
  if (typeof auth === 'string' && auth) {
    headers.Authorization = `Bearer ${auth}`;
  } else if (auth && typeof auth === 'object' && auth.cookieHeader) {
    headers.Cookie = auth.cookieHeader;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
      headers.Origin = 'https://prod-app.example.invalid';
      if (auth.csrfToken) headers['X-CSRF-Token'] = auth.csrfToken;
    }
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, headers: res.headers, data };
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
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Production Validation — OAuth, Razorpay, Attachments & Multi-Tenant Security', () => {
  it('enforces explicit dev/staging/prod OAuth callback URLs matching APP_URL, rejects mismatches/forbidden hosts, and blocks XSS in callback error HTML', async () => {
    const statusRes = await reqJson('GET', '/api/v1/auth/oauth/providers');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.environment, 'production');
    assert.equal(statusRes.data.google.configured, true);
    assert.equal(statusRes.data.google.redirectUri, 'https://prod-app.example.invalid/auth/google/callback');
    assert.equal(statusRes.data.github.configured, true);
    assert.equal(statusRes.data.github.redirectUri, 'https://prod-app.example.invalid/auth/github/callback');

    // Staging APP_URL with mismatched GOOGLE_REDIRECT_URI must disable Google OAuth
    process.env.STAGING_APP_URL = 'https://staging-app.example.invalid';
    delete process.env.APP_URL;
    process.env.APP_ENV = 'staging';
    const mismatchRes = await reqJson('GET', '/api/v1/auth/oauth/providers');
    assert.equal(mismatchRes.data.environment, 'staging');
    assert.equal(mismatchRes.data.google.configured, false);
    assert.equal(mismatchRes.data.google.reason, 'redirect_uri_origin_mismatch');
    assert.equal(mismatchRes.data.google.redirectUri, null);

    // Matching staging redirect URI enables Google OAuth cleanly
    process.env.GOOGLE_REDIRECT_URI = 'https://staging-app.example.invalid/auth/google/callback/';
    const matchingRes = await reqJson('GET', '/api/v1/auth/oauth/providers');
    assert.equal(matchingRes.data.google.configured, true);
    assert.equal(matchingRes.data.google.redirectUri, 'https://staging-app.example.invalid/auth/google/callback');

    // Missing APP_URL disables both providers
    delete process.env.STAGING_APP_URL;
    const noOriginRes = await reqJson('GET', '/api/v1/auth/oauth/providers');
    assert.equal(noOriginRes.data.appUrlConfigured, false);
    assert.equal(noOriginRes.data.google.configured, false);
    assert.equal(noOriginRes.data.github.configured, false);

    // Restore
    process.env.APP_ENV = 'production';
    process.env.APP_URL = 'https://prod-app.example.invalid';
    process.env.GOOGLE_REDIRECT_URI = 'https://prod-app.example.invalid/auth/google/callback';
    process.env.GITHUB_REDIRECT_URI = 'https://prod-app.example.invalid/auth/github/callback';

    // XSS payload in error_description must never break out of <script> string
    const xssPayload = "';alert(1)//</script>";
    const cbRes = await fetch(
      `${baseUrl}/auth/google/callback?error=access_denied&error_description=${encodeURIComponent(xssPayload)}`
    );
    assert.equal(cbRes.status, 400);
    const html = await cbRes.text();
    assert.ok(!html.includes("'' + '"));
    assert.ok(!html.includes('</script><'));
    assert.ok(html.includes('OAUTH_AUTH_ERROR'));
    assert.ok(!html.includes("targetPath + '"));
  });

  it('persists attachments across reload, enforces cross-tenant privacy, signed URL expiry, ClamAV quarantine rename, quota, and cleanup', async () => {
    const aliceReg = await reqJson('POST', '/api/v1/auth/register', undefined, {
      email: 'storage-alice@example.com',
      password: 'StrongPassword123!',
    });
    const bobReg = await reqJson('POST', '/api/v1/auth/register', undefined, {
      email: 'storage-bob@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(aliceReg.status, 201);
    assert.equal(bobReg.status, 201);
    assert.equal(aliceReg.data.sessionToken, undefined);
    assert.equal(bobReg.data.sessionToken, undefined);
    const aliceToken = parseAuthCookies(aliceReg.headers);
    const bobToken = parseAuthCookies(bobReg.headers);

    const upload = await reqJson('POST', '/api/v1/mailbox/attachments/upload', aliceToken, {
      filename: 'contract.pdf',
      contentType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4\nconfidential-alice', 'utf8').toString('base64'),
    });
    assert.equal(upload.status, 201);
    const attId = upload.data.attachment.id;

    // Cross-tenant access blocked (Bob cannot download, sign, or delete Alice's attachment)
    const bobDl = await reqJson('GET', `/api/v1/mailbox/attachments/${attId}/download`, bobToken);
    assert.equal(bobDl.status, 404);
    const bobSign = await reqJson('POST', `/api/v1/mailbox/attachments/${attId}/signed-url`, bobToken, {});
    assert.equal(bobSign.status, 404);
    const bobDel = await reqJson('DELETE', `/api/v1/mailbox/attachments/${attId}`, bobToken);
    assert.equal(bobDel.status, 404);

    // Reload store from disk to verify persistence across server restarts
    const reloaded = reloadStoreFromDisk();
    assert.equal(reloaded.ok, true);
    const aliceDlAfterReload = await fetch(`${baseUrl}/api/v1/mailbox/attachments/${attId}/download`, {
      headers: { Cookie: aliceToken.cookieHeader },
    });
    assert.equal(aliceDlAfterReload.status, 200);
    assert.equal(await aliceDlAfterReload.text(), '%PDF-1.4\nconfidential-alice');

    // Signed URL expiry check (forge an expired signed token using API_SIGNING_SECRET)
    const expiredPayload = Buffer.from(
      JSON.stringify({ uid: aliceReg.data.user.uid, id: attId, exp: Date.now() - 10_000 }),
      'utf8'
    ).toString('base64url');
    const expiredSig = crypto
      .createHmac('sha256', process.env.API_SIGNING_SECRET!)
      .update(expiredPayload)
      .digest('base64url');
    const expiredRes = await fetch(
      `${baseUrl}/api/v1/attachments/signed/${encodeURIComponent(`${expiredPayload}.${expiredSig}`)}/download`
    );
    assert.equal(expiredRes.status, 401);

    // Async ClamAV quarantine must rename file on disk to .quarantined
    const mockClamd = net.createServer((sock) => {
      let all = Buffer.alloc(0);
      sock.on('data', (chunk) => {
        all = Buffer.concat([all, chunk]);
        if (all.includes(Buffer.from('00000000', 'hex'))) {
          sock.end('stream: Eicar-Mock-Virus FOUND\0');
        }
      });
    });
    await new Promise<void>((r) => mockClamd.listen(0, '127.0.0.1', () => r()));
    const port = (mockClamd.address() as net.AddressInfo).port;
    try {
      const quarantined = await saveInboundAttachmentAsync({
        ownerId: aliceReg.data.user.uid,
        messageId: 'msg_q1',
        filename: 'clean-name.txt',
        contentType: 'text/plain',
        content: Buffer.from('innocent-bytes-flagged-by-clamav'),
        clamavHost: '127.0.0.1',
        clamavPort: port,
      });
      assert.equal(quarantined.scanStatus, 'quarantined');
      assert.ok(quarantined.storageRelPath.endsWith('.quarantined'));
      assert.equal(fs.existsSync(path.join(attachDir, quarantined.storageRelPath)), true);
    } finally {
      await new Promise<void>((r) => mockClamd.close(() => r()));
    }

    // Quota + cleanup check
    const quotaBefore = await reqJson('GET', '/api/v1/mailbox/storage/quota', aliceToken);
    assert.equal(quotaBefore.status, 200);
    assert.ok(quotaBefore.data.usedBytes > 0);
    assert.equal(quotaBefore.data.stagedCount, 1);

    // Backdate staged attachment to test cleanup freeing quota
    const stagedItem = persistentStore.stagedAttachments.find((a) => a.id === attId);
    assert.ok(stagedItem);
    stagedItem.createdAtIso = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
    persistStoreNow();

    const cleanupRes = await reqJson('POST', '/api/v1/mailbox/attachments/cleanup', aliceToken, {
      maxAgeHours: 24,
    });
    assert.equal(cleanupRes.status, 200);
    assert.equal(cleanupRes.data.deletedCount, 1);
    assert.equal(cleanupRes.data.usedBytes, 0);
  });

  it('rejects duplicate Razorpay webhook events and tampered payment signatures', async () => {
    const aliceReg = await reqJson('POST', '/api/v1/auth/register', undefined, {
      email: 'billing-alice@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(aliceReg.data.sessionToken, undefined);
    const token = parseAuthCookies(aliceReg.headers);
    const prevAllowSandbox = process.env.RAZORPAY_ALLOW_SANDBOX;
    process.env.RAZORPAY_ALLOW_SANDBOX = 'true';

    try {
      const orderRes = await reqJson('POST', '/api/v1/billing/razorpay/create-order', token, {
        planSlug: 'starter',
      });
      assert.equal(orderRes.status, 201);
      const { orderId, previewPaymentId, previewSignature } = orderRes.data;

      // Bad signature rejected with 400
      const badVerify = await reqJson('POST', '/api/v1/billing/razorpay/verify', token, {
        orderId,
        paymentId: previewPaymentId,
        signature: 'deadbeef'.repeat(8),
      });
      assert.equal(badVerify.status, 400);

      // Good signature activates plan
      const goodVerify = await reqJson('POST', '/api/v1/billing/razorpay/verify', token, {
        orderId,
        paymentId: previewPaymentId,
        signature: previewSignature,
      });
      assert.equal(goodVerify.status, 200);
      assert.equal(goodVerify.data.verified, true);
      assert.equal(goodVerify.data.summary.subscription.planSlug, 'starter');

      // Duplicate verify returns 409
      const dupVerify = await reqJson('POST', '/api/v1/billing/razorpay/verify', token, {
        orderId,
        paymentId: previewPaymentId,
        signature: previewSignature,
      });
      assert.equal(dupVerify.status, 409);

      // Webhook idempotency + signature check
      const rawWebhook = JSON.stringify({
        event: 'payment.failed',
        payload: { payment: { entity: { id: 'pay_fail_1', notes: { ownerId: aliceReg.data.user.uid } } } },
      });
      const whSig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(rawWebhook)
        .digest('hex');

      const badWh = await fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': '00'.repeat(32),
          'x-razorpay-event-id': 'evt_val_1',
        },
        body: rawWebhook,
      });
      assert.equal(badWh.status, 401);

      const wh1 = await fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': whSig,
          'x-razorpay-event-id': 'evt_val_1',
        },
        body: rawWebhook,
      });
      assert.equal(wh1.status, 200);
      const wh1Json = (await wh1.json()) as { duplicate?: boolean };
      assert.equal(wh1Json.duplicate, undefined);

      const wh2 = await fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': whSig,
          'x-razorpay-event-id': 'evt_val_1',
        },
        body: rawWebhook,
      });
      assert.equal(wh2.status, 200);
      const wh2Json = (await wh2.json()) as { duplicate?: boolean };
      assert.equal(wh2Json.duplicate, true);
    } finally {
      if (prevAllowSandbox === undefined) delete process.env.RAZORPAY_ALLOW_SANDBOX;
      else process.env.RAZORPAY_ALLOW_SANDBOX = prevAllowSandbox;
    }
  });
});
