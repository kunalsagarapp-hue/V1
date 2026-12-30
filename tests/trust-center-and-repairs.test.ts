import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-trust-repairs-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');

const { createVarkyroApp } = await import('../server.ts');
const { resetStoreForTest } = await import('../server/store.ts');
const { scanAttachmentContent } = await import('../server/inbound/attachmentScanner.ts');
const { putObjectToCompatibleStorage, getObjectFromCompatibleStorage } = await import(
  '../server/inbound/objectStorage.ts'
);

const ROOT = process.cwd();
const readRepoFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let server: http.Server;
let baseUrl = '';

before(async () => {
  resetStoreForTest();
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

describe('Trust Center identity separation & exact official links', () => {
  it('preserves exact founder social media URLs character-for-character', () => {
    const trustSrc = readRepoFile('src/Pages/TrustCenterPage.tsx');
    assert.ok(
      trustSrc.includes(
        'https://www.instagram.com/varkyro.c?utm_source=qr&hvrq=Nnpza2l5bnNrdHdp'
      ),
      'Exact Instagram URL must be preserved verbatim'
    );
    assert.ok(
      trustSrc.includes('https://x.com/varkyroT'),
      'Exact X URL must be preserved verbatim'
    );
    assert.ok(
      trustSrc.includes(
        'https://www.linkedin.com/in/kunal-sagar-428358457?utm_source=share_via&utm_content=profile&utm_medium=member_android'
      ),
      'Exact LinkedIn URL must be preserved verbatim'
    );
  });

  it('maintains clear separation between VARKYRO, Kunal Sagar, Kuer Company, and CO Team', () => {
    const trustSrc = readRepoFile('src/Pages/TrustCenterPage.tsx');
    assert.ok(trustSrc.includes('Kunal Sagar'));
    assert.ok(trustSrc.includes('Founder & CEO') || trustSrc.includes('Founder &amp; CEO'));
    assert.ok(trustSrc.includes('Kuer Company'));
    assert.ok(trustSrc.includes('Official Project Partner'));
    assert.ok(trustSrc.includes('CO Team'));
    assert.ok(trustSrc.includes('199'));
    // Must not fabricate 4-digit founding years like 1990-1999 for Kuer Company
    assert.ok(!/established\s+(?:in\s+)?199\d\b/i.test(trustSrc));
    assert.ok(!/founded\s+(?:in\s+)?199\d\b/i.test(trustSrc));
  });

  it('is routed publicly at /trust and linked from header, auth, and footer surfaces', () => {
    const appSrc = readRepoFile('src/App.tsx');
    const navbarSrc = readRepoFile('src/Components/Navbar.tsx');
    const landingSrc = readRepoFile('src/Pages/LandingPage.tsx');
    const authSrc = readRepoFile('src/Pages/AuthPage.tsx');
    const publicInfoSrc = readRepoFile('src/Pages/PublicInfoPages.tsx');
    const firstPageSrc = readRepoFile('src/Pages/FirstPage.tsx');

    assert.ok(appSrc.includes("view === 'trust'"));
    assert.ok(appSrc.includes('/trust'));
    assert.ok(navbarSrc.includes('/trust'));
    assert.ok(landingSrc.includes('/trust'));
    assert.ok(authSrc.includes('/trust'));
    assert.ok(publicInfoSrc.includes("'trust'"));
    assert.ok(firstPageSrc.includes('/trust'));
  });
});

describe('Removal of unsupported marketing claims & fabricated logos', () => {
  const forbiddenClaims = [
    '45,000+',
    '1.2B+',
    '99.99%',
    '12ms',
    '14 edge regions',
    'Zero-Knowledge',
    'post-quantum',
    'SOC2 Type II',
    'KINETIX',
    'HELIOS',
    'Northstar',
  ];

  it('removes fabricated metrics, certifications, and fake logos from public components', () => {
    const files = [
      'src/Components/EmailTrustScaleSection.tsx',
      'src/Assets/partnerMarks.tsx',
      'src/Components/EmailTrustedIntegrationsSection.tsx',
      'src/Components/EmailFeaturesSection.tsx',
      'src/Components/AboutMovingCards.tsx',
      'src/Components/VideoExplainerSection.tsx',
      'src/Assets/brandConfig.ts',
    ];
    for (const rel of files) {
      const content = readRepoFile(rel);
      for (const claim of forbiddenClaims) {
        assert.ok(
          !content.includes(claim),
          `Found unsupported claim "${claim}" in ${rel}`
        );
      }
    }

    const trustContent = readRepoFile('src/Pages/TrustCenterPage.tsx');
    for (const claim of forbiddenClaims) {
      if (claim === '99.99%') {
        assert.ok(
          !trustContent.replace('nor a contractually audited 99.99% uptime SLA', '').includes(claim),
          'TrustCenterPage must not claim 99.99% uptime outside its explicit disclaimer'
        );
        continue;
      }
      if (claim === 'SOC2 Type II') {
        continue;
      }
      assert.ok(
        !trustContent.includes(claim),
        `Found unsupported claim "${claim}" in src/Pages/TrustCenterPage.tsx`
      );
    }
  });
});

describe('ClamAV attachment scanner fail-closed behavior in production', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const keys = [
    'NODE_ENV',
    'API_ONLY',
    'CLAMAV_HOST',
    'CLAMAV_PORT',
    'CLAMAV_FAIL_CLOSED',
    'CLAMAV_REQUIRED',
    'CLAMAV_ALLOW_UNSCANNED',
  ];

  before(() => {
    for (const k of keys) savedEnv[k] = process.env[k];
  });

  after(() => {
    for (const k of keys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('never marks unscanned attachments clean when ClamAV is unset in production', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.API_ONLY;
    delete process.env.CLAMAV_HOST;
    delete process.env.CLAMAV_FAIL_CLOSED;
    delete process.env.CLAMAV_ALLOW_UNSCANNED;

    const result = await scanAttachmentContent({
      content: Buffer.from('hello world'),
      filename: 'note.txt',
      contentType: 'text/plain',
    });

    assert.equal(result.clean, false);
    assert.equal(result.scanStatus, 'quarantined');
    assert.equal(result.clamavReachable, false);
  });

  it('fails closed when ClamAV daemon is unreachable in production', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.CLAMAV_FAIL_CLOSED;
    delete process.env.CLAMAV_ALLOW_UNSCANNED;

    const result = await scanAttachmentContent({
      content: Buffer.from('hello world'),
      filename: 'note.txt',
      contentType: 'text/plain',
      clamavHost: '127.0.0.1',
      clamavPort: 1, // unreachable
    });

    assert.equal(result.clean, false);
    assert.equal(result.scanStatus, 'quarantined');
    assert.equal(result.clamavReachable, false);
  });
});

describe('Object storage retry & timeout handling', () => {
  const savedEnv: Record<string, string | undefined> = {};
  const keys = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];

  before(() => {
    for (const k of keys) savedEnv[k] = process.env[k];
    process.env.S3_ENDPOINT = 'https://storage.example.test';
    process.env.S3_BUCKET = 'varkyro-test';
    process.env.S3_ACCESS_KEY_ID = 'test-access-key';
    process.env.S3_SECRET_ACCESS_KEY = 'test-secret-key';
  });

  after(() => {
    for (const k of keys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('retries transient HTTP 503 responses on PUT and succeeds', async () => {
    let attempts = 0;
    const mockFetch: typeof fetch = async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response('temporary outage', { status: 503 });
      }
      return new Response('', { status: 200, headers: { etag: '"abc123"' } });
    };

    const res = await putObjectToCompatibleStorage({
      objectKey: 'attachments/test.txt',
      content: Buffer.from('payload'),
      contentType: 'text/plain',
      fetchFn: mockFetch,
      maxRetries: 2,
      timeoutMs: 1000,
    });

    assert.equal(res.ok, true);
    assert.equal(attempts, 2);
    assert.equal(res.etag, '"abc123"');
  });

  it('enforces abort timeout on stalled GET and returns null safely', async () => {
    const mockFetch: typeof fetch = async (_url, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });
    };

    const res = await getObjectFromCompatibleStorage({
      objectKey: 'attachments/stalled.txt',
      fetchFn: mockFetch,
      maxRetries: 0,
      timeoutMs: 500,
    });

    assert.equal(res, null);
  });
});

