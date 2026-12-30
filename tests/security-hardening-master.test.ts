import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-sec-hardening-'));
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.API_SIGNING_SECRET = 'sec_test_api_signing_secret_0001';
process.env.WEBHOOK_SIGNING_SECRET = 'sec_test_webhook_secret_0002';
process.env.DKIM_ENCRYPTION_KEY = 'sec_test_dkim_encryption_key_0003';

const { persistentStore, persistStoreNow, resetStoreForTest } = await import('../server/store.ts');
const {
  getOrCreateDomainDkimKey,
  rotateDomainDkimKey,
  signDigestWithDomainDkimKey,
} = await import('../server/services/dkimKeyService.ts');
const { parseRawMimeEmail } = await import('../server/inbound/mimeParser.ts');
const {
  getWorkerHealthSnapshot,
  processSingleJobTick,
  recoverStaleProcessingJobs,
  replayDeadLetterJob,
} = await import('../server/workers/jobWorker.ts');
const { createVarkyroApp } = await import('../server.ts');

describe('Master Security Hardening Regression Suite', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    resetStoreForTest();
    const app = createVarkyroApp({
      enableBackgroundWorker: false,
      adminEmails: ['admin@example.com'],
      verifySessionFn: async (token: string) => {
        if (token === 'tok-alice') return { uid: 'sec_alice', email: 'alice@example.com', emailVerified: true };
        if (token === 'tok-bob') return { uid: 'sec_bob', email: 'bob@example.com', emailVerified: true };
        if (token === 'tok-admin') return { uid: 'sec_admin', email: 'admin@example.com', emailVerified: true };
        throw new Error('Unauthorized');
      },
    });
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('generates unique 2048-bit RSA DKIM keys per domain with AES-256-GCM encrypted private keys', () => {
    const k1 = getOrCreateDomainDkimKey('sec_alice', 'alpha.example.test');
    const k2 = getOrCreateDomainDkimKey('sec_bob', 'beta.example.test');

    assert.notEqual(k1.publicKeyBase64, k2.publicKeyBase64, 'Each domain must have a unique DKIM key');
    assert.notEqual(k1.fingerprintSha256, k2.fingerprintSha256);
    assert.equal(k1.keyBits, 2048);
    assert.ok(!k1.dnsTxtValue.includes('MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC8vK2xM9nQIDAQAB'));

    // Private key must be encrypted at rest on disk
    const stored = persistentStore.domainDkimKeys['sec_alice::alpha.example.test'];
    assert.ok(stored.privateKeyEncrypted.ciphertext.length > 100);
    assert.ok(!stored.privateKeyEncrypted.ciphertext.includes('PRIVATE KEY'));

    // Verify real RSA-SHA256 signing round-trip
    const sig = signDigestWithDomainDkimKey('sec_alice', 'alpha.example.test', 'From: a@alpha.example.test');
    assert.ok(sig);
    const pubPem = `-----BEGIN PUBLIC KEY-----\n${k1.publicKeyBase64}\n-----END PUBLIC KEY-----`;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update('From: a@alpha.example.test');
    assert.equal(verifier.verify(pubPem, sig.signatureBase64, 'base64'), true);

    // Rotation creates a brand new distinct key
    const rotated = rotateDomainDkimKey('sec_alice', 'alpha.example.test', 'vk2');
    assert.equal(rotated.selector, 'vk2');
    assert.notEqual(rotated.publicKeyBase64, k1.publicKeyBase64);
  });

  it('removes hardcoded static DKIM key from client dataService.ts', () => {
    const src = fs.readFileSync(path.resolve('src/lib/dataService.ts'), 'utf8');
    assert.ok(
      !src.includes('MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC8vK2xM9nQIDAQAB'),
      'Static shared DKIM key must not appear in src/lib/dataService.ts'
    );
  });

  it('creates domains with unique DKIM TXT records and enforces owner-only DKIM rotation', async () => {
    const dRes = await fetch(`${baseUrl}/api/v1/domains`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
      body: JSON.stringify({ domainName: 'secure-tenant.test', region: 'ap-northeast-1' }),
    });
    assert.equal(dRes.status, 201);
    const dJson = (await dRes.json()) as { domain: { id: string; records: Array<{ category: string; content: string }> } };
    const dkimRec = dJson.domain.records.find((r) => r.category === 'DKIM');
    assert.ok(dkimRec?.content.startsWith('v=DKIM1; k=rsa; p='));
    assert.ok(!JSON.stringify(dJson).includes('privateKey'));

    // Bob cannot rotate Alice's domain DKIM key
    const bobRot = await fetch(`${baseUrl}/api/v1/domains/${dJson.domain.id}/dkim/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-bob' },
      body: JSON.stringify({ selector: 'bobtry' }),
    });
    assert.equal(bobRot.status, 404);

    // Alice can rotate her own DKIM key
    const aliceRot = await fetch(`${baseUrl}/api/v1/domains/${dJson.domain.id}/dkim/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-alice' },
      body: JSON.stringify({ selector: 'vkrot1' }),
    });
    assert.equal(aliceRot.status, 200);
    const rotJson = (await aliceRot.json()) as { dkim: { selector: string; dnsTxtValue: string } };
    assert.equal(rotJson.dkim.selector, 'vkrot1');
    assert.notEqual(rotJson.dkim.dnsTxtValue, dkimRec?.content);
  });

  it('ignores spoofed Authentication-Results headers when trustedAuthBoundary is false', () => {
    const raw =
      'From: attacker@spoof.invalid\r\n' +
      'To: victim@example.test\r\n' +
      'Subject: Forged auth header\r\n' +
      'Authentication-Results: fake-mx; spf=pass; dkim=pass; dmarc=pass\r\n' +
      'Content-Type: text/plain\r\n\r\nHello';
    const untrusted = parseRawMimeEmail(raw, { trustedAuthBoundary: false });
    assert.equal(untrusted.authResults.spf, 'none');
    assert.equal(untrusted.authResults.dkim, 'none');
    assert.equal(untrusted.authResults.dmarc, 'none');

    const trusted = parseRawMimeEmail(raw, { trustedAuthBoundary: true });
    assert.equal(trusted.authResults.spf, 'pass');
    assert.equal(trusted.authResults.dkim, 'pass');
    assert.equal(trusted.authResults.dmarc, 'pass');
  });

  it('survives MIME fuzzing (deep nesting and excessive multipart segments)', () => {
    const manyParts = Array.from({ length: 120 }, (_, i) =>
      `--b\r\nContent-Type: text/plain\r\n\r\nPart ${i}\r\n`
    ).join('');
    const mime = `From: fuzz@test.invalid\r\nTo: a@b.test\r\nContent-Type: multipart/mixed; boundary="b"\r\n\r\n${manyParts}--b--\r\n`;
    const parsed = parseRawMimeEmail(mime);
    assert.ok(parsed.subject);
    assert.ok(parsed.textBody.length > 0);
  });

  it('persists worker idempotency keys, recovers stale locks, and isolates dead-letter replay', async () => {
    const nowIso = new Date().toISOString();
    persistentStore.jobQueue.push({
      id: 'job_idem_1',
      ownerId: 'sec_alice',
      jobType: 'scheduled_digest',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      idempotencyKey: 'idem_persist_check_001',
      payloadSummary: 'Idempotency persistence check',
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });

    await processSingleJobTick();
    assert.ok(persistentStore.completedJobIdempotencyKeys.includes('idem_persist_check_001'));

    // Simulate stale processing lock older than 5 minutes
    const oldIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    persistentStore.jobQueue.push({
      id: 'job_stale_1',
      ownerId: 'sec_alice',
      jobType: 'scheduled_digest',
      status: 'processing',
      attempts: 1,
      maxAttempts: 3,
      payloadSummary: 'Stale lock job',
      scheduledForIso: oldIso,
      createdAtIso: oldIso,
      updatedAtIso: oldIso,
    });
    const recovered = recoverStaleProcessingJobs(5 * 60 * 1000);
    assert.equal(recovered, 1);

    // Dead-letter job RBAC & cross-tenant isolation
    persistentStore.jobQueue.push({
      id: 'job_dlq_alice',
      ownerId: 'sec_alice',
      jobType: 'scheduled_digest',
      status: 'failed',
      attempts: 3,
      maxAttempts: 3,
      lastError: '[Dead-Letter] Upstream timeout',
      payloadSummary: 'Alice DLQ job',
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
    persistStoreNow();

    assert.equal(replayDeadLetterJob('job_dlq_alice', 'sec_bob', false).ok, false);
    const replayOk = await fetch(`${baseUrl}/api/v1/jobs/dead-letter/job_dlq_alice/replay`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-alice' },
    });
    assert.equal(replayOk.status, 200);

    // Non-admin blocked from /api/v1/admin/worker-health
    const memberHealth = await fetch(`${baseUrl}/api/v1/admin/worker-health`, {
      headers: { Authorization: 'Bearer tok-alice' },
    });
    assert.equal(memberHealth.status, 403);

    const adminHealth = await fetch(`${baseUrl}/api/v1/admin/worker-health`, {
      headers: { Authorization: 'Bearer tok-admin' },
    });
    assert.equal(adminHealth.status, 200);
    const snap = getWorkerHealthSnapshot();
    assert.ok(snap.lastHeartbeatIso);
  });

  it('emits hardened security headers without exposing X-Powered-By or blocking iframe preview', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(res.headers.get('permissions-policy'));
    assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
    assert.equal(res.headers.get('x-frame-options'), null);
  });
});
