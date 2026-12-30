import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-audit-reg-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(tempDir, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(tempDir, 'attachments');
process.env.INBOUND_WEBHOOK_SECRET = 'audit_reg_inbound_secret_987';
process.env.API_SIGNING_SECRET = 'audit_reg_api_signing_secret_654';

const { createVarkyroApp, isPrivateOrLoopbackHost } = await import('../server.ts');
const { persistentStore, persistStoreNow, resetStoreForTest } = await import('../server/store.ts');
const { processSingleJobTick } = await import('../server/workers/jobWorker.ts');
const { runDomainHealthAudit } = await import('../server/services/domainHealth.ts');
const { getOrCreateDomainDkimKey, rotateDomainDkimKey } = await import(
  '../server/services/dkimKeyService.ts'
);
const { analyzeEmailIntelligence } = await import('../server/services/aiEmailIntelligence.ts');

let server: http.Server;
let baseUrl = '';

async function reqJson(
  method: string,
  pathname: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    adminEmails: ['admin@varkyro.test'],
    verifySessionFn: async (token: string) => {
      if (token === 'tok-alice') {
        return {
          uid: 'uid_alice_audit',
          email: 'alice@example.com',
          name: 'Alice',
          emailVerified: true,
        };
      }
      if (token === 'tok-admin') {
        return {
          uid: 'uid_admin_audit',
          email: 'admin@varkyro.test',
          name: 'Admin',
          emailVerified: true,
        };
      }
      throw new Error('Unauthorized');
    },
  });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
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

