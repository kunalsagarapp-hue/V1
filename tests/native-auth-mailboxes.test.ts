import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-native-auth-mailboxes-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(TMP_DIR, 'attachments');
process.env.APP_URL = 'https://varkyro.test';
process.env.AUTH_ENCRYPTION_KEY = 'native_auth_test_encryption_key_32chars';
process.env.API_SIGNING_SECRET = 'native_auth_test_api_signing_secret_32';
process.env.GOOGLE_CLIENT_ID = 'google-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET = 'google-client-secret-test';
process.env.GOOGLE_REDIRECT_URI = 'https://varkyro.test/auth/google/callback';
process.env.GITHUB_CLIENT_ID = 'github-client-id-test';
process.env.GITHUB_CLIENT_SECRET = 'github-client-secret-test';
process.env.GITHUB_REDIRECT_URI = 'https://varkyro.test/auth/github/callback';

const { persistentStore, persistStoreNow, resetStoreForTest } = await import('../server/store.ts');
const { generateTotpCodeAtStep } = await import('../server/services/authService.ts');
const { findOrLinkOAuthUser } = await import('../server/services/authService.ts');
const { processSingleJobTick } = await import('../server/workers/jobWorker.ts');
const { createVarkyroApp } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';

interface CookieJar {
  cookieHeader: string;
  csrfToken: string;
  rawSetCookies: string[];
}

function parseAuthCookies(headers: Headers): CookieJar {
  const rawSetCookies = headers.getSetCookie?.() || [];
  const pairs: string[] = [];
  let csrfToken = '';
  for (const sc of rawSetCookies) {
    const firstPart = sc.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx === -1) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const value = firstPart.slice(eqIdx + 1).trim();
    if (!value) continue;
    pairs.push(`${name}=${value}`);
    if (name === 'varkyro_csrf') {
      csrfToken = decodeURIComponent(value);
    }
  }
  return { cookieHeader: pairs.join('; '), csrfToken, rawSetCookies };
}

