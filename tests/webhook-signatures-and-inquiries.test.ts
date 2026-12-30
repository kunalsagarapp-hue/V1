import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-webhook-test-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const { createVarkyroApp } = await import('../server.ts');
const { resetStoreForTest } = await import('../server/store.ts');
const {
  computeSvixSignature,
  verifySvixWebhook,
  verifyMailgunWebhook,
  verifySendgridWebhook,
  getSvixSecretBytes,
} = await import('../server/providers/webhookVerification.ts');

let server: http.Server;
let baseUrl = '';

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

describe('Svix webhook verification algorithm', () => {
  it('correctly handles raw string secrets and whsec_ base64 secrets', () => {
    const rawKey = 'my_raw_secret_key_123';
    const rawBytes = getSvixSecretBytes(rawKey);
    assert.equal(rawBytes.toString('utf8'), rawKey);

    const base64Bytes = Buffer.from('binary-secret-value-456', 'utf8');
    const whsecKey = `whsec_${base64Bytes.toString('base64')}`;
    const whsecDecoded = getSvixSecretBytes(whsecKey);
    assert.deepEqual(whsecDecoded, base64Bytes);
  });

  it('computes and verifies Svix signature matching official specification', () => {
    const secret = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
    const id = 'msg_p1xK9Y3mZ9Q4';
    const now = Math.floor(Date.now() / 1000);
    const body = JSON.stringify({ type: 'email.delivered', data: { id: 'email_123' } });

    const sig = computeSvixSignature(secret, id, now, body);
    assert.ok(sig && sig.length > 20);

    // Valid single signature
    const validRes = verifySvixWebhook({
      secret,
      id,
      timestamp: now,
      signatureHeader: `v1,${sig}`,
      rawBody: body,
      toleranceSeconds: 300,
      currentTimeSeconds: now,
    });
    assert.equal(validRes.ok, true);

    // Valid multiple signatures in header (key rotation)
    const multiRes = verifySvixWebhook({
      secret,
      id,
      timestamp: now,
      signatureHeader: `v1,oldInvalidSig== v1,${sig} v2,someFutureSig==`,
      rawBody: body,
      toleranceSeconds: 300,
      currentTimeSeconds: now,
    });
    assert.equal(multiRes.ok, true);
  });

  it('rejects tampered body, wrong id, and tampered signature', () => {
    const secret = 'test-secret-svix-123';
    const id = 'msg_test_001';
    const now = Math.floor(Date.now() / 1000);
    const body = '{"event":"email.sent"}';
    const validSig = computeSvixSignature(secret, id, now, body);

    // Tampered body
    const tamperedBodyRes = verifySvixWebhook({
      secret,
      id,
      timestamp: now,
      signatureHeader: `v1,${validSig}`,
      rawBody: '{"event":"email.bounced"}',
      currentTimeSeconds: now,
    });
    assert.equal(tamperedBodyRes.ok, false);

    // Wrong ID
    const wrongIdRes = verifySvixWebhook({
      secret,
      id: 'msg_wrong_999',
      timestamp: now,
      signatureHeader: `v1,${validSig}`,
      rawBody: body,
      currentTimeSeconds: now,
    });
    assert.equal(wrongIdRes.ok, false);

    // Invalid signature token
    const invalidSigRes = verifySvixWebhook({
      secret,
      id,
      timestamp: now,
      signatureHeader: 'v1,bm90LWEtdmFsaWQtc2lnbmF0dXJl',
      rawBody: body,
      currentTimeSeconds: now,
    });
    assert.equal(invalidSigRes.ok, false);
  });

  it('rejects timestamps older than 5 minutes or far in the future', () => {
    const secret = 'whsec_testingtolerance123';
    const id = 'msg_skew_001';
    const now = 1700000000;
    const body = '{"status":"ok"}';

    // 301 seconds old (exceeds 300s window)
    const oldTimestamp = now - 301;
    const oldSig = computeSvixSignature(secret, id, oldTimestamp, body);
    const oldRes = verifySvixWebhook({
      secret,
      id,
      timestamp: oldTimestamp,
      signatureHeader: `v1,${oldSig}`,
      rawBody: body,
      toleranceSeconds: 300,
      currentTimeSeconds: now,
    });
    assert.equal(oldRes.ok, false);
    assert.match(oldRes.reason || '', /outside tolerance window/i);

    // 305 seconds in future
    const futureTimestamp = now + 305;
    const futureSig = computeSvixSignature(secret, id, futureTimestamp, body);
    const futureRes = verifySvixWebhook({
      secret,
      id,
      timestamp: futureTimestamp,
      signatureHeader: `v1,${futureSig}`,
      rawBody: body,
      toleranceSeconds: 300,
      currentTimeSeconds: now,
    });
    assert.equal(futureRes.ok, false);

    // Exactly within window (290s old)
    const validTimestamp = now - 290;
    const validSig = computeSvixSignature(secret, id, validTimestamp, body);
    const withinWindowRes = verifySvixWebhook({
      secret,
      id,
      timestamp: validTimestamp,
      signatureHeader: `v1,${validSig}`,
      rawBody: body,
      toleranceSeconds: 300,
      currentTimeSeconds: now,
    });
    assert.equal(withinWindowRes.ok, true);
  });
});

