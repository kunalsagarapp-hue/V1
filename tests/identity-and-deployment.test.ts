import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-identity-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const {
  clearProfileIdCacheForTest,
  getCachedProfileId,
  isValidUuid,
  persistApiKeyRecord,
  persistDomainRecord,
  persistEmailRecord,
  persistOutboxEventToSupabase,
  resetSupabaseHealthForTest,
  resolveProfileIdByExternalUid,
  setSupabaseClientForTest,
  upsertUserProfile,
} = await import('../server/db/supabaseClient.ts');

after(() => {
  setSupabaseClientForTest(null);
  clearProfileIdCacheForTest();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Supabase migration and schema consistency', () => {
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');

  it('keeps preflight read-only and migration 007 strictly additive and non-destructive', () => {
    const stripSqlComments = (sql: string) => sql.replace(/--.*$/gm, '');

    const preflightSql = fs.readFileSync(
      path.join(migrationsDir, 'preflight_identity_check.sql'),
      'utf8'
    );
    assert.ok(!/\b(DROP|TRUNCATE|DELETE|INSERT|UPDATE|ALTER)\b/i.test(stripSqlComments(preflightSql)));

    const m004 = fs.readFileSync(
      path.join(migrationsDir, '004_email_infrastructure_v2.sql'),
      'utf8'
    );
    assert.ok(!/\bDELETE\s+FROM\s+public\.pricing_plans\b/i.test(stripSqlComments(m004)));
    assert.match(m004, /update\s+public\.pricing_plans\s+set\s+active\s*=\s*false/i);

    const m007 = fs.readFileSync(
      path.join(migrationsDir, '007_identity_uuid_alignment.sql'),
      'utf8'
    );
    assert.ok(
      !/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i.test(stripSqlComments(m007))
    );
    assert.match(m007, /duplicate\s+external_uid/i);

    const alignedTables = [
      'api_request_logs',
      'firestore_sync_outbox',
      'domain_health_reports',
      'otp_challenges',
      'webhook_events',
      'system_email_notifications',
      'whatsapp_consents',
    ];
    for (const tbl of alignedTables) {
      assert.ok(
        m007.includes(`ALTER TABLE public.${tbl}`),
        `Expected migration 007 to add profile_id to ${tbl}`
      );
      assert.ok(
        m007.includes(`UPDATE public.${tbl}`),
        `Expected migration 007 to backfill profile_id on ${tbl}`
      );
      assert.ok(
        m007.includes(`ON public.${tbl}`),
        `Expected migration 007 to define RLS policy on ${tbl}`
      );
    }

    const m008 = fs.readFileSync(
      path.join(migrationsDir, '008_domains_owner_name_unique_index.sql'),
      'utf8'
    );
    const m008Clean = stripSqlComments(m008);
    assert.ok(!/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i.test(m008Clean));
    assert.match(m008Clean, /RAISE EXCEPTION[\s\S]*duplicate \(owner_id, lower\((?:btrim\()?domain_name\)?\)\)/i);
    assert.match(m008Clean, /UPDATE public\.domains/i);
    assert.match(m008Clean, /CREATE UNIQUE INDEX IF NOT EXISTS idx_domains_owner_name/i);
    assert.match(m008Clean, /ON public\.domains \(owner_id, lower\(domain_name\)\)/i);
  });
});

