import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-master-'));
process.env.VARKYRO_STORE_FILE = path.join(tmpDir, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(tmpDir, 'attachments');
process.env.VARKYRO_IP_POOL_FILE = path.join(tmpDir, 'ip-pools.json');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
process.env.WEBHOOK_SIGNING_SECRET = 'test-webhook-secret-master-hardening';
process.env.API_SIGNING_SECRET = 'test-api-signing-secret-master-hardening';

import {
  getOrCreateDomainDkimKey,
  signMimeMessageWithDkim,
  verifyDkimSignatureLocal,
} from '../server/services/dkimKeyService.ts';
import {
  buildMimeMessage,
  sendViaSmtp,
} from '../server/providers/emailAdapter.ts';
import {
  detectHeuristicThreat,
  scanAttachmentContent,
} from '../server/inbound/attachmentScanner.ts';
import {
  putObjectToCompatibleStorage,
} from '../server/inbound/objectStorage.ts';
import {
  checkAndReserveIpQuota,
  createIpPool,
  recordIpReputationFeedback,
  registerDedicatedIp,
  resetIpPoolsForTest,
} from '../server/services/ipWarmupService.ts';
import {
  resolveRegionFailoverRoute,
} from '../server/routing/regionRouter.ts';
import {
  runDomainHealthAudit,
} from '../server/services/domainHealth.ts';
import {
  createBackupSnapshot,
  restoreBackupSafely,
  verifyBackupSnapshot,
} from '../server/services/backupService.ts';
import {
  computePercentiles,
  parseOrCreateTraceparent,
} from '../server/services/observability.ts';
import { createVarkyroApp } from '../server.ts';

let server: http.Server;
let baseUrl = '';

const USERS: Record<string, { uid: string; email: string }> = {
  adminToken: { uid: 'uid_master_admin', email: 'admin@varkyro.com' },
  userAToken: { uid: 'uid_master_user_a', email: 'usera@example.com' },
  userBToken: { uid: 'uid_master_user_b', email: 'userb@example.com' },
};

before(async () => {
  resetIpPoolsForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    adminEmails: ['admin@varkyro.com'],
    verifySessionFn: async (token: string) => {
      const u = USERS[token];
      if (!u) throw new Error('Invalid test token');
      return { uid: u.uid, email: u.email, emailVerified: true };
    },
  });
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
});