describe('Mailgun and SendGrid verification algorithms', () => {
  it('verifies Mailgun HMAC signature and rejects tampering / expiry', () => {
    const secret = 'mailgun-signing-key-777';
    const timestamp = '1700000000';
    const token = 'token-random-abc-123';
    const expectedSig = crypto.createHmac('sha256', secret).update(`${timestamp}${token}`).digest('hex');

    const valid = verifyMailgunWebhook({
      secret,
      timestamp,
      token,
      signature: expectedSig,
      currentTimeSeconds: 1700000100,
    });
    assert.equal(valid.ok, true);

    const tampered = verifyMailgunWebhook({
      secret,
      timestamp,
      token: 'tampered-token',
      signature: expectedSig,
      currentTimeSeconds: 1700000100,
    });
    assert.equal(tampered.ok, false);

    const expired = verifyMailgunWebhook({
      secret,
      timestamp,
      token,
      signature: expectedSig,
      currentTimeSeconds: 1700001000, // 1000s > 900s
    });
    assert.equal(expired.ok, false);
  });

  it('verifies SendGrid signature and rejects tampering', () => {
    const secret = 'sendgrid-test-key-555';
    const timestamp = '1700000000';
    const body = '{"event":"delivered"}';
    const sig = crypto.createHmac('sha256', secret).update(`${timestamp}${body}`).digest('base64');

    const valid = verifySendgridWebhook({
      secret,
      timestamp,
      signatureHeader: sig,
      rawBody: body,
      currentTimeSeconds: 1700000050,
    });
    assert.equal(valid.ok, true);

    const invalid = verifySendgridWebhook({
      secret,
      timestamp,
      signatureHeader: 'invalidSig==',
      rawBody: body,
      currentTimeSeconds: 1700000050,
    });
    assert.equal(invalid.ok, false);
  });
});

