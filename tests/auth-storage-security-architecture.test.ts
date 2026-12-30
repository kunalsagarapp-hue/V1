import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-auth-sec-arch-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(TMP_DIR, 'attachments');
process.env.APP_URL = 'https://app.varkyro-sec.test';
process.env.AUTH_ENCRYPTION_KEY = 'auth_sec_arch_test_encryption_key_32b';
process.env.API_SIGNING_SECRET = 'auth_sec_arch_test_api_signing_secret_32';
process.env.ADMIN_EMAILS = 'admin-sec@varkyro-sec.test';
// Use fast test parameters only in unit tests; production defaults are 65536 KiB / 3 iterations
process.env.ARGON2_MEMORY_COST = '19456';
process.env.ARGON2_TIME_COST = '2';

const { persistentStore, persistStoreNow, reloadStoreFromDisk, resetStoreForTest } = await import(
  '../server/store.ts'
);
const {
  hashPasswordScrypt,
  isArgon2idHash,
  issueAuthActionToken,
  resetAuthActionRateLimitsForTest,
  sha256Hex,
} = await import('../server/services/authService.ts');
const { sanitizeEmailHtml } = await import('../server/inbound/mimeParser.ts');
const { createVarkyroApp } = await import('../server.ts');

let server: http.Server;
let baseUrl = '';

interface AuthJar {
  cookies: Record<string, string>;
  rawSetCookies: string[];
  header: (includeRefresh?: boolean) => string;
  csrf: () => string;
}

function makeJar(): AuthJar {
  const cookies: Record<string, string> = {};
  const rawSetCookies: string[] = [];
  return {
    cookies,
    rawSetCookies,
    header(includeRefresh = true) {
      return Object.entries(cookies)
        .filter(([k, v]) => Boolean(v) && (includeRefresh || k !== 'varkyro_refresh'))
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    },
    csrf() {
      return cookies.varkyro_csrf ? decodeURIComponent(cookies.varkyro_csrf) : '';
    },
  };
}

function updateJar(jar: AuthJar, headers: Headers): void {
  const setCookies = headers.getSetCookie?.() || [];
  jar.rawSetCookies.push(...setCookies);
  for (const sc of setCookies) {
    const first = sc.split(';')[0] || '';
    const eq = first.indexOf('=');
    if (eq === -1) continue;
    const name = first.slice(0, eq).trim();
    const val = first.slice(eq + 1).trim();
    if (!val || /Max-Age=0\b/i.test(sc)) {
      delete jar.cookies[name];
    } else {
      jar.cookies[name] = val;
    }
  }
}

async function reqApi(
  method: string,
  pathname: string,
  opts?: {
    jar?: AuthJar;
    body?: unknown;
    origin?: string | null;
    csrf?: string | null;
    proto?: 'http' | 'https';
    includeRefreshCookie?: boolean;
    extraHeaders?: Record<string, string>;
  }
): Promise<{ status: number; headers: Headers; data: Record<string, any>; text: string }> {
  const headers: Record<string, string> = { ...(opts?.extraHeaders || {}) };
  if (opts?.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (opts?.proto === 'https') {
    headers['X-Forwarded-Proto'] = 'https';
  }
  if (opts?.jar) {
    const cookieStr = opts.jar.header(opts.includeRefreshCookie !== false);
    if (cookieStr) headers.Cookie = cookieStr;
  }
  if (opts?.origin !== undefined) {
    if (opts.origin !== null) headers.Origin = opts.origin;
  } else if (opts?.jar && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    headers.Origin = 'https://app.varkyro-sec.test';
  }
  if (opts?.csrf !== undefined) {
    if (opts.csrf !== null) headers['X-CSRF-Token'] = opts.csrf;
  } else if (opts?.jar && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    const token = opts.jar.csrf();
    if (token) headers['X-CSRF-Token'] = token;
  }

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    data = JSON.parse(text) as Record<string, any>;
  } catch {
    data = {};
  }
  return { status: res.status, headers: res.headers, data, text };
}

