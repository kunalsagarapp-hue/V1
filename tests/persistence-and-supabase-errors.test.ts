import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-persistence-'));
const storeFile = path.join(tempDir, 'store.json');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = storeFile;

const {
  getStoragePersistenceInfo,
  persistentStore,
  persistStoreNow,
  reloadStoreFromDisk,
  resetStoreForTest,
} = await import('../server/store.ts');
const {
  checkSupabaseConnectivity,
  deleteApiKeyRecord,
  deleteDomainRecord,
  deleteTemplateRecord,
  deleteWebhookRecord,
  getOutboxQueue,
  getSupabaseHealth,
  loadPendingOutboxEventsFromSupabase,
  persistApiKeyRecord,
  persistDomainHealthReport,
  persistDomainRecord,
  persistEmailRecord,
  persistOutboxEventToSupabase,
  recordOutboxEvent,
  resetOutboxSupabaseStatusForTest,
  resetSupabaseHealthForTest,
  sanitizeSupabaseError,
  setSupabaseClientForTest,
  upsertUserProfile,
} = await import('../server/db/supabaseClient.ts');
const {
  getSyncHealthReport,
  processOutboxSyncTick,
  recoverOutboxStateOnStartup,
  resetSyncStateForTest,
} = await import('../server/sync/firestoreSync.ts');

function createMockSupabaseClient(options: {
  result: { data?: unknown; error?: unknown };
  profileUuidByExternalUid?: Record<string, string>;
}): SupabaseClient {
  const makeDeleteChain = () => {
    const chain = {
      eq: () => chain,
      then: (
        onFulfilled?: (val: { data?: unknown; error?: unknown }) => unknown,
        onRejected?: (reason: unknown) => unknown
      ) => Promise.resolve(options.result).then(onFulfilled, onRejected),
    };
    return chain;
  };
  const makeSelectChain = (table: string) => {
    let eqVal: string | undefined;
    const resolveSelect = () => {
      if (table === 'profiles' && options.profileUuidByExternalUid && eqVal) {
        const mapped = options.profileUuidByExternalUid[eqVal];
        return Promise.resolve({
          data: mapped ? [{ id: mapped, external_uid: eqVal }] : [],
          error: options.result.error ?? null,
        });
      }
      return Promise.resolve(options.result);
    };
    const chain = {
      in: () => chain,
      eq: (_col: string, val: string) => {
        eqVal = val;
        return chain;
      },
      order: () => chain,
      limit: () => resolveSelect(),
    };
    return chain;
  };
  return {
    from: (table: string) => ({
      insert: () => Promise.resolve(options.result),
      upsert: () => Promise.resolve(options.result),
      delete: () => makeDeleteChain(),
      select: () => makeSelectChain(table),
    }),
  } as unknown as SupabaseClient;
}