describe('HTTP /api/v1/webhooks/provider/:provider end-to-end enforcement', () => {
  const origResendSecret = process.env.RESEND_WEBHOOK_SECRET;
  const origMailgunSecret = process.env.MAILGUN_WEBHOOK_SECRET;
  const origSendgridSecret = process.env.SENDGRID_WEBHOOK_SECRET;
  const origWhatsappSecret = process.env.WHATSAPP_APP_SECRET;
  const origAllow = process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS;

  after(() => {
    if (origResendSecret !== undefined) process.env.RESEND_WEBHOOK_SECRET = origResendSecret;
    else delete process.env.RESEND_WEBHOOK_SECRET;
    if (origMailgunSecret !== undefined) process.env.MAILGUN_WEBHOOK_SECRET = origMailgunSecret;
    else delete process.env.MAILGUN_WEBHOOK_SECRET;
    if (origSendgridSecret !== undefined) process.env.SENDGRID_WEBHOOK_SECRET = origSendgridSecret;
    else delete process.env.SENDGRID_WEBHOOK_SECRET;
    if (origWhatsappSecret !== undefined) process.env.WHATSAPP_APP_SECRET = origWhatsappSecret;
    else delete process.env.WHATSAPP_APP_SECRET;
    if (origAllow !== undefined) process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = origAllow;
    else delete process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS;
  });

  it('Resend webhook: accepts valid Svix signature with whsec_ secret', async () => {
    const rawKey = 'resend-test-key-abc';
    const secret = `whsec_${Buffer.from(rawKey, 'utf8').toString('base64')}`;
    process.env.RESEND_WEBHOOK_SECRET = secret;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const svixId = `msg_${Date.now()}`;
    const svixTimestamp = Math.floor(Date.now() / 1000);
    const bodyStr = JSON.stringify({
      type: 'email.delivered',
      data: { id: 're_123', email_id: 'em_456' },
    });
    const sig = computeSvixSignature(secret, svixId, svixTimestamp, bodyStr);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/provider/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': svixId,
        'svix-timestamp': String(svixTimestamp),
        'svix-signature': `v1,${sig}`,
      },
      body: bodyStr,
    });

    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.received, true);
  });

  it('Resend webhook: rejects tampered Svix signature with 401', async () => {
    process.env.RESEND_WEBHOOK_SECRET = 'whsec_dGVzdC1zZWNyZXQta2V5';
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const res = await fetch(`${baseUrl}/api/v1/webhooks/provider/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_tampered_1',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,aW52YWxpZHNpZ25hdHVyZQ==',
      },
      body: JSON.stringify({ type: 'email.delivered' }),
    });

    assert.equal(res.status, 401);
    const json = await res.json();
    assert.match(json.error, /invalid svix webhook signature/i);
  });

  it('Resend webhook: rejects expired Svix timestamp with 401', async () => {
    const secret = 'whsec_dGVzdC1zZWNyZXQta2V5';
    process.env.RESEND_WEBHOOK_SECRET = secret;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const expiredTs = Math.floor(Date.now() / 1000) - 400; // 400s old > 300s window
    const svixId = 'msg_expired_1';
    const bodyStr = JSON.stringify({ type: 'email.delivered' });
    const sig = computeSvixSignature(secret, svixId, expiredTs, bodyStr);

    const res = await fetch(`${baseUrl}/api/v1/webhooks/provider/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': svixId,
        'svix-timestamp': String(expiredTs),
        'svix-signature': `v1,${sig}`,
      },
      body: bodyStr,
    });

    assert.equal(res.status, 401);
    const json = await res.json();
    assert.match(json.error, /outside tolerance window/i);
  });

  it('Resend webhook: rejects unconfigured secret with 503', async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    delete process.env.PROVIDER_WEBHOOK_SECRET;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const res = await fetch(`${baseUrl}/api/v1/webhooks/provider/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'email.delivered' }),
    });

    assert.equal(res.status, 503);
    const json = await res.json();
    assert.match(json.error, /not configured/i);
  });

  it('Mailgun webhook: accepts valid signature and rejects tampered signature', async () => {
    const mgSecret = 'mailgun-secret-key-123';
    process.env.MAILGUN_WEBHOOK_SECRET = mgSecret;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const ts = String(Math.floor(Date.now() / 1000));
    const token = 'token-test-123';
    const validSig = crypto.createHmac('sha256', mgSecret).update(`${ts}${token}`).digest('hex');

    // Valid
    const validRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/mailgun`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signature: { timestamp: ts, token, signature: validSig },
        'event-data': { event: 'delivered', message: { headers: { 'message-id': 'mg_1' } } },
      }),
    });
    assert.equal(validRes.status, 200);

    // Tampered signature
    const invalidRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/mailgun`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        signature: { timestamp: ts, token, signature: '0123456789abcdef0123456789abcdef' },
        'event-data': { event: 'delivered' },
      }),
    });
    assert.equal(invalidRes.status, 401);
  });

  it('SendGrid webhook: accepts valid signature and rejects tampered signature', async () => {
    const sgSecret = 'sendgrid-secret-key-123';
    process.env.SENDGRID_WEBHOOK_SECRET = sgSecret;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const ts = String(Math.floor(Date.now() / 1000));
    const bodyStr = JSON.stringify([{ event: 'delivered', sg_message_id: 'sg_1' }]);
    const validSig = crypto.createHmac('sha256', sgSecret).update(`${ts}${bodyStr}`).digest('base64');

    // Valid
    const validRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/sendgrid`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Twilio-Email-Event-Webhook-Signature': validSig,
        'X-Twilio-Email-Event-Webhook-Timestamp': ts,
      },
      body: bodyStr,
    });
    assert.equal(validRes.status, 200);

    // Tampered
    const invalidRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/sendgrid`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Twilio-Email-Event-Webhook-Signature': 'invalidSig==',
        'X-Twilio-Email-Event-Webhook-Timestamp': ts,
      },
      body: bodyStr,
    });
    assert.equal(invalidRes.status, 401);
  });

  it('WhatsApp Meta webhook: accepts valid X-Hub-Signature-256 and rejects invalid', async () => {
    const waSecret = 'wa-app-secret-123';
    process.env.WHATSAPP_APP_SECRET = waSecret;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    const bodyStr = JSON.stringify({ entry: [] });
    const validSig = `sha256=${crypto.createHmac('sha256', waSecret).update(bodyStr).digest('hex')}`;

    // Valid
    const validRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/whatsapp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': validSig,
      },
      body: bodyStr,
    });
    assert.equal(validRes.status, 200);

    // Invalid
    const invalidRes = await fetch(`${baseUrl}/api/v1/webhooks/provider/whatsapp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=deadbeef00000000000000000000000000000000000000000000000000000000',
      },
      body: bodyStr,
    });
    assert.equal(invalidRes.status, 401);
  });
});

