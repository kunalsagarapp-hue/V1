import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-sec-hardening-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.VARKYRO_CLOUD_STORAGE_DIR = path.join(TMP_DIR, 'cloud_storage');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(TMP_DIR, 'attachments');
process.env.AUTH_ENCRYPTION_KEY = 'varkyro-sec-hardening-test-key-32b!!';
process.env.INBOUND_WEBHOOK_SECRET = 'test-inbound-secret-xyz';
process.env.WHATSAPP_APP_SECRET = 'test-wa-app-secret-xyz';
process.env.WHATSAPP_VERIFY_TOKEN = 'test-wa-verify-token-xyz';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test-rzp-webhook-secret-xyz';

const { createVarkyroApp } = await import('../server.ts');
const { resetStoreForTest } = await import('../server/store.ts');
const { verifySendgridWebhook } = await import('../server/providers/webhookVerification.ts');
const { createStorageBucket, uploadStorageObject, createSignedStorageToken } = await import(
  '../server/services/databaseCloudService.ts'
);

let server: http.Server;
let baseUrl = '';

const TOKENS = {
  userA: 'token-sec-user-a',
  userB: 'token-sec-user-b',
  admin: 'token-sec-admin',
};

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    verifySessionFn: async (token: string) => {
      if (token === TOKENS.userA) {
        return { uid: 'uid_sec_a', email: 'usera@varkyro.test', role: 'user' };
      }
      if (token === TOKENS.userB) {
        return { uid: 'uid_sec_b', email: 'userb@varkyro.test', role: 'user' };
      }
      if (token === TOKENS.admin) {
        return { uid: 'uid_sec_admin', email: 'admin@varkyro.test', role: 'admin' };
      }
      return null;
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('Production Security Hardening — Auth, Ownership, Uploads, Webhooks & Render Config', () => {
  it('blocks unauthenticated callers on private routes and non-admin callers on admin routes', async () => {
    const privateEndpoints = [
      { method: 'GET', url: '/api/v1/ai/status' },
      { method: 'GET', url: '/api/v1/storage/assets' },
      { method: 'GET', url: '/api/v1/db/projects' },
      { method: 'GET', url: '/api/v1/account/deletion' },
      { method: 'GET', url: '/api/v1/admin/overview' },
    ];
    for (const ep of privateEndpoints) {
      const res = await fetch(`${baseUrl}${ep.url}`, { method: ep.method });
      assert.equal(res.status, 401, `${ep.method} ${ep.url} should require authentication`);
    }

    const adminEndpoints = [
      { method: 'GET', url: '/api/v1/admin/overview' },
      { method: 'GET', url: '/api/v1/festivals/admin/overview' },
      { method: 'POST', url: '/api/v1/account/deletion/execute-due' },
      { method: 'GET', url: '/api/v1/sre/overview' },
    ];
    for (const ep of adminEndpoints) {
      const res = await fetch(`${baseUrl}${ep.url}`, {
        method: ep.method,
        headers: { Authorization: `Bearer ${TOKENS.userA}` },
      });
      assert.equal(res.status, 403, `${ep.method} ${ep.url} must deny non-admin users`);
    }
  });

  it('rejects Email API keys on Database Cloud endpoints and enforces tenant isolation on storage', async () => {
    const wrongSystemRes = await fetch(`${baseUrl}/api/v1/db/projects`, {
      headers: { Authorization: 'Bearer vk_live_email_key_should_fail' },
    });
    assert.equal(wrongSystemRes.status, 403);
    const body = (await wrongSystemRes.json()) as { code?: string };
    assert.equal(body.code, 'wrong_api_system');

    const bucketA = createStorageBucket({
      ownerId: 'uid_sec_a',
      name: 'sec-bucket-a',
      visibility: 'private',
    });
    const objA = uploadStorageObject({
      ownerId: 'uid_sec_a',
      bucketId: bucketA.id,
      fileName: '../../evil"name.html',
      mimeType: 'text/html',
      contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
    });

    const crossRead = await fetch(`${baseUrl}/api/v1/db/storage/buckets/${bucketA.id}/objects`, {
      headers: { Authorization: `Bearer ${TOKENS.userB}` },
    });
    assert.equal(crossRead.status, 404);

    const crossDelete = await fetch(`${baseUrl}/api/v1/db/storage/objects/${objA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${TOKENS.userB}` },
    });
    assert.equal(crossDelete.status, 404);

    // Signed download must sanitize filename, set nosniff + no-store, and neutralize active MIME types
    const signed = createSignedStorageToken(objA.id, 'uid_sec_a', 120);
    const dlRes = await fetch(`${baseUrl}/api/v1/db/storage/signed/${signed.token}/download`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('content-type')?.split(';')[0].trim(), 'application/octet-stream');
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlRes.headers.get('cache-control') || '', /no-store/i);
    const cd = dlRes.headers.get('content-disposition') || '';
    assert.match(cd, /^attachment;\s*filename="[^"\\/\r\n]+"$/);
    assert.ok(!cd.includes('..'));
  });

  it('rejects dangerous active SVG uploads while accepting clean SVG markup', async () => {
    const unsafePayloads = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="5"/></svg>',
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>x</div></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)">x</a></svg>',
    ];

    for (const svg of unsafePayloads) {
      const res = await fetch(`${baseUrl}/api/v1/storage/upload`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TOKENS.userA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileName: 'icon.svg',
          category: 'logo',
          mimeType: 'image/svg+xml',
          contentBase64: Buffer.from(svg).toString('base64'),
        }),
      });
      assert.equal(res.status, 400, `Unsafe SVG should be rejected: ${svg.slice(0, 48)}`);
    }

    const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
    const okRes = await fetch(`${baseUrl}/api/v1/storage/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKENS.userA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fileName: 'clean-icon.svg',
        category: 'logo',
        mimeType: 'image/svg+xml',
        contentBase64: Buffer.from(safeSvg).toString('base64'),
      }),
    });
    assert.equal(okRes.status, 201);
  });

  it('rejects malformed SendGrid timestamps instead of bypassing replay window checks', () => {
    const body = JSON.stringify([{ event: 'delivered' }]);
    const secret = 'sg-test-secret';
    const sig = crypto.createHmac('sha256', secret).update(`not-a-number${body}`).digest('base64');
    const result = verifySendgridWebhook({
      secret,
      timestamp: 'not-a-number',
      signatureHeader: sig,
      rawBody: body,
    });
    assert.equal(result.ok, false);
    assert.match(result.reason || '', /timestamp/i);
  });

  it('enforces webhook signatures, timestamp windows, and duplicate protection on inbound, WhatsApp, and Razorpay webhooks', async () => {
    // 1. WhatsApp verify token + invalid signature + duplicate dedup
    const badVerify = await fetch(
      `${baseUrl}/api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHAL`
    );
    assert.equal(badVerify.status, 403);

    const waPayload = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'ent_dedup_1' }] });
    const badWaSig = await fetch(`${baseUrl}/api/v1/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: waPayload,
    });
    assert.equal(badWaSig.status, 401);

    const waSig = `sha256=${crypto
      .createHmac('sha256', process.env.WHATSAPP_APP_SECRET!)
      .update(waPayload)
      .digest('hex')}`;
    const waFirst = await fetch(`${baseUrl}/api/v1/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': waSig },
      body: waPayload,
    });
    assert.equal(waFirst.status, 200);
    const waSecond = await fetch(`${baseUrl}/api/v1/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': waSig },
      body: waPayload,
    });
    assert.equal(waSecond.status, 200);
    assert.equal(((await waSecond.json()) as { duplicate?: boolean }).duplicate, true);

    // 2. Inbound webhook: bad signature, stale timestamp, malformed timestamp, duplicate event
    const inboundPayload = JSON.stringify({
      messageId: '<sec-test-1@varkyro.test>',
      from: 'alice@example.com',
      to: ['inbox@varkyro.test'],
      subject: 'Security Check',
      text: 'Hello',
    });
    const badInb = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-varkyro-inbound-signature': 'sha256=0000' },
      body: inboundPayload,
    });
    assert.equal(badInb.status, 401);

    const staleTs = String(Math.floor(Date.now() / 1000) - 900);
    const inbSig = `sha256=${crypto
      .createHmac('sha256', process.env.INBOUND_WEBHOOK_SECRET!)
      .update(inboundPayload)
      .digest('hex')}`;
    const staleInb = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': inbSig,
        'x-varkyro-inbound-timestamp': staleTs,
      },
      body: inboundPayload,
    });
    assert.equal(staleInb.status, 401);

    const badTsInb = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': inbSig,
        'x-varkyro-inbound-timestamp': 'abc',
      },
      body: inboundPayload,
    });
    assert.equal(badTsInb.status, 401);

    const freshTs = String(Math.floor(Date.now() / 1000));
    await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': inbSig,
        'x-varkyro-inbound-timestamp': freshTs,
      },
      body: inboundPayload,
    });
    const dupInb = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': inbSig,
        'x-varkyro-inbound-timestamp': freshTs,
      },
      body: inboundPayload,
    });
    assert.equal(dupInb.status, 200);
    assert.equal(((await dupInb.json()) as { duplicate?: boolean }).duplicate, true);

    // 3. Razorpay webhook: missing and invalid signature rejected
    const rzpMissing = await fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'payment.captured' }),
    });
    assert.equal(rzpMissing.status, 400);

    const rzpBad = await fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': 'deadbeef' },
      body: JSON.stringify({ event: 'payment.captured' }),
    });
    assert.equal(rzpBad.status, 401);
  });

  it('documents server-side webhook and AI keys in render.yaml without exposing private keys to VITE_*', () => {
    const renderYaml = fs.readFileSync(path.resolve('render.yaml'), 'utf8');
    for (const key of [
      'GEMINI_API_KEY',
      'INBOUND_WEBHOOK_SECRET',
      'SENDGRID_WEBHOOK_SECRET',
      'MAILGUN_WEBHOOK_SECRET',
      'POSTMARK_WEBHOOK_SECRET',
      'SES_WEBHOOK_SECRET',
      'SPARKPOST_WEBHOOK_SECRET',
      'SMTP_WEBHOOK_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
      'WHATSAPP_APP_SECRET',
    ]) {
      assert.ok(renderYaml.includes(`key: ${key}`), `render.yaml should document ${key}`);
    }
    const viteKeys = [...renderYaml.matchAll(/key:\s*(VITE_[A-Z0-9_]+)/g)].map((m) => m[1]);
    for (const vk of viteKeys) {
      assert.ok(
        !/SECRET|PRIVATE|SERVICE_ROLE|API_KEY|PASSWORD|TOKEN/i.test(vk),
        `Client env var ${vk} must never hold a private secret`
      );
    }
  });
});
