import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-domain-sync-'));
const STORE_PATH = path.join(TMP_DIR, 'store.json');
process.env.VARKYRO_STORE_FILE = STORE_PATH;
process.env.NODE_ENV = 'test';

import {
  clearDomainIdCacheForTest,
  clearProfileIdCacheForTest,
  deleteDomainRecord,
  deleteTemplateRecord,
  deleteWebhookRecord,
  findDomainIdByName,
  getCachedDomainId,
  isValidUuid,
  persistDomainRecord,
  resetSupabaseHealthForTest,
  setSupabaseClientForTest,
} from '../server/db/supabaseClient.ts';
import {
  findWorkspaceDomainByIdOrAlias,
  persistentStore,
  persistStoreNow,
  reloadStoreFromDisk,
  resetStoreForTest,
} from '../server/store.ts';
import { app } from '../server.ts';
import { processSingleJobTick } from '../server/workers/jobWorker.ts';
import type { Server } from 'node:http';

interface StoredDbDomain {
  id: string;
  owner_id: string;
  domain_name: string;
  region: string;
  status: string;
  enable_sending: boolean;
  enable_receiving: boolean;
  updated_at: string;
}

function createInMemorySupabaseMock(options?: {
  profiles?: Array<{ id: string; external_uid: string }>;
  initialDomains?: StoredDbDomain[];
  insertDelayMs?: number;
  failNextWrite?: { code: string; message: string } | null;
  failNextDelete?: { code: string; message: string } | null;
}) {
  const profiles = options?.profiles ? [...options.profiles] : [];
  const domains: StoredDbDomain[] = options?.initialDomains ? [...options.initialDomains] : [];
  const state = {
    insertCalls: 0,
    upsertCalls: 0,
    deleteCalls: 0,
    failNextWrite: options?.failNextWrite || null,
    failNextDelete: options?.failNextDelete || null,
    insertDelayMs: options?.insertDelayMs || 0,
    domains,
    profiles,
  };

  const client = {
    from(table: string) {
      if (table === 'profiles') {
        return {
          select() {
            const filters: Record<string, string> = {};
            const chain = {
              eq(col: string, val: string) {
                filters[col] = val;
                return chain;
              },
              limit(n: number) {
                const matched = state.profiles
                  .filter((p) =>
                    Object.entries(filters).every(([k, v]) => (p as Record<string, string>)[k] === v)
                  )
                  .slice(0, n);
                return Promise.resolve({ data: matched, error: null });
              },
            };
            return chain;
          },
        };
      }

      if (table === 'domains') {
        return {
          select() {
            const filters: Record<string, string> = {};
            const chain = {
              eq(col: string, val: string) {
                filters[col] = val;
                return chain;
              },
              limit(n: number) {
                const matched = state.domains
                  .filter((d) =>
                    Object.entries(filters).every(
                      ([k, v]) => String((d as unknown as Record<string, unknown>)[k]) === String(v)
                    )
                  )
                  .slice(0, n)
                  .map((d) => ({ id: d.id }));
                return Promise.resolve({ data: matched, error: null });
              },
            };
            return chain;
          },
          insert(payload: Record<string, unknown>) {
            const run = async () => {
              state.insertCalls += 1;
              if (state.insertDelayMs > 0) {
                await new Promise((r) => setTimeout(r, state.insertDelayMs));
              }
              if (state.failNextWrite) {
                const err = state.failNextWrite;
                state.failNextWrite = null;
                return { data: null, error: err };
              }
              const row: StoredDbDomain = {
                id: isValidUuid(String(payload.id || ''))
                  ? String(payload.id)
                  : crypto.randomUUID(),
                owner_id: String(payload.owner_id),
                domain_name: String(payload.domain_name).toLowerCase(),
                region: String(payload.region || 'us-east-1'),
                status: String(payload.status || 'pending'),
                enable_sending: Boolean(payload.enable_sending),
                enable_receiving: Boolean(payload.enable_receiving),
                updated_at: String(payload.updated_at || new Date().toISOString()),
              };
              state.domains.push(row);
              return { data: { id: row.id }, error: null };
            };
            return {
              select() {
                return {
                  maybeSingle: run,
                };
              },
            };
          },
          upsert(payload: Record<string, unknown>) {
            const run = async () => {
              state.upsertCalls += 1;
              if (state.insertDelayMs > 0) {
                await new Promise((r) => setTimeout(r, state.insertDelayMs));
              }
              if (state.failNextWrite) {
                const err = state.failNextWrite;
                state.failNextWrite = null;
                return { data: null, error: err };
              }
              const incomingId = isValidUuid(String(payload.id || ''))
                ? String(payload.id)
                : '';
              const existingIdx = incomingId
                ? state.domains.findIndex((d) => d.id === incomingId)
                : state.domains.findIndex(
                    (d) =>
                      d.owner_id === String(payload.owner_id) &&
                      d.domain_name === String(payload.domain_name).toLowerCase()
                  );
              const id =
                existingIdx !== -1
                  ? state.domains[existingIdx].id
                  : incomingId || crypto.randomUUID();
              const row: StoredDbDomain = {
                id,
                owner_id: String(payload.owner_id),
                domain_name: String(payload.domain_name).toLowerCase(),
                region: String(payload.region || 'us-east-1'),
                status: String(payload.status || 'pending'),
                enable_sending: Boolean(payload.enable_sending),
                enable_receiving: Boolean(payload.enable_receiving),
                updated_at: String(payload.updated_at || new Date().toISOString()),
              };
              if (existingIdx !== -1) {
                state.domains[existingIdx] = row;
              } else {
                state.domains.push(row);
              }
              return { data: { id: row.id }, error: null };
            };
            return {
              select() {
                return {
                  maybeSingle: run,
                };
              },
            };
          },
          delete() {
            const filters: Record<string, string> = {};
            const execDelete = async () => {
              state.deleteCalls += 1;
              if (state.failNextDelete) {
                const err = state.failNextDelete;
                state.failNextDelete = null;
                return { data: null, error: err };
              }
              const beforeLen = state.domains.length;
              for (let i = state.domains.length - 1; i >= 0; i--) {
                const d = state.domains[i] as unknown as Record<string, unknown>;
                if (Object.entries(filters).every(([k, v]) => String(d[k]) === String(v))) {
                  state.domains.splice(i, 1);
                }
              }
              return { data: { deleted: beforeLen - state.domains.length }, error: null };
            };
            const chain = {
              eq(col: string, val: string) {
                filters[col] = val;
                return chain;
              },
              then(
                resolve: (value: { data: unknown; error: unknown }) => unknown,
                reject?: (reason: unknown) => unknown
              ) {
                return execDelete().then(resolve, reject);
              },
            };
            return chain;
          },
        };
      }

      if (table === 'firestore_sync_outbox') {
        return {
          upsert() {
            return Promise.resolve({ data: null, error: null });
          },
        };
      }

      return {
        insert: () => Promise.resolve({ data: null, error: null }),
        upsert: () => Promise.resolve({ data: null, error: null }),
        delete: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }) }),
      };
    },
  } as unknown as SupabaseClient;

  return { client, state };
}

