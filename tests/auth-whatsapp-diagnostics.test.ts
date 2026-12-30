import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-wa-auth-test-'));
const tempStoreFile = path.join(tempDir, 'store.json');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = tempStoreFile;

const {
  createVarkyroApp,
} = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const {
  dispatchAiSensyMessage,
  dispatchTwilioSandboxMessage,
  dispatchWhatsappCloudMessage,
  getWhatsappProvidersStatus,
  parseWhatsappWebhookStatusUpdates,
  resolveWhatsappProvider,
  verifyMetaWebhookSignature,
} = await import('../server/providers/whatsappAdapter.ts');

let server: http.Server;
let baseUrl = '';
const TEST_TOKEN = 'valid-test-token-alice';

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    verifySessionFn: async (token: string) => {
      if (token === TEST_TOKEN) {
        return {
          uid: 'wa-user-1',
          email: 'alice@varkyro.test',
          name: 'Alice',
          emailVerified: true,
          provider: 'google',
        };
      }
      throw new Error('Token expired');
    },
  });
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

describe('Varkyro Native Auth Diagnostics & Health Security', () => {
  it('exposes safe version/build metadata and varkyro-native auth on /api/health without secrets', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.status, 'ok');
    assert.equal(data.authProvider, 'varkyro-native');
    assert.ok(typeof data.version === 'string');
    assert.ok(typeof data.buildCommit === 'string');
    assert.ok(typeof data.whatsappProvider === 'string');
    assert.equal(data.AUTH_ENCRYPTION_KEY, undefined);
    assert.equal(data.WHATSAPP_CLOUD_TOKEN, undefined);
  });

  it('returns 401 on invalid/expired bearer token', async () => {
    const res = await fetch(`${baseUrl}/api/v1/auth/session`, {
      headers: { Authorization: 'Bearer invalid-or-expired-session-token' },
    });
    assert.equal(res.status, 401);
  });
});

