import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Server } from 'node:http';
import type { SupabaseClient } from '@supabase/supabase-js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-round2-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const {
  setSupabaseClientForTest,
  clearProfileIdCacheForTest,
} = await import('../server/db/supabaseClient.ts');
const {
  hydrateStoreFromSupabase,
  processRefundAtomicInSupabase,
  reserveQuotaAtomicInSupabase,
  syncApiKeyDurableToSupabase,
  syncAuthUserToSupabase,
  syncBillingPaymentToSupabase,
  syncBillingRefundToSupabase,
  syncConsentToSupabase,
  syncOtpChallengeToSupabase,
  syncSubscriptionToSupabase,
  syncUserIdentityToSupabase,
  syncUserSessionToSupabase,
} = await import('../server/db/durableStateRepository.ts');
const {
  computeIsAdmin,
  createUserSession,
  deleteAndAnonymizeUserAccount,
  encryptTotpSecret,
  generateTotpCodeAtStep,
  generateTotpSecretBase32,
  hashPasswordScrypt,
  recordFailedLoginAttempt,
  registerEmailPasswordUser,
  resetAuthActionRateLimitsForTest,
  verifyAndConsumeBackupCode,
} = await import('../server/services/authService.ts');
const { processSingleJobTick, stopBackgroundWorker } = await import(
  '../server/workers/jobWorker.ts'
);
const {
  buildUnsubscribeUrl,
  signUnsubscribeToken,
} = await import('../server/services/unsubscribeToken.ts');

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function makeFakeReq(ua = 'test-agent', ip = '127.0.0.1'): Request {
  return {
    headers: { 'user-agent': ua },
    ip,
    socket: { remoteAddress: ip },
  } as unknown as Request;
}

// ---------------------------------------------------------------------------
// Minimal in-memory fake Supabase client capturing all writes and serving reads
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;

interface RecordedOp {
  table: string;
  action: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
  payload?: unknown;
  filters: Record<string, unknown>;
}