describe('Varkyro external_uid to Supabase profiles.id UUID mapping', () => {
  it('resolves external_uid once via profiles lookup, caches result, and sends UUID to owner_id', async () => {
    resetSupabaseHealthForTest();
    clearProfileIdCacheForTest();

    const varkyroUid = 'varkyro_user_abc123';
    const mappedUuid = '22222222-3333-4444-8555-666666666666';
    let profileLookups = 0;
    const writes: Array<{ table: string; payload: Record<string, unknown> }> = [];

    const mockClient = {
      from: (table: string) => ({
        select: () => {
          const chain = {
            eq: () => chain,
            limit: () => {
              if (table === 'profiles') {
                profileLookups += 1;
                return Promise.resolve({
                  data: [{ id: mappedUuid, external_uid: varkyroUid }],
                  error: null,
                });
              }
              return Promise.resolve({ data: [], error: null });
            },
          };
          return chain;
        },
        insert: (payload: Record<string, unknown>) => {
          writes.push({ table, payload });
          return Promise.resolve({ error: null });
        },
        upsert: (payload: Record<string, unknown>) => {
          writes.push({ table, payload });
          return Promise.resolve({ error: null });
        },
      }),
    } as unknown as SupabaseClient;

    setSupabaseClientForTest(mockClient);

    const first = await resolveProfileIdByExternalUid(varkyroUid);
    assert.equal(first.ok, true);
    assert.equal(first.profileId, mappedUuid);
    assert.equal(profileLookups, 1);

    const second = await resolveProfileIdByExternalUid(varkyroUid);
    assert.equal(second.ok, true);
    assert.equal(second.profileId, mappedUuid);
    assert.equal(profileLookups, 1, 'Expected cached UUID mapping to avoid duplicate lookup');

    const emailRes = await persistEmailRecord({
      id: 'eml_map_1',
      ownerId: varkyroUid,
      fromAddress: 'a@varkyro.com',
      toAddress: 'b@example.com',
      subject: 'UUID check',
      status: 'Delivered',
      provider: 'SMTP',
      region: 'ap-south-1',
      latencyMs: 18,
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(emailRes.ok, true);
    const emailInsert = writes.find((w) => w.table === 'email_logs');
    assert.equal(emailInsert?.payload.owner_id, mappedUuid);

    const domainRes = await persistDomainRecord({
      id: 'dom_non_uuid_prefix',
      ownerId: varkyroUid,
      domainName: 'mail.varkyro.com',
      region: 'ap-south-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(domainRes.ok, true);
    const domainUpsert = writes.find((w) => w.table === 'domains');
    assert.equal(domainUpsert?.payload.owner_id, mappedUuid);
    assert.equal('id' in (domainUpsert?.payload || {}), false, 'Non-UUID dom_* id must be omitted for UUID PK');

    const outboxRes = await persistOutboxEventToSupabase({
      id: 'sync_uuid_1',
      ownerId: varkyroUid,
      table: 'domains',
      action: 'insert',
      documentId: 'dom_1',
      payload: {},
      status: 'pending',
      attempts: 0,
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(outboxRes.ok, true);
    const outboxUpsert = writes.find((w) => w.table === 'firestore_sync_outbox');
    assert.equal(outboxUpsert?.payload.owner_id, varkyroUid);
    assert.equal(outboxUpsert?.payload.profile_id, mappedUuid);

    assert.equal(isValidUuid(mappedUuid), true);
    assert.equal(isValidUuid(varkyroUid), false);
    setSupabaseClientForTest(null);
  });

  it('rejects duplicate external_uid rows and missing profile mappings safely without writing raw UID text', async () => {
    resetSupabaseHealthForTest();
    clearProfileIdCacheForTest();
    let writeAttempted = false;

    const duplicateClient = {
      from: (table: string) => ({
        select: () => {
          const chain = {
            eq: () => chain,
            limit: () =>
              Promise.resolve({
                data:
                  table === 'profiles'
                    ? [
                        { id: '11111111-1111-4111-8111-111111111111', external_uid: 'dup_uid' },
                        { id: '99999999-9999-4999-8999-999999999999', external_uid: 'dup_uid' },
                      ]
                    : [],
                error: null,
              }),
          };
          return chain;
        },
        insert: () => {
          writeAttempted = true;
          return Promise.resolve({ error: null });
        },
      }),
    } as unknown as SupabaseClient;

    setSupabaseClientForTest(duplicateClient);
    const dupRes = await persistApiKeyRecord({
      id: 'key_dup',
      ownerId: 'dup_uid',
      name: 'Blocked',
      prefix: 'vk_dup',
      hashSha256: 'hash',
      permission: 'sending_access',
      domainScope: 'All domains',
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(dupRes.ok, false);
    assert.equal(dupRes.errorCode, 'DUPLICATE_EXTERNAL_UID');
    assert.equal(writeAttempted, false);

    const missingClient = {
      from: () => ({
        select: () => {
          const chain = {
            eq: () => chain,
            limit: () => Promise.resolve({ data: [], error: null }),
          };
          return chain;
        },
        insert: () => {
          writeAttempted = true;
          return Promise.resolve({ error: null });
        },
      }),
    } as unknown as SupabaseClient;

    setSupabaseClientForTest(missingClient);
    const missingRes = await persistApiKeyRecord({
      id: 'key_miss',
      ownerId: 'missing_uid',
      name: 'Blocked',
      prefix: 'vk_miss',
      hashSha256: 'hash',
      permission: 'sending_access',
      domainScope: 'All domains',
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.errorCode, 'MISSING_PROFILE_MAPPING');
    assert.equal(writeAttempted, false);

    setSupabaseClientForTest(null);
  });

  it('caches returned profiles.id UUID on upsertUserProfile and ignores system actor cleanly', async () => {
    resetSupabaseHealthForTest();
    clearProfileIdCacheForTest();
    const returnedUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

    const mockClient = {
      from: () => ({
        upsert: () => ({
          select: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: { id: returnedUuid }, error: null }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    setSupabaseClientForTest(mockClient);
    const res = await upsertUserProfile({
      uid: 'fb_upsert_user',
      email: 'u@varkyro.com',
      displayName: 'Upsert User',
      provider: 'google',
    });
    assert.equal(res.ok, true);
    assert.equal(res.profileId, returnedUuid);
    assert.equal(getCachedProfileId('fb_upsert_user'), returnedUuid);

    const sysRes = await resolveProfileIdByExternalUid('system');
    assert.equal(sysRes.ok, false);
    assert.equal(sysRes.errorCode, 'SYSTEM_IDENTITY');
    setSupabaseClientForTest(null);
  });
});

describe('Render Bun frozen-lockfile configuration', () => {
  it('uses bun.lock, pinned .bun-version and .node-version, and frozen lockfile builds in render.yaml', () => {
    const root = process.cwd();
    assert.ok(fs.existsSync(path.join(root, 'bun.lock')));
    assert.equal(fs.readFileSync(path.join(root, '.bun-version'), 'utf8').trim(), '1.4.5');
    assert.equal(fs.readFileSync(path.join(root, '.node-version'), 'utf8').trim(), '22');

    const renderYaml = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
    assert.match(renderYaml, /buildCommand:\s*bun install --frozen-lockfile\b/);
    assert.match(renderYaml, /buildCommand:\s*bun install --frozen-lockfile && bun run build:client/);
    assert.match(renderYaml, /startCommand:\s*bun run start:api/);
    assert.match(renderYaml, /key:\s*BUN_VERSION/);
    assert.match(renderYaml, /key:\s*NODE_VERSION/);
  });
});