describe('Modular WhatsApp Provider Architecture', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  after(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  });

  it('resolves provider IDs deterministically', () => {
    assert.equal(resolveWhatsappProvider('meta'), 'meta');
    assert.equal(resolveWhatsappProvider('aisensy'), 'aisensy');
    assert.equal(resolveWhatsappProvider('twilio_sandbox'), 'twilio_sandbox');
    assert.equal(resolveWhatsappProvider('twilio'), 'twilio_sandbox');
    assert.equal(resolveWhatsappProvider('unknown'), 'meta');
  });

  it('reports honest unconfigured status and Meta onboarding checklist', () => {
    delete process.env.WHATSAPP_CLOUD_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.AISENSY_API_KEY;
    delete process.env.TWILIO_ACCOUNT_SID;
    const status = getWhatsappProvidersStatus();
    assert.equal(status.activeConfigured, false);
    assert.equal(status.providers.length, 8);
    assert.ok(status.metaChecklist.length >= 4);
  });

  it('enforces E.164 validation and opt-in consent before dispatch', async () => {
    const badPhone = await dispatchWhatsappCloudMessage({ toPhone: '9876543210' }, true);
    assert.equal(badPhone.dispatched, false);
    assert.equal(badPhone.status, 'Failed');

    const noConsent = await dispatchWhatsappCloudMessage({ toPhone: '+919876543210' }, false);
    assert.equal(noConsent.dispatched, false);
    assert.equal(noConsent.status, 'Opt-In Required');
  });

  it('blocks automatic Twilio Sandbox routing in production unless allowSandbox=true', async () => {
    process.env.NODE_ENV = 'production';
    const blocked = await dispatchTwilioSandboxMessage(
      { toPhone: '+919876543210', bodyText: 'hi', allowSandbox: false },
      true
    );
    assert.equal(blocked.dispatched, false);
    assert.equal(blocked.status, 'Blocked (Sandbox Guard)');
    process.env.NODE_ENV = 'test';
  });

  it('handles Meta, AiSensy, and Twilio Sandbox mocked provider responses honestly', async () => {
    // Meta rejection classification
    process.env.WHATSAPP_CLOUD_TOKEN = 'test-meta-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789';
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ error: { code: 131030, message: 'Recipient not allowed' } }),
        { status: 400 }
      );
    const metaFail = await dispatchWhatsappCloudMessage({ toPhone: '+919876543210', bodyText: 'hi' }, true);
    assert.equal(metaFail.dispatched, false);
    assert.equal(metaFail.errorCode, '131030');
    assert.ok(metaFail.verificationHint?.includes('allowed test recipient'));

    // AiSensy success
    process.env.AISENSY_API_KEY = 'test-aisensy-key';
    process.env.AISENSY_CAMPAIGN_NAME = 'otp_live';
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ success: true, submitted_message_id: 'aisensy-msg-1' }),
        { status: 200 }
      );
    const aisensyOk = await dispatchAiSensyMessage(
      { toPhone: '+919876543210', otpCode: '123456' },
      true
    );
    assert.equal(aisensyOk.dispatched, true);
    assert.equal(aisensyOk.externalMessageId, 'aisensy-msg-1');

    // Twilio Sandbox success
    process.env.TWILIO_ACCOUNT_SID = 'AC00000000000000000000000000000000';
    process.env.TWILIO_AUTH_TOKEN = 'twilio-secret';
    process.env.TWILIO_WHATSAPP_FROM = 'whatsapp:+14155238886';
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ sid: 'SM123456', status: 'queued' }), { status: 201 });
    const twilioOk = await dispatchTwilioSandboxMessage(
      { toPhone: '+919876543210', bodyText: 'test', allowSandbox: true },
      true
    );
    assert.equal(twilioOk.dispatched, true);
    assert.equal(twilioOk.sandbox, true);
    assert.equal(twilioOk.externalMessageId, 'SM123456');

    globalThis.fetch = originalFetch;
  });

  it('verifies Meta webhook HMAC-SHA256 signatures and parses delivery status updates', () => {
    const raw = Buffer.from(
      JSON.stringify({
        entry: [
          {
            changes: [
              {
                value: {
                  statuses: [
                    { id: 'wamid.123', status: 'delivered', recipient_id: '919876543210' },
                  ],
                },
              },
            ],
          },
        ],
      })
    );
    const secret = 'meta-app-secret-test';
    const goodSig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
    assert.equal(verifyMetaWebhookSignature(raw, goodSig, secret), true);
    assert.equal(verifyMetaWebhookSignature(raw, 'sha256=deadbeef', secret), false);

    const metaUpdates = parseWhatsappWebhookStatusUpdates('meta', JSON.parse(raw.toString('utf8')));
    assert.equal(metaUpdates.length, 1);
    assert.equal(metaUpdates[0].status, 'delivered');
    assert.equal(metaUpdates[0].externalMessageId, 'wamid.123');

    const twilioUpdates = parseWhatsappWebhookStatusUpdates('twilio_sandbox', {
      MessageSid: 'SM999',
      MessageStatus: 'read',
      To: 'whatsapp:+919876543210',
    });
    assert.equal(twilioUpdates[0].status, 'read');
  });

  it('deduplicates /api/v1/whatsapp/send via idempotencyKey and updates status via webhook', async () => {
    // Save opt-in consent
    const consentRes = await fetch(`${baseUrl}/api/v1/whatsapp/consents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({ phone: '+919876543210', optedIn: true, source: 'test' }),
    });
    assert.equal(consentRes.status, 201);

    // Send unconfigured Meta (honest 503 Not Configured) with idempotency key
    delete process.env.WHATSAPP_CLOUD_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    const first = await fetch(`${baseUrl}/api/v1/whatsapp/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({
        to: '+919876543210',
        message: 'hello',
        provider: 'meta',
        idempotencyKey: 'idem-key-1',
      }),
    });
    assert.equal(first.status, 503);
    const firstBody = (await first.json()) as Record<string, unknown>;
    assert.equal(firstBody.status, 'Not Configured');

    // Repeat with same idempotencyKey -> returns duplicate=true without re-sending
    const second = await fetch(`${baseUrl}/api/v1/whatsapp/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({
        to: '+919876543210',
        message: 'hello',
        provider: 'meta',
        idempotencyKey: 'idem-key-1',
      }),
    });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as Record<string, unknown>;
    assert.equal(secondBody.duplicate, true);

    // Verify webhook challenge & delivery status update
    process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me-123';
    const challengeRes = await fetch(
      `${baseUrl}/api/v1/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me-123&hub.challenge=CHAL999`
    );
    assert.equal(challengeRes.status, 200);
    assert.equal(await challengeRes.text(), 'CHAL999');

    persistentStore.whatsappMessages.push({
      id: 'wam_webhook_test',
      ownerId: 'wa-user-1',
      provider: 'meta',
      sandbox: false,
      toPhone: '+919876543210',
      status: 'sent',
      externalMessageId: 'wamid.test42',
      attempts: 1,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    process.env.WHATSAPP_APP_SECRET = 'sec-42';
    const whBody = JSON.stringify({
      entry: [
        {
          changes: [
            { value: { statuses: [{ id: 'wamid.test42', status: 'delivered' }] } },
          ],
        },
      ],
    });
    const whSig = 'sha256=' + crypto.createHmac('sha256', 'sec-42').update(whBody).digest('hex');
    const whRes = await fetch(`${baseUrl}/api/v1/whatsapp/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': whSig,
      },
      body: whBody,
    });
    assert.equal(whRes.status, 200);
    const updated = persistentStore.whatsappMessages.find((m) => m.id === 'wam_webhook_test');
    assert.equal(updated?.status, 'delivered');

    // Retrying a delivered message returns 409
    const retryDelivered = await fetch(
      `${baseUrl}/api/v1/whatsapp/messages/wam_webhook_test/retry`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(retryDelivered.status, 409);

    // Retrying a failed/unconfigured message increments attempts honestly
    const failedMsg = persistentStore.whatsappMessages.find(
      (m) => m.idempotencyKey === 'idem-key-1'
    );
    assert.ok(failedMsg);
    const initialAttempts = failedMsg.attempts;
    const retryRes = await fetch(
      `${baseUrl}/api/v1/whatsapp/messages/${encodeURIComponent(failedMsg.id)}/retry`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(retryRes.status, 503);
    const retryBody = (await retryRes.json()) as { record?: { attempts: number } };
    assert.equal(retryBody.record?.attempts, initialAttempts + 1);
  });
});
