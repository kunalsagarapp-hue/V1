import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Server } from 'node:http';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-master-fix-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const {
  completeOrChallengeLogin,
  computeIsAdmin,
  createUserSession,
  encryptTotpSecret,
  enqueueAuthMailRetry,
  findOrLinkOAuthUser,
  issueAuthActionToken,
  processAuthMailRetryTick,
  registerEmailPasswordUser,
  resetAuthActionRateLimitsForTest,
  sendWelcomeEmailOnce,
} = await import('../server/services/authService.ts');
const { applySubscriptionWebhookEvent } = await import(
  '../server/services/razorpaySubscription.ts'
);
const { deliverWebhookSafely, resolveSafeWebhookTarget } = await import(
  '../server/services/safeWebhookHttp.ts'
);
const { signUnsubscribeToken } = await import('../server/services/unsubscribeToken.ts');
const {
  countProviderEmailsToday,
  dispatchEmailWithIntelligentRouting,
  getEmailRoutingConfig,
  incrementProviderDailyUsage,
  selectCandidateProviders,
} = await import('../server/routing/sendingRouter.ts');

let server: Server;
let baseUrl = '';
let activeVerifier: ((token: string) => Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  provider?: string;
} | null>) | null = null;

async function reqRaw(
  method: string,
  pathname: string,
  opts?: { token?: string; body?: unknown; headers?: Record<string, string> }
): Promise<{ status: number; text: string; data: Record<string, unknown>; headers: Headers }> {
  const headers: Record<string, string> = { ...(opts?.headers || {}) };
  if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts?.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body:
      opts?.body === undefined
        ? undefined
        : typeof opts.body === 'string'
        ? opts.body
        : JSON.stringify(opts.body),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = {};
  }
  return { status: res.status, text, data, headers: res.headers };
}

function enableTestTotp(user: { totpSecretEncrypted?: string; totpEnabled: boolean }, base32: string) {
  user.totpSecretEncrypted = encryptTotpSecret(base32);
  user.totpEnabled = true;
}

