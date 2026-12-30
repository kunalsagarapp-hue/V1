import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-dh-test-'));
const tempStoreFile = path.join(tempDir, 'store.json');
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = tempStoreFile;

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { runDomainHealthAudit } = await import('../server/services/domainHealth.ts');
const { sendViaSmtp } = await import('../server/providers/emailAdapter.ts');
const { resolveRegionRoute } = await import('../server/routing/regionRouter.ts');
const { checkAndTriggerQuotaAlerts } = await import('../server/services/autoEmailEngine.ts');
const { processSingleJobTick } = await import('../server/workers/jobWorker.ts');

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
    uid: 'dh-user-a',
    email: 'dh-alice@example.com',
    name: 'Alice Health',
    emailVerified: true,
    provider: 'google',
  },
  'tok-user-b': {
    uid: 'dh-user-b',
    email: 'dh-bob@example.com',
    name: 'Bob Isolated',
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
  await new Promise<void>((resolve) => setImmediate(resolve));
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Domain Health, SMTP MIME, Region Routing, CSV Import & Worker Retries', () => {
  it('scores optimal, needs-attention, and critical domains honestly via DNS resolver', async () => {
    const optimalReport = await runDomainHealthAudit({
      ownerId: 'dh-user-a',
      domain: 'healthy.example.com',
      region: 'eu-west-1',
      resolver: {
        resolveTxt: async (host: string) => {
          if (host === 'healthy.example.com') {
            return [['v=spf1 include:mmd.varkyro.net ~all']];
          }
          if (host === 'varkyro._domainkey.healthy.example.com') {
            return [['v=DKIM1; k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC8vK2x']];
          }
          if (host === '_dmarc.healthy.example.com') {
            return [['v=DMARC1; p=reject; rua=mailto:dmarc@healthy.example.com']];
          }
          return [];
        },
        resolveMx: async () => [{ exchange: 'inbound-smtp.varkyro.net', priority: 10 }],
        resolve4: async () => ['203.0.113.10'],
        resolveCname: async () => ['vk-euw1.mmd.varkyro.net'],
      },
    });
    assert.equal(optimalReport.grade, 'Optimal');
    assert.ok(optimalReport.overallScore >= 95 && optimalReport.overallScore <= 100);
    assert.equal(optimalReport.checks.length, 6);
    assert.ok(optimalReport.methodologyNote.includes('does not claim third-party ISP inbox placement'));

    const criticalReport = await runDomainHealthAudit({
      ownerId: 'dh-user-a',
      domain: 'broken.example.com',
      resolver: {
        resolveTxt: async () => {
          throw new Error('ENOTFOUND');
        },
        resolveMx: async () => [],
        resolve4: async () => [],
        resolveCname: async () => [],
      },
    });
    assert.equal(criticalReport.grade, 'Critical');
    assert.ok(criticalReport.overallScore < 40);
    assert.ok(criticalReport.warnings.length >= 2);
    assert.ok(criticalReport.recommendations.length >= 3);

    const weakReport = await runDomainHealthAudit({
      ownerId: 'dh-user-a',
      domain: 'weak.example.com',
      resolver: {
        resolveTxt: async (host: string) => {
          if (host === 'weak.example.com') return [['v=spf1 +all']];
          if (host === '_dmarc.weak.example.com') return [['v=DMARC1; p=none']];
          return [];
        },
        resolveMx: async () => [],
        resolve4: async () => [],
        resolveCname: async () => [],
      },
    });
    assert.equal(weakReport.grade, 'Critical');
    assert.equal(weakReport.checks.find((c) => c.key === 'spf')?.status, 'warning');
    assert.equal(weakReport.checks.find((c) => c.key === 'dmarc')?.status, 'warning');
  });

  it('exposes Domain Health HTTP endpoints with strict tenant isolation', async () => {
    const scanRes = await reqJson('POST', '/api/v1/domain-health/scan', 'tok-user-a', {
      domain: 'localhost.invalid',
      region: 'ap-south-1',
    });
    assert.equal(scanRes.status, 200);
    const report = scanRes.data.report as { domain: string; overallScore: number };
    assert.equal(report.domain, 'localhost.invalid');
    assert.equal(typeof report.overallScore, 'number');

    const histA = await reqJson('GET', '/api/v1/domain-health/history', 'tok-user-a');
    assert.equal(histA.status, 200);
    assert.ok((histA.data.reports as unknown[]).length >= 1);

    const histB = await reqJson('GET', '/api/v1/domain-health/history', 'tok-user-b');
    assert.equal(histB.status, 200);
    assert.equal((histB.data.reports as unknown[]).length, 0);
  });

  it('transmits MIME Cc, Reply-To, custom headers, and base64 attachments via SMTP', async () => {
    let capturedMime = '';
    let capturedRcpts: string[] = [];

    const smtpServer = net.createServer((socket) => {
      let inData = false;
      let dataBuf = '';
      socket.write('220 smtp.mock.local ESMTP\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (inData) {
          dataBuf += text;
          if (dataBuf.includes('\r\n.\r\n')) {
            capturedMime = dataBuf.split('\r\n.\r\n')[0];
            inData = false;
            dataBuf = '';
            socket.write('250 2.0.0 Ok\r\n');
          }
          return;
        }
        for (const line of text.split(/\r?\n/).filter(Boolean)) {
          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO')) {
            socket.write('250-smtp.mock.local\r\n250 AUTH PLAIN\r\n');
          } else if (upper.startsWith('AUTH PLAIN')) {
            socket.write('235 2.7.0 Ok\r\n');
          } else if (upper.startsWith('MAIL FROM')) {
            socket.write('250 2.1.0 Ok\r\n');
          } else if (upper.startsWith('RCPT TO')) {
            capturedRcpts.push(line);
            socket.write('250 2.1.5 Ok\r\n');
          } else if (upper === 'DATA') {
            inData = true;
            socket.write('354 End data\r\n');
          } else if (upper === 'QUIT') {
            socket.write('221 Bye\r\n');
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = smtpServer.address();
    assert.ok(addr && typeof addr !== 'string');

    try {
      const routing = resolveRegionRoute({
        requestedRegion: 'eu-west-1',
        strictResidency: true,
        availableProvider: 'SMTP',
      });
      assert.equal(routing.resolvedRegion, 'eu-west-1');
      assert.equal(routing.strictResidency, true);
      assert.equal(routing.fallbackApplied, false);

      const fallbackRouting = resolveRegionRoute({
        requestedRegion: 'mars-west-9',
        strictResidency: false,
        availableProvider: 'Sandbox',
      });
      assert.equal(fallbackRouting.resolvedRegion, 'ap-northeast-1');
      assert.equal(fallbackRouting.fallbackApplied, true);

      const result = await sendViaSmtp(
        {
          from: 'ops@example.com',
          to: 'primary@example.com',
          cc: ['cc@example.com'],
          bcc: ['bcc@example.com'],
          replyTo: 'reply@example.com',
          subject: 'Attachment & Header Test',
          html: '<p>Hello MIME</p>',
          attachments: [
            {
              filename: 'invoice.txt',
              contentType: 'text/plain',
              contentBase64: Buffer.from('Varkyro Invoice #1', 'utf8').toString('base64'),
            },
          ],
          headers: { 'X-Entity-Ref-ID': 'ref_123' },
        },
        routing,
        {
          host: '127.0.0.1',
          port: addr.port,
          user: 'relay-user',
          pass: 'relay-pass',
          allowInsecure: true,
        }
      );

      assert.equal(result.dispatched, true);
      assert.equal(result.status, 'Sent');
      assert.equal(capturedRcpts.length, 3);
      assert.ok(capturedMime.includes('Cc: <cc@example.com>'));
      assert.ok(capturedMime.includes('Reply-To: <reply@example.com>'));
      assert.ok(capturedMime.includes('X-Entity-Ref-ID: ref_123'));
      assert.ok(capturedMime.includes('filename="invoice.txt"'));
      assert.ok(capturedMime.includes(Buffer.from('Varkyro Invoice #1', 'utf8').toString('base64')));
    } finally {
      await new Promise<void>((resolve) => smtpServer.close(() => resolve()));
    }
  });

  it('imports CSV contacts with deduplication and queues broadcasts skipping suppressions', async () => {
    const csvRes = await reqJson('POST', '/api/v1/audience/contacts/import', 'tok-user-a', {
      segment: 'beta-testers',
      csvText: [
        'email,firstName,lastName',
        'one@example.com,One,User',
        'one@example.com,Duplicate,User',
        'suppressed@example.com,Blocked,User',
        'invalid-email,Bad,Row',
      ].join('\n'),
    });
    assert.equal(csvRes.status, 201);
    assert.equal(csvRes.data.importedCount, 2);
    assert.equal(csvRes.data.skippedCount, 1);
    assert.equal(csvRes.data.invalidCount, 1);

    const supRes = await reqJson('POST', '/api/v1/suppressions', 'tok-user-a', {
      email: 'suppressed@example.com',
      reason: 'manual_unsubscribe',
    });
    assert.equal(supRes.status, 201);

    const brdRes = await reqJson('POST', '/api/v1/broadcasts', 'tok-user-a', {
      name: 'Release Notes',
      subject: 'Varkyro v2 Live',
      fromAddress: 'sandbox@varkyro.app',
      html: '<p>Updates</p>',
    });
    assert.equal(brdRes.status, 201);
    const brdId = String((brdRes.data.broadcast as { id: string }).id);

    const sendBrd = await reqJson('POST', `/api/v1/broadcasts/${brdId}/send`, 'tok-user-a');
    assert.equal(sendBrd.status, 200);
    assert.equal(sendBrd.data.queuedCount, 1);

    const pauseRes = await reqJson('POST', `/api/v1/broadcasts/${brdId}/pause`, 'tok-user-a');
    assert.equal(pauseRes.status, 200);
    assert.equal((pauseRes.data.broadcast as { status: string }).status, 'Paused');

    const cancelRes = await reqJson('POST', `/api/v1/broadcasts/${brdId}/cancel`, 'tok-user-a');
    assert.equal(cancelRes.status, 200);
    assert.equal((cancelRes.data.broadcast as { status: string }).status, 'Cancelled');
  });

  it('deduplicates quota alerts and handles job retries & dead-letter failures', async () => {
    await checkAndTriggerQuotaAlerts({
      ownerId: 'dh-user-a',
      recipientEmail: 'dh-alice@example.com',
      planName: 'Starter',
      emailsUsed: 8500,
      emailsLimit: 10000,
      periodStartIso: '2026-12-01T00:00:00.000Z',
    });
    await checkAndTriggerQuotaAlerts({
      ownerId: 'dh-user-a',
      recipientEmail: 'dh-alice@example.com',
      planName: 'Starter',
      emailsUsed: 8600,
      emailsLimit: 10000,
      periodStartIso: '2026-12-01T00:00:00.000Z',
    });
    const alerts = persistentStore.systemEmailNotifications.filter(
      (n) => n.ownerId === 'dh-user-a' && n.eventType === 'quota_warning_80'
    );
    assert.equal(alerts.length, 1);

    const nowIso = new Date().toISOString();
    persistentStore.jobQueue.unshift({
      id: 'job_transient_test',
      ownerId: 'dh-user-a',
      jobType: 'scheduled_digest',
      status: 'queued',
      attempts: 0,
      maxAttempts: 3,
      payloadSummary: 'Digest [simulate-transient-error]',
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });
    persistentStore.jobQueue.unshift({
      id: 'job_hardfail_test',
      ownerId: 'dh-user-a',
      jobType: 'scheduled_digest',
      status: 'queued',
      attempts: 2,
      maxAttempts: 3,
      payloadSummary: 'Digest [simulate-hard-fail]',
      scheduledForIso: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });

    const tick1 = await processSingleJobTick();
    assert.ok(tick1.retried >= 1);
    assert.ok(tick1.failed >= 1);

    const transientJob = persistentStore.jobQueue.find((j) => j.id === 'job_transient_test');
    const hardFailJob = persistentStore.jobQueue.find((j) => j.id === 'job_hardfail_test');
    assert.equal(transientJob?.status, 'retrying');
    assert.equal(hardFailJob?.status, 'failed');
    assert.ok(hardFailJob?.lastError?.includes('[Dead-Letter]'));

    // Backdate scheduledForIso and re-run tick so transient job recovers and completes
    if (transientJob) {
      transientJob.scheduledForIso = new Date(Date.now() - 1000).toISOString();
    }
    await processSingleJobTick();
    assert.equal(transientJob?.status, 'completed');
  });
});