before(async () => {
  resetStoreForTest();
  resetAuthActionRateLimitsForTest();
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

describe('VARKYRO Final Auth Storage & Security Architecture', () => {
  it('sets HttpOnly, Secure, SameSite=None, Partitioned cookies on HTTPS and never leaks raw tokens in JSON', async () => {
    const jar = makeJar();
    const reg = await reqApi('POST', '/api/v1/auth/register', {
      proto: 'https',
      body: {
        email: 'cookie-sec@varkyro-sec.test',
        password: 'UltraStrongPassword!99',
        displayName: 'Cookie Sec',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.sessionToken, undefined, 'No raw sessionToken in register JSON');
    assert.equal(reg.data.refreshToken, undefined, 'No raw refreshToken in register JSON');
    assert.equal(reg.data.token, undefined, 'No raw token in register JSON');

    updateJar(jar, reg.headers);
    const sessionCookie = jar.rawSetCookies.find((c) => c.startsWith('varkyro_session='));
    const refreshCookie = jar.rawSetCookies.find((c) => c.startsWith('varkyro_refresh='));
    const csrfCookie = jar.rawSetCookies.find((c) => c.startsWith('varkyro_csrf='));

    assert.ok(sessionCookie, 'Missing varkyro_session cookie');
    assert.ok(refreshCookie, 'Missing varkyro_refresh cookie');
    assert.ok(csrfCookie, 'Missing varkyro_csrf cookie');

    // Session & refresh cookies must be HttpOnly, Secure, SameSite=None, Partitioned on HTTPS
    for (const c of [sessionCookie, refreshCookie]) {
      assert.match(c, /HttpOnly/i);
      assert.match(c, /Secure/i);
      assert.match(c, /SameSite=None/i);
      assert.match(c, /Partitioned/i);
    }
    // Refresh cookie scoped strictly to /api/v1/auth
    assert.match(refreshCookie, /Path=\/api\/v1\/auth/i);
    // CSRF cookie must NOT be HttpOnly so frontend double-submit header can read it
    assert.doesNotMatch(csrfCookie, /HttpOnly/i);
    assert.match(csrfCookie, /Secure/i);

    // Local HTTP (when APP_URL is http://) uses SameSite=Lax without Secure rejection in dev
    const savedAppUrl = process.env.APP_URL;
    process.env.APP_URL = 'http://localhost:3000';
    try {
      const httpLogin = await reqApi('POST', '/api/v1/auth/login', {
        proto: 'http',
        body: {
          email: 'cookie-sec@varkyro-sec.test',
          password: 'UltraStrongPassword!99',
        },
      });
      assert.equal(httpLogin.status, 200);
      assert.equal(httpLogin.data.sessionToken, undefined);
      assert.equal(httpLogin.data.refreshToken, undefined);
      const httpSessionCookie = (httpLogin.headers.getSetCookie?.() || []).find((c) =>
        c.startsWith('varkyro_session=')
      );
      assert.ok(httpSessionCookie);
      assert.match(httpSessionCookie, /HttpOnly/i);
      assert.match(httpSessionCookie, /SameSite=Lax/i);
    } finally {
      process.env.APP_URL = savedAppUrl;
    }

    // Raw session/refresh tokens must NEVER appear in DB/store file on disk
    const rawAccess = jar.cookies.varkyro_session;
    const rawRefresh = jar.cookies.varkyro_refresh;
    const rawStore = fs.readFileSync(process.env.VARKYRO_STORE_FILE!, 'utf8');
    assert.equal(rawStore.includes(rawAccess), false, 'Raw access token leaked into store!');
    assert.equal(rawStore.includes(rawRefresh), false, 'Raw refresh token leaked into store!');
    assert.equal(rawStore.includes('UltraStrongPassword!99'), false, 'Plaintext password leaked!');
    assert.ok(rawStore.includes(sha256Hex(rawAccess)), 'Hashed access token missing in store');
    assert.ok(rawStore.includes(sha256Hex(rawRefresh)), 'Hashed refresh token missing in store');
  });

  it('prevents browser JS token storage and purges legacy localStorage/sessionStorage keys', () => {
    const authClientSrc = fs.readFileSync(path.resolve('src/lib/authClient.ts'), 'utf8');
    const dataServiceSrc = fs.readFileSync(path.resolve('src/lib/dataService.ts'), 'utf8');
    const oauthServiceSrc = fs.readFileSync(path.resolve('server/services/oauthService.ts'), 'utf8');

    // Never persist auth tokens into localStorage/sessionStorage (non-token UI hint varkyro_last_provider is allowed)
    assert.doesNotMatch(authClientSrc, /localStorage\.setItem\s*\(\s*SESSION_TOKEN_KEY/);
    assert.doesNotMatch(authClientSrc, /localStorage\.setItem\s*\([^)]*token/i);
    assert.doesNotMatch(authClientSrc, /sessionStorage\.setItem\s*\(/);
    assert.doesNotMatch(dataServiceSrc, /localStorage\.setItem\s*\(\s*SESSION_STORAGE_KEY/);
    // OAuth callback postMessage must never emit sessionToken
    assert.doesNotMatch(oauthServiceSrc, /sessionToken:\s*sessionToken/);
    // Legacy keys are explicitly purged
    assert.ok(authClientSrc.includes('removeItem(SESSION_TOKEN_KEY)'));
    assert.ok(dataServiceSrc.includes('removeItem(SESSION_STORAGE_KEY)'));
  });

  it('supports Argon2id hashing and transparently upgrades legacy scrypt hashes upon login', async () => {
    const reg = await reqApi('POST', '/api/v1/auth/register', {
      body: {
        email: 'legacy-upgrade@varkyro-sec.test',
        password: 'MigrationPassword!2026',
      },
    });
    assert.equal(reg.status, 201);
    const uid = String(reg.data.user.uid);
    const user = persistentStore.authUsers[uid];
    assert.ok(user);
    assert.equal(isArgon2idHash(user.passwordHash || ''), true, 'New user must use Argon2id');

    // Downgrade stored hash to legacy scrypt format to simulate pre-migration DB row
    user.passwordHash = hashPasswordScrypt('MigrationPassword!2026');
    persistStoreNow();
    assert.equal(user.passwordHash.startsWith('scrypt$'), true);

    // Wrong password must fail and NOT upgrade
    const badLogin = await reqApi('POST', '/api/v1/auth/login', {
      body: { email: 'legacy-upgrade@varkyro-sec.test', password: 'WrongPassword!1' },
    });
    assert.equal(badLogin.status, 401);
    assert.equal(persistentStore.authUsers[uid].passwordHash?.startsWith('scrypt$'), true);

    // Valid password succeeds and transparently upgrades hash to Argon2id
    const goodLogin = await reqApi('POST', '/api/v1/auth/login', {
      body: { email: 'legacy-upgrade@varkyro-sec.test', password: 'MigrationPassword!2026' },
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(
      isArgon2idHash(persistentStore.authUsers[uid].passwordHash || ''),
      true,
      'Legacy scrypt hash must be upgraded to Argon2id after valid login'
    );
  });

  it('rotates refresh tokens, detects token reuse by revoking the whole family, enforces expiry, and persists across restart', async () => {
    const jar = makeJar();
    const login = await reqApi('POST', '/api/v1/auth/login', {
      proto: 'https',
      body: {
        email: 'cookie-sec@varkyro-sec.test',
        password: 'UltraStrongPassword!99',
      },
    });
    assert.equal(login.status, 200);
    updateJar(jar, login.headers);
    const initialAccess = jar.cookies.varkyro_session;
    const initialRefresh = jar.cookies.varkyro_refresh;
    assert.ok(initialAccess && initialRefresh);

    // Reload store from disk to simulate server restart — session MUST survive
    const reloaded = reloadStoreFromDisk();
    assert.equal(reloaded.ok, true);
    const afterRestart = await reqApi('GET', '/api/v1/auth/session', { jar });
    assert.equal(afterRestart.status, 200);

    // Expire access session while keeping refresh valid -> GET /session returns 401, POST /refresh rotates both
    const sessionRecord = Object.values(persistentStore.userSessions).find(
      (s) => s.tokenHash === sha256Hex(initialAccess)
    );
    assert.ok(sessionRecord);
    sessionRecord.accessExpiresAtIso = new Date(Date.now() - 5_000).toISOString();
    persistStoreNow();

    const expiredAccessCheck = await reqApi('GET', '/api/v1/auth/session', { jar });
    assert.equal(expiredAccessCheck.status, 401, 'Expired access token must be rejected');

    const refreshRes = await reqApi('POST', '/api/v1/auth/refresh', {
      jar,
      proto: 'https',
    });
    assert.equal(refreshRes.status, 200);
    assert.equal(refreshRes.data.sessionToken, undefined, 'Refresh JSON must never include raw sessionToken');
    assert.equal(refreshRes.data.refreshToken, undefined, 'Refresh JSON must never include raw refreshToken');
    updateJar(jar, refreshRes.headers);

    const rotatedAccess = jar.cookies.varkyro_session;
    const rotatedRefresh = jar.cookies.varkyro_refresh;
    assert.notEqual(rotatedAccess, initialAccess, 'Access token must rotate');
    assert.notEqual(rotatedRefresh, initialRefresh, 'Refresh token must rotate');

    const afterRefreshCheck = await reqApi('GET', '/api/v1/auth/session', { jar });
    assert.equal(afterRefreshCheck.status, 200, 'Rotated access cookie must authenticate');

    // Reuse detection: replaying the old refresh token MUST revoke the entire family!
    const replayJar = makeJar();
    replayJar.cookies.varkyro_refresh = initialRefresh;
    replayJar.cookies.varkyro_csrf = jar.cookies.varkyro_csrf;
    const reuseRes = await reqApi('POST', '/api/v1/auth/refresh', {
      jar: replayJar,
      proto: 'https',
    });
    assert.equal(reuseRes.status, 401);
    assert.equal(reuseRes.data.code, 'refresh_token_reuse_detected');

    // Even the newly rotated access cookie MUST now be dead
    const afterReuseCheck = await reqApi('GET', '/api/v1/auth/session', { jar });
    assert.equal(afterReuseCheck.status, 401, 'Token reuse must revoke the entire session family');
  });

  it('enforces single-use hashed password reset tokens, revokes all sessions, and supports logout-all', async () => {
    const dev1 = makeJar();
    const dev2 = makeJar();
    const l1 = await reqApi('POST', '/api/v1/auth/login', {
      body: { email: 'cookie-sec@varkyro-sec.test', password: 'UltraStrongPassword!99' },
    });
    const l2 = await reqApi('POST', '/api/v1/auth/login', {
      body: { email: 'cookie-sec@varkyro-sec.test', password: 'UltraStrongPassword!99' },
    });
    assert.equal(l1.status, 200);
    assert.equal(l2.status, 200);
    updateJar(dev1, l1.headers);
    updateJar(dev2, l2.headers);

    // Issue password reset token & verify ONLY its hash is stored
    const uid = String(l1.data.user.uid);
    const userRec = persistentStore.authUsers[uid];
    assert.ok(userRec);
    const { rawToken } = issueAuthActionToken({
      user: userRec,
      purpose: 'password_reset',
      ttlMs: 10 * 60 * 1000,
    });
    const rawStore = fs.readFileSync(process.env.VARKYRO_STORE_FILE!, 'utf8');
    assert.equal(rawStore.includes(rawToken), false, 'Raw reset token must never be persisted');
    assert.ok(rawStore.includes(sha256Hex(rawToken)), 'Hashed reset token must be persisted');

    // First reset succeeds and revokes all active sessions + clears cookies
    const reset1 = await reqApi('POST', '/api/v1/auth/reset-password', {
      jar: dev1,
      body: { token: rawToken, newPassword: 'BrandNewStrongPassword!2027' },
    });
    assert.equal(reset1.status, 200);
    assert.equal(reset1.data.sessionToken, undefined);

    // Both devices must now be signed out
    assert.equal((await reqApi('GET', '/api/v1/auth/session', { jar: dev1 })).status, 401);
    assert.equal((await reqApi('GET', '/api/v1/auth/session', { jar: dev2 })).status, 401);

    // Reusing reset token must fail
    const reset2 = await reqApi('POST', '/api/v1/auth/reset-password', {
      body: { token: rawToken, newPassword: 'AnotherPassword!2028' },
    });
    assert.equal(reset2.status, 400);

    // Expired reset token must fail
    const { rawToken: expiredToken, record: expiredRec } = issueAuthActionToken({
      user: userRec,
      purpose: 'password_reset',
      ttlMs: 10_000,
    });
    expiredRec.expiresAtIso = new Date(Date.now() - 1000).toISOString();
    persistStoreNow();
    const resetExpired = await reqApi('POST', '/api/v1/auth/reset-password', {
      body: { token: expiredToken, newPassword: 'ExpiredAttemptPassword!1' },
    });
    assert.equal(resetExpired.status, 400);

    // Login with new password across two devices and verify logout-all
    const n1 = makeJar();
    const n2 = makeJar();
    updateJar(
      n1,
      (
        await reqApi('POST', '/api/v1/auth/login', {
          body: { email: 'cookie-sec@varkyro-sec.test', password: 'BrandNewStrongPassword!2027' },
        })
      ).headers
    );
    updateJar(
      n2,
      (
        await reqApi('POST', '/api/v1/auth/login', {
          body: { email: 'cookie-sec@varkyro-sec.test', password: 'BrandNewStrongPassword!2027' },
        })
      ).headers
    );

    const logoutAll = await reqApi('POST', '/api/v1/auth/logout-all', { jar: n1 });
    assert.equal(logoutAll.status, 200);
    assert.equal((await reqApi('GET', '/api/v1/auth/session', { jar: n1 })).status, 401);
    assert.equal((await reqApi('GET', '/api/v1/auth/session', { jar: n2 })).status, 401);
  });

  it('blocks CSRF attacks (missing Origin, untrusted Origin, missing/wrong X-CSRF-Token) on cookie-authenticated endpoints', async () => {
    const jar = makeJar();
    const login = await reqApi('POST', '/api/v1/auth/login', {
      body: { email: 'cookie-sec@varkyro-sec.test', password: 'BrandNewStrongPassword!2027' },
    });
    assert.equal(login.status, 200);
    updateJar(jar, login.headers);

    // 1. Missing Origin/Referer -> 403
    const noOrigin = await reqApi('POST', '/api/v1/apikeys', {
      jar,
      origin: null,
      body: { name: 'Bad1', permission: 'sending_access' },
    });
    assert.equal(noOrigin.status, 403);

    // 2. Untrusted Origin -> 403
    const badOrigin = await reqApi('POST', '/api/v1/apikeys', {
      jar,
      origin: 'https://evil-attacker.example',
      body: { name: 'Bad2', permission: 'sending_access' },
    });
    assert.equal(badOrigin.status, 403);

    // 3. Valid Origin but missing X-CSRF-Token -> 403
    const missingCsrf = await reqApi('POST', '/api/v1/apikeys', {
      jar,
      csrf: null,
      body: { name: 'Bad3', permission: 'sending_access' },
    });
    assert.equal(missingCsrf.status, 403);

    // 4. Valid Origin but wrong X-CSRF-Token -> 403
    const badCsrf = await reqApi('POST', '/api/v1/apikeys', {
      jar,
      csrf: 'forged_csrf_value_123456',
      body: { name: 'Bad4', permission: 'sending_access' },
    });
    assert.equal(badCsrf.status, 403);

    // 5. Valid Origin + matching X-CSRF-Token -> succeeds
    const valid = await reqApi('POST', '/api/v1/apikeys', {
      jar,
      body: { name: 'GoodKey', permission: 'sending_access' },
    });
    assert.ok(valid.status === 200 || valid.status === 201);
  });

  it('enforces cross-user tenant isolation, protected routes, admin revocation, and zero hash leaks', async () => {
    // Unauthenticated access to private dashboard/admin routes -> 401
    assert.equal((await reqApi('GET', '/api/v1/apikeys')).status, 401);
    assert.equal((await reqApi('GET', '/api/v1/admin/overview')).status, 401);

    // Create regular user (Alice) & victim user (Bob) & admin user
    const aliceJar = makeJar();
    const bobJar = makeJar();
    const adminJar = makeJar();

    const aliceReg = await reqApi('POST', '/api/v1/auth/register', {
      body: { email: 'alice-iso@varkyro-sec.test', password: 'AlicePassword!2026' },
    });
    const bobReg = await reqApi('POST', '/api/v1/auth/register', {
      body: { email: 'bob-iso@varkyro-sec.test', password: 'BobPassword!2026' },
    });
    const adminReg = await reqApi('POST', '/api/v1/auth/register', {
      body: { email: 'admin-sec@varkyro-sec.test', password: 'AdminPassword!2026' },
    });
    assert.equal(aliceReg.status, 201);
    assert.equal(bobReg.status, 201);
    assert.equal(adminReg.status, 201);
    updateJar(aliceJar, aliceReg.headers);
    updateJar(bobJar, bobReg.headers);
    updateJar(adminJar, adminReg.headers);

    const bobUid = String(bobReg.data.user.uid);

    // Non-admin blocked from admin endpoints (403)
    assert.equal((await reqApi('GET', '/api/v1/admin/overview', { jar: aliceJar })).status, 403);
    assert.equal(
      (await reqApi('GET', `/api/v1/admin/users/${encodeURIComponent(bobUid)}/sessions`, { jar: aliceJar }))
        .status,
      403
    );

    // Alice cannot delete Bob's API key (cross-tenant isolation)
    const bobKeyRes = await reqApi('POST', '/api/v1/apikeys', {
      jar: bobJar,
      body: { name: 'Bob Private Key', permission: 'sending_access' },
    });
    assert.ok(bobKeyRes.status === 200 || bobKeyRes.status === 201);
    const bobKeyId = String(bobKeyRes.data.record?.id || bobKeyRes.data.apiKey?.id || bobKeyRes.data.id || '');
    assert.ok(bobKeyId);

    const aliceDelBobKey = await reqApi('DELETE', `/api/v1/apikeys/${encodeURIComponent(bobKeyId)}`, {
      jar: aliceJar,
    });
    assert.equal(aliceDelBobKey.status, 404);

    // User's own session listing never leaks hashes or family IDs
    const bobSessions = await reqApi('GET', '/api/v1/auth/sessions', { jar: bobJar });
    assert.equal(bobSessions.status, 200);
    const serialized = JSON.stringify(bobSessions.data);
    assert.equal(serialized.includes('tokenHash'), false);
    assert.equal(serialized.includes('refreshTokenHash'), false);
    assert.equal(serialized.includes('previousRefreshTokenHash'), false);
    assert.equal(serialized.includes('tokenFamilyId'), false);

    // Unverified admin email must STILL be rejected (403) until email is verified
    assert.equal(
      (await reqApi('GET', `/api/v1/admin/users/${encodeURIComponent(bobUid)}/sessions`, { jar: adminJar }))
        .status,
      403
    );
    const adminUid = String(adminReg.data.user.uid);
    persistentStore.authUsers[adminUid].emailVerified = true;
    persistStoreNow();

    // Verified admin can inspect and revoke Bob's session without receiving token hashes
    const adminList = await reqApi('GET', `/api/v1/admin/users/${encodeURIComponent(bobUid)}/sessions`, {
      jar: adminJar,
    });
    assert.equal(adminList.status, 200);
    const adminListStr = JSON.stringify(adminList.data);
    assert.equal(adminListStr.includes('tokenHash'), false);
    assert.equal(adminListStr.includes('refreshTokenHash'), false);
    const bobSessionId = String(adminList.data.sessions[0]?.id || '');
    assert.ok(bobSessionId);

    const revokeRes = await reqApi(
      'POST',
      `/api/v1/admin/sessions/${encodeURIComponent(bobSessionId)}/revoke`,
      { jar: adminJar, body: { reason: 'security_incident_test' } }
    );
    assert.equal(revokeRes.status, 200);
    assert.equal((await reqApi('GET', '/api/v1/auth/session', { jar: bobJar })).status, 401);
  });

  it('applies strict CSP headers, sanitizes dangerous email HTML, sandboxes email previews, and keeps secrets out of VITE_*', async () => {
    const apiRes = await reqApi('GET', '/api/health');
    assert.equal(apiRes.status, 200);
    const apiCsp = apiRes.headers.get('content-security-policy') || '';
    assert.match(apiCsp, /default-src 'none'/i);
    assert.match(apiCsp, /frame-ancestors 'none'/i);
    assert.equal(apiRes.headers.get('x-content-type-options'), 'nosniff');

    // sanitizeEmailHtml must neutralize script, entity-encoded javascript:, CSS expression/@import, srcdoc, SVG data URI
    const dirty = [
      '<script>alert(1)</script>',
      '<a href="&#106;avascript:alert(2)">click</a>',
      '<img src="x" onerror="alert(3)" srcdoc="<script>alert(4)</script>">',
      '<div style="background:url(expression(alert(5)));@import url(https://evil.test/x.css)">hi</div>',
      '<img src="data:image/svg+xml;base64,PHN2Zy8+">',
      '<img src="data:image/png;base64,AAAA">',
      '<p>Safe text</p>',
    ].join('');
    const clean = sanitizeEmailHtml(dirty);
    assert.doesNotMatch(clean, /<script/i);
    assert.doesNotMatch(clean, /javascript:/i);
    assert.doesNotMatch(clean, /onerror/i);
    assert.doesNotMatch(clean, /srcdoc/i);
    assert.doesNotMatch(clean, /expression\(/i);
    assert.doesNotMatch(clean, /@import/i);
    assert.doesNotMatch(clean, /data:image\/svg/i);
    assert.ok(clean.includes('data:image/png;base64,AAAA'), 'Safe inline raster image should remain');
    assert.ok(clean.includes('Safe text'));

    // Email preview iframe must stay fully sandboxed with referrerPolicy and CSP meta
    const inboxSrc = fs.readFileSync(
      path.resolve('src/Components/dashboard/InboxMailboxSection.tsx'),
      'utf8'
    );
    assert.ok(inboxSrc.includes('sandbox=""'));
    assert.ok(inboxSrc.includes('referrerPolicy="no-referrer"'));
    assert.ok(inboxSrc.includes("default-src 'none'"));

    // No private secrets referenced via VITE_* in frontend code
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.resolve('src'));
    const allSrc = srcFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    const viteVars = new Set(Array.from(allSrc.matchAll(/VITE_[A-Z0-9_]+/g)).map((m) => m[0]));
    for (const v of viteVars) {
      assert.doesNotMatch(
        v,
        /SECRET|SERVICE_ROLE|ENCRYPTION|SIGNING|PASSWORD|SMTP_PASS|PRIVATE_KEY|CLIENT_SECRET/i,
        `Forbidden secret exposed in frontend env var: ${v}`
      );
    }

    // Migration 017 contains constraints, RLS enablement, and anon revokes
    const mig017 = fs.readFileSync(
      path.resolve('supabase/migrations/017_auth_session_rotation_and_security.sql'),
      'utf8'
    );
    assert.ok(mig017.includes('refresh_token_hash'));
    assert.ok(mig017.includes('previous_refresh_token_hash'));
    assert.ok(mig017.includes('token_family_id'));
    assert.ok(mig017.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(mig017.includes('REVOKE ALL ON TABLE public.user_sessions FROM anon'));
  });
});
