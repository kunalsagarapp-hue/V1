import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-worker-sec-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.AUTH_ENCRYPTION_KEY = 'worker-sec-auth-enc-key-32bytes-!!';
process.env.AUTH_SESSION_SECRET = 'worker-sec-auth-sess-key-32byte-!!';
process.env.API_SIGNING_SECRET = 'worker-sec-api-sign-key-32bytes-!!';
process.env.APP_URL = 'https://varkyro.com';
process.env.GOOGLE_CLIENT_ID = 'google-client-test';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret-test';
process.env.GOOGLE_REDIRECT_URI = 'https://varkyro.com/auth/google/callback';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { createUserSession, hashPasswordArgon2id } = await import('../server/services/authService.ts');
const { issueAuthorizationCode, exchangeAuthorizationCode } = await import('../server/mcp/oauthServer.ts');
const { buildOAuthAuthorizeUrl, clearPendingOAuthTransactionsForTest, handleOAuthCallback } = await import(
  '../server/services/oauthService.ts'
);

let server: http.Server;
let baseUrl = '';
let userCookie = '';
let userCsrf = '';
const userUid = 'usr_worker_sec_1';

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Cookie: userCookie,
    Origin: 'https://varkyro.com',
    'X-CSRF-Token': userCsrf,
  };
}

function makePkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