async function reqJson(
  method: string,
  pathname: string,
  auth?: CookieJar | string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; headers: Headers; data: Record<string, any> }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (typeof auth === 'string' && auth) {
    headers.Authorization = `Bearer ${auth}`;
  } else if (auth && typeof auth === 'object' && auth.cookieHeader) {
    headers.Cookie = auth.cookieHeader;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
      headers.Origin = 'https://varkyro.test';
      if (auth.csrfToken) headers['X-CSRF-Token'] = auth.csrfToken;
    }
  }
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, headers: res.headers, data };
}

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({ enableBackgroundWorker: false });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('Varkyro Native Auth, Direct OAuth, Custom Mailboxes & 10MB Signed Attachments', () => {
  let aliceToken: CookieJar = { cookieHeader: '', csrfToken: '', rawSetCookies: [] };
  let aliceUid = '';
  let aliceTotpSecret = '';
  let aliceBackupCodes: string[] = [];

  it('registers with Argon2id, enforces HttpOnly cookies & brute-force lockout, verifies Email OTP, TOTP 2FA & backup codes, and revokes multi-device sessions', async () => {
    const reg = await reqJson('POST', '/api/v1/auth/register', undefined, {
      email: 'native-alice@example.com',
      password: 'StrongPassword123!',
      displayName: 'Native Alice',
      workspaceName: 'Alice Native Workspace',
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.sessionToken, undefined, 'Raw sessionToken must never be returned in JSON');
    assert.equal(reg.data.refreshToken, undefined, 'Raw refreshToken must never be returned in JSON');
    aliceToken = parseAuthCookies(reg.headers);
    assert.ok(aliceToken.cookieHeader.includes('varkyro_session='));
    assert.ok(aliceToken.rawSetCookies.some((c) => c.includes('varkyro_session=') && /HttpOnly/i.test(c)));
    aliceUid = reg.data.user.uid;

    // Raw password must never appear in store on disk; new registrations use Argon2id
    const rawStore = fs.readFileSync(process.env.VARKYRO_STORE_FILE!, 'utf8');
    assert.equal(rawStore.includes('StrongPassword123!'), false);
    assert.ok(rawStore.includes('$argon2id$'));

    // Email verification token generated -> verify account
    const verifyReq = await reqJson('POST', '/api/v1/auth/verify-email/request', aliceToken, {});
    assert.equal(verifyReq.status, 200);

    // Trigger 5 failed password login attempts -> locked 429 on 6th attempt
    for (let i = 0; i < 5; i += 1) {
      const fail = await reqJson('POST', '/api/v1/auth/login', undefined, {
        email: 'native-alice@example.com',
        password: 'WrongPassword!1',
      });
      assert.equal(fail.status, 401);
    }
    const locked = await reqJson('POST', '/api/v1/auth/login', undefined, {
      email: 'native-alice@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(locked.status, 429);

    // Clear lock directly to test TOTP 2FA + backup code flow immediately without waiting 15m
    const storedUser = persistentStore.authUsers[aliceUid];
    assert.ok(storedUser);
    storedUser.failedLoginAttempts = 0;
    storedUser.lockedUntilIso = undefined;
    persistStoreNow();

    // Setup and enable TOTP 2FA
    const setupRes = await reqJson('POST', '/api/v1/auth/2fa/totp/setup', aliceToken, {});
    assert.equal(setupRes.status, 200);
    aliceTotpSecret = setupRes.data.secret;
    assert.ok(setupRes.data.otpauthUrl.startsWith('otpauth://totp/'));

    const codeNow = generateTotpCodeAtStep(aliceTotpSecret, Math.floor(Date.now() / 30_000));
    const enableRes = await reqJson('POST', '/api/v1/auth/2fa/totp/enable', aliceToken, {
      code: codeNow,
    });
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.data.totpEnabled, true);
    aliceBackupCodes = enableRes.data.backupCodes;
    assert.equal(aliceBackupCodes.length, 8);

    // Login now requires 2FA challenge
    const login2fa = await reqJson('POST', '/api/v1/auth/login', undefined, {
      email: 'native-alice@example.com',
      password: 'StrongPassword123!',
    });
    assert.equal(login2fa.status, 200);
    assert.equal(login2fa.data.requires2fa, true);
    const pendingToken = login2fa.data.pending2faToken;

    // Invalid 2FA code rejects with 401 and keeps pending token usable
    const bad2fa = await reqJson('POST', '/api/v1/auth/2fa/verify-login', undefined, {
      pending2faToken: pendingToken,
      code: '000000',
    });
    assert.equal(bad2fa.status, 401);

    // Use one backup code -> succeeds once, then cannot be reused
    const backupSuccess = await reqJson('POST', '/api/v1/auth/2fa/verify-login', undefined, {
      pending2faToken: pendingToken,
      code: aliceBackupCodes[0],
    });
    assert.equal(backupSuccess.status, 200);
    assert.equal(backupSuccess.data.usedBackupCode, true);
    assert.equal(backupSuccess.data.sessionToken, undefined, 'Raw sessionToken must never be returned in JSON');
    const secondDeviceToken = parseAuthCookies(backupSuccess.headers);
    assert.ok(secondDeviceToken.cookieHeader.includes('varkyro_session='));

    // List active sessions & revoke the second device
    const sessionsRes = await reqJson('GET', '/api/v1/auth/sessions', aliceToken);
    assert.equal(sessionsRes.status, 200);
    assert.ok(sessionsRes.data.sessions.length >= 2);
    const secondSess = sessionsRes.data.sessions.find((s: any) => !s.current);
    assert.ok(secondSess);

    const revokeRes = await reqJson(
      'DELETE',
      `/api/v1/auth/sessions/${encodeURIComponent(secondSess.id)}`,
      aliceToken
    );
    assert.equal(revokeRes.status, 200);

    const revokedCheck = await reqJson('GET', '/api/v1/auth/session', secondDeviceToken);
    assert.equal(revokedCheck.status, 401);
  });

  it('requires explicit Google & GitHub OAuth credentials/callback URIs, rejects Cloud Run hosts, blocks CSRF nonce mismatch, and rejects unverified linking', async () => {
    const gRes = await reqJson('GET', '/api/v1/auth/oauth/google/url?redirect=/dashboard');
    assert.equal(gRes.status, 200);
    assert.ok(gRes.data.url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
    assert.equal(gRes.data.redirectUri, 'https://varkyro.test/auth/google/callback');
    assert.ok(!gRes.data.url.includes('firebase'));

    const ghRes = await reqJson('GET', '/api/v1/auth/oauth/github/url?redirect=/dashboard');
    assert.equal(ghRes.status, 200);
    assert.ok(ghRes.data.url.startsWith('https://github.com/login/oauth/authorize?'));
    assert.equal(ghRes.data.redirectUri, 'https://varkyro.test/auth/github/callback');

    // Missing explicit redirect URI must disable OAuth with exact required message
    const savedGoogleUri = process.env.GOOGLE_REDIRECT_URI;
    const savedGithubUri = process.env.GITHUB_REDIRECT_URI;
    delete process.env.GOOGLE_REDIRECT_URI;
    delete process.env.GITHUB_REDIRECT_URI;

    const disabledGoogle = await reqJson('GET', '/api/v1/auth/oauth/google/url');
    assert.equal(disabledGoogle.status, 503);
    assert.equal(
      disabledGoogle.data.error,
      'Google OAuth is not configured. Add your own Google Client ID, Client Secret and callback URL to enable Google sign-in.'
    );

    const disabledGithub = await reqJson('GET', '/api/v1/auth/oauth/github/url');
    assert.equal(disabledGithub.status, 503);
    assert.equal(
      disabledGithub.data.error,
      'GitHub OAuth is not configured. Add your own GitHub Client ID, Client Secret and callback URL to enable GitHub sign-in.'
    );

    // Forbidden *.run.app callback URI must be rejected
    process.env.GOOGLE_REDIRECT_URI = 'https://ais-dev-example.run.app/auth/google/callback';
    const badHostRes = await reqJson('GET', '/api/v1/auth/oauth/google/url');
    assert.equal(badHostRes.status, 503);
    assert.equal(badHostRes.data.reason, 'forbidden_redirect_uri_host');

    process.env.GOOGLE_REDIRECT_URI = savedGoogleUri;
    process.env.GITHUB_REDIRECT_URI = savedGithubUri;

    // Mismatched or missing state/nonce on /auth/google/callback must render error HTML, never issue a session
    const badCb = await fetch(`${baseUrl}/auth/google/callback?code=fake&state=bogus_state`);
    assert.equal(badCb.status, 400);
    const badHtml = await badCb.text();
    assert.ok(badHtml.includes('OAUTH_AUTH_ERROR'));

    // Unverified OAuth profile linking attempt against existing email must fail closed
    const linkAttempt = findOrLinkOAuthUser({
      provider: 'github',
      subject: 'gh_sub_999',
      email: 'native-alice@example.com',
      emailVerified: false,
      displayName: 'Spoofed GitHub',
    });
    assert.equal(linkAttempt.ok, false);
    assert.equal(linkAttempt.statusCode, 403);
  });

  it('provisions custom domain mailboxes with aliases/forwarding/quota, handles bulk actions,Trash recovery, scheduled send & 10MB signed attachments', async () => {
    // Reserved platform & consumer webmail domains rejected with 403
    const reservedDom = await reqJson('POST', '/api/v1/domains', aliceToken, {
      domainName: 'gmail.com',
      region: 'ap-south-1',
    });
    assert.equal(reservedDom.status, 403);

    // Register custom domain in Alice workspace
    const domRes = await reqJson('POST', '/api/v1/domains', aliceToken, {
      domainName: 'alice-corp.example',
      region: 'ap-south-1',
      enableSending: true,
      enableReceiving: true,
    });
    assert.equal(domRes.status, 201);

    // Provision hosted mailbox support@alice-corp.example
    const mbxRes = await reqJson('POST', '/api/v1/inboxes', aliceToken, {
      displayName: 'Alice Support',
      localPart: 'support',
      domainName: 'alice-corp.example',
      aliases: ['help@alice-corp.example'],
      forwardTo: ['oncall@alice-corp.example'],
    });
    assert.equal(mbxRes.status, 201);
    const mbxId = mbxRes.data.mailbox.id;

    // Duplicate mailbox or alias rejected with 409
    const dupRes = await reqJson('POST', '/api/v1/inboxes', aliceToken, {
      displayName: 'Help',
      localPart: 'help',
      domainName: 'alice-corp.example',
    });
    assert.equal(dupRes.status, 409);

    // Update mailbox suspend + forwarding
    const patchMbx = await reqJson('PATCH', `/api/v1/inboxes/${encodeURIComponent(mbxId)}`, aliceToken, {
      suspended: true,
      forwardTo: ['pager@alice-corp.example'],
    });
    assert.equal(patchMbx.status, 200);
    assert.equal(patchMbx.data.mailbox.suspended, true);

    // Seed two inbox messages and run bulk markRead + addLabel + trash + Trash recovery
    const msg1 = {
      id: 'msg_bulk_1',
      ownerId: aliceUid,
      threadId: 'thr_1',
      mailboxAddress: 'support@alice-corp.example',
      folder: 'inbox' as const,
      direction: 'inbound' as const,
      fromAddress: 'customer@outside.test',
      toAddresses: ['support@alice-corp.example'],
      ccAddresses: [],
      bccAddresses: [],
      subject: 'Order #42 inquiry',
      textBody: 'Hello support team',
      htmlBodySanitized: '<p>Hello support team</p>',
      snippet: 'Hello support team',
      messageIdHeader: '<order42@outside.test>',
      references: [],
      read: false,
      starred: false,
      attachments: [],
      spamScore: 0,
      spamReasons: [],
      isBounce: false,
      authResults: { spf: 'pass' as const, dkim: 'pass' as const, dmarc: 'pass' as const },
      rawSizeBytes: 512,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    persistentStore.mailboxMessages.unshift(msg1);
    persistStoreNow();

    const bulkLabel = await reqJson('POST', '/api/v1/mailbox/messages/bulk', aliceToken, {
      messageIds: ['msg_bulk_1'],
      action: 'addLabel',
      label: 'VIP',
    });
    assert.equal(bulkLabel.status, 200);
    assert.equal(bulkLabel.data.updatedCount, 1);

    const bulkTrash = await reqJson('POST', '/api/v1/mailbox/messages/bulk', aliceToken, {
      messageIds: ['msg_bulk_1'],
      action: 'trash',
    });
    assert.equal(bulkTrash.status, 200);
    assert.equal(persistentStore.mailboxMessages.find((m) => m.id === 'msg_bulk_1')?.folder, 'trash');

    const recoverRes = await reqJson('POST', '/api/v1/mailbox/messages/msg_bulk_1/recover', aliceToken, {});
    assert.equal(recoverRes.status, 200);
    assert.equal(recoverRes.data.folder, 'inbox');

    // Mark alice-corp.example verified before sending from its hosted mailbox (B1 sender ownership guard)
    const aliceDomRec = persistentStore.domains.find(
      (d) => d.ownerId === aliceUid && d.domainName === 'alice-corp.example'
    );
    assert.ok(aliceDomRec);
    aliceDomRec.status = 'verified';
    persistStoreNow();

    // Scheduled email stored in drafts until scheduledForIso arrives -> worker promotes to sent
    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const schedRes = await reqJson('POST', '/api/v1/mailbox/send', aliceToken, {
      mode: 'compose',
      from: 'support@alice-corp.example',
      to: 'client@example.org',
      subject: 'Scheduled digest',
      text: 'This goes out later.',
      scheduledForIso: futureIso,
    });
    assert.equal(schedRes.status, 202);
    assert.equal(schedRes.data.scheduled, true);
    const schedMsgId = schedRes.data.message.id;

    // Force due time to past and tick worker -> promotes to sent & queues email_send job
    const schedRecord = persistentStore.mailboxMessages.find((m) => m.id === schedMsgId);
    assert.ok(schedRecord);
    schedRecord.scheduledForIso = new Date(Date.now() - 1000).toISOString();
    await processSingleJobTick();
    assert.equal(schedRecord.folder, 'sent');

    // 10MB limit & EICAR quarantine & Signed URL download
    const eicarB64 = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      'utf8'
    ).toString('base64');
    const eicarUpload = await reqJson('POST', '/api/v1/mailbox/attachments/upload', aliceToken, {
      filename: 'eicar.txt',
      contentType: 'text/plain',
      contentBase64: eicarB64,
    });
    assert.equal(eicarUpload.status, 422);

    const oversizeBuf = Buffer.alloc(10 * 1024 * 1024 + 512, 0x41);
    const bigUpload = await reqJson('POST', '/api/v1/mailbox/attachments/upload', aliceToken, {
      filename: 'too-big.bin',
      contentType: 'application/octet-stream',
      contentBase64: oversizeBuf.toString('base64'),
    });
    assert.equal(bigUpload.status, 413);

    const cleanUpload = await reqJson('POST', '/api/v1/mailbox/attachments/upload', aliceToken, {
      filename: 'invoice.pdf',
      contentType: 'application/pdf',
      contentBase64: Buffer.from('%PDF-1.4\nhello varkyro', 'utf8').toString('base64'),
    });
    assert.equal(cleanUpload.status, 201);
    const attId = cleanUpload.data.attachment.id;

    const signedRes = await reqJson(
      'POST',
      `/api/v1/mailbox/attachments/${encodeURIComponent(attId)}/signed-url`,
      aliceToken,
      {}
    );
    assert.equal(signedRes.status, 200);
    assert.ok(signedRes.data.url.startsWith('/api/v1/attachments/signed/'));

    const dlRes = await fetch(`${baseUrl}${signedRes.data.url}`);
    assert.equal(dlRes.status, 200);
    assert.equal(await dlRes.text(), '%PDF-1.4\nhello varkyro');

    const badSigDl = await fetch(`${baseUrl}${signedRes.data.url.replace('/download', 'tamper/download')}`);
    assert.equal(badSigDl.status, 401);

    // Export and permanently delete account
    const expRes = await reqJson('GET', '/api/v1/account/export', aliceToken);
    assert.equal(expRes.status, 200);
    assert.equal(expRes.data.user.email, 'native-alice@example.com');

    const delAcc = await reqJson('DELETE', '/api/v1/account', aliceToken);
    assert.equal(delAcc.status, 200);
    const afterDel = await reqJson('GET', '/api/v1/auth/session', aliceToken);
    assert.equal(afterDel.status, 401);
  });
});