after(() => {
  setSupabaseClientForTest(null);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Supabase returned result.error handling across all write/delete operations', () => {
  it('never reports success when Supabase returns result.error and sanitizes sensitive tokens', async () => {
    resetStoreForTest();
    resetSupabaseHealthForTest();
    resetSyncStateForTest();

    const secretToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.SIG_SECRET';
    setSupabaseClientForTest(
      createMockSupabaseClient({
        result: {
          data: null,
          error: {
            code: '42501',
            message: `permission denied for table with Bearer ${secretToken} api_key=abc123secret`,
          },
        },
      })
    );

    const results = [
      await upsertUserProfile({
        uid: 'u_err',
        email: 'err@example.com',
        displayName: 'Err User',
        provider: 'google',
      }),
      await persistEmailRecord({
        id: 'eml_err',
        ownerId: 'u_err',
        fromAddress: 'a@example.com',
        toAddress: 'b@example.com',
        subject: 'Sub',
        status: 'Delivered',
        provider: 'resend',
        region: 'us-east-1',
        latencyMs: 12,
        createdAtIso: new Date().toISOString(),
      }),
      await persistDomainRecord({
        id: 'dom_err',
        ownerId: 'u_err',
        domainName: 'example.com',
        region: 'us-east-1',
        status: 'pending',
        enableSending: true,
        enableReceiving: false,
        records: [],
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      }),
      await persistApiKeyRecord({
        id: 'key_err',
        ownerId: 'u_err',
        name: 'Primary',
        prefix: 'vk_abc',
        hashSha256: 'deadbeef',
        permission: 'full_access',
        domainScope: 'All domains',
        createdAtIso: new Date().toISOString(),
      }),
      await deleteDomainRecord('dom_err', 'u_err'),
      await deleteApiKeyRecord('key_err', 'u_err'),
      await deleteWebhookRecord('wh_err', 'u_err'),
      await deleteTemplateRecord('tpl_err', 'u_err'),
      await persistDomainHealthReport({
        id: 'dh_err',
        ownerId: 'u_err',
        domain: 'example.com',
        overallScore: 80,
        grade: 'Good',
        summary: 'Summary',
        checks: [],
        warnings: [],
        recommendations: [],
        dnsTimingsMs: 15,
        scannedAtIso: new Date().toISOString(),
      }),
    ];

    assert.equal(results.length, 9);
    for (const r of results) {
      assert.equal(r.ok, false, `Expected ${r.operation} to fail on returned error`);
      assert.equal(r.status, 'error');
      assert.equal(r.errorCode, '42501');
      assert.equal(r.retryable, false);
      assert.equal((r.errorMessage || '').includes(secretToken), false);
      assert.equal((r.errorMessage || '').includes('abc123secret'), false);
    }

    const outboxFail = await persistOutboxEventToSupabase(getOutboxQueue()[0]);
    assert.equal(outboxFail.ok, false);
    assert.equal(outboxFail.status, 'error');

    const loadFail = await loadPendingOutboxEventsFromSupabase();
    assert.equal(loadFail.ok, false);
    assert.equal(loadFail.events.length, 0);

    const health = getSupabaseHealth();
    assert.equal(health.failedWriteCount >= 10, true);
    assert.ok(health.lastWriteError);
    assert.equal((health.lastWriteError || '').includes(secretToken), false);

    // Retry with healthy mock + mapped UUID profile succeeds cleanly and clears lastWriteError
    setSupabaseClientForTest(
      createMockSupabaseClient({
        result: { data: [], error: null },
        profileUuidByExternalUid: { u_err: '11111111-1111-4111-8111-111111111111' },
      })
    );
    const retryOk = await persistDomainRecord({
      id: 'dom_ok',
      ownerId: 'u_err',
      domainName: 'ok.example.com',
      region: 'us-east-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(retryOk.ok, true);
    assert.equal(retryOk.status, 'persisted');
    assert.equal(getSupabaseHealth().lastWriteError, null);

    // Standalone sanitizer check
    const sanitized = sanitizeSupabaseError({ code: '503', message: 'Upstream timeout' });
    assert.equal(sanitized.retryable, true);

    setSupabaseClientForTest(null);
  });
});

describe('Durable outbox persistence, backoff, and restart recovery', () => {
  it('persists pending events, attempt counts, and backoff across disk reload and prevents duplicate resends', async () => {
    resetStoreForTest();
    resetSyncStateForTest();
    resetSupabaseHealthForTest();
    resetOutboxSupabaseStatusForTest();
    setSupabaseClientForTest(null);

    const evt = recordOutboxEvent('u_persist', 'domains', 'insert', 'dom_persist_1', {
      id: 'dom_persist_1',
    });

    const baseNow = Date.now();
    // First attempt fails -> sets nextRetryAtIso for exponential backoff
    const firstTick = await processOutboxSyncTick(async () => false, { nowMs: baseNow });
    assert.equal(firstTick.errors, 1);
    assert.equal(evt.attempts, 1);
    assert.ok(evt.nextRetryAtIso);

    // Immediate tick before backoff window elapses is deferred
    const deferredTick = await processOutboxSyncTick(async () => true, { nowMs: baseNow + 100 });
    assert.equal(deferredTick.backoffDeferred, 1);
    assert.equal(deferredTick.processed, 0);
    assert.equal(evt.status, 'pending');

    // Simulate server restart by clearing in-memory sync state and reloading store from disk
    resetSyncStateForTest();
    const reload = reloadStoreFromDisk();
    assert.equal(reload.ok, true);
    const recovery = await recoverOutboxStateOnStartup();
    assert.equal(recovery.recoveredFromLocal, 1);

    const recoveredEvt = getOutboxQueue().find((e) => e.id === evt.id);
    assert.ok(recoveredEvt);
    assert.equal(recoveredEvt.attempts, 1);
    assert.equal(recoveredEvt.status, 'pending');

    // After backoff window, writer succeeds and persists synced status
    let sends = 0;
    const afterBackoff = await processOutboxSyncTick(
      async () => {
        sends += 1;
        return true;
      },
      { nowMs: baseNow + 5000 }
    );
    assert.equal(afterBackoff.processed, 1);
    assert.equal(sends, 1);
    assert.equal(recoveredEvt.status, 'synced');

    // Simulate another restart: synced idempotency key must be restored from disk
    resetSyncStateForTest();
    reloadStoreFromDisk();
    await recoverOutboxStateOnStartup();
    const reloadedSynced = getOutboxQueue().find((e) => e.id === evt.id);
    assert.ok(reloadedSynced);
    reloadedSynced.status = 'pending';
    await processOutboxSyncTick(async () => {
      sends += 1;
      return true;
    });
    assert.equal(sends, 1, 'Expected restored idempotency key to prevent duplicate resend');
    assert.equal(reloadedSynced.status, 'synced');
  });

  it('reports durable=true for outbox only when Supabase is connected and outbox writes succeed', async () => {
    resetStoreForTest();
    resetSyncStateForTest();
    resetSupabaseHealthForTest();
    resetOutboxSupabaseStatusForTest();

    setSupabaseClientForTest(
      createMockSupabaseClient({
        result: {
          data: [
            {
              id: 'sync_remote_1',
              owner_id: 'u_remote',
              table_name: 'domains',
              action: 'insert',
              document_id: 'dom_remote_1',
              payload: { id: 'dom_remote_1' },
              status: 'pending',
              attempts: 2,
              last_error: 'transient',
              created_at: new Date().toISOString(),
              synced_at: null,
            },
          ],
          error: null,
        },
      })
    );

    const probe = await checkSupabaseConnectivity({
      url: 'https://example.supabase.co',
      key: 'test-key',
      fetchFn: async () => new Response('{}', { status: 200 }),
    });
    assert.equal(probe.connected, true);

    const recovery = await recoverOutboxStateOnStartup();
    assert.equal(recovery.recoveredFromSupabase, 1);

    const saved = await persistOutboxEventToSupabase(getOutboxQueue()[0]);
    assert.equal(saved.ok, true);

    const syncHealth = getSyncHealthReport();
    assert.equal(syncHealth.storageMode, 'supabase');
    assert.equal(syncHealth.durable, true);
    assert.equal(syncHealth.restartRecoverable, true);

    setSupabaseClientForTest(null);
  });
});

describe('Storage corruption safety and First Page route checks', () => {
  it('backs up corrupt store files instead of silently overwriting them', () => {
    resetStoreForTest();
    persistentStore.domains.push({
      id: 'dom_keep',
      ownerId: 'u1',
      domainName: 'keep.example.com',
      region: 'us-east-1',
      status: 'pending',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(persistStoreNow().ok, true);

    fs.writeFileSync(storeFile, '{not valid json!!!', 'utf8');
    const reloaded = reloadStoreFromDisk();
    assert.equal(reloaded.ok, false);

    const info = getStoragePersistenceInfo();
    assert.ok(info.loadError);
    assert.ok(info.corruptBackupFile);
    assert.equal(
      fs.existsSync(path.join(tempDir, info.corruptBackupFile!)),
      true,
      'Expected corrupt store backup file to exist'
    );
  });

  it('wires /first-page separately without login card and preserves LandingPage', () => {
    const appSource = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    const firstPageSource = fs.readFileSync(path.resolve('src/Pages/FirstPage.tsx'), 'utf8');
    const landingExists = fs.existsSync(path.resolve('src/Pages/LandingPage.tsx'));

    assert.equal(landingExists, true);
    assert.match(appSource, /\/first-page/);
    assert.match(appSource, /<LandingPage/);
    assert.match(appSource, /<FirstPage/);
    // Ensure login card / password input is excluded from FirstPage
    assert.equal(/type=["']password["']/i.test(firstPageSource), false);
    assert.equal(/Sign in to your account/i.test(firstPageSource), false);
    assert.equal(/<form\b/i.test(firstPageSource), false);
  });
});