before(async () => {
  resetStoreForTest();
  const passwordHash = await hashPasswordArgon2id('SecPass!1234');
  const now = new Date().toISOString();
  persistentStore.authUsers[userUid] = {
    uid: userUid,
    email: 'workersec@varkyro.test',
    displayName: 'Worker Sec User',
    workspaceName: 'sec-ws',
    authProvider: 'email',
    passwordHash,
    emailVerified: true,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [],
    createdAtIso: now,
    updatedAtIso: now,
  };
  const fakeReq = {
    headers: { 'user-agent': 'worker-sec-test' },
    ip: '127.0.0.1',
    socket: { remoteAddress: '127.0.0.1' },
  } as any;
  const session = createUserSession(persistentStore.authUsers[userUid], fakeReq, 'password');
  userCsrf = crypto.randomBytes(16).toString('hex');
  userCookie = `varkyro_session=${session.sessionToken}; varkyro_csrf=${userCsrf}`;

  const app = createVarkyroApp({ enableBackgroundWorker: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  delete process.env.PROXY_SHARED_SECRET;
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Cloudflare Worker proxy, MCP OAuth audience, rate-limits & OAuth cookie fallback', () => {
  it('serves /.well-known/oauth-protected-resource/mcp and exposes MCP CORS headers', async () => {
    const res = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/mcp`, {
      headers: { Origin: 'https://varkyro.com' },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { resource: string };
    assert.equal(body.resource, 'https://varkyro.com/mcp');
    assert.equal(res.headers.get('access-control-expose-headers'), 'WWW-Authenticate, Mcp-Session-Id');
    const allowHeaders = res.headers.get('access-control-allow-headers') || '';
    assert.ok(allowHeaders.includes('Mcp-Protocol-Version'));
    assert.ok(allowHeaders.includes('Mcp-Session-Id'));
    assert.ok(allowHeaders.includes('Last-Event-ID'));
  });

  it('rejects mismatched OAuth resource on authorize/approve and token audience mismatch on /mcp while accepting matching resource', async () => {
    const reg = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Audience Test Client',
        redirect_uris: ['http://127.0.0.1:9988/cb'],
      }),
    });
    assert.equal(reg.status, 201);
    const client = (await reg.json()) as { client_id: string };

    const pkce = makePkce();
    const badApprove = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9988/cb',
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
        scopes: ['public:read'],
        resource: 'https://evil.example.com/mcp',
      }),
    });
    assert.equal(badApprove.status, 400);
    assert.equal(((await badApprove.json()) as { error?: string }).error, 'invalid_target');

    // Issue a legacy/wrong-audience token directly and confirm /mcp rejects with 401
    const wrongAudCode = issueAuthorizationCode({
      ownerId: userUid,
      clientId: client.client_id,
      redirectUri: 'http://127.0.0.1:9988/cb',
      scopes: ['public:read'],
      resource: 'https://other.varkyro.test/mcp',
      codeChallenge: pkce.challenge,
      codeChallengeMethod: 'S256',
    });
    const wrongTokens = exchangeAuthorizationCode({
      code: wrongAudCode,
      clientId: client.client_id,
      redirectUri: 'http://127.0.0.1:9988/cb',
      codeVerifier: pkce.verifier,
    });

    const wrongMcpRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${wrongTokens.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(wrongMcpRes.status, 401);
    assert.equal(((await wrongMcpRes.json()) as { code?: string }).code, 'invalid_token');

    // Matching resource succeeds with 200
    const pkceOk = makePkce();
    const okApprove = await fetch(`${baseUrl}/oauth/authorize/approve`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        client_id: client.client_id,
        redirect_uri: 'http://127.0.0.1:9988/cb',
        code_challenge: pkceOk.challenge,
        code_challenge_method: 'S256',
        scopes: ['public:read'],
        resource: 'https://varkyro.com/mcp',
      }),
    });
    assert.equal(okApprove.status, 200);
    const { code: okCode } = (await okApprove.json()) as { code: string };
    const okTokens = exchangeAuthorizationCode({
      code: okCode,
      clientId: client.client_id,
      redirectUri: 'http://127.0.0.1:9988/cb',
      codeVerifier: pkceOk.verifier,
    });

    const okMcpRes = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${okTokens.access_token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    });
    assert.equal(okMcpRes.status, 200);
  });

  it('ignores spoofed x-varkyro-client-ip without PROXY_SHARED_SECRET, honors it with valid secret, and rate-limits 11th /oauth/register', async () => {
    process.env.PROXY_SHARED_SECRET = 'trusted-worker-proxy-secret-xyz';

    // Already 1 request on 127.0.0.1 from the earlier test; exhaust remaining 9 on 127.0.0.1
    // while sending spoofed IPs and wrong/missing proxy secrets -> all share 127.0.0.1 bucket.
    for (let i = 0; i < 9; i += 1) {
      const r = await fetch(`${baseUrl}/oauth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-varkyro-client-ip': `203.0.113.${10 + i}`,
          'x-varkyro-proxy-secret': 'wrong-secret',
        },
        body: JSON.stringify({
          client_name: `Spoof Attempt ${i}`,
          redirect_uris: ['http://127.0.0.1:9988/cb'],
        }),
      });
      assert.equal(r.status, 201);
    }

    // 11th request from 127.0.0.1 with another spoofed IP still gets 429
    const blockedSpoof = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-client-ip': '203.0.113.250',
      },
      body: JSON.stringify({
        client_name: 'Spoof Blocked',
        redirect_uris: ['http://127.0.0.1:9988/cb'],
      }),
    });
    assert.equal(blockedSpoof.status, 429);
    assert.equal(((await blockedSpoof.json()) as { error?: string }).error, 'too_many_requests');

    // Valid PROXY_SHARED_SECRET honors x-varkyro-client-ip and enforces 10/min per forwarded IP
    for (let i = 0; i < 10; i += 1) {
      const ok = await fetch(`${baseUrl}/oauth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-varkyro-client-ip': '198.51.100.42',
          'x-varkyro-proxy-secret': 'trusted-worker-proxy-secret-xyz',
        },
        body: JSON.stringify({
          client_name: `Trusted Client ${i}`,
          redirect_uris: ['http://127.0.0.1:9988/cb'],
        }),
      });
      assert.equal(ok.status, 201);
    }

    const eleventhTrusted = await fetch(`${baseUrl}/oauth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-client-ip': '198.51.100.42',
        'x-varkyro-proxy-secret': 'trusted-worker-proxy-secret-xyz',
      },
      body: JSON.stringify({
        client_name: 'Trusted 11th',
        redirect_uris: ['http://127.0.0.1:9988/cb'],
      }),
    });
    assert.equal(eleventhTrusted.status, 429);
    assert.equal(((await eleventhTrusted.json()) as { error?: string }).error, 'too_many_requests');
  });

  it('completes OAuth callback using encrypted varkyro_oauth_tx cookie after pendingTransactions clear and rejects replay', async () => {
    const startHeaders: Record<string, string | string[]> = {};
    const fakeStartRes = {
      getHeader: (k: string) => startHeaders[k],
      setHeader: (k: string, v: string | string[]) => {
        startHeaders[k] = v;
      },
    } as any;
    const fakeStartReq = { headers: {}, secure: true, ip: '127.0.0.1' } as any;

    const authStart = buildOAuthAuthorizeUrl('google', fakeStartReq, fakeStartRes);
    assert.equal(authStart.ok, true);
    assert.ok(authStart.url);
    const state = new URL(authStart.url).searchParams.get('state') || '';
    assert.ok(state);

    const setCookies = Array.isArray(startHeaders['Set-Cookie'])
      ? startHeaders['Set-Cookie']
      : [String(startHeaders['Set-Cookie'] || '')];
    const cookieHeader = setCookies.map((line) => line.split(';')[0]).join('; ');
    assert.ok(cookieHeader.includes('varkyro_oauth_nonce='));
    assert.ok(cookieHeader.includes('varkyro_oauth_tx='));

    // Simulate Render instance restart/in-memory Map eviction
    clearPendingOAuthTransactionsForTest();

    const makeCallbackRes = () => {
      const headers: Record<string, string | string[]> = {};
      const resObj: any = {
        statusCode: 200,
        body: '',
        getHeader: (k: string) => headers[k],
        setHeader: (k: string, v: string | string[]) => {
          headers[k] = v;
          return resObj;
        },
        status: (code: number) => {
          resObj.statusCode = code;
          return resObj;
        },
        send: (html: string) => {
          resObj.body = html;
          return resObj;
        },
      };
      return { resObj, headers };
    };

    const mockFetch: typeof fetch = async (input) => {
      const u = String(input);
      if (u.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock_google_at' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          sub: 'google-sub-cookie-fb-1',
          email: 'cookiefallback@varkyro.test',
          email_verified: true,
          name: 'Cookie Fallback User',
        }),
        { status: 200 }
      );
    };

    const first = makeCallbackRes();
    await handleOAuthCallback(
      'google',
      {
        headers: { cookie: cookieHeader, 'user-agent': 'oauth-test' },
        query: { code: 'auth_code_1', state },
        secure: true,
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
      } as any,
      first.resObj,
      { fetchFn: mockFetch }
    );
    assert.equal(first.resObj.statusCode, 200);
    assert.ok(first.resObj.body.includes('OAUTH_AUTH_SUCCESS'));

    // Replaying the same state + cookies must be rejected
    const replay = makeCallbackRes();
    await handleOAuthCallback(
      'google',
      {
        headers: { cookie: cookieHeader, 'user-agent': 'oauth-test' },
        query: { code: 'auth_code_1', state },
        secure: true,
        ip: '127.0.0.1',
        socket: { remoteAddress: '127.0.0.1' },
      } as any,
      replay.resObj,
      { fetchFn: mockFetch }
    );
    assert.equal(replay.resObj.statusCode, 400);
    assert.ok(replay.resObj.body.includes('OAUTH_AUTH_ERROR'));
  });

  it('creates UUID templates & webhooks and validates Worker config + MCP return handling', async () => {
    const tRes = await fetch(`${baseUrl}/api/v1/templates`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ name: 'Welcome Email', subject: 'Welcome', bodyPreview: 'Hello' }),
    });
    assert.equal(tRes.status, 201);
    const { template } = (await tRes.json()) as { template: { id: string } };
    assert.match(template.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

    const wRes = await fetch(`${baseUrl}/api/v1/webhooks`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ url: 'https://example.com/webhooks/varkyro', events: ['email.delivered'] }),
    });
    assert.equal(wRes.status, 201);
    const { webhook } = (await wRes.json()) as { webhook: { id: string } };
    assert.match(webhook.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

    const repoRoot = process.cwd();
    const wranglerJsonc = JSON.parse(fs.readFileSync(path.join(repoRoot, 'wrangler.jsonc'), 'utf8'));
    assert.equal(wranglerJsonc.name, 'varkyro');
    assert.equal(wranglerJsonc.main, 'cloudflare/web-worker.js');
    assert.equal(wranglerJsonc.assets.directory, './dist');
    assert.equal(wranglerJsonc.vars.BACKEND_ORIGIN, 'https://varkyro-f9tq.onrender.com');

    const workerSrc = fs.readFileSync(path.join(repoRoot, 'cloudflare/web-worker.js'), 'utf8');
    assert.ok(workerSrc.includes("host === 'www.varkyro.com'"));
    assert.ok(workerSrc.includes("host.endsWith('.workers.dev')"));
    assert.ok(workerSrc.includes('x-varkyro-client-ip'));
    assert.ok(workerSrc.includes('x-varkyro-proxy-secret'));
    assert.ok(workerSrc.includes('env.ASSETS.fetch(request)'));

    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['build:workers'], 'vite build && rm -f dist/_redirects');

    const appSrc = fs.readFileSync(path.join(repoRoot, 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('varkyro_mcp_return'));
    assert.ok(appSrc.includes('takeMcpReturn'));
  });
});