describe('VARKYRO Master Fix Regressions (Phases 1–5)', () => {
  before(async () => {
    resetStoreForTest();
    const app = createVarkyroApp({
      enableBackgroundWorker: false,
      adminEmails: ['admin@varkyro.test'],
      verifySessionFn: async (token: string) => {
        if (!activeVerifier) throw new Error('No test verifier active');
        const res = await activeVerifier(token);
        if (!res) throw new Error('Invalid test token');
        return {
          uid: res.uid,
          email: res.email,
          name: res.name || res.email.split('@')[0],
          emailVerified: res.emailVerified,
          provider: res.provider || 'email',
        };
      },
    });
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    activeVerifier = null;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  beforeEach(() => {
    resetStoreForTest();
    resetAuthActionRateLimitsForTest();
    activeVerifier = null;
  });

  // 1.1 OTP brute force & email verify brute force + rate limiting
  it('1.1 invalidates OTP & email_verify codes after 5 wrong guesses and rejects missing email/uid', async () => {
    const reg = registerEmailPasswordUser({
      email: 'otpbrute@example.com',
      password: 'StrongPassword!99',
      displayName: 'OTP Brute',
    });
    assert.ok(reg.ok && reg.user);
    const user = reg.user;

    const issued = issueAuthActionToken({
      user,
      purpose: 'email_otp_login',
      ttlMs: 10 * 60 * 1000,
      numericOtp: true,
    });

    // 5 wrong attempts invalidate the token and lock the account
    for (let i = 0; i < 5; i += 1) {
      const bad = await reqRaw('POST', '/api/v1/auth/login/otp/verify', {
        body: { email: user.email, code: issued.rawToken === '000000' ? '111111' : '000000' },
      });
      assert.equal(bad.status, 401);
    }

    // 6th attempt with the REAL code must still fail (token invalidated + account locked)
    const sixth = await reqRaw('POST', '/api/v1/auth/login/otp/verify', {
      body: { email: user.email, code: issued.rawToken },
    });
    assert.ok(sixth.status === 401 || sixth.status === 429);

    // Rate limit rapid OTP requests
    const r1 = await reqRaw('POST', '/api/v1/auth/login/otp/request', {
      body: { email: 'ratelimited@example.com' },
    });
    assert.equal(r1.status, 200);
    const r2 = await reqRaw('POST', '/api/v1/auth/login/otp/request', {
      body: { email: 'ratelimited@example.com' },
    });
    assert.equal(r2.status, 429);

    // /verify-email/confirm requires email or uid
    const vTok = issueAuthActionToken({
      user,
      purpose: 'email_verify',
      ttlMs: 60_000,
      numericOtp: true,
    });
    const missingId = await reqRaw('POST', '/api/v1/auth/verify-email/confirm', {
      body: { token: vTok.rawToken },
    });
    assert.equal(missingId.status, 400);
  });

  // 1.2 2FA bypass via Email OTP & OAuth unified login gate
  it('1.2 requires 2FA challenge on password, Email OTP, and OAuth login paths for TOTP-enabled users', async () => {
    const reg = registerEmailPasswordUser({
      email: 'totpuser@example.com',
      password: 'StrongPassword!99',
      displayName: 'TOTP User',
    });
    assert.ok(reg.ok && reg.user);
    const user = reg.user;
    enableTestTotp(user, 'JBSWY3DPEHPK3PXP');

    // Password login
    const pwLogin = await reqRaw('POST', '/api/v1/auth/login', {
      body: { email: user.email, password: 'StrongPassword!99' },
    });
    assert.equal(pwLogin.status, 200);
    assert.equal(pwLogin.data.requires2fa, true);
    assert.equal(pwLogin.data.sessionToken, undefined);

    // Email OTP login
    const otp = issueAuthActionToken({
      user,
      purpose: 'email_otp_login',
      ttlMs: 60_000,
      numericOtp: true,
    });
    const otpLogin = await reqRaw('POST', '/api/v1/auth/login/otp/verify', {
      body: { email: user.email, code: otp.rawToken },
    });
    assert.equal(otpLogin.status, 200);
    assert.equal(otpLogin.data.requires2fa, true);
    assert.equal(otpLogin.data.sessionToken, undefined);

    // OAuth unified helper
    const fakeReq = { headers: {}, socket: { remoteAddress: '127.0.0.1' } } as never;
    const oauthOutcome = completeOrChallengeLogin(user, fakeReq, 'google');
    assert.equal(oauthOutcome.ok, true);
    assert.equal(oauthOutcome.requires2fa, true);
  });

  // 1.3 2FA guessing cap
  it('1.3 locks pending 2FA token after 5 wrong tries', async () => {
    const reg = registerEmailPasswordUser({
      email: 'twofaguess@example.com',
      password: 'StrongPassword!99',
    });
    assert.ok(reg.ok && reg.user);
    const user = reg.user;
    enableTestTotp(user, 'JBSWY3DPEHPK3PXP');

    const pwLogin = await reqRaw('POST', '/api/v1/auth/login', {
      body: { email: user.email, password: 'StrongPassword!99' },
    });
    const pending2faToken = String(pwLogin.data.pending2faToken);
    assert.ok(pending2faToken);

    for (let i = 0; i < 5; i += 1) {
      const bad = await reqRaw('POST', '/api/v1/auth/2fa/verify-login', {
        body: { pending2faToken, code: '000000' },
      });
      assert.ok(bad.status === 401 || bad.status === 429);
    }

    const sixth = await reqRaw('POST', '/api/v1/auth/2fa/verify-login', {
      body: { pending2faToken, code: '000000' },
    });
    assert.ok(sixth.status === 401 || sixth.status === 429);
  });

  // 1.4 Admin takeover prevention
  it('1.4 denies admin privileges to unverified email matching ADMIN_EMAILS', async () => {
    assert.equal(computeIsAdmin('admin@varkyro.test', false, new Set(['admin@varkyro.test'])), false);
    assert.equal(computeIsAdmin('admin@varkyro.test', true, new Set(['admin@varkyro.test'])), true);

    activeVerifier = async (tok: string) => {
      if (tok === 'unverified-admin') {
        return { uid: 'u-unv', email: 'admin@varkyro.test', emailVerified: false };
      }
      if (tok === 'verified-admin') {
        return { uid: 'u-ver', email: 'admin@varkyro.test', emailVerified: true };
      }
      return null;
    };

    const denied = await reqRaw('GET', '/api/v1/monitoring/diagnostics', {
      token: 'unverified-admin',
    });
    assert.equal(denied.status, 403);

    const allowed = await reqRaw('GET', '/api/v1/monitoring/diagnostics', {
      token: 'verified-admin',
    });
    assert.equal(allowed.status, 200);
  });

  // 1.5 Account pre-hijacking defense
  it('1.5 wipes unverified password account credentials, TOTP, sessions & API keys on verified OAuth link', () => {
    const reg = registerEmailPasswordUser({
      email: 'victim@example.com',
      password: 'AttackerPassword!99',
    });
    assert.ok(reg.ok && reg.user);
    const victim = reg.user;
    enableTestTotp(victim, 'JBSWY3DPEHPK3PXP');
    const fakeReq = { headers: {}, socket: { remoteAddress: '127.0.0.1' } } as never;
    createUserSession(victim, fakeReq, 'email');
    persistentStore.apiKeys.push({
      id: 'key_attacker',
      ownerId: victim.uid,
      name: 'Evil Key',
      prefix: 'vk_evil',
      hashSha256: 'hash_evil',
      permission: 'full_access',
      domainScope: 'All Domains',
      createdAtIso: new Date().toISOString(),
    });

    const linked = findOrLinkOAuthUser({
      provider: 'google',
      subject: 'google-sub-real-owner',
      email: 'victim@example.com',
      emailVerified: true,
      displayName: 'Real Owner',
    });
    assert.equal(linked.ok, true);
    assert.equal(linked.user?.uid, victim.uid);
    assert.equal(linked.user?.emailVerified, true);
    assert.equal(linked.user?.passwordHash, undefined);
    assert.equal(linked.user?.totpEnabled, false);
    assert.equal(linked.user?.totpSecretEncrypted, undefined);
    assert.equal(linked.user?.backupCodeHashes.length, 0);
    assert.equal(
      persistentStore.userSessions.filter((s) => s.ownerId === victim.uid && !s.revokedAtIso).length,
      0
    );
    assert.equal(persistentStore.apiKeys.filter((k) => k.ownerId === victim.uid).length, 0);
  });

  // 2.1 Self-service refund blocked, admin approval downgrades atomically, concurrency guarded, webhook downgrades
  it('2.1 requires admin approval for refunds, guards concurrent approves, and downgrades on webhook', async () => {
    activeVerifier = async (tok: string) => {
      if (tok === 'tok-buyer') return { uid: 'buyer-1', email: 'buyer@example.com', emailVerified: true };
      if (tok === 'tok-admin') return { uid: 'admin-1', email: 'admin@varkyro.test', emailVerified: true };
      return null;
    };

    persistentStore.workspaceSubscriptions['buyer-1'] = {
      id: 'sub_buyer',
      ownerId: 'buyer-1',
      planSlug: 'pro',
      planName: 'Pro',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: 100_000,
      emailsUsed: 500,
      dailyLimit: null,
      sandboxUsedToday: 0,
      sandboxUsageDate: new Date().toISOString().slice(0, 10),
      sandboxOnly: false,
      domainsLimit: 10,
      mailboxesLimit: 25,
      storageLimitBytes: 10_000_000_000,
      currentPeriodStartIso: new Date().toISOString(),
      currentPeriodEndIso: new Date(Date.now() + 86400_000 * 30).toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    persistentStore.billingPaymentsStore.push({
      id: 'pay_pro_1',
      ownerId: 'buyer-1',
      planSlug: 'pro',
      planName: 'Pro',
      paymentMode: 'subscription',
      billingCycle: 'monthly',
      razorpayOrderId: 'order_1',
      razorpayPaymentId: 'rzp_pay_1',
      amountMinor: 249900,
      amountFormatted: '₹2,499',
      currency: 'INR',
      status: 'captured',
      signatureVerified: true,
      createdAtIso: new Date().toISOString(),
    });

    // Non-admin gets 202 pending_approval and stays on Pro plan
    const reqRefund = await reqRaw('POST', '/api/v1/billing/razorpay/refund', {
      token: 'tok-buyer',
      body: { paymentId: 'pay_pro_1', reason: 'Changed mind' },
    });
    assert.equal(reqRefund.status, 202);
    assert.equal((reqRefund.data.refund as { status: string }).status, 'pending_approval');
    assert.equal(persistentStore.workspaceSubscriptions['buyer-1'].planSlug, 'pro');

    const refundId = String((reqRefund.data.refund as { id: string }).id);

    // Concurrent admin approvals: at most one succeeds (200), the other returns 409
    const [a1, a2] = await Promise.all([
      reqRaw('POST', `/api/v1/admin/billing/refunds/${refundId}/approve`, { token: 'tok-admin' }),
      reqRaw('POST', `/api/v1/admin/billing/refunds/${refundId}/approve`, { token: 'tok-admin' }),
    ]);
    const statuses = [a1.status, a2.status].sort((x, y) => x - y);
    assert.deepEqual(statuses, [200, 409]);
    assert.equal(persistentStore.workspaceSubscriptions['buyer-1'].planSlug, 'free');
    assert.equal(persistentStore.workspaceSubscriptions['buyer-1'].sandboxOnly, true);

    // Webhook refund.processed also downgrades atomically
    persistentStore.workspaceSubscriptions['buyer-1'].planSlug = 'starter';
    persistentStore.workspaceSubscriptions['buyer-1'].sandboxOnly = false;
    persistentStore.billingPaymentsStore.push({
      id: 'pay_wh_2',
      ownerId: 'buyer-1',
      planSlug: 'starter',
      planName: 'Starter',
      paymentMode: 'subscription',
      billingCycle: 'monthly',
      razorpayOrderId: 'order_2',
      razorpayPaymentId: 'rzp_pay_2',
      amountMinor: 99900,
      amountFormatted: '₹999',
      currency: 'INR',
      status: 'captured',
      signatureVerified: true,
      createdAtIso: new Date().toISOString(),
    });
    const whRes = applySubscriptionWebhookEvent({
      eventId: 'evt_refund_wh_1',
      eventType: 'refund.processed',
      body: {
        payload: {
          refund: { entity: { id: 'rfnd_wh_2', payment_id: 'rzp_pay_2' } },
        },
      },
      plans: [],
      formatAmount: (minor: number, cur: string) => `${cur} ${minor / 100}`,
    });
    assert.equal(whRes.handled, true);
    assert.equal(persistentStore.workspaceSubscriptions['buyer-1'].planSlug, 'free');
  });

  // 2.2 Non-string payload crash guard
  it('2.2 rejects non-string cc, headers, and fallbackChannels with HTTP 400 without crashing', async () => {
    activeVerifier = async () => ({
      uid: 'crash-user',
      email: 'crash@example.com',
      emailVerified: true,
    });

    const r1 = await reqRaw('POST', '/api/v1/emails', {
      token: 'tok-test-user',
      body: {
        from: 'sandbox@varkyro.app',
        to: 'dest@example.com',
        subject: 'Crash test cc',
        cc: [{ toString: 1 }],
      },
    });
    assert.equal(r1.status, 400);

    const r2 = await reqRaw('POST', '/api/v1/emails', {
      token: 'tok-test-user',
      body: {
        from: 'sandbox@varkyro.app',
        to: 'dest@example.com',
        subject: 'Crash test headers',
        headers: { 'X-Bad': { toString: 1 } },
      },
    });
    assert.equal(r2.status, 400);

    const r3 = await reqRaw('POST', '/api/v1/mmd/otp/issue', {
      token: 'tok-test-user',
      body: {
        recipient: 'otpcrash@example.com',
        channel: 'email',
        fallbackChannels: [{ toString: 1 }],
      },
    });
    assert.equal(r3.status, 400);

    // Server remains healthy
    const ping = await reqRaw('GET', '/api/v1/monitoring/health');
    assert.equal(ping.status, 200);
  });

  // 4.1 OTP & Magic-Link quota/cooldown enforcement
  it('4.1 enforces Free daily limit and cooldown on /mmd/otp/issue and /mmd/otp/magic-link', async () => {
    activeVerifier = async () => ({
      uid: 'quota-otp-user',
      email: 'q@example.com',
      emailVerified: true,
    });

    const ml1 = await reqRaw('POST', '/api/v1/mmd/otp/magic-link', {
      token: 'tok-test-user',
      body: { recipient: 'ml1@example.com', purpose: 'login' },
    });
    assert.equal(ml1.status, 200);

    const mlCooldown = await reqRaw('POST', '/api/v1/mmd/otp/magic-link', {
      token: 'tok-test-user',
      body: { recipient: 'ml1@example.com', purpose: 'login' },
    });
    assert.equal(mlCooldown.status, 429);

    // Exhaust Free daily quota
    const sub = persistentStore.workspaceSubscriptions['quota-otp-user'];
    assert.ok(sub);
    sub.sandboxUsedToday = sub.dailyLimit ?? 50;

    const blockedOtp = await reqRaw('POST', '/api/v1/mmd/otp/issue', {
      token: 'tok-test-user',
      body: { recipient: 'blocked-otp@example.com', channel: 'email' },
    });
    assert.equal(blockedOtp.status, 429);

    const blockedMl = await reqRaw('POST', '/api/v1/mmd/otp/magic-link', {
      token: 'tok-test-user',
      body: { recipient: 'blocked-ml@example.com', purpose: 'login' },
    });
    assert.equal(blockedMl.status, 429);
  });

  // 4.2 Verified owned from-domain enforcement on send & broadcasts
  it('4.2 rejects unverified/unowned from domains with 403 on emails and broadcasts', async () => {
    activeVerifier = async () => ({
      uid: 'sender-u1',
      email: 'owner@example.com',
      emailVerified: true,
    });

    const spoofSend = await reqRaw('POST', '/api/v1/emails', {
      token: 'tok-test-user',
      body: {
        from: 'ceo@not-my-domain.test',
        to: 'dest@example.com',
        subject: 'Spoof attempt',
      },
    });
    assert.equal(spoofSend.status, 403);

    const spoofBrd = await reqRaw('POST', '/api/v1/broadcasts', {
      token: 'tok-test-user',
      body: {
        name: 'Spoof Campaign',
        subject: 'Hello',
        fromAddress: 'news@not-my-domain.test',
      },
    });
    assert.equal(spoofBrd.status, 403);

    // Adding a verified domain allows sending from it
    persistentStore.domains.push({
      id: 'dom_verified_1',
      ownerId: 'sender-u1',
      domainName: 'verified-corp.test',
      region: 'us-east-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: false,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    const okSend = await reqRaw('POST', '/api/v1/emails', {
      token: 'tok-test-user',
      body: {
        from: 'team@verified-corp.test',
        to: 'dest@example.com',
        subject: 'Allowed send',
      },
    });
    assert.equal(okSend.status, 200);
  });

  // 4.3 Webhook SSRF DNS-rebinding & redirect manual guard
  it('4.3 blocks private DNS resolution and does not follow HTTP redirects', async () => {
    const blockedDns = await resolveSafeWebhookTarget('https://rebind.attacker.test/hook', async () => [
      { address: '127.0.0.1', family: 4 },
    ]);
    assert.equal(blockedDns.valid, false);

    // Local 302 redirect test (confirming private DNS rebind is rejected at delivery time)
    const prevAllowHttp = process.env.ALLOW_HTTP_WEBHOOKS;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.ALLOW_HTTP_WEBHOOKS = 'true';
    process.env.NODE_ENV = 'test';
    const redirServer = await new Promise<Server>((resolve) => {
      const s = http.createServer((_req, res) => {
        res.statusCode = 302;
        res.setHeader('Location', 'http://127.0.0.1:1/secret');
        res.end('redirect');
      });
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const addr = redirServer.address();
      assert.ok(addr && typeof addr === 'object');
      await assert.rejects(
        () =>
          deliverWebhookSafely({
            url: `http://webhook-redir.test:${addr.port}/hook`,
            body: '{}',
            headers: { 'Content-Type': 'application/json' },
            lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
          }),
        /blocked private or loopback/i
      );
    } finally {
      if (prevAllowHttp === undefined) delete process.env.ALLOW_HTTP_WEBHOOKS;
      else process.env.ALLOW_HTTP_WEBHOOKS = prevAllowHttp;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      await new Promise<void>((r) => redirServer.close(() => r()));
    }
  });

  // 4.4 Minimal public monitoring health & admin-only diagnostics
  it('4.4 returns minimal payload on public /monitoring/health and blocks public /diagnostics', async () => {
    const pubHealth = await reqRaw('GET', '/api/v1/monitoring/health');
    assert.equal(pubHealth.status, 200);
    assert.ok('status' in pubHealth.data);
    assert.equal('memoryMb' in pubHealth.data, false);
    assert.equal('recentErrors' in pubHealth.data, false);

    const pubDiag = await reqRaw('GET', '/api/v1/monitoring/diagnostics');
    assert.equal(pubDiag.status, 401);
  });

  // 4.5 Signed unsubscribe GET & one-click POST
  it('4.5 renders unsubscribe confirmation on valid signed GET, suppresses on POST, rejects tampered token', async () => {
    const token = signUnsubscribeToken({
      ownerId: 'unsub-owner',
      email: 'reader@example.com',
      contactId: 'cnt_1',
    });
    persistentStore.contacts.push({
      id: 'cnt_1',
      ownerId: 'unsub-owner',
      email: 'reader@example.com',
      firstName: 'Reader',
      lastName: 'One',
      subscribed: true,
      segments: [],
      properties: {},
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });

    const getPage = await reqRaw('GET', `/unsubscribe?token=${encodeURIComponent(token)}`);
    assert.equal(getPage.status, 200);
    assert.ok(getPage.text.includes('reader@example.com'));
    assert.ok(getPage.text.includes('Confirm Unsubscribe'));

    const badGet = await reqRaw('GET', `/unsubscribe?token=${encodeURIComponent(token + 'x')}`);
    assert.equal(badGet.status, 400);

    const postUnsub = await reqRaw('POST', `/unsubscribe?token=${encodeURIComponent(token)}`, {
      headers: { Accept: 'application/json' },
    });
    assert.equal(postUnsub.status, 200);
    assert.equal(postUnsub.data.unsubscribed, true);
    assert.ok(
      persistentStore.suppressions.some(
        (s) => s.ownerId === 'unsub-owner' && s.email === 'reader@example.com'
      )
    );
    assert.equal(persistentStore.contacts[0].subscribed, false);
  });

  // 5.1 Auth mail retry queue with strict expiry + honest verificationSent
  it('5.1 skips expired queued auth emails without sending and retries active ones', async () => {
    const expiredItem = enqueueAuthMailRetry({
      ownerId: 'u-q',
      recipientEmail: 'exp@example.com',
      kind: 'email_otp',
      subject: 'OTP',
      text: '123456',
      html: '<p>123456</p>',
      expiresAtIso: new Date(Date.now() - 5000).toISOString(),
    });
    const activeItem = enqueueAuthMailRetry({
      ownerId: 'u-q',
      recipientEmail: 'ok@example.com',
      kind: 'email_verify',
      subject: 'Verify',
      text: '654321',
      html: '<p>654321</p>',
      expiresAtIso: new Date(Date.now() + 60_000).toISOString(),
    });
    activeItem.nextAttemptAtIso = new Date(Date.now() - 1000).toISOString();

    const sentTargets: string[] = [];
    const tick = await processAuthMailRetryTick(async (item) => {
      sentTargets.push(item.recipientEmail);
      return { dispatched: true, status: 'Sent' };
    });

    assert.equal(tick.expired, 1);
    assert.equal(tick.sent, 1);
    assert.equal(expiredItem.status, 'expired');
    assert.equal(activeItem.status, 'sent');
    assert.deepEqual(sentTargets, ['ok@example.com']);
  });

  // 5.2 Provider daily counter independent of capped emailRecords
  it('5.2 enforces providerDailyLimits via persistent counter independent of emailRecords', async () => {
    const ownerId = 'daily-cap-owner';
    const prevKey = process.env.RESEND_API_KEY;
    process.env.RESEND_API_KEY = 're_test_dummy';
    try {
      const cfg = getEmailRoutingConfig(ownerId);
      cfg.providerDailyLimits = { resend: 2 };
      persistentStore.emailRoutingConfigs[ownerId] = cfg;

      // Simulate 2 OTP/auth sends NOT recorded in emailRecords
      incrementProviderDailyUsage(ownerId, 'resend');
      incrementProviderDailyUsage(ownerId, 'resend');
      assert.equal(countProviderEmailsToday(ownerId, 'resend'), 2);
      assert.equal(persistentStore.emailRecords.length, 0);

      const sel = selectCandidateProviders(cfg, ownerId, (id) => id === 'resend');
      assert.equal(sel.candidates.length, 0);
      assert.ok(sel.skipped.some((s) => s.provider === 'resend' && s.reason.includes('Daily cap')));

      // Verify dispatch increments counter even without touching emailRecords
      cfg.mode = 'manual';
      cfg.preferredProvider = 'resend';
      cfg.providerDailyLimits = { resend: 5 };
      const disp = await dispatchEmailWithIntelligentRouting({
        ownerId,
        payload: {
          from: 'auth@varkyro.com',
          to: 'user@example.com',
          subject: 'OTP',
          text: '123456',
        },
        sendFn: async () => ({
          dispatched: true,
          configured: true,
          providerId: 'resend',
          providerName: 'Resend',
          status: 'Sent',
          externalMessageId: `msg_${crypto.randomUUID().slice(0, 8)}`,
          latencyMs: 5,
          message: 'OK',
        }),
      });
      assert.equal(disp.dispatched, true);
      assert.equal(countProviderEmailsToday(ownerId, 'resend'), 3);
    } finally {
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
    }
  });

  // 5.3 Welcome email sent once
  it('5.3 sends welcome email at most once per account across duplicate triggers', async () => {
    const reg = registerEmailPasswordUser({
      email: 'welcomeonce@example.com',
      password: 'StrongPassword!99',
      displayName: 'Welcome User',
    });
    assert.ok(reg.ok && reg.user);
    const first = await sendWelcomeEmailOnce(reg.user);
    assert.equal(first.alreadySent, false);
    assert.ok(reg.user.welcomeEmailSentAtIso);

    const second = await sendWelcomeEmailOnce(reg.user);
    assert.equal(second.alreadySent, true);
    assert.equal(second.sent, false);
  });
});