function seedFullAccessApiKey(ownerId: string): string {
  const rawKey = `vk_test_${crypto.randomBytes(12).toString('hex')}`;
  const hashSha256 = crypto.createHash('sha256').update(rawKey).digest('hex');
  persistentStore.apiKeys.push({
    id: `key_${crypto.randomUUID().slice(0, 8)}`,
    ownerId,
    name: 'Sync Test Key',
    prefix: rawKey.slice(0, 12),
    hashSha256,
    permission: 'full_access',
    domainScope: 'All domains',
    createdAtIso: new Date().toISOString(),
  });
  persistStoreNow();
  return rawKey;
}

describe('Domain ID UUID Synchronization & Release Hardening', () => {
  let server: Server;
  let baseUrl = '';
  const OWNER_UID = 'fb_uid_sync_001';
  const OWNER_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  let apiKey = '';

  before(async () => {
    resetStoreForTest();
    resetSupabaseHealthForTest();
    apiKey = seedFullAccessApiKey(OWNER_UID);
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address();
    if (addr && typeof addr !== 'string') {
      baseUrl = `http://127.0.0.1:${addr.port}`;
    }
  });

  after(async () => {
    setSupabaseClientForTest(undefined);
    resetSupabaseHealthForTest();
    clearDomainIdCacheForTest();
    clearProfileIdCacheForTest();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('syncs DB-generated UUID back to app record and prevents duplicate creation on re-save', async () => {
    clearDomainIdCacheForTest();
    clearProfileIdCacheForTest();
    const mock = createInMemorySupabaseMock({
      profiles: [{ id: OWNER_UUID, external_uid: OWNER_UID }],
    });
    setSupabaseClientForTest(mock.client);

    const nowIso = new Date().toISOString();
    const first = await persistDomainRecord({
      id: 'dom_legacy_001',
      externalId: 'dom_legacy_001',
      ownerId: OWNER_UID,
      domainName: 'Mail.VarkyroTest.com',
      region: 'us-east-1',
      status: 'pending',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });

    assert.equal(first.ok, true);
    assert.equal(first.status, 'persisted');
    assert.equal(isValidUuid(first.recordId), true);
    assert.equal(mock.state.domains.length, 1);
    assert.equal(mock.state.domains[0].id, first.recordId);
    assert.equal(getCachedDomainId(OWNER_UID, 'mail.varkyrotest.com'), first.recordId);
    assert.equal(getCachedDomainId(OWNER_UID, 'dom_legacy_001'), first.recordId);

    // Re-saving same domain using legacy app ID (even after clearing cache) resolves DB UUID and updates in-place
    clearDomainIdCacheForTest();
    const second = await persistDomainRecord({
      id: 'dom_legacy_001',
      externalId: 'dom_legacy_001',
      ownerId: OWNER_UID,
      domainName: 'mail.varkyrotest.com',
      region: 'ap-south-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: true,
      records: [],
      createdAtIso: nowIso,
      updatedAtIso: new Date().toISOString(),
    });

    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);
    assert.equal(second.recordId, first.recordId);
    assert.equal(mock.state.domains.length, 1, 'Re-saving must never create a duplicate row');
    assert.equal(mock.state.domains[0].status, 'verified');
    assert.equal(mock.state.domains[0].region, 'ap-south-1');

    // Deleting via legacy dom_* alias resolves the exact Supabase UUID
    clearDomainIdCacheForTest();
    const deleted = await deleteDomainRecord('dom_legacy_001', OWNER_UID, {
      domainName: 'mail.varkyrotest.com',
    });
    assert.equal(deleted.ok, true);
    assert.equal(mock.state.domains.length, 0);
  });

  it('rejects ambiguous duplicate domain or profile mappings and missing profile UUID clearly', async () => {
    clearDomainIdCacheForTest();
    clearProfileIdCacheForTest();

    // Missing profile mapping
    const missingMock = createInMemorySupabaseMock({ profiles: [] });
    setSupabaseClientForTest(missingMock.client);
    const missingRes = await persistDomainRecord({
      id: 'dom_missing_prof',
      ownerId: 'uid_no_profile',
      domainName: 'orphan.example.com',
      region: 'us-east-1',
      status: 'pending',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.errorCode, 'MISSING_PROFILE_MAPPING');

    // Duplicate external_uid in profiles
    const dupProfileMock = createInMemorySupabaseMock({
      profiles: [
        { id: '11111111-1111-4111-8111-111111111111', external_uid: 'uid_dup' },
        { id: '22222222-2222-4222-8222-222222222222', external_uid: 'uid_dup' },
      ],
    });
    setSupabaseClientForTest(dupProfileMock.client);
    const dupProfRes = await findDomainIdByName('uid_dup', 'dup.example.com');
    assert.equal(dupProfRes.ok, false);
    assert.equal(dupProfRes.errorCode, 'DUPLICATE_EXTERNAL_UID');

    // Duplicate (owner_id, domain_name) rows in domains table
    const dupDomainMock = createInMemorySupabaseMock({
      profiles: [{ id: OWNER_UUID, external_uid: OWNER_UID }],
      initialDomains: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          owner_id: OWNER_UUID,
          domain_name: 'conflict.example.com',
          region: 'us-east-1',
          status: 'pending',
          enable_sending: true,
          enable_receiving: false,
          updated_at: new Date().toISOString(),
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          owner_id: OWNER_UUID,
          domain_name: 'conflict.example.com',
          region: 'us-east-1',
          status: 'verified',
          enable_sending: true,
          enable_receiving: false,
          updated_at: new Date().toISOString(),
        },
      ],
    });
    setSupabaseClientForTest(dupDomainMock.client);
    const dupDomRes = await persistDomainRecord({
      id: 'dom_conflict',
      ownerId: OWNER_UID,
      domainName: 'conflict.example.com',
      region: 'us-east-1',
      status: 'pending',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(dupDomRes.ok, false);
    assert.equal(dupDomRes.errorCode, 'DUPLICATE_DOMAIN_MAPPING');
    assert.equal(dupDomainMock.state.domains.length, 2, 'Refuse to overwrite or add 3rd duplicate');
  });

  it('HTTP API handles concurrent creation, repeat submission, restart reload, and DB failures honestly', async () => {
    resetStoreForTest();
    apiKey = seedFullAccessApiKey(OWNER_UID);
    persistentStore.workspaceSubscriptions[OWNER_UID] = {
      id: 'sub_domain_sync_test',
      ownerId: OWNER_UID,
      planSlug: 'growth',
      planName: 'Growth',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: 50000,
      emailsUsed: 0,
      dailyLimit: null,
      sandboxUsedToday: 0,
      sandboxUsageDate: new Date().toISOString().slice(0, 10),
      sandboxOnly: false,
      domainsLimit: 10,
      mailboxesLimit: 50,
      storageLimitBytes: 5 * 1024 * 1024 * 1024,
      currentPeriodStartIso: new Date().toISOString(),
      currentPeriodEndIso: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    persistStoreNow();
    clearDomainIdCacheForTest();
    clearProfileIdCacheForTest();

    const mock = createInMemorySupabaseMock({
      profiles: [{ id: OWNER_UUID, external_uid: OWNER_UID }],
      insertDelayMs: 60,
    });
    setSupabaseClientForTest(mock.client);

    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };

    // 1. Concurrent submissions serialize cleanly: exactly ONE 201 and TWO 409s, ONE DB row!
    const concurrent = await Promise.all([
      fetch(`${baseUrl}/api/v1/domains`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ domainName: 'race.varkyro.example', region: 'us-east-1' }),
      }),
      fetch(`${baseUrl}/api/v1/domains`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ domainName: 'race.varkyro.example', region: 'us-east-1' }),
      }),
      fetch(`${baseUrl}/api/v1/domains`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ domainName: 'race.varkyro.example', region: 'us-east-1' }),
      }),
    ]);

    const statuses = concurrent.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409]);
    assert.equal(mock.state.domains.length, 1);

    const winnerRes = concurrent.find((r) => r.status === 201)!;
    const winnerBody = (await winnerRes.json()) as {
      domain: { id: string; externalId: string; databaseId: string; syncStatus: string };
    };
    assert.equal(isValidUuid(winnerBody.domain.id), true);
    assert.equal(winnerBody.domain.databaseId, winnerBody.domain.id);
    assert.match(winnerBody.domain.externalId, /^dom_/);
    assert.equal(winnerBody.domain.syncStatus, 'synced');

    // 2. Repeated submission returns 409 with synced UUID
    const repeat = await fetch(`${baseUrl}/api/v1/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ domainName: 'race.varkyro.example' }),
    });
    assert.equal(repeat.status, 409);
    const repeatBody = (await repeat.json()) as { domainId: string };
    assert.equal(repeatBody.domainId, winnerBody.domain.id);

    // 3. Simulated process restart (disk reload): lookup works via BOTH UUID id AND legacy externalId
    const reloaded = reloadStoreFromDisk();
    assert.equal(reloaded.ok, true);
    assert.ok(findWorkspaceDomainByIdOrAlias(OWNER_UID, winnerBody.domain.id));
    assert.ok(findWorkspaceDomainByIdOrAlias(OWNER_UID, winnerBody.domain.externalId));

    const getByUuid = await fetch(`${baseUrl}/api/v1/domains/${winnerBody.domain.id}`, { headers });
    assert.equal(getByUuid.status, 200);
    const getByAlias = await fetch(`${baseUrl}/api/v1/domains/${winnerBody.domain.externalId}`, {
      headers,
    });
    assert.equal(getByAlias.status, 200);

    // 4. DB failure on create NEVER returns false 201 or leaves a phantom local record
    mock.state.failNextWrite = { code: '53300', message: 'too many connections' };
    const failedCreate = await fetch(`${baseUrl}/api/v1/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ domainName: 'failcreate.varkyro.example' }),
    });
    assert.equal(failedCreate.status, 502);
    assert.equal(
      persistentStore.domains.some((d) => d.domainName === 'failcreate.varkyro.example'),
      false
    );

    // 5. DB unique violation (23505) returns 409 cleanly
    mock.state.failNextWrite = { code: '23505', message: 'duplicate key value violates unique constraint' };
    const conflictCreate = await fetch(`${baseUrl}/api/v1/domains`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ domainName: 'uniqueconflict.varkyro.example' }),
    });
    assert.equal(conflictCreate.status, 409);

    // 6. DB failure on delete NEVER returns false success or removes local record
    mock.state.failNextDelete = { code: '42501', message: 'permission denied' };
    const failedDelete = await fetch(`${baseUrl}/api/v1/domains/${winnerBody.domain.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(failedDelete.status, 502);
    assert.ok(findWorkspaceDomainByIdOrAlias(OWNER_UID, winnerBody.domain.id));

    // 7. Successful delete via alias removes both DB row and local store entry
    const okDelete = await fetch(`${baseUrl}/api/v1/domains/${winnerBody.domain.externalId}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(okDelete.status, 200);
    const delBody = (await okDelete.json()) as { deleted: boolean; id: string; externalId?: string };
    assert.equal(delBody.deleted, true);
    assert.equal(delBody.id, winnerBody.domain.id);
    assert.equal(delBody.externalId, winnerBody.domain.externalId);
    assert.equal(mock.state.domains.length, 0);
    assert.equal(findWorkspaceDomainByIdOrAlias(OWNER_UID, winnerBody.domain.id), undefined);
  });

  it('refuses unsigned webhook dispatch when no signing secret is configured', async () => {
    const prevSecret = process.env.WEBHOOK_SIGNING_SECRET;
    delete process.env.WEBHOOK_SIGNING_SECRET;
    try {
      persistentStore.jobQueue.push({
        id: 'job_wh_nosecret',
        ownerId: OWNER_UID,
        jobType: 'webhook_dispatch',
        status: 'queued',
        attempts: 0,
        maxAttempts: 1,
        payloadSummary: 'no secret webhook test',
        payload: {
          url: 'https://example.invalid/webhook',
          event: 'email.delivered',
        },
        scheduledForIso: new Date(Date.now() - 1000).toISOString(),
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      });
      await processSingleJobTick();
      const job = persistentStore.jobQueue.find((j) => j.id === 'job_wh_nosecret');
      assert.equal(job?.status, 'failed');
      assert.match(job?.lastError || '', /signing secret is not configured/i);
    } finally {
      if (prevSecret !== undefined) process.env.WEBHOOK_SIGNING_SECRET = prevSecret;
    }
  });

  it('guards webhook and template UUID deletes against non-UUID IDs in production', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const whRes = await deleteWebhookRecord('wh_legacy_123', OWNER_UID);
      assert.equal(whRes.ok, false);
      assert.equal(whRes.errorCode, 'INVALID_WEBHOOK_UUID');

      const tplRes = await deleteTemplateRecord('tpl_legacy_123', OWNER_UID);
      assert.equal(tplRes.ok, false);
      assert.equal(tplRes.errorCode, 'INVALID_TEMPLATE_UUID');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('release hygiene: backups/ is gitignored and contains no test artifacts', () => {
    const gitignore = fs.readFileSync(path.resolve('.gitignore'), 'utf8');
    assert.match(gitignore, /^backups\/$/m);
    const backupsDir = path.resolve('backups');
    if (fs.existsSync(backupsDir)) {
      const files = fs.readdirSync(backupsDir);
      assert.deepEqual(files, [], 'backups/ must not contain leftover test snapshot artifacts');
    }
  });
});
