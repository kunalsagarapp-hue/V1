import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-final-defects-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const { createVarkyroApp } = await import('../server.ts');
const { getStoragePersistenceInfo, persistentStore, resetStoreForTest } = await import(
  '../server/store.ts'
);
const {
  computeTwilioSignature,
  verifyTwilioWebhookSignature,
} = await import('../server/providers/whatsappAdapter.ts');
const {
  checkSupabaseConnectivity,
  getOutboxQueue,
  getSupabaseHealth,
  recordOutboxEvent,
  resetSupabaseHealthForTest,
} = await import('../server/db/supabaseClient.ts');
const {
  getSyncHealthReport,
  processOutboxSyncTick,
  reconcileSync,
  resetSyncStateForTest,
  setFirestoreOutboxWriter,
} = await import('../server/sync/firestoreSync.ts');

let server: http.Server;
let baseUrl = '';

before(async () => {
  resetStoreForTest();
  resetSyncStateForTest();
  resetSupabaseHealthForTest();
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

describe('Twilio X-Twilio-Signature verification and form-encoded webhook parsing', () => {
  it('computes and verifies official HMAC-SHA1 Base64 Twilio signatures and rejects tampering', () => {
    const authToken = 'twilio-test-auth-token-12345';
    const url = 'https://varkyro.com/api/v1/webhooks/provider/twilio_sandbox';
    const params = {
      MessageSid: 'SM111222333',
      MessageStatus: 'delivered',
      To: 'whatsapp:+919876543210',
      From: 'whatsapp:+14155238886',
    };

    const validSig = computeTwilioSignature(authToken, url, params);
    assert.equal(verifyTwilioWebhookSignature(authToken, url, params, validSig), true);
    assert.equal(
      verifyTwilioWebhookSignature(authToken, url, { ...params, MessageStatus: 'read' }, validSig),
      false
    );
    assert.equal(
      verifyTwilioWebhookSignature(authToken, `${url}?tampered=1`, params, validSig),
      false
    );
    assert.equal(verifyTwilioWebhookSignature('wrong-token', url, params, validSig), false);
    assert.equal(verifyTwilioWebhookSignature(authToken, url, params, 'sha256=deadbeef'), false);
    assert.equal(verifyTwilioWebhookSignature(authToken, url, params, ''), false);
  });

  it('parses application/x-www-form-urlencoded callbacks and enforces X-Twilio-Signature over HTTP', async () => {
    const origToken = process.env.TWILIO_AUTH_TOKEN;
    const origUrl = process.env.TWILIO_WEBHOOK_URL;
    const origAllow = process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS;

    const webhookUrl = `${baseUrl}/api/v1/webhooks/provider/twilio_sandbox`;
    process.env.TWILIO_WEBHOOK_URL = webhookUrl;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_WEBHOOK_SECRET;
    process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = 'false';

    persistentStore.whatsappMessages.push({
      id: 'wam_twilio_cb_1',
      ownerId: 'owner-1',
      provider: 'twilio_sandbox',
      sandbox: true,
      toPhone: '+919876543210',
      status: 'sent',
      externalMessageId: 'SM_CB_TEST_1',
      attempts: 1,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });

    const formParams = {
      MessageSid: 'SM_CB_TEST_1',
      MessageStatus: 'delivered',
      To: 'whatsapp:+919876543210',
    };
    const encoded = new URLSearchParams(formParams).toString();

    // Missing TWILIO_AUTH_TOKEN fails closed with 503
    const unconfiguredRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: encoded,
    });
    assert.equal(unconfiguredRes.status, 503);

    // Invalid X-Twilio-Signature returns 401
    process.env.TWILIO_AUTH_TOKEN = 'secret-twilio-token';
    const invalidSigRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': 'invalid-base64-sig==',
      },
      body: encoded,
    });
    assert.equal(invalidSigRes.status, 401);

    // Generic SHA-256 header must NOT bypass Twilio verification
    const wrongAlgoRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Hub-Signature-256': 'sha256=abcdef',
      },
      body: encoded,
    });
    assert.equal(wrongAlgoRes.status, 401);

    // Valid X-Twilio-Signature updates WhatsApp delivery status
    const validSig = computeTwilioSignature('secret-twilio-token', webhookUrl, formParams);
    const validRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSig,
      },
      body: encoded,
    });
    assert.equal(validRes.status, 200);
    const updated = persistentStore.whatsappMessages.find((m) => m.id === 'wam_twilio_cb_1');
    assert.equal(updated?.status, 'delivered');

    // Restore env
    if (origToken === undefined) delete process.env.TWILIO_AUTH_TOKEN;
    else process.env.TWILIO_AUTH_TOKEN = origToken;
    if (origUrl === undefined) delete process.env.TWILIO_WEBHOOK_URL;
    else process.env.TWILIO_WEBHOOK_URL = origUrl;
    if (origAllow === undefined) delete process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS;
    else process.env.ALLOW_UNVERIFIED_PROVIDER_WEBHOOKS = origAllow;
  });
});