describe('POST /api/v1/inquiries strict rate limiting and validation', () => {
  it('validates required work email', async () => {
    const res = await fetch(`${baseUrl}/api/v1/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'invalid-email', website: 'example.com' }),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.match(json.error, /valid work email is required/i);
  });

  it('accepts initial inquiry and returns 201 with generated inquiry ID', async () => {
    const email = `sales.inquiry.${Date.now()}@enterprise.corp`;
    const res = await fetch(`${baseUrl}/api/v1/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, website: 'enterprise.corp', volume: '10M/mo' }),
    });
    assert.equal(res.status, 201);
    const json = await res.json();
    assert.ok(json.id.startsWith('inq_'));
    assert.equal(json.email, email);
    assert.equal(json.volume, '10M/mo');
    assert.ok(json.receivedAt);
  });

  it('enforces strict IP burst rate limit and returns 429 with Retry-After header', async () => {
    // Attempt 3 inquiries immediately from this IP
    const testEmail1 = `burst1_${Date.now()}@company.org`;
    const testEmail2 = `burst2_${Date.now()}@company.org`;
    const testEmail3 = `burst3_${Date.now()}@company.org`;

    const res1 = await fetch(`${baseUrl}/api/v1/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail1 }),
    });
    // First might succeed (or 429 if already hit in test session)
    const res2 = await fetch(`${baseUrl}/api/v1/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail2 }),
    });
    const res3 = await fetch(`${baseUrl}/api/v1/inquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testEmail3 }),
    });

    // The third rapid request must be rejected with 429
    assert.equal(res3.status, 429);
    assert.ok(res3.headers.has('retry-after'));
    const retryHeader = res3.headers.get('retry-after');
    assert.ok(Number(retryHeader) >= 1);

    const json3 = await res3.json();
    assert.match(json3.error, /rate limit|too many inquiries/i);
    assert.ok(json3.retryAfterSeconds >= 1);
  });
});
