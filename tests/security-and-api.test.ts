import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-api-test-'));
const tempStoreFile = path.join(tempDir, 'store.json');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = tempStoreFile;

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');

const USERS: Record<
  string,
  {
    uid: string;
    email: string;
    name: string;
    emailVerified: boolean;
    provider: string;
  }
> = {
  'tok-user-a': {
    uid: 'user-a-uid',
    email: 'alice@example.com',
    name: 'Alice Dev',
    emailVerified: true,
    provider: 'google',
  },
  'tok-user-b': {
    uid: 'user-b-uid',
    email: 'bob@example.com',
    name: 'Bob Ops',
    emailVerified: true,
    provider: 'github',
  },
  'tok-admin': {
    uid: 'admin-uid',
    email: 'admin@varkyro.test',
    name: 'Varkyro Admin',
    emailVerified: true,
    provider: 'google',
  },
};

let server: http.Server;
let baseUrl = '';

async function reqJson(
  method: string,
  pathname: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; headers: Headers; data: Record<string, unknown> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    adminEmails: ['admin@varkyro.test'],
    verifySessionFn: async (token: string) => {
      const user = USERS[token];
      if (!user) throw new Error('Invalid test token');
      return user;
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

describe('Varkyro Backend API — Multi-User Isolation, Scopes, RBAC & Request History', () => {
  let userAFullKey = '';
  let userAFullKeyId = '';
  let userASendingKey = '';
  let userADomainId = '';
  let userATemplateSlug = '';
  let userAWebhookId = '';
  let userAEmailId = '';

  it('rejects unauthenticated access to protected endpoints', async () => {
    const res = await reqJson('GET', '/api/v1/emails');
    assert.equal(res.status, 401);
    assert.ok(res.headers.get('x-varkyro-request-id'));
  });

  it('verifies session and separates admin vs member roles', async () => {
    const member = await reqJson('GET', '/api/v1/auth/session', 'tok-user-a');
    assert.equal(member.status, 200);
    assert.equal(member.data.workspaceUid, 'user-a-uid');
    assert.equal(member.data.isAdmin, false);
    assert.equal(member.data.role, 'member');

    const admin = await reqJson('GET', '/api/v1/auth/session', 'tok-admin');
    assert.equal(admin.status, 200);
    assert.equal(admin.data.isAdmin, true);
    assert.equal(admin.data.role, 'admin');
  });

  it('creates SHA-256 hashed API keys, hides secrets on disk, and allows rotation + revocation', async () => {
    const created = await reqJson('POST', '/api/v1/apikeys', 'tok-user-a', {
      name: 'Primary Full Key',
      permission: 'full_access',
      domainScope: 'All domains',
    });
    assert.equal(created.status, 201);
    userAFullKey = String(created.data.fullSecret);
    const rec = created.data.record as { id: string; prefix: string };
    userAFullKeyId = rec.id;
    assert.ok(userAFullKey.startsWith('vk_live_'));

    // Ensure plaintext secret is NOT written to disk store
    const rawStore = fs.readFileSync(tempStoreFile, 'utf8');
    assert.equal(rawStore.includes(userAFullKey), false);

    // Create sending_access key
    const sendingRes = await reqJson('POST', '/api/v1/apikeys', 'tok-user-a', {
      name: 'Worker Sending Key',
      permission: 'sending_access',
      domainScope: 'All domains',
    });
    assert.equal(sendingRes.status, 201);
    userASendingKey = String(sendingRes.data.fullSecret);

    // Rotate full_access key & ensure old key is invalidated
    const oldSecret = userAFullKey;
    const rotated = await reqJson(
      'POST',
      `/api/v1/apikeys/${encodeURIComponent(userAFullKeyId)}/rotate`,
      'tok-user-a'
    );
    assert.equal(rotated.status, 200);
    userAFullKey = String(rotated.data.fullSecret);
    assert.notEqual(userAFullKey, oldSecret);

    const oldAuth = await reqJson('GET', '/api/v1/emails', oldSecret);
    assert.equal(oldAuth.status, 401);

    const newAuth = await reqJson('GET', '/api/v1/emails', userAFullKey);
    assert.equal(newAuth.status, 200);
    assert.ok(newAuth.headers.get('x-ratelimit-limit'));
  });

  it('enforces sending_access vs full_access scope restrictions', async () => {
    const blockedDomainCreate = await reqJson('POST', '/api/v1/domains', userASendingKey, {
      domainName: 'blocked-scope.example.com',
      region: 'us-east-1',
    });
    assert.equal(blockedDomainCreate.status, 403);
    assert.equal(blockedDomainCreate.data.code, 'insufficient_scope');

    const allowedSend = await reqJson('POST', '/api/v1/emails', userASendingKey, {
      from: 'sandbox@varkyro.app',
      to: 'recipient@example.com',
      subject: 'Scoped Send Check',
      html: '<p>Hello from sending_access</p>',
    });
    assert.equal(allowedSend.status, 200);
    userAEmailId = String(allowedSend.data.id);
    assert.equal(allowedSend.data.status, 'Queued (Sandbox)');
  });

  it('renders templates with HTML-escaped variables and dispatches via API', async () => {
    const tplRes = await reqJson('POST', '/api/v1/templates', userAFullKey, {
      name: 'Welcome Code',
      subject: 'Welcome {{user_name}}',
      bodyPreview: 'Activate your account',
      html: '<p>Hello {{user_name}}</p>',
      category: 'transactional',
    });
    assert.equal(tplRes.status, 201);
    const tpl = tplRes.data.template as { id: string; slug: string };
    userATemplateSlug = tpl.slug;

    const sendTpl = await reqJson('POST', '/api/v1/emails', userASendingKey, {
      from: 'sandbox@varkyro.app',
      to: 'newuser@example.com',
      templateId: userATemplateSlug,
      variables: { user_name: '<script>alert(1)</script>' },
    });
    assert.equal(sendTpl.status, 200);
    assert.equal(sendTpl.data.templateId, tpl.id);
    assert.equal(sendTpl.data.subject, 'Welcome &lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('registers domains and webhooks for User A and enforces strict User B isolation', async () => {
    const domRes = await reqJson('POST', '/api/v1/domains', userAFullKey, {
      domainName: 'alice-mail.example.com',
      region: 'us-east-1',
    });
    assert.equal(domRes.status, 201);
    userADomainId = String((domRes.data.domain as { id: string }).id);

    const whkRes = await reqJson('POST', '/api/v1/webhooks', userAFullKey, {
      url: 'https://hooks.example.com/varkyro',
      events: ['email.delivered'],
    });
    assert.equal(whkRes.status, 201);
    userAWebhookId = String((whkRes.data.webhook as { id: string }).id);
    assert.ok(String(whkRes.data.signingSecret).startsWith('whsec_'));

    // User B lists must all be empty / never contain User A resources
    const bEmails = await reqJson('GET', '/api/v1/emails', 'tok-user-b');
    assert.equal((bEmails.data.emails as unknown[]).length, 0);

    const bSingleEmail = await reqJson('GET', `/api/v1/emails/${userAEmailId}`, 'tok-user-b');
    assert.equal(bSingleEmail.status, 404);

    const bDomainDel = await reqJson('DELETE', `/api/v1/domains/${userADomainId}`, 'tok-user-b');
    assert.equal(bDomainDel.status, 404);

    const bKeyRotate = await reqJson(
      'POST',
      `/api/v1/apikeys/${userAFullKeyId}/rotate`,
      'tok-user-b'
    );
    assert.equal(bKeyRotate.status, 404);

    const bWebhookDel = await reqJson('DELETE', `/api/v1/webhooks/${userAWebhookId}`, 'tok-user-b');
    assert.equal(bWebhookDel.status, 404);
  });

  it('logs safe API request metadata without raw HTML bodies or plaintext secrets', async () => {
    const logsRes = await reqJson('GET', '/api/v1/requests?method=POST', userAFullKey);
    assert.equal(logsRes.status, 200);
    const rows = logsRes.data.requests as Array<Record<string, unknown>>;
    assert.ok(rows.length >= 2);
    const serialized = JSON.stringify(rows);
    assert.equal(serialized.includes('Hello from sending_access'), false);
    assert.equal(serialized.includes(userAFullKey), false);
    assert.equal(serialized.includes(userASendingKey), false);

    // User B cannot see User A request history (including User A POST /api/v1/emails)
    const bLogs = await reqJson('GET', '/api/v1/requests', 'tok-user-b');
    assert.equal(bLogs.status, 200);
    const bRows = bLogs.data.requests as Array<Record<string, unknown>>;
    assert.equal(bRows.some((r) => r.ownerId === 'user-a-uid'), false);
    assert.equal(
      bRows.some((r) => r.method === 'POST' && r.endpoint === '/api/v1/emails'),
      false
    );
  });

  it('enforces server-side RBAC on /api/v1/admin/* endpoints', async () => {
    const userAAdmin = await reqJson('GET', '/api/v1/admin/overview', 'tok-user-a');
    assert.equal(userAAdmin.status, 403);
    assert.equal(userAAdmin.data.code, 'admin_required');

    const userARoleMut = await reqJson('POST', '/api/v1/admin/users/u1/role', 'tok-user-a', {
      role: 'admin',
    });
    assert.equal(userARoleMut.status, 403);

    const userASyncHealth = await reqJson('GET', '/api/v1/admin/sync-health', 'tok-user-a');
    assert.equal(userASyncHealth.status, 403);

    const realAdmin = await reqJson('GET', '/api/v1/admin/overview', 'tok-admin');
    assert.equal(realAdmin.status, 200);
    assert.ok(Array.isArray(realAdmin.data.auditLogs));

    const adminSyncHealth = await reqJson('GET', '/api/v1/admin/sync-health', 'tok-admin');
    assert.equal(adminSyncHealth.status, 200);
    assert.ok(adminSyncHealth.data.firestoreSync);
  });

  it('blocks SSRF webhook targets and enforces leak-free OTP cooldown, lockout, expiry, and single-use', async () => {
    const ssrfRes = await reqJson('POST', '/api/v1/webhooks', userAFullKey, {
      url: 'https://127.0.0.1/internal-hook',
      events: ['email.delivered'],
    });
    assert.equal(ssrfRes.status, 400);

    // Spin up local mock SMTP server so OTP email dispatches without leaking code in HTTP JSON
    const capturedBodies: string[] = [];
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      let dataBuf = '';
      socket.write('220 localhost ESMTP VarkyroTest\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (inData) {
          dataBuf += text;
          if (dataBuf.includes('\r\n.\r\n')) {
            capturedBodies.push(dataBuf.split('\r\n.\r\n')[0]);
            inData = false;
            dataBuf = '';
            socket.write('250 2.0.0 Ok: queued\r\n');
          }
          return;
        }
        const upper = text.trim().toUpperCase();
        if (upper.startsWith('EHLO')) {
          socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
        } else if (upper.startsWith('AUTH PLAIN')) {
          socket.write('235 2.7.0 Authentication successful\r\n');
        } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.5 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', () => resolve()));
    const smtpAddr = smtpServer.address();
    assert.ok(smtpAddr && typeof smtpAddr !== 'string');

    const prevSmtpEnv = {
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      SMTP_USER: process.env.SMTP_USER,
      SMTP_PASS: process.env.SMTP_PASS,
      SMTP_ALLOW_INSECURE: process.env.SMTP_ALLOW_INSECURE,
    };
    process.env.SMTP_HOST = '127.0.0.1';
    process.env.SMTP_PORT = String(smtpAddr.port);
    process.env.SMTP_USER = 'otp-test';
    process.env.SMTP_PASS = 'otp-secret';
    process.env.SMTP_ALLOW_INSECURE = 'true';

    // Upgrade test workspace to Starter so live SMTP OTP dispatch is not sandbox-gated
    const prevSub = persistentStore.workspaceSubscriptions['user-a-uid'];
    persistentStore.workspaceSubscriptions['user-a-uid'] = {
      id: 'sub_otp_test',
      ownerId: 'user-a-uid',
      planSlug: 'starter',
      planName: 'Starter',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: 50000,
      emailsUsed: 0,
      dailyLimit: null,
      sandboxUsedToday: 0,
      sandboxUsageDate: new Date().toISOString().slice(0, 10),
      sandboxOnly: false,
      domainsLimit: 5,
      mailboxesLimit: 10,
      storageLimitBytes: 1_000_000_000,
      currentPeriodStartIso: new Date().toISOString(),
      currentPeriodEndIso: new Date(Date.now() + 86400_000 * 30).toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    try {
      // Issue OTP -> NEVER leaks plaintext code or codeHash
      const issued = await reqJson('POST', '/api/v1/mmd/otp/issue', 'tok-user-a', {
        recipient: 'otp-security@example.com',
        channel: 'email',
        purpose: 'login',
      });
      assert.equal(issued.status, 200);
      assert.equal('code' in issued.data, false);
      assert.equal('codeHash' in issued.data, false);
      assert.equal('salt' in issued.data, false);
      const otpId = String(issued.data.id);

      // Listing endpoint must also never expose code or codeHash
      const listed = await reqJson('GET', '/api/v1/mmd/otp', 'tok-user-a');
      assert.equal(listed.status, 200);
      const serializedOtp = JSON.stringify(listed.data);
      assert.equal(serializedOtp.includes('codeHash'), false);

      // Extract real 6-digit OTP code from captured SMTP MIME email
      assert.ok(capturedBodies.length >= 1);
      const codeMatch = capturedBodies[0].match(/one-time verification code is (\d{6})/);
      assert.ok(codeMatch && codeMatch[1]);
      const deliveredCode = codeMatch[1];

      // Immediate resend hits 429 cooldown
      const resend = await reqJson('POST', '/api/v1/mmd/otp/issue', 'tok-user-a', {
        recipient: 'otp-security@example.com',
        channel: 'email',
        purpose: 'login',
      });
      assert.equal(resend.status, 429);

      // Wrong code decrements attemptsRemaining
      const wrongTry = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
        otpId,
        code: '000000',
      });
      assert.equal(wrongTry.status, 400);
      assert.equal(wrongTry.data.verified, false);
      assert.equal(wrongTry.data.attemptsRemaining, 4);

      // Verify valid OTP once -> 200
      const verifyOk = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
        otpId,
        code: deliveredCode,
      });
      assert.equal(verifyOk.status, 200);
      assert.equal(verifyOk.data.verified, true);
      assert.equal(verifyOk.data.status, 'Verified');

      // Replay same OTP challenge -> 409 single-use blocked
      const replay = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
        otpId,
        code: deliveredCode,
      });
      assert.equal(replay.status, 409);

      // Lockout after 5 bad attempts on a second challenge
      const issuedLock = await reqJson('POST', '/api/v1/mmd/otp/issue', 'tok-user-a', {
        recipient: 'otp-lockout@example.com',
        channel: 'email',
        purpose: 'verification',
      });
      assert.equal(issuedLock.status, 200);
      const lockOtpId = String(issuedLock.data.id);
      for (let i = 0; i < 5; i += 1) {
        const bad = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
          otpId: lockOtpId,
          code: '999999',
        });
        assert.equal(bad.status, 400);
      }
      const lockedRes = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
        otpId: lockOtpId,
        code: '999999',
      });
      assert.equal(lockedRes.status, 429);

      // Expired challenge returns 410
      const issuedExp = await reqJson('POST', '/api/v1/mmd/otp/issue', 'tok-user-a', {
        recipient: 'otp-expired@example.com',
        channel: 'email',
        purpose: 'action',
      });
      assert.equal(issuedExp.status, 200);
      const expChallenge = persistentStore.otpChallenges.find((c) => c.id === issuedExp.data.id);
      assert.ok(expChallenge);
      expChallenge.expiresAtIso = new Date(Date.now() - 60_000).toISOString();
      const expRes = await reqJson('POST', '/api/v1/mmd/otp/verify', 'tok-user-a', {
        otpId: String(issuedExp.data.id),
        code: '123456',
      });
      assert.equal(expRes.status, 410);
    } finally {
      if (prevSub) persistentStore.workspaceSubscriptions['user-a-uid'] = prevSub;
      else delete persistentStore.workspaceSubscriptions['user-a-uid'];
      for (const [k, v] of Object.entries(prevSmtpEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
    }

    // Workspace JSON export includes isolated owner records
    const exported = await reqJson('GET', '/api/v1/workspace/export', 'tok-user-a');
    assert.equal(exported.status, 200);
    assert.equal(exported.data.ownerId, 'user-a-uid');
  });
});