describe('Firestore outbox sync safety, retries, and idempotency', () => {
  it('never marks events synced when no Firestore writer is configured', async () => {
    resetSyncStateForTest();
    getOutboxQueue().length = 0;

    const evt = recordOutboxEvent('u1', 'domains', 'insert', 'dom_no_writer', { id: 'dom_no_writer' });
    const res = await processOutboxSyncTick();

    assert.equal(res.status, 'unavailable');
    assert.equal(res.processed, 0);
    assert.equal(res.skipped, 1);
    assert.equal(evt.status, 'pending');
    assert.equal(evt.attempts, 0);

    const health = getSyncHealthReport();
    assert.equal(health.firestoreConfigured, false);
    assert.equal(health.durable, false);
    assert.equal(health.restartRecoverable, true);
    assert.equal(health.storageMode, 'local_disk_file');
    assert.equal(health.status, 'degraded');
    assert.equal(health.pendingCount, 1);
    assert.equal(health.syncedCount, 0);

    const rec = await reconcileSync();
    assert.equal(rec.status, 'unavailable');
    assert.equal(rec.reconciledCount, 0);
    assert.equal(evt.status, 'pending');
  });

  it('retains pending events on failure, increments attempts once per tick, and succeeds idempotently on reconcile', async () => {
    resetSyncStateForTest();
    getOutboxQueue().length = 0;

    const evt = recordOutboxEvent('u1', 'emailLogs', 'insert', 'eml_retry_1', { id: 'eml_retry_1' });

    // Writer returns false -> stays pending, attempts === 1
    const failFalse = await processOutboxSyncTick(async () => false, { ignoreBackoff: true });
    assert.equal(failFalse.status, 'degraded');
    assert.equal(failFalse.errors, 1);
    assert.equal(evt.status, 'pending');
    assert.equal(evt.attempts, 1);

    // Writer throws -> stays pending, attempts === 2
    const failThrow = await processOutboxSyncTick(
      async () => {
        throw new Error('Firestore temporarily unavailable');
      },
      { ignoreBackoff: true }
    );
    assert.equal(failThrow.errors, 1);
    assert.equal(evt.status, 'pending');
    assert.equal(evt.attempts, 2);
    assert.equal(evt.lastError, 'Firestore temporarily unavailable');

    // Push to failure threshold (attempts 3, 4, 5)
    for (let i = 0; i < 3; i++) {
      await processOutboxSyncTick(async () => false, { ignoreBackoff: true });
    }
    assert.equal(evt.attempts, 5);
    assert.equal(evt.status, 'failed');

    // Reconcile with a working writer resets failed event and syncs it exactly once
    let writeCalls = 0;
    const rec = await reconcileSync(async () => {
      writeCalls += 1;
      return true;
    });
    assert.equal(rec.reconciledCount, 1);
    assert.equal(rec.processed, 1);
    assert.equal(evt.status, 'synced');
    assert.equal(writeCalls, 1);

    // Re-running with same event forced back to pending respects idempotency key
    setFirestoreOutboxWriter(async () => {
      writeCalls += 1;
      return true;
    });
    evt.status = 'pending';
    await processOutboxSyncTick();
    assert.equal(evt.status, 'synced');
    assert.equal(writeCalls, 1);

    setFirestoreOutboxWriter(null);
  });
});