describe('Master Engineering Audit Regression Suite', () => {
  it('validates single-service Railway deployment config and server festival catalog import', () => {
    const railwayToml = fs.readFileSync(path.resolve(process.cwd(), 'railway.toml'), 'utf8');
    const dockerfile = fs.readFileSync(path.resolve(process.cwd(), 'Dockerfile'), 'utf8');
    const pkg = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');
    const festivalSvc = fs.readFileSync(path.resolve(process.cwd(), 'server/services/festivalService.ts'), 'utf8');

    assert.ok(railwayToml.includes('builder = "DOCKERFILE"'));
    assert.ok(railwayToml.includes('healthcheckPath = "/api/health"'));
    assert.ok(railwayToml.includes('API_ONLY = "false"'));
    assert.ok(dockerfile.includes('bun install --frozen-lockfile'));
    assert.ok(dockerfile.includes('bun run build'));
    assert.ok(pkg.includes('"start:railway"'));
    assert.ok(fs.existsSync(path.resolve(process.cwd(), '.dockerignore')));
    assert.ok(festivalSvc.length > 0);
  });

  it('routes Festival UI requests through apiClient (VITE_API_BASE_URL + Varkyro Bearer auth)', () => {
    const adminTab = fs.readFileSync(
      path.resolve(process.cwd(), 'src/Components/festival/AdminFestivalsTab.tsx'),
      'utf8'
    );
    const prefsPanel = fs.readFileSync(
      path.resolve(process.cwd(), 'src/Components/festival/UserFestivalPreferencesPanel.tsx'),
      'utf8'
    );
    const brandContext = fs.readFileSync(
      path.resolve(process.cwd(), 'src/Components/festival/FestivalBrandContext.tsx'),
      'utf8'
    );

    assert.equal(adminTab.includes('x-varkyro-uid'), false);
    assert.equal(adminTab.includes("fetch('/api/v1/festivals"), false);
    assert.ok(adminTab.includes('fetchFestivalAdminOverviewApi'));

    assert.equal(prefsPanel.includes('x-varkyro-uid'), false);
    assert.equal(prefsPanel.includes("fetch('/api/v1/festivals"), false);
    assert.ok(prefsPanel.includes('updateUserFestivalPreferencesApi'));

    assert.equal(brandContext.includes("fetch(`/api/v1/festivals"), false);
    assert.ok(brandContext.includes('fetchActiveFestivalApi'));
  });

  it('routes background worker email_send jobs through intelligent router with routing decisions', async () => {
    const initialDecisionCount = persistentStore.routingDecisions.length;
    persistentStore.jobQueue.push({
      id: 'job_router_test_1',
      ownerId: 'uid_alice_audit',
      jobType: 'email_send',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem_worker_router_1',
      payloadSummary: 'Worker intelligent router check',
      payload: {
        from: 'sandbox@varkyro.app',
        to: 'user@destination.test',
        subject: 'Queued intelligent routing check',
        text: 'Routed via worker',
        sandboxOnly: true,
      },
      scheduledForIso: new Date(Date.now() - 1000).toISOString(),
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistStoreNow();

    const result = await processSingleJobTick();
    assert.ok(result.processed >= 1);
    const updatedJob = persistentStore.jobQueue.find((j) => j.id === 'job_router_test_1');
    assert.equal(updatedJob?.status, 'completed');
    assert.ok(persistentStore.routingDecisions.length > initialDecisionCount);
    assert.equal(persistentStore.routingDecisions[0]?.ownerId, 'uid_alice_audit');
  });

  it('detects DKIM keys in AI Intelligence using double-colon lookup and verifies rotated DKIM selectors in Domain Health', async () => {
    const ownerId = 'uid_alice_audit';
    const domain = 'rotated-dkim.example.test';
    getOrCreateDomainDkimKey(ownerId, domain, 'varkyro');
    const rotated = rotateDomainDkimKey(ownerId, domain, 'vk2026');
    assert.equal(rotated.selector, 'vk2026');

    const intel = analyzeEmailIntelligence({
      ownerId,
      fromAddress: `hello@${domain}`,
      recipientEmail: 'customer@recipient.test',
      subject: 'Account receipt ready',
      text: 'Hello, your monthly account receipt is attached. Click manage preferences to unsubscribe.',
    });
    assert.equal(intel.authHealth.dkimKeyPresent, true);

    const mockResolver = {
      async resolveTxt(host: string) {
        if (host === domain) return [['v=spf1 include:mmd.varkyro.net ~all']];
        if (host === `vk2026._domainkey.${domain}`) {
          return [[`v=DKIM1; k=rsa; p=${'A'.repeat(64)}`] ];
        }
        if (host === `_dmarc.${domain}`) {
          return [[`v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}`]];
        }
        throw new Error('NXDOMAIN');
      },
      async resolveMx() {
        return [{ exchange: 'inbound-smtp.varkyro.net', priority: 10 }];
      },
      async resolve4() {
        return ['203.0.113.10'];
      },
      async resolveCname() {
        return ['vk-ap.mmd.varkyro.net'];
      },
    };

    const report = await runDomainHealthAudit({
      ownerId,
      domain,
      resolver: mockResolver,
    });
    const dkimCheck = report.checks.find((c) => c.key === 'dkim');
    assert.equal(dkimCheck?.status, 'pass');
    assert.equal(dkimCheck?.scoreAwarded, 25);
    assert.ok(dkimCheck?.detectedRecord.includes('vk2026._domainkey'));
  });

  it('uses async inbound attachment scanner & pipeline cleanly via HTTP inbound webhook', async () => {
    persistentStore.domains.push({
      id: 'dom_inbound_async_1',
      ownerId: 'uid_alice_audit',
      domainName: 'inbound-async.example.test',
      region: 'ap-northeast-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: true,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistStoreNow();

    const payload = JSON.stringify({
      from: 'sender@external.test',
      to: 'inbox@inbound-async.example.test',
      subject: 'Async scanner verification',
      text: 'Inbound webhook async test body',
    });
    const sig = crypto
      .createHmac('sha256', process.env.INBOUND_WEBHOOK_SECRET || '')
      .update(payload)
      .digest('hex');

    const res = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': `sha256=${sig}`,
      },
      body: payload,
    });
    assert.equal(res.status, 202);
    const body = (await res.json()) as { accepted?: boolean; messageId?: string };
    assert.equal(body.accepted, true);
    assert.ok(body.messageId);
  });

  it('blocks cross-user email spoofing on password-reset-email and hardens SSRF webhook test endpoint', async () => {
    const crossUserRes = await reqJson('POST', '/api/v1/auth/password-reset-email', 'tok-alice', {
      email: 'victim@other-company.test',
    });
    assert.equal(crossUserRes.status, 403);

    const selfResetRes = await reqJson('POST', '/api/v1/auth/password-reset-email', 'tok-alice', {
      email: 'alice@example.com',
    });
    assert.equal(selfResetRes.status, 200);

    // SSRF coverage across IPv6 ULA, link-local, mapped IPv4, CGNAT, hex/octal/integer IPs
    for (const badHost of [
      '::1',
      '[::1]',
      '::ffff:127.0.0.1',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '100.64.0.1',
      '2130706433',
      '0x7f000001',
      '0177.0.0.1',
    ]) {
      assert.equal(isPrivateOrLoopbackHost(badHost), true, `Expected SSRF block for ${badHost}`);
    }

    // Even if a legacy private webhook existed in store, /test refuses it
    persistentStore.webhooks.unshift({
      id: 'whk_legacy_ssrf',
      ownerId: 'uid_alice_audit',
      url: 'https://169.254.169.254/latest/meta-data',
      events: ['email.delivered'],
      signingPrefix: 'whsec_legacy...',
      signingSecret: 'whsec_legacy_secret_value_12345',
      active: true,
      lastStatusCode: 200,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    const testBlockedRes = await reqJson(
      'POST',
      '/api/v1/webhooks/whk_legacy_ssrf/test',
      'tok-alice',
      {}
    );
    assert.equal(testBlockedRes.status, 400);
  });
});