describe('Master Production Hardening Verification Suite', () => {
  it('validates migration 011 has FOR UPDATE SKIP LOCKED, RLS, and UUID FK alignment', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/011_distributed_queue_dkim_ip_and_observability.sql'),
      'utf8'
    );
    assert.match(sql, /FOR UPDATE SKIP LOCKED/i);
    assert.match(sql, /CREATE OR REPLACE FUNCTION public\.claim_next_job/i);
    assert.match(sql, /REFERENCES public\.profiles\(id\)/i);
    assert.match(sql, /ALTER TABLE public\.job_queue ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE public\.domain_dkim_keys ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE public\.dedicated_ips ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /ALTER TABLE public\.attachment_objects ENABLE ROW LEVEL SECURITY/i);
    assert.doesNotMatch(sql, /^\s*DROP TABLE\b/im);
  });

  it('signs RFC 5322 MIME with real RFC 6376 DKIM-Signature and detects tampering', () => {
    const pub = getOrCreateDomainDkimKey('uid_master_user_a', 'dkim-real.example');
    const rawMime = buildMimeMessage({
      from: 'ops@dkim-real.example',
      to: 'recipient@example.org',
      subject: 'Hello DKIM Pipeline',
      text: 'Authentic signed body content.',
    });
    const signed = signMimeMessageWithDkim({
      rawMime,
      ownerId: 'uid_master_user_a',
      domainName: 'dkim-real.example',
    });
    assert.equal(signed.signed, true);
    assert.ok(signed.dkimHeader?.startsWith('DKIM-Signature: v=1; a=rsa-sha256;'));

    const validCheck = verifyDkimSignatureLocal({
      rawMime: signed.signedMime,
      publicKeyBase64: pub.publicKeyBase64,
    });
    assert.equal(validCheck.valid, true);
    assert.equal(validCheck.domain, 'dkim-real.example');

    const tamperedBody = signed.signedMime.replace('Authentic signed body', 'Tampered body');
    const tamperedBodyCheck = verifyDkimSignatureLocal({
      rawMime: tamperedBody,
      publicKeyBase64: pub.publicKeyBase64,
    });
    assert.equal(tamperedBodyCheck.valid, false);

    const tamperedSubject = signed.signedMime.replace('Hello DKIM Pipeline', 'Spoofed Subject');
    const tamperedSubjCheck = verifyDkimSignatureLocal({
      rawMime: tamperedSubject,
      publicKeyBase64: pub.publicKeyBase64,
    });
    assert.equal(tamperedSubjCheck.valid, false);
  });

  it('injects verifiable DKIM-Signature during real outbound SMTP DATA dispatch', async () => {
    const pub = getOrCreateDomainDkimKey('uid_master_user_a', 'smtp-dkim.example');
    let receivedData = '';
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      let buf = '';
      socket.write('220 test.local ESMTP ready\r\n');
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let idx: number;
        while ((idx = buf.indexOf('\r\n')) !== -1) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (inData) {
            if (line === '.') {
              inData = false;
              socket.write('250 2.0.0 OK queued\r\n');
            } else {
              receivedData += `${line.startsWith('..') ? line.slice(1) : line}\r\n`;
            }
          } else if (line.startsWith('EHLO')) {
            socket.write('250-test.local\r\n250 OK\r\n');
          } else if (line.startsWith('MAIL FROM:') || line.startsWith('RCPT TO:')) {
            socket.write('250 OK\r\n');
          } else if (line === 'DATA') {
            inData = true;
            socket.write('354 End data with .\r\n');
          } else if (line === 'QUIT') {
            socket.write('221 Bye\r\n');
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((r) => smtpServer.listen(0, '127.0.0.1', () => r()));
    const port = (smtpServer.address() as net.AddressInfo).port;
    const prevNoAuth = process.env.SMTP_ALLOW_NO_AUTH;
    process.env.SMTP_ALLOW_NO_AUTH = 'true';
    try {
      const res = await sendViaSmtp(
        {
          ownerId: 'uid_master_user_a',
          from: 'alerts@smtp-dkim.example',
          to: 'user@example.org',
          subject: 'SMTP DKIM Live Wire Check',
          text: 'Wire-level signature verification test.',
        },
        undefined,
        { host: '127.0.0.1', port, secure: false, allowInsecure: true }
      );
      assert.equal(res.dispatched, true);
      assert.equal(res.dkimSigned, true);
      assert.equal(res.dkimSelector, 'varkyro');

      const verify = verifyDkimSignatureLocal({
        rawMime: receivedData,
        publicKeyBase64: pub.publicKeyBase64,
      });
      assert.equal(verify.valid, true, verify.reason);
    } finally {
      if (prevNoAuth === undefined) delete process.env.SMTP_ALLOW_NO_AUTH;
      else process.env.SMTP_ALLOW_NO_AUTH = prevNoAuth;
      await new Promise<void>((r) => smtpServer.close(() => r()));
    }
  });

  it('quarantines EICAR/disallowed MIME and scans cleanly via mock ClamAV TCP zINSTREAM', async () => {
    const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    assert.ok(detectHeuristicThreat(eicar, 'note.txt', 'text/plain')?.includes('EICAR'));
    assert.ok(detectHeuristicThreat(Buffer.from('console.log(1)'), 'safe.txt', 'application/javascript'));

    const mockClamd = net.createServer((sock) => {
      let all = Buffer.alloc(0);
      sock.on('data', (chunk) => {
        all = Buffer.concat([all, chunk]);
        if (all.includes(Buffer.from('00000000', 'hex'))) {
          const text = all.toString('utf8');
          sock.end(text.includes('BAD_MARKER') ? 'stream: Win.Test.Mock FOUND\0' : 'stream: OK\0');
        }
      });
    });
    await new Promise<void>((r) => mockClamd.listen(0, '127.0.0.1', () => r()));
    const port = (mockClamd.address() as net.AddressInfo).port;
    try {
      const cleanRes = await scanAttachmentContent({
        content: Buffer.from('Clean invoice PDF contents'),
        filename: 'invoice.pdf',
        contentType: 'application/pdf',
        clamavHost: '127.0.0.1',
        clamavPort: port,
      });
      assert.equal(cleanRes.clean, true);
      assert.equal(cleanRes.clamavReachable, true);
      assert.equal(cleanRes.scanEngine, 'clamav+heuristic');

      const infectedRes = await scanAttachmentContent({
        content: Buffer.from('Contains BAD_MARKER payload'),
        filename: 'report.txt',
        contentType: 'text/plain',
        clamavHost: '127.0.0.1',
        clamavPort: port,
      });
      assert.equal(infectedRes.clean, false);
      assert.equal(infectedRes.scanStatus, 'quarantined');
      assert.match(infectedRes.reason || '', /Win\.Test\.Mock/);
    } finally {
      await new Promise<void>((r) => mockClamd.close(() => r()));
    }
  });

  it('signs S3/R2 object storage PUT requests with AWS SigV4 and rejects path traversal', async () => {
    process.env.S3_ENDPOINT = 'https://storage.example.r2.cloudflarestorage.com';
    process.env.S3_BUCKET = 'varkyro-attachments';
    process.env.S3_ACCESS_KEY_ID = 'AKIA_TEST_KEY';
    process.env.S3_SECRET_ACCESS_KEY = 'TEST_SECRET_VALUE';
    try {
      let capturedAuth = '';
      let capturedUrl = '';
      const res = await putObjectToCompatibleStorage({
        objectKey: 'owner_a/msg_1/invoice.pdf',
        content: Buffer.from('hello-s3'),
        contentType: 'application/pdf',
        fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
          capturedUrl = String(url);
          capturedAuth = String((init?.headers as Record<string, string>)?.Authorization || '');
          return new Response('', { status: 200, headers: { etag: '"abc123"' } });
        }) as typeof fetch,
      });
      assert.equal(res.ok, true);
      assert.equal(res.backend, 'r2');
      assert.match(capturedAuth, /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\//);
      assert.match(capturedUrl, /varkyro-attachments\/owner_a\/msg_1\/invoice\.pdf$/);

      await assert.rejects(() =>
        putObjectToCompatibleStorage({
          objectKey: '../../etc/passwd',
          content: Buffer.from('x'),
          contentType: 'text/plain',
        })
      );
    } finally {
      delete process.env.S3_ENDPOINT;
      delete process.env.S3_BUCKET;
      delete process.env.S3_ACCESS_KEY_ID;
      delete process.env.S3_SECRET_ACCESS_KEY;
    }
  });

  it('manages dedicated IP pools, enforces day-1 warm-up cap, and auto-pauses on high bounce rate', () => {
    const pool = createIpPool({
      ownerId: 'uid_master_user_a',
      name: 'EU Dedicated Warmup',
      region: 'eu-west-1',
    });
    const reg = registerDedicatedIp({
      ownerId: 'uid_master_user_a',
      poolId: pool.id,
      ipAddress: '198.51.100.42',
      ptrHostname: 'mta1.varkyro.net',
      warmupEnabled: true,
    });
    assert.equal(reg.ok, true);
    assert.equal(reg.ip?.dailyLimit, 50);

    // Tenant isolation: User B cannot reserve User A's IP
    assert.equal(checkAndReserveIpQuota(reg.ip!.id, 'uid_master_user_b').allowed, false);
    assert.equal(checkAndReserveIpQuota(reg.ip!.id, 'uid_master_user_a').allowed, true);

    // Auto-pause when bounce rate hits threshold (2.0%)
    const fb = recordIpReputationFeedback({
      ipId: reg.ip!.id,
      ownerId: 'uid_master_user_a',
      bounceRatePct: 2.5,
      complaintRatePct: 0.02,
    });
    assert.equal(fb.autoPaused, true);
    assert.equal(checkAndReserveIpQuota(reg.ip!.id, 'uid_master_user_a').allowed, false);
  });

  it('enforces strict data residency during multi-region failover', () => {
    const strictBlocked = resolveRegionFailoverRoute({
      requestedRegion: 'eu-west-1',
      strictResidency: true,
      availableProvider: 'Brevo',
      unhealthyRegions: new Set(['eu-west-1']),
    });
    assert.equal(strictBlocked.residencyBlocked, true);
    assert.equal(strictBlocked.resolvedRegion, 'eu-west-1');

    const nonStrict = resolveRegionFailoverRoute({
      requestedRegion: 'eu-west-1',
      strictResidency: false,
      availableProvider: 'Brevo',
      unhealthyRegions: new Set(['eu-west-1']),
    });
    assert.equal(nonStrict.residencyBlocked, false);
    assert.equal(nonStrict.fallbackApplied, true);
    assert.notEqual(nonStrict.resolvedRegion, 'eu-west-1');
  });

  it('runs extended DNS checks (MTA-STS, TLS-RPT, BIMI, PTR) without breaking core 100-pt score', async () => {
    const report = await runDomainHealthAudit({
      ownerId: 'uid_master_user_a',
      domain: 'deliverable.example',
      resolver: {
        resolveTxt: async (host) => {
          if (host === 'deliverable.example') return [['v=spf1 include:mmd.varkyro.net ~all']];
          if (host === 'varkyro._domainkey.deliverable.example')
            return [['v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA']];
          if (host === '_dmarc.deliverable.example')
            return [['v=DMARC1; p=reject; rua=mailto:dmarc@deliverable.example']];
          if (host === '_mta-sts.deliverable.example') return [['v=STSv1; id=20261222']];
          if (host === '_smtp._tls.deliverable.example')
            return [['v=TLSRPTv1; rua=mailto:tls@deliverable.example']];
          if (host === 'default._bimi.deliverable.example')
            return [['v=BIMI1; l=https://deliverable.example/logo.svg']];
          return [];
        },
        resolveMx: async () => [{ exchange: 'mail.deliverable.example', priority: 10 }],
        resolve4: async () => ['203.0.113.10'],
        resolveCname: async () => [],
        reverse: async () => ['mail.deliverable.example'],
      },
    });
    assert.equal(report.checks.length, 6);
    assert.ok(report.overallScore >= 99 && report.overallScore <= 100);
    for (const key of ['mta_sts', 'tls_rpt', 'bimi', 'ptr']) {
      const check = report.extendedChecks?.find((c) => c.key === key);
      assert.equal(check?.status, 'pass', `Expected ${key} check to pass`);
    }
  });

  it('propagates W3C traceparent, enforces admin RBAC on observability, and completes backup restore round-trip', async () => {
    const parsed = parseOrCreateTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01');
    assert.equal(parsed.traceId, '4bf92f3577b34da6a3ce929d0e0e4736');

    const nonAdminRes = await fetch(`${baseUrl}/api/v1/admin/observability`, {
      headers: { Authorization: 'Bearer userAToken' },
    });
    assert.equal(nonAdminRes.status, 403);

    const adminRes = await fetch(`${baseUrl}/api/v1/admin/observability`, {
      headers: {
        Authorization: 'Bearer adminToken',
        traceparent: '00-11112222333344445555666677778888-9999aaaabbbbcccc-01',
      },
    });
    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.headers.get('x-varkyro-trace-id'), '11112222333344445555666677778888');
    const obsBody = (await adminRes.json()) as Record<string, unknown>;
    assert.ok(obsBody.database);
    assert.ok(obsBody.queue);
    assert.ok(obsBody.antivirus);
    assert.ok(obsBody.objectStorage);

    // Local micro-load check on /api/health (50 requests)
    const samples: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const r = await fetch(`${baseUrl}/api/health`);
      assert.equal(r.status, 200);
      samples.push(performance.now() - t0);
    }
    const pct = computePercentiles(samples);
    assert.ok(pct.p99 >= pct.p95 && pct.p95 >= pct.p50 && pct.p50 >= 0);

    // Backup create -> verify -> restore round-trip on isolated temp files
    const srcStore = path.join(tmpDir, 'restore-src.json');
    const dstStore = path.join(tmpDir, 'restore-dst.json');
    const backupDir = path.join(tmpDir, 'backups');
    fs.writeFileSync(
      srcStore,
      JSON.stringify({ domains: [{ id: 'dom_1', domainName: 'restore.example' }], apiKeys: [] })
    );
    fs.writeFileSync(
      dstStore,
      JSON.stringify({ domains: [{ id: 'dom_existing', domainName: 'keep.example' }], apiKeys: [] })
    );
    const snap = createBackupSnapshot({ storePath: srcStore, backupDir });
    const ver = verifyBackupSnapshot(snap.backupPath);
    assert.equal(ver.ok, true);
    const restored = restoreBackupSafely(snap.backupPath, {
      targetStorePath: dstStore,
      backupDir,
      mode: 'merge',
    });
    assert.equal(restored.ok, true);
    assert.equal(restored.addedCounts.domains, 1);
    assert.equal(restored.preservedExistingCounts.domains, 1);
    const merged = JSON.parse(fs.readFileSync(dstStore, 'utf8'));
    assert.equal(merged.domains.length, 2);
  });
});