describe('Supabase real connectivity health states', () => {
  it('distinguishes unconfigured, unavailable (unreachable/timeout), error (401/403), and connected states without leaking keys', async () => {
    const secretKey = 'super-secret-service-role-key-do-not-expose';

    const unconfigured = await checkSupabaseConnectivity({
      url: null,
      key: null,
      updateCache: false,
    });
    assert.equal(unconfigured.state, 'unconfigured');
    assert.equal(unconfigured.connected, false);
    assert.equal(unconfigured.durable, false);

    // Configured but unreachable network error -> unavailable
    const unreachable = await checkSupabaseConnectivity({
      url: 'https://example.supabase.co',
      key: secretKey,
      updateCache: false,
      fetchFn: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    assert.equal(unreachable.state, 'unavailable');
    assert.equal(unreachable.configured, true);
    assert.equal(unreachable.connected, false);
    assert.equal(unreachable.durable, false);
    assert.equal(JSON.stringify(unreachable).includes(secretKey), false);

    // Timeout -> unavailable
    const timedOut = await checkSupabaseConnectivity({
      url: 'https://example.supabase.co',
      key: secretKey,
      timeoutMs: 200,
      updateCache: false,
      fetchFn: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        }),
    });
    assert.equal(timedOut.state, 'unavailable');
    assert.match(timedOut.errorMessage || '', /timed out/);

    // Invalid key / HTTP 401 -> error
    const authErr = await checkSupabaseConnectivity({
      url: 'https://example.supabase.co',
      key: secretKey,
      updateCache: false,
      fetchFn: async () => new Response('unauthorized', { status: 401 }),
    });
    assert.equal(authErr.state, 'error');
    assert.equal(authErr.connected, false);
    assert.equal(JSON.stringify(authErr).includes(secretKey), false);

    // HTTP 200 -> connected
    const connected = await checkSupabaseConnectivity({
      url: 'https://example.supabase.co',
      key: secretKey,
      updateCache: false,
      fetchFn: async () => new Response('{}', { status: 200 }),
    });
    assert.equal(connected.state, 'connected');
    assert.equal(connected.connected, true);
    assert.equal(connected.durable, true);
    assert.equal(connected.provider, 'supabase');
    assert.equal(JSON.stringify(connected).includes(secretKey), false);

    // Default unprobed health never claims connected === true
    const cached = getSupabaseHealth();
    assert.equal(cached.connected, false);
  });
});

describe('Varkyro native auth readiness and storage durability metadata', () => {
  it('honestly reports non-durable local persistence, native auth provider, and outbox state on /api/health', async () => {
    const persistence = getStoragePersistenceInfo();
    assert.equal(persistence.durable, false);
    assert.equal(persistence.ephemeral, true);
    assert.equal(persistence.backend, 'local_disk_file');

    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      authProvider: string;
      supabaseState: string;
      supabaseConnected: boolean;
      supabaseDurable: boolean;
      firestoreConfigured: boolean;
      storageDurability: {
        durable: boolean;
        ephemeral: boolean;
        outboxDurable: boolean;
      };
    };
    assert.equal(body.authProvider, 'varkyro-native');
    assert.equal(body.supabaseState, 'unconfigured');
    assert.equal(body.supabaseConnected, false);
    assert.equal(body.supabaseDurable, false);
    assert.equal(body.firestoreConfigured, false);
    assert.equal(body.storageDurability.durable, false);
    assert.equal(body.storageDurability.ephemeral, true);
    assert.equal(body.storageDurability.outboxDurable, false);
  });
});