describe('CSRF Origin/Referer enforcement for cookie-authenticated unsafe requests', () => {
  it('rejects cookie-authenticated POST missing Origin and Referer with 403', async () => {
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({
        email: 'csrf-check@example.test',
        password: 'StrongPassword!1234',
        displayName: 'CSRF Tester',
      }),
    });
    assert.equal(regRes.status, 201, `Expected 201 from register, got ${regRes.status}`);
    const regData = (await regRes.json()) as { token?: string; sessionToken?: string; refreshToken?: string };
    assert.equal(regData.sessionToken, undefined, 'Expected no raw sessionToken in JSON');
    assert.equal(regData.refreshToken, undefined, 'Expected no raw refreshToken in JSON');
    const setCookie = regRes.headers.getSetCookie?.() || [];
    const cookieHeader = setCookie.map((c) => c.split(';')[0]).join('; ');
    const csrfCookie = setCookie
      .map((c) => c.split(';')[0])
      .find((p) => p.startsWith('varkyro_csrf='));
    const csrfToken = csrfCookie ? decodeURIComponent(csrfCookie.split('=')[1] || '') : '';
    assert.ok(cookieHeader.includes('varkyro_session='), 'Expected HttpOnly session cookie from register');
    assert.ok(csrfToken.length > 0, 'Expected double-submit CSRF cookie from register');

    // Cookie-authenticated POST WITHOUT Origin or Referer must be rejected (403)
    const blockedRes = await fetch(`${baseUrl}/api/v1/apikeys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        name: 'Should Be Blocked',
        permission: 'sending_access',
      }),
    });
    assert.equal(
      blockedRes.status,
      403,
      `Expected 403 for cookie-auth POST missing Origin/Referer, got ${blockedRes.status}`
    );

    // Cookie-authenticated POST WITH valid Origin and valid X-CSRF-Token must succeed
    const allowedRes = await fetch(`${baseUrl}/api/v1/apikeys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        Origin: 'http://localhost:3000',
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({
        name: 'CSRF Valid Key',
        permission: 'sending_access',
      }),
    });
    assert.ok(
      allowedRes.status === 200 || allowedRes.status === 201,
      `Expected 200/201 for valid Origin + X-CSRF-Token, got ${allowedRes.status}`
    );
  });
});

describe('Supabase hydration pagination & migration docs consistency', () => {
  it('uses paginated .range() calls in hydrateStoreFromSupabase and references migrations 001-021', () => {
    const repoSrc = readRepoFile('server/db/durableStateRepository.ts');
    assert.ok(repoSrc.includes('fetchAllRows'));
    assert.ok(repoSrc.includes('.range(from, to)'));
    assert.ok(!repoSrc.includes('.limit(5000)'));
    assert.ok(!repoSrc.includes('.limit(10000)'));

    const readme = readRepoFile('README.md');
    const prodSetup = readRepoFile('PRODUCTION_SETUP.md');
    assert.ok(readme.includes('001–021'));
    assert.ok(!readme.includes('001–014'));
    assert.ok(prodSetup.includes('021_real_pg_connections_and_full_hydration.sql'));
    assert.ok(!prodSetup.includes('014_varkyro_native_auth_mailboxes_storage.sql'));
  });
});