function createFakeSupabase(opts?: {
  seed?: Record<string, Row[]>;
  failTables?: Set<string>;
  rpcHandlers?: Record<
    string,
    (args: Record<string, unknown>) => { data: unknown; error: { message: string } | null }
  >;
}) {
  const tables: Record<string, Row[]> = {};
  for (const [k, rows] of Object.entries(opts?.seed || {})) {
    tables[k] = rows.map((r) => ({ ...r }));
  }
  const ops: RecordedOp[] = [];
  const failTables = opts?.failTables || new Set<string>();

  function getRows(table: string): Row[] {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function matches(row: Row, filters: Record<string, unknown>): boolean {
    return Object.entries(filters).every(([k, v]) => {
      if (typeof v === 'object' && v !== null && '__gte' in (v as Record<string, unknown>)) {
        return String(row[k] ?? '') >= String((v as Record<string, unknown>).__gte);
      }
      if (v === null) return row[k] === null || row[k] === undefined;
      return row[k] === v;
    });
  }

  function makeBuilder(table: string) {
    let action: RecordedOp['action'] = 'select';
    let payload: unknown = undefined;
    let onConflictCols: string[] = [];
    const filters: Record<string, unknown> = {};
    let wantSingle = false;
    let wantMaybeSingle = false;
    let limitNum: number | null = null;
    let rangeBounds: [number, number] | null = null;

    const execute = () => {
      ops.push({ table, action, payload, filters: { ...filters } });
      if (failTables.has(table) && action !== 'select') {
        return { data: null, error: { message: `simulated write failure on ${table}` } };
      }
      const rows = getRows(table);
      if (action === 'select') {
        let matched = rows.filter((r) => matches(r, filters));
        if (rangeBounds !== null) {
          matched = matched.slice(rangeBounds[0], rangeBounds[1] + 1);
        } else if (limitNum !== null) {
          matched = matched.slice(0, limitNum);
        }
        if (wantSingle) {
          if (matched.length === 0) return { data: null, error: { message: 'Row not found' } };
          return { data: { ...matched[0] }, error: null };
        }
        if (wantMaybeSingle) {
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        }
        return { data: matched.map((r) => ({ ...r })), error: null };
      }
      if (action === 'insert') {
        const list = Array.isArray(payload) ? (payload as Row[]) : [payload as Row];
        const inserted = list.map((item) => {
          const row: Row = { id: item.id || crypto.randomUUID(), ...item };
          rows.push(row);
          return row;
        });
        return {
          data: wantSingle || wantMaybeSingle ? inserted[0] : inserted,
          error: null,
        };
      }
      if (action === 'upsert') {
        const list = Array.isArray(payload) ? (payload as Row[]) : [payload as Row];
        const upserted: Row[] = [];
        for (const item of list) {
          const idx =
            onConflictCols.length > 0
              ? rows.findIndex((r) => onConflictCols.every((c) => r[c] === item[c]))
              : -1;
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
            upserted.push(rows[idx]);
          } else {
            const row: Row = { id: item.id || crypto.randomUUID(), ...item };
            rows.push(row);
            upserted.push(row);
          }
        }
        return {
          data: wantSingle || wantMaybeSingle ? upserted[0] : upserted,
          error: null,
        };
      }
      if (action === 'update') {
        const patch = payload as Row;
        const matched = rows.filter((r) => matches(r, filters));
        for (const r of matched) Object.assign(r, patch);
        return { data: matched, error: null };
      }
      if (action === 'delete') {
        tables[table] = rows.filter((r) => !matches(r, filters));
        return { data: null, error: null };
      }
      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {
      select: () => builder,
      insert: (p: unknown) => {
        action = 'insert';
        payload = p;
        return builder;
      },
      upsert: (p: unknown, options?: { onConflict?: string }) => {
        action = 'upsert';
        payload = p;
        onConflictCols = (options?.onConflict || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        return builder;
      },
      update: (p: unknown) => {
        action = 'update';
        payload = p;
        return builder;
      },
      delete: () => {
        action = 'delete';
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters[col] = val;
        return builder;
      },
      is: (col: string, val: unknown) => {
        filters[col] = val;
        return builder;
      },
      gte: (col: string, val: unknown) => {
        filters[col] = { __gte: val };
        return builder;
      },
      order: () => builder,
      range: (from: number, to: number) => {
        rangeBounds = [from, to];
        return builder;
      },
      limit: (n: number) => {
        limitNum = n;
        return builder;
      },
      single: async () => {
        wantSingle = true;
        return execute();
      },
      maybeSingle: async () => {
        wantMaybeSingle = true;
        return execute();
      },
      then: (
        onFulfilled?: (val: unknown) => unknown,
        onRejected?: (err: unknown) => unknown
      ) => Promise.resolve(execute()).then(onFulfilled, onRejected),
    };
    return builder;
  }

  const client = {
    from: (table: string) => makeBuilder(table),
    rpc: async (fnName: string, args: Record<string, unknown>) => {
      const handler = opts?.rpcHandlers?.[fnName];
      if (handler) return handler(args);
      return { data: null, error: { message: `RPC ${fnName} not stubbed` } };
    },
  } as unknown as SupabaseClient;

  return { client, tables, ops };
}

// ---------------------------------------------------------------------------
// Test HTTP server
// ---------------------------------------------------------------------------
let server: Server;
let baseUrl = '';
const origFetch = globalThis.fetch;

async function reqRaw(
  method: string,
  pathname: string,
  opts?: { token?: string; body?: unknown; headers?: Record<string, string> }
): Promise<{ status: number; headers: Headers; text: string; data: Record<string, unknown> }> {
  const headers: Record<string, string> = { ...(opts?.headers || {}) };
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts?.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await origFetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: opts?.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { status: res.status, headers: res.headers, text, data };
}

before(async () => {
  const app = createVarkyroApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  stopBackgroundWorker();
  setSupabaseClientForTest(null);
  clearProfileIdCacheForTest();
  globalThis.fetch = origFetch;
  server.closeAllConnections?.();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
});

beforeEach(() => {
  resetStoreForTest();
  resetAuthActionRateLimitsForTest();
  clearProfileIdCacheForTest();
  setSupabaseClientForTest(null);
  globalThis.fetch = origFetch;
});

afterEach(() => {
  setSupabaseClientForTest(null);
  clearProfileIdCacheForTest();
  globalThis.fetch = origFetch;
});

// ---------------------------------------------------------------------------
// GROUP A: Database Schema, Durable Sync, Atomic RPCs, Empty-Store Acceptance
// ---------------------------------------------------------------------------
describe('Round 2 Group A — Database Durability & Schema Verification', () => {
  it('A1: syncAuthUserToSupabase writes profiles.auth_provider (never provider) and hydrates it back', async () => {
    const fake = createFakeSupabase();
    setSupabaseClientForTest(fake.client);

    const reg = registerEmailPasswordUser({
      email: 'a1-user@example.com',
      password: 'StrongPassword#123',
      displayName: 'A1 User',
    });
    assert.equal(reg.ok, true);
    assert.ok(reg.user);

    const res = await syncAuthUserToSupabase(reg.user);
    assert.equal(res.ok, true);

    const profileWrite = fake.ops.find((o) => o.table === 'profiles' && o.action === 'upsert');
    assert.ok(profileWrite, 'expected profiles upsert');
    const payload = profileWrite.payload as Row;
    assert.equal(payload.auth_provider, 'email');
    assert.equal('provider' in payload, false, 'must NOT write legacy column "provider"');

    // Clear local store and hydrate from fake Supabase
    resetStoreForTest();
    clearProfileIdCacheForTest();
    const report = await hydrateStoreFromSupabase();
    assert.equal(report.ok, true);
    assert.equal(report.loaded.users, 1);
    const hydrated = Object.values(persistentStore.authUsers).find(
      (u) => u.email === 'a1-user@example.com'
    );
    assert.ok(hydrated);
    assert.equal(hydrated.authProvider, 'email');
  });

  it('A2: writes all 8 durable tables and omits non-UUID sess_ id on user_sessions', async () => {
    const fake = createFakeSupabase();
    setSupabaseClientForTest(fake.client);

    const reg = registerEmailPasswordUser({
      email: 'a2-user@example.com',
      password: 'StrongPassword#123',
      displayName: 'A2 User',
    });
    assert.ok(reg.user);
    const user = reg.user;
    const syncUser = await syncAuthUserToSupabase(user);
    assert.equal(syncUser.ok, true);

    const idRes = await syncUserIdentityToSupabase(user.uid, {
      provider: 'google',
      subject: 'g_sub_123',
      email: user.email,
      emailVerified: true,
      linkedAtIso: new Date().toISOString(),
    });
    assert.equal(idRes.ok, true);

    const { session } = createUserSession(user, makeFakeReq(), 'password');
    const sessRes = await syncUserSessionToSupabase(session);
    assert.equal(sessRes.ok, true);
    const sessOp = fake.ops.find((o) => o.table === 'user_sessions' && o.action === 'upsert');
    assert.ok(sessOp);
    assert.equal('id' in (sessOp.payload as Row), false, 'must omit non-UUID sess_ id');

    const apiKeyRes = await syncApiKeyDurableToSupabase({
      id: 'key_a2_1',
      ownerId: user.uid,
      name: 'CI Key',
      prefix: 'vk_live_a21',
      hashSha256: sha256Hex('vk_live_a2_secret_1234567890'),
      permission: 'full_access',
      domainScope: 'all',
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(apiKeyRes.ok, true);

    const subRes = await syncSubscriptionToSupabase({
      id: 'sub_a2_1',
      ownerId: user.uid,
      planSlug: 'growth',
      planName: 'Growth',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: 50000,
      emailsUsed: 12,
      dailyLimit: null,
      sandboxUsedToday: 0,
      sandboxUsageDate: new Date().toISOString().slice(0, 10),
      sandboxOnly: false,
      domainsLimit: 10,
      currentPeriodStartIso: new Date().toISOString(),
      currentPeriodEndIso: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(subRes.ok, true);

    const payRes = await syncBillingPaymentToSupabase({
      id: 'pay_a2_1',
      ownerId: user.uid,
      planSlug: 'growth',
      planName: 'Growth',
      paymentMode: 'subscription',
      billingCycle: 'monthly',
      razorpayOrderId: 'order_a2_1',
      razorpayPaymentId: 'rzp_pay_a2_1',
      amountMinor: 249900,
      amountFormatted: '₹2,499',
      currency: 'INR',
      status: 'captured',
      signatureVerified: true,
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(payRes.ok, true);

    const refRes = await syncBillingRefundToSupabase({
      id: 'ref_a2_1',
      ownerId: user.uid,
      paymentId: 'pay_a2_1',
      razorpayRefundId: 'pending_approval_ref_a2_1',
      amountMinor: 249900,
      amountFormatted: '₹2,499',
      currency: 'INR',
      reason: 'Customer request',
      status: 'pending_approval',
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(refRes.ok, true);

    const otpRes = await syncOtpChallengeToSupabase({
      id: 'otp_a2_1',
      ownerId: user.uid,
      recipient: user.email,
      channel: 'email',
      purpose: 'login',
      codeHash: 'hash_abc',
      salt: 'salt_abc',
      attempts: 0,
      maxAttempts: 5,
      status: 'Pending',
      deliveryStatus: 'Sent',
      expiresAtIso: new Date(Date.now() + 300_000).toISOString(),
      createdAtIso: new Date().toISOString(),
    });
    assert.equal(otpRes.ok, true);

    const consentRes = await syncConsentToSupabase({
      id: 'cns_a2_1',
      ownerId: user.uid,
      channel: 'whatsapp',
      contactValue: '+919999999999',
      optedIn: true,
      source: 'user_form',
      updatedAtIso: new Date().toISOString(),
    });
    assert.equal(consentRes.ok, true);

    // Hydrate from empty local store and verify OTP + consent are restored
    resetStoreForTest();
    clearProfileIdCacheForTest();
    const report = await hydrateStoreFromSupabase();
    assert.equal(report.ok, true);
    assert.equal(report.loaded.otpChallenges, 1);
    assert.equal(report.loaded.consents, 1);
    assert.equal(persistentStore.otpChallenges[0].id, 'otp_a2_1');
    assert.equal(persistentStore.whatsappConsents[0].phoneE164, '+919999999999');
  });

  it('A3: syncs backup code consumption, failed login lockout, password change, and account deletion + fails 503 on DB error', async () => {
    const fake = createFakeSupabase();
    setSupabaseClientForTest(fake.client);

    const reg = registerEmailPasswordUser({
      email: 'a3-user@example.com',
      password: 'StrongPassword#123',
      displayName: 'A3 User',
    });
    assert.ok(reg.user);
    const user = reg.user;
    user.emailVerified = true;
    await syncAuthUserToSupabase(user);

    // Backup code consumption triggers profiles upsert
    const rawCode = 'ABCD-1234';
    user.backupCodeHashes = [sha256Hex(`backup:${user.uid}:${rawCode}`)];
    const beforeBackupOps = fake.ops.filter((o) => o.table === 'profiles' && o.action === 'upsert').length;
    assert.equal(verifyAndConsumeBackupCode(user, rawCode), true);
    await new Promise((r) => setTimeout(r, 20));
    const afterBackupOps = fake.ops.filter((o) => o.table === 'profiles' && o.action === 'upsert').length;
    assert.ok(afterBackupOps > beforeBackupOps, 'expected profile sync after backup code use');

    // Failed login lockout triggers profiles upsert
    const beforeLockOps = fake.ops.filter((o) => o.table === 'profiles' && o.action === 'upsert').length;
    recordFailedLoginAttempt(user);
    await new Promise((r) => setTimeout(r, 20));
    const afterLockOps = fake.ops.filter((o) => o.table === 'profiles' && o.action === 'upsert').length;
    assert.ok(afterLockOps > beforeLockOps, 'expected profile sync after failed login attempt');

    // Password change returns 503 when Supabase fails writes
    const { sessionToken } = createUserSession(user, makeFakeReq(), 'password');
    const failingFake = createFakeSupabase({
      seed: fake.tables,
      failTables: new Set(['profiles']),
    });
    setSupabaseClientForTest(failingFake.client);

    const changeFail = await reqRaw('POST', '/api/v1/auth/change-password', {
      token: sessionToken,
      body: {
        currentPassword: 'StrongPassword#123',
        newPassword: 'EvenStrongerPassword#456',
      },
    });
    assert.equal(changeFail.status, 503);

    // Account deletion syncs anonymized profile + deletes identities + revokes API keys
    setSupabaseClientForTest(fake.client);
    deleteAndAnonymizeUserAccount(user.uid);
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      fake.ops.some((o) => o.table === 'user_identities' && o.action === 'delete'),
      'expected user_identities delete on account deletion'
    );
    assert.ok(
      fake.ops.some((o) => o.table === 'api_keys_durable' && o.action === 'update'),
      'expected api_keys_durable revocation on account deletion'
    );
  });

  it('A4: authoritative quota & refund RPCs fail closed on DB error', async () => {
    const fake = createFakeSupabase({
      seed: {
        profiles: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            external_uid: 'usr_a4',
            email: 'a4@example.com',
            auth_provider: 'email',
          },
        ],
      },
      rpcHandlers: {
        varkyro_reserve_email_quota: () => ({ data: null, error: { message: 'db unavailable' } }),
        varkyro_process_refund_atomic: () => ({ data: null, error: { message: 'rpc failed' } }),
      },
    });
    setSupabaseClientForTest(fake.client);

    const quota = await reserveQuotaAtomicInSupabase('usr_a4', 1);
    assert.equal(quota.checked, true);
    assert.equal(quota.allowed, false);
    assert.ok(quota.error?.includes('db unavailable'));

    const refund = await processRefundAtomicInSupabase({
      paymentId: 'pay_a4',
      refundId: 'ref_a4',
      razorpayRefundId: 'rfnd_a4',
      approvedBy: 'admin@varkyro.com',
    });
    assert.equal(refund.checked, true);
    assert.equal(refund.ok, false);
    assert.ok(refund.error?.includes('rpc failed'));
  });

  it('A1-A4 Acceptance: empty local store hydrates paid user with 2FA & API key -> login + 2FA + paid plan + API key works', async () => {
    const profileUuid = '22222222-2222-4222-8222-222222222222';
    const uid = 'usr_paid_accept';
    const totpSecret = generateTotpSecretBase32();
    const rawApiKey = 'vk_live_accept_test_key_0123456789abcdef';

    const fake = createFakeSupabase({
      seed: {
        profiles: [
          {
            id: profileUuid,
            external_uid: uid,
            email: 'paid-accept@example.com',
            display_name: 'Paid Accept User',
            auth_provider: 'email',
            password_hash: hashPasswordScrypt('PaidPass#2026'),
            email_verified: true,
            totp_enabled: true,
            totp_secret_encrypted: encryptTotpSecret(totpSecret),
            backup_code_hashes: [],
            failed_login_attempts: 0,
            role: 'member',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
        ],
        durable_subscriptions: [
          {
            id: 'sub_paid_accept',
            owner_id: profileUuid,
            external_owner_uid: uid,
            plan_slug: 'growth',
            plan_name: 'Growth',
            billing_cycle: 'monthly',
            status: 'active',
            emails_limit: 50000,
            emails_used: 5,
            daily_limit: null,
            sandbox_used_today: 0,
            sandbox_usage_date: new Date().toISOString().slice(0, 10),
            sandbox_only: false,
            domains_limit: 10,
            current_period_start: new Date().toISOString(),
            current_period_end: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          },
        ],
        api_keys_durable: [
          {
            id: '33333333-3333-4333-8333-333333333333',
            owner_id: profileUuid,
            external_owner_uid: uid,
            name: 'Production Key',
            prefix: rawApiKey.slice(0, 12),
            key_hash: sha256Hex(rawApiKey),
            permission: 'full_access',
            domain_scope: 'All Domains',
            created_at: new Date().toISOString(),
          },
        ],
      },
    });

    // Empty local store!
    resetStoreForTest();
    assert.equal(Object.keys(persistentStore.authUsers).length, 0);
    assert.equal(persistentStore.apiKeys.length, 0);
    assert.equal(Object.keys(persistentStore.workspaceSubscriptions).length, 0);

    setSupabaseClientForTest(fake.client);
    const hydrated = await hydrateStoreFromSupabase();
    assert.equal(hydrated.ok, true);
    assert.equal(hydrated.loaded.users, 1);
    assert.equal(hydrated.loaded.subscriptions, 1);
    assert.equal(hydrated.loaded.apiKeys, 1);

    // Step 1: Login challenges for 2FA
    const loginRes = await reqRaw('POST', '/api/v1/auth/login', {
      body: { email: 'paid-accept@example.com', password: 'PaidPass#2026' },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.requires2fa, true);
    const pending2faToken = String(loginRes.data.pending2faToken || '');
    assert.ok(pending2faToken);

    // Step 2: Verify TOTP code completes login
    const totpCode = generateTotpCodeAtStep(totpSecret, Math.floor(Date.now() / 30_000));
    const verifyRes = await reqRaw('POST', '/api/v1/auth/2fa/verify-login', {
      body: { pending2faToken, code: totpCode },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.sessionToken, undefined, 'Raw sessionToken must never be returned in JSON');
    const cookieHeader = (verifyRes.headers.getSetCookie?.() || [])
      .map((c) => c.split(';')[0])
      .filter(Boolean)
      .join('; ');
    assert.ok(cookieHeader.includes('varkyro_session='), 'Expected HttpOnly session cookie');

    // Step 3: Still on paid 'growth' plan
    const subRes = await reqRaw('GET', '/api/v1/billing/summary', {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(subRes.status, 200);
    const subObj = (subRes.data.subscription || subRes.data) as Record<string, unknown>;
    assert.equal(subObj.planSlug, 'growth');

    // Step 4: Hydrated API key authenticates requests
    const apiKeyCheck = await reqRaw('GET', '/api/v1/domains', { token: rawApiKey });
    assert.equal(apiKeyCheck.status, 200);
  });

  it('A5: every table & column referenced in durableStateRepository.ts and import-json-to-supabase.ts exists in SQL migrations, and 016 locks down all 4 SECURITY DEFINER functions', () => {
    const migrationsDir = path.resolve('supabase/migrations');
    const sqlFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const allSql = sqlFiles.map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8')).join('\n');

    // Parse CREATE TABLE and ALTER TABLE ADD COLUMN definitions
    const schemaCols = new Map<string, Set<string>>();
    const createRegex =
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)\s*\(([\s\S]*?)\);/gi;
    let m: RegExpExecArray | null;
    while ((m = createRegex.exec(allSql)) !== null) {
      const table = m[1].toLowerCase();
      if (!schemaCols.has(table)) schemaCols.set(table, new Set());
      const cols = schemaCols.get(table)!;
      const body = m[2];
      for (const line of body.split('\n')) {
        const clean = line.replace(/--.*$/, '').trim().replace(/,$/, '');
        if (!clean) continue;
        if (/^(PRIMARY|UNIQUE|CHECK|CONSTRAINT|FOREIGN)\b/i.test(clean)) continue;
        const colMatch = clean.match(/^([a-z_][a-z0-9_]*)\s+/i);
        if (colMatch) cols.add(colMatch[1].toLowerCase());
      }
    }
    const alterBlockRegex =
      /ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)\s+([\s\S]*?);/gi;
    while ((m = alterBlockRegex.exec(allSql)) !== null) {
      const table = m[1].toLowerCase();
      const body = m[2];
      const addColRegex = /ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
      let cm: RegExpExecArray | null;
      while ((cm = addColRegex.exec(body)) !== null) {
        if (!schemaCols.has(table)) schemaCols.set(table, new Set());
        schemaCols.get(table)!.add(cm[1].toLowerCase());
      }
    }

    // Verify all tables & literal object keys passed to upsert/insert/update
    for (const file of ['server/db/durableStateRepository.ts', 'scripts/import-json-to-supabase.ts']) {
      const src = fs.readFileSync(path.resolve(file), 'utf8');
      const opRegex =
        /\.from\(\s*'([a-z0-9_]+)'\s*\)\s*\.(?:upsert|insert|update)\(\s*\{([\s\S]*?)\}\s*(?:,|\))/g;
      while ((m = opRegex.exec(src)) !== null) {
        const table = m[1].toLowerCase();
        const block = m[2];
        const cols = schemaCols.get(table);
        assert.ok(cols, `${file}: table "${table}" missing from supabase/migrations/*.sql`);
        for (const line of block.split('\n')) {
          const clean = line.replace(/\/\/.*$/, '').trim();
          const keyMatch = clean.match(/^([a-z_][a-z0-9_]*)\s*:/);
          if (keyMatch) {
            const col = keyMatch[1].toLowerCase();
            assert.ok(
              cols.has(col),
              `${file}: column "${table}.${col}" does NOT exist in SQL migrations! Available: ${[...cols].join(', ')}`
            );
          }
        }
      }
    }

    // Verify 016_security_definer_lockdown.sql secures all 4 SECURITY DEFINER functions
    const mig016 = fs.readFileSync(
      path.resolve('supabase/migrations/016_security_definer_lockdown.sql'),
      'utf8'
    );
    for (const fn of [
      'varkyro_reserve_email_quota',
      'varkyro_process_refund_atomic',
      'varkyro_increment_provider_daily_usage',
      'claim_next_job',
    ]) {
      assert.ok(mig016.includes(fn), `016 migration must reference ${fn}`);
    }
    assert.match(mig016, /search_path\s*=\s*public,\s*pg_temp/i);
    assert.match(mig016, /REVOKE\s+EXECUTE[\s\S]*FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
    assert.match(mig016, /GRANT\s+EXECUTE[\s\S]*TO\s+service_role/i);
  });
});

// ---------------------------------------------------------------------------
// GROUP B: Send Policy / Suppression, Razorpay Cancel on Refund, Admin Refund UI
// ---------------------------------------------------------------------------
describe('Round 2 Group B — Security & Refund Controls', () => {
  it('B1: free user sending from someone@gmail.com gets 403 on /mailbox/send; suppressed cc/bcc gets 422; jobWorker blocks unauthorized sender', async () => {
    const reg = registerEmailPasswordUser({
      email: 'free-b1@example.com',
      password: 'StrongPassword#123',
      displayName: 'Free B1',
    });
    assert.ok(reg.user);
    reg.user.emailVerified = true;
    const { sessionToken } = createUserSession(reg.user, makeFakeReq(), 'password');

    const spoofRes = await reqRaw('POST', '/api/v1/mailbox/send', {
      token: sessionToken,
      body: {
        from: 'someone@gmail.com',
        to: ['recipient@example.com'],
        subject: 'Spoof attempt',
        text: 'hello',
      },
    });
    assert.equal(spoofRes.status, 403);

    // Add suppression for BCC recipient
    persistentStore.suppressions.push({
      id: 'sup_b1_1',
      ownerId: reg.user.uid,
      email: 'blocked-bcc@example.com',
      reason: 'manual_unsubscribe',
      createdAtIso: new Date().toISOString(),
    });
    const bccRes = await reqRaw('POST', '/api/v1/mailbox/send', {
      token: sessionToken,
      body: {
        from: 'sandbox@varkyro.app',
        to: ['ok@example.com'],
        bcc: ['blocked-bcc@example.com'],
        subject: 'BCC suppressed test',
        text: 'hello',
      },
    });
    assert.equal(bccRes.status, 422);

    // jobWorker email_send rejects unauthorized sender
    persistentStore.emailRecords.push({
      id: 'eml_job_b1',
      ownerId: reg.user.uid,
      direction: 'sending',
      fromAddress: 'someone@gmail.com',
      toAddress: 'ok@example.com',
      subject: 'Worker spoof',
      status: 'Queued',
      region: 'ap-northeast-1',
      provider: 'Pending',
      latencyMs: 0,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistentStore.jobQueue.push({
      id: 'job_b1_spoof',
      ownerId: reg.user.uid,
      jobType: 'email_send',
      payloadSummary: 'Worker spoof check',
      payload: {
        emailId: 'eml_job_b1',
        from: 'someone@gmail.com',
        to: 'ok@example.com',
        subject: 'Worker spoof',
        text: 'blocked',
      },
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      scheduledForIso: new Date(Date.now() - 1000).toISOString(),
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    await processSingleJobTick();
    const updatedRec = persistentStore.emailRecords.find((e) => e.id === 'eml_job_b1');
    assert.equal(updatedRec?.status, 'Failed');
  });

  it('B2: approving a refund calls Razorpay cancel BEFORE downgrading; aborts with 502 on failure; records canceledRazorpaySubscriptionId on success', async () => {
    const prevKeyId = process.env.RAZORPAY_KEY_ID;
    const prevSecret = process.env.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_id';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';

    try {
      const admin = registerEmailPasswordUser({
        email: 'admin-b2@varkyro.com',
        password: 'AdminPassword#123',
        displayName: 'Admin B2',
      }).user!;
      admin.emailVerified = true;
      process.env.ADMIN_EMAILS = 'admin-b2@varkyro.com';
      assert.equal(
        computeIsAdmin(admin.email, admin.emailVerified, new Set(['admin-b2@varkyro.com'])),
        true
      );
      const { sessionToken: adminToken } = createUserSession(admin, makeFakeReq(), 'password');

      const payer = registerEmailPasswordUser({
        email: 'payer-b2@example.com',
        password: 'PayerPassword#123',
        displayName: 'Payer B2',
      }).user!;
      payer.emailVerified = true;

      persistentStore.workspaceSubscriptions[payer.uid] = {
        id: 'sub_b2_1',
        ownerId: payer.uid,
        planSlug: 'growth',
        planName: 'Growth',
        billingCycle: 'monthly',
        status: 'active',
        emailsLimit: 50000,
        emailsUsed: 10,
        dailyLimit: null,
        sandboxUsedToday: 0,
        sandboxUsageDate: new Date().toISOString().slice(0, 10),
        sandboxOnly: false,
        domainsLimit: 10,
        razorpaySubscriptionId: 'sub_rzp_live_999',
        currentPeriodStartIso: new Date().toISOString(),
        currentPeriodEndIso: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        updatedAtIso: new Date().toISOString(),
      };
      persistentStore.billingPaymentsStore.push({
        id: 'pay_b2_1',
        ownerId: payer.uid,
        planSlug: 'growth',
        planName: 'Growth',
        paymentMode: 'subscription',
        billingCycle: 'monthly',
        razorpayOrderId: 'order_b2_1',
        razorpayPaymentId: 'rzp_pay_b2_1',
        amountMinor: 249900,
        amountFormatted: '₹2,499',
        currency: 'INR',
        status: 'captured',
        signatureVerified: true,
        createdAtIso: new Date().toISOString(),
      });
      persistentStore.billingRefundsStore.push({
        id: 'ref_b2_1',
        ownerId: payer.uid,
        paymentId: 'pay_b2_1',
        razorpayRefundId: 'pending_approval_ref_b2_1',
        amountMinor: 249900,
        amountFormatted: '₹2,499',
        currency: 'INR',
        reason: 'Changed mind',
        status: 'pending_approval',
        createdAtIso: new Date().toISOString(),
      });

      // Case 1: Razorpay subscription cancel fails -> 502, user NOT downgraded!
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('api.razorpay.com/v1/subscriptions/sub_rzp_live_999/cancel')) {
          return new Response(JSON.stringify({ error: { description: 'gateway error' } }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(input, init);
      };

      const failApprove = await reqRaw('POST', '/api/v1/admin/billing/refunds/ref_b2_1/approve', {
        token: adminToken,
      });
      assert.equal(failApprove.status, 502);
      assert.equal(persistentStore.workspaceSubscriptions[payer.uid].planSlug, 'growth');
      assert.equal(persistentStore.billingRefundsStore[0].status, 'pending_approval');

      // Case 2: Cancel succeeds then refund succeeds -> downgraded & canceledRazorpaySubscriptionId preserved
      const calledUrls: string[] = [];
      globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('api.razorpay.com')) {
          calledUrls.push(url);
          if (url.includes('/subscriptions/sub_rzp_live_999/cancel')) {
            return new Response(JSON.stringify({ id: 'sub_rzp_live_999', status: 'cancelled' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          if (url.includes('/payments/rzp_pay_b2_1/refund')) {
            return new Response(JSON.stringify({ id: 'rfnd_rzp_123', status: 'processed' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            });
          }
        }
        return origFetch(input, init);
      };

      const okApprove = await reqRaw('POST', '/api/v1/admin/billing/refunds/ref_b2_1/approve', {
        token: adminToken,
      });
      assert.equal(okApprove.status, 200);
      assert.ok(calledUrls.some((u) => u.includes('/subscriptions/sub_rzp_live_999/cancel')));
      assert.equal(persistentStore.workspaceSubscriptions[payer.uid].planSlug, 'free');
      assert.equal(persistentStore.workspaceSubscriptions[payer.uid].razorpaySubscriptionId, undefined);
      assert.equal(
        persistentStore.billingRefundsStore[0].canceledRazorpaySubscriptionId,
        'sub_rzp_live_999'
      );
    } finally {
      if (prevKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
      else process.env.RAZORPAY_KEY_ID = prevKeyId;
      if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
      else process.env.RAZORPAY_KEY_SECRET = prevSecret;
      delete process.env.ADMIN_EMAILS;
    }
  });

  it('B3: GET /api/v1/admin/billing/refunds requires admin, lists pending refunds; PricingPage shows pending approval text', async () => {
    const admin = registerEmailPasswordUser({
      email: 'admin-b3@varkyro.com',
      password: 'AdminPassword#123',
      displayName: 'Admin B3',
    }).user!;
    admin.emailVerified = true;
    process.env.ADMIN_EMAILS = 'admin-b3@varkyro.com';
    const { sessionToken: adminToken } = createUserSession(admin, makeFakeReq(), 'password');

    const regular = registerEmailPasswordUser({
      email: 'member-b3@example.com',
      password: 'MemberPassword#123',
      displayName: 'Member B3',
    }).user!;
    regular.emailVerified = true;
    const { sessionToken: memberToken } = createUserSession(regular, makeFakeReq(), 'password');

    try {
      persistentStore.billingRefundsStore.push({
        id: 'ref_b3_1',
        ownerId: regular.uid,
        paymentId: 'pay_b3_1',
        razorpayRefundId: 'pending_approval_ref_b3_1',
        amountMinor: 99900,
        amountFormatted: '₹999',
        currency: 'INR',
        reason: 'Duplicate payment',
        status: 'pending_approval',
        createdAtIso: new Date().toISOString(),
      });

      const forbidden = await reqRaw('GET', '/api/v1/admin/billing/refunds', { token: memberToken });
      assert.equal(forbidden.status, 403);

      const okRes = await reqRaw('GET', '/api/v1/admin/billing/refunds?status=pending_approval', {
        token: adminToken,
      });
      assert.equal(okRes.status, 200);
      const list = okRes.data.refunds as Array<Record<string, unknown>>;
      assert.equal(list.length, 1);
      assert.equal(list[0].id, 'ref_b3_1');
      assert.equal(list[0].status, 'pending_approval');

      const pricingSrc = fs.readFileSync(path.resolve('src/Pages/PricingPage.tsx'), 'utf8');
      assert.ok(pricingSrc.includes('Refund requested, awaiting approval'));

      const adminSrc = fs.readFileSync(path.resolve('src/Pages/AdminConsolePage.tsx'), 'utf8');
      assert.ok(adminSrc.includes('listAdminRefundRequests'));
      assert.ok(adminSrc.includes('approveAdminRefund'));
      assert.ok(adminSrc.includes('rejectAdminRefund'));
    } finally {
      delete process.env.ADMIN_EMAILS;
    }
  });
});

// ---------------------------------------------------------------------------
// GROUP C: 2FA UI & Email Verification Confirm Flows
// ---------------------------------------------------------------------------
describe('Round 2 Group C — 2FA & Email Verification Client Flows', () => {
  it('C1: verifyEmailOtpLogin returns requires2fa challenge union instead of throwing', async () => {
    const { verifyEmailOtpLogin } = await import('../src/lib/authClient.ts');
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          requires2fa: true,
          pending2faToken: 'pend_2fa_otp_xyz',
          message: 'Enter authenticator code',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const outcome = await verifyEmailOtpLogin('user@example.com', '123456');
    assert.equal(outcome.requires2fa, true);
    if (outcome.requires2fa) {
      assert.equal(outcome.pending2faToken, 'pend_2fa_otp_xyz');
    }
  });

  it('C2: AuthPage and App.tsx handle both popup and redirect oauth_status=2fa_required flows', () => {
    const authPage = fs.readFileSync(path.resolve('src/Pages/AuthPage.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

    assert.match(authPage, /oauthStatusParam === '2fa_required' && pending2faParam/);
    assert.match(authPage, /params\.get\('oauth_status'\)/);
    assert.match(authPage, /params\.get\('pending2fa'\)/);
    assert.match(authPage, /handleGoogleSignIn[\s\S]*requires2fa/);
    assert.match(authPage, /handleGitHubSignIn[\s\S]*requires2fa/);
    assert.match(appSrc, /oauthStatus === '2fa_required' && params\.get\('pending2fa'\)/);
    assert.match(appSrc, /preserveSearch:\s*true/);
  });

  it('C3: AuthPage passes email alongside token to confirmEmailVerification', () => {
    const authPage = fs.readFileSync(path.resolve('src/Pages/AuthPage.tsx'), 'utf8');
    assert.match(
      authPage,
      /confirmEmailVerification\(\{\s*token:\s*verifyTokenParam,\s*email:\s*verifyEmailParam\s*\}\)/
    );
  });
});

// ---------------------------------------------------------------------------
// GROUP D: Unsubscribe Secret & Backend API_PUBLIC_URL
// ---------------------------------------------------------------------------
describe('Round 2 Group D — Unsubscribe Hardening', () => {
  it('D1: signUnsubscribeToken throws in production when UNSUBSCRIBE_SECRET is missing', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.UNSUBSCRIBE_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.UNSUBSCRIBE_SECRET;
      assert.throws(
        () => signUnsubscribeToken({ ownerId: 'usr_1', email: 'a@example.com' }),
        /UNSUBSCRIBE_SECRET/
      );

      process.env.UNSUBSCRIBE_SECRET = 'test-prod-unsubscribe-secret-value-12345';
      const token = signUnsubscribeToken({ ownerId: 'usr_1', email: 'a@example.com' });
      assert.ok(token.includes('.'));
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret === undefined) delete process.env.UNSUBSCRIBE_SECRET;
      else process.env.UNSUBSCRIBE_SECRET = prevSecret;
    }

    const renderYaml = fs.readFileSync(path.resolve('render.yaml'), 'utf8');
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    assert.ok(renderYaml.includes('UNSUBSCRIBE_SECRET'));
    assert.ok(envExample.includes('UNSUBSCRIBE_SECRET'));
  });

  it('D2: buildUnsubscribeUrl uses API_PUBLIC_URL and throws in production when unset', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevApi = process.env.API_PUBLIC_URL;
    const prevApp = process.env.APP_URL;
    try {
      process.env.NODE_ENV = 'production';
      process.env.APP_URL = 'https://spa.netlify.app';
      delete process.env.API_PUBLIC_URL;
      assert.throws(() => buildUnsubscribeUrl('tok_123'), /API_PUBLIC_URL/);

      process.env.API_PUBLIC_URL = 'https://api.varkyro.com';
      const url = buildUnsubscribeUrl('tok_123');
      assert.equal(url, 'https://api.varkyro.com/unsubscribe?token=tok_123');
      assert.equal(url.includes('netlify.app'), false);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevApi === undefined) delete process.env.API_PUBLIC_URL;
      else process.env.API_PUBLIC_URL = prevApi;
      if (prevApp === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prevApp;
    }

    const renderYaml = fs.readFileSync(path.resolve('render.yaml'), 'utf8');
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    assert.ok(renderYaml.includes('API_PUBLIC_URL'));
    assert.ok(envExample.includes('API_PUBLIC_URL'));
  });
});
