import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-inbound-test-'));
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.VARKYRO_ATTACHMENTS_DIR = path.join(TMP_DIR, 'attachments');
process.env.INBOUND_WEBHOOK_SECRET = 'test_inbound_hmac_secret_12345';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_rzp_webhook_secret_67890';
process.env.API_SIGNING_SECRET = 'test_api_signing_secret_abcde';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;

const { persistentStore, persistStoreNow, resetStoreForTest } = await import('../server/store.ts');
const {
  getInboundSmtpStatus,
  startInboundSmtpServer,
  stopInboundSmtpServer,
} = await import('../server/inbound/smtpServer.ts');
const { sanitizeEmailHtml } = await import('../server/inbound/mimeParser.ts');
const { createVarkyroApp } = await import('../server.ts');

function sendRawSmtpSession(
  port: number,
  commands: string[]
): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const responses: string[] = [];
    let buffer = '';
    let idx = 0;

    const sendNext = () => {
      if (idx >= commands.length) {
        return;
      }
      const cmd = commands[idx++];
      socket.write(`${cmd}\r\n`);
    };

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).replace(/\r$/, '');
        buffer = buffer.slice(nl + 1);
        responses.push(line);
        // Continue on final reply line (code followed by space, e.g. "220 ", "250 ", "354 ", "550 ")
        if (/^\d{3} /.test(line)) {
          if (idx < commands.length) {
            sendNext();
          }
        }
      }
    });

    socket.on('end', () => resolve(responses));
    socket.on('error', reject);
  });
}

async function startHttpServer() {
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    verifySessionFn: async (token: string) => {
      if (token === 'token-alice') {
        return { uid: 'uid_alice_001', email: 'alice@example.com', emailVerified: true };
      }
      if (token === 'token-bob') {
        return { uid: 'uid_bob_002', email: 'bob@example.com', emailVerified: true };
      }
      throw new Error('Invalid token');
    },
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  return { server, baseUrl };
}

describe('Inbound SMTP Server, MIME Parser, Mailbox API & Razorpay Subscriptions', () => {
  let httpServer: http.Server;
  let baseUrl = '';
  let smtpPort = 0;

  before(async () => {
    resetStoreForTest();
    persistentStore.domains.push({
      id: 'dom_alice_mail',
      ownerId: 'uid_alice_001',
      domainName: 'alice-mail.test',
      region: 'ap-northeast-1',
      status: 'verified',
      enableSending: true,
      enableReceiving: true,
      records: [],
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistStoreNow();

    const smtpStatus = await startInboundSmtpServer({
      host: '127.0.0.1',
      port: 0,
      hostname: 'mx.varkyro.test',
      acceptAllDev: false,
    });
    smtpPort = smtpStatus.port || 0;
    assert.ok(smtpPort > 0, 'Inbound SMTP server should bind an ephemeral TCP port');

    const started = await startHttpServer();
    httpServer = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    await stopInboundSmtpServer();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('sanitizes untrusted HTML strictly (strips script, iframe, event handlers, javascript: URIs)', () => {
    const dirty =
      `<p>Hello <script>alert(1)</script><iframe src="https://evil.test"></iframe>` +
      `<a href="javascript:alert(2)" onclick="evil()">Click</a>` +
      `<img src="x" onerror="steal()" /></p>`;
    const clean = sanitizeEmailHtml(dirty);
    assert.ok(!clean.includes('<script'), 'script tags must be stripped');
    assert.ok(!clean.includes('<iframe'), 'iframe tags must be stripped');
    assert.ok(!clean.includes('onclick'), 'inline event handlers must be stripped');
    assert.ok(!clean.includes('onerror'), 'onerror handlers must be stripped');
    assert.ok(!clean.includes('javascript:'), 'javascript: URIs must be neutralized');
    assert.ok(clean.includes('Hello'), 'benign text must remain');
  });

  it('rejects unknown recipient domain over real TCP SMTP with 550', async () => {
    const replies = await sendRawSmtpSession(smtpPort, [
      'EHLO sender.example.test',
      'MAIL FROM:<external@sender.example.test>',
      'RCPT TO:<nobody@unregistered-domain.test>',
      'QUIT',
    ]);
    assert.ok(
      replies.some((r) => r.startsWith('550 ')),
      `Expected 550 rejection, got: ${replies.join(' | ')}`
    );
  });

  it('receives real multipart MIME email with clean + dangerous quarantined attachments and dot-unstuffing', async () => {
    const boundary = 'bnd_test_123';
    const safePdfB64 = Buffer.from('%PDF-1.4\n%Safe Invoice\n').toString('base64');
    const exeB64 = Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.from('FAKE_PE')]).toString('base64');

    const mimeLines = [
      'From: Billing <billing@vendor.test>',
      'To: support@alice-mail.test',
      'Subject: Invoice #402',
      'Message-ID: <inv-402@vendor.test>',
      'Authentication-Results: mx.varkyro.test; spf=pass; dkim=pass; dmarc=pass',
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: multipart/alternative; boundary="alt_1"',
      '',
      '--alt_1',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Please find your invoice attached.',
      '..Leading dot line preserved correctly.',
      '--alt_1',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Please find your <b>invoice</b> attached.</p><script>window.pwn=true</script>',
      '--alt_1--',
      `--${boundary}`,
      'Content-Type: application/pdf; name="invoice-402.pdf"',
      'Content-Disposition: attachment; filename="invoice-402.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      safePdfB64,
      `--${boundary}`,
      'Content-Type: application/octet-stream; name="malware.exe"',
      'Content-Disposition: attachment; filename="malware.exe"',
      'Content-Transfer-Encoding: base64',
      '',
      exeB64,
      `--${boundary}--`,
      '.',
    ].join('\r\n');

    const replies = await sendRawSmtpSession(smtpPort, [
      'EHLO vendor.test',
      'MAIL FROM:<billing@vendor.test>',
      'RCPT TO:<support@alice-mail.test>',
      'DATA',
      mimeLines,
      'QUIT',
    ]);
    assert.ok(
      replies.some((r) => r.startsWith('250 2.0.0 OK queued as msg_')),
      `Expected queued 250 reply, got: ${replies.join(' | ')}`
    );

    const listRes = await fetch(`${baseUrl}/api/v1/mailbox/messages?folder=inbox`, {
      headers: { Authorization: 'Bearer token-alice' },
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { messages: Array<Record<string, any>> };
    const invoiceMsg = listJson.messages.find((m) => m.subject === 'Invoice #402');
    assert.ok(invoiceMsg, 'Invoice #402 should land in Alice inbox');
    // Direct untrusted SMTP must NOT trust sender-supplied Authentication-Results pass claims
    assert.equal(invoiceMsg.authResults.spf, 'none');
    assert.equal(invoiceMsg.authResults.dkim, 'none');
    assert.equal(invoiceMsg.authResults.dmarc, 'none');
    assert.ok(
      String(invoiceMsg.authResults.rawHeader || '').includes('untrusted-sender-header-ignored'),
      'Untrusted sender Authentication-Results header must be flagged as ignored'
    );
    assert.ok(invoiceMsg.textBody.includes('\n.Leading dot line preserved correctly.'), 'RFC 5321 dot-unstuffing must apply');
    assert.ok(!invoiceMsg.htmlBodySanitized.includes('<script'), 'script must be stripped in stored HTML');
    assert.equal(invoiceMsg.attachments.length, 2);

    const cleanAtt = invoiceMsg.attachments.find((a: any) => a.filename === 'invoice-402.pdf');
    const badAtt = invoiceMsg.attachments.find((a: any) => a.filename === 'malware.exe');
    assert.equal(cleanAtt.scanStatus, 'clean');
    assert.equal(badAtt.scanStatus, 'quarantined');

    // Clean attachment downloads with nosniff + attachment disposition
    const dlOk = await fetch(`${baseUrl}/api/v1/mailbox/attachments/${cleanAtt.id}/download`, {
      headers: { Authorization: 'Bearer token-alice' },
    });
    assert.equal(dlOk.status, 200);
    assert.equal(dlOk.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((dlOk.headers.get('content-disposition') || '').includes('attachment;'));

    // Quarantined attachment download is blocked
    const dlBlocked = await fetch(`${baseUrl}/api/v1/mailbox/attachments/${badAtt.id}/download`, {
      headers: { Authorization: 'Bearer token-alice' },
    });
    assert.equal(dlBlocked.status, 403);

    // Cross-tenant isolation: Bob cannot read Alice's message or attachment
    const bobRead = await fetch(`${baseUrl}/api/v1/mailbox/messages/${invoiceMsg.id}`, {
      headers: { Authorization: 'Bearer token-bob' },
    });
    assert.equal(bobRead.status, 404);
    const bobDl = await fetch(`${baseUrl}/api/v1/mailbox/attachments/${cleanAtt.id}/download`, {
      headers: { Authorization: 'Bearer token-bob' },
    });
    assert.equal(bobDl.status, 404);
  });

  it('threads In-Reply-To replies, routes spam to spam folder, and flags DSN bounces', async () => {
    // 1. Reply threaded to Invoice #402
    const replyMime = [
      'From: Alice Customer <client@vendor.test>',
      'To: support@alice-mail.test',
      'Subject: Re: Invoice #402',
      'Message-ID: <inv-402-reply@vendor.test>',
      'In-Reply-To: <inv-402@vendor.test>',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Thanks, payment scheduled!',
      '.',
    ].join('\r\n');

    await sendRawSmtpSession(smtpPort, [
      'EHLO vendor.test',
      'MAIL FROM:<client@vendor.test>',
      'RCPT TO:<support@alice-mail.test>',
      'DATA',
      replyMime,
      'QUIT',
    ]);

    const inboxJson = (await (
      await fetch(`${baseUrl}/api/v1/mailbox/messages?folder=inbox`, {
        headers: { Authorization: 'Bearer token-alice' },
      })
    ).json()) as { messages: Array<Record<string, any>> };
    const orig = inboxJson.messages.find((m) => m.messageIdHeader === '<inv-402@vendor.test>');
    const rep = inboxJson.messages.find((m) => m.messageIdHeader === '<inv-402-reply@vendor.test>');
    assert.ok(orig && rep);
    assert.equal(rep.threadId, orig.threadId, 'In-Reply-To reply must share parent threadId');

    // 2. Spam email routed to spam folder
    const spamMime = [
      'From: prize@scam.invalid',
      'To: support@alice-mail.test',
      'Subject: Claim your prize lottery winner',
      'X-Spam-Flag: YES',
      'Authentication-Results: mx.varkyro.test; spf=fail; dkim=fail; dmarc=fail',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Urgent action required! Wire transfer now to claim your prize.',
      '.',
    ].join('\r\n');

    await sendRawSmtpSession(smtpPort, [
      'EHLO scam.invalid',
      'MAIL FROM:<prize@scam.invalid>',
      'RCPT TO:<support@alice-mail.test>',
      'DATA',
      spamMime,
      'QUIT',
    ]);

    const spamJson = (await (
      await fetch(`${baseUrl}/api/v1/mailbox/messages?folder=spam`, {
        headers: { Authorization: 'Bearer token-alice' },
      })
    ).json()) as { messages: Array<Record<string, any>> };
    assert.ok(spamJson.messages.length >= 1, 'Spam message must be placed into spam folder');
    assert.ok(spamJson.messages[0].spamScore >= 5);

    // 3. Bounce DSN detection
    const bounceMime = [
      'From: MAILER-DAEMON@remote-mx.test',
      'To: support@alice-mail.test',
      'Subject: Undeliverable: Welcome email',
      'Content-Type: multipart/report; report-type=delivery-status; boundary="dsn_bnd"',
      '',
      '--dsn_bnd',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Diagnostic-Code: smtp; 550 5.1.1 User unknown',
      'Status: 5.1.1',
      '--dsn_bnd--',
      '.',
    ].join('\r\n');

    await sendRawSmtpSession(smtpPort, [
      'EHLO remote-mx.test',
      'MAIL FROM:<>',
      'RCPT TO:<support@alice-mail.test>',
      'DATA',
      bounceMime,
      'QUIT',
    ]);

    const status = getInboundSmtpStatus();
    assert.ok(status.bounceCount >= 1, 'Bounce counter should increment on DSN');
  });

  it('verifies HMAC signature on POST /api/v1/inbound/webhook and supports drafts + folder lifecycle', async () => {
    const payload = JSON.stringify({
      from: 'hook@partner.test',
      to: 'hello@alice-mail.test',
      subject: 'Webhook Relay Test',
      text: 'Delivered through signed HTTP inbound webhook.',
      authenticationResults: 'relay; spf=pass; dkim=pass; dmarc=pass',
    });

    const badRes = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': 'deadbeef',
      },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    const goodSig = crypto
      .createHmac('sha256', process.env.INBOUND_WEBHOOK_SECRET!)
      .update(payload)
      .digest('hex');

    const okRes = await fetch(`${baseUrl}/api/v1/inbound/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-varkyro-inbound-signature': goodSig,
      },
      body: payload,
    });
    assert.equal(okRes.status, 202);
    const okJson = (await okRes.json()) as { accepted: boolean; messageId: string };
    assert.equal(okJson.accepted, true);

    // Move message to trash then permanently delete
    const trashRes = await fetch(`${baseUrl}/api/v1/mailbox/messages/${okJson.messageId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-alice' },
    });
    assert.equal(trashRes.status, 200);
    const trashJson = (await trashRes.json()) as { movedToTrash: boolean };
    assert.equal(trashJson.movedToTrash, true);

    const permRes = await fetch(`${baseUrl}/api/v1/mailbox/messages/${okJson.messageId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer token-alice' },
    });
    assert.equal(permRes.status, 200);
    const permJson = (await permRes.json()) as { deleted: boolean };
    assert.equal(permJson.deleted, true);

    // Draft create & update
    const d1 = (await (
      await fetch(`${baseUrl}/api/v1/mailbox/drafts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice',
        },
        body: JSON.stringify({ to: 'team@vendor.test', subject: 'Draft v1', text: 'Initial' }),
      })
    ).json()) as { draft: { id: string; subject: string } };
    assert.equal(d1.draft.subject, 'Draft v1');

    const d2 = (await (
      await fetch(`${baseUrl}/api/v1/mailbox/drafts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-alice',
        },
        body: JSON.stringify({
          id: d1.draft.id,
          to: 'team@vendor.test',
          subject: 'Draft v2',
          text: 'Updated',
        }),
      })
    ).json()) as { draft: { id: string; subject: string } };
    assert.equal(d2.draft.id, d1.draft.id);
    assert.equal(d2.draft.subject, 'Draft v2');
  });

  it('enforces full Razorpay Subscriptions lifecycle, signature checks, and idempotent webhooks', async () => {
    // 1. Create pending subscription (must NOT activate yet)
    const createRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({ planSlug: 'starter' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      mode: string;
      subscriptionId: string;
      previewPaymentId: string;
      previewSignature: string;
    };
    assert.equal(created.mode, 'sandbox');
    assert.equal(persistentStore.workspaceSubscriptions['uid_alice_001'].status, 'created');

    // 2. Reject tampered signature
    const badVerify = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({
        subscriptionId: created.subscriptionId,
        paymentId: created.previewPaymentId,
        signature: 'deadbeef',
        planSlug: 'starter',
      }),
    });
    assert.equal(badVerify.status, 400);

    // 3. Verify valid signature -> active
    const goodVerify = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({
        subscriptionId: created.subscriptionId,
        paymentId: created.previewPaymentId,
        signature: created.previewSignature,
        planSlug: 'starter',
      }),
    });
    assert.equal(goodVerify.status, 200);
    assert.equal(persistentStore.workspaceSubscriptions['uid_alice_001'].status, 'active');

    // 4. Signed webhook lifecycle: halted -> charged -> duplicate replay rejected
    const sendRzpWebhook = async (eventId: string, bodyObj: Record<string, unknown>) => {
      const raw = JSON.stringify(bodyObj);
      const sig = crypto
        .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
        .update(raw)
        .digest('hex');
      return fetch(`${baseUrl}/api/v1/billing/razorpay/webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': sig,
          'x-razorpay-event-id': eventId,
        },
        body: raw,
      });
    };

    const haltedRes = await sendRzpWebhook('evt_sub_halted_1', {
      event: 'subscription.halted',
      payload: {
        subscription: {
          entity: {
            id: created.subscriptionId,
            notes: { ownerId: 'uid_alice_001', planSlug: 'starter' },
          },
        },
      },
    });
    assert.equal(haltedRes.status, 200);
    assert.equal(persistentStore.workspaceSubscriptions['uid_alice_001'].status, 'halted');

    const chargedRes = await sendRzpWebhook('evt_sub_charged_1', {
      event: 'subscription.charged',
      payload: {
        subscription: {
          entity: {
            id: created.subscriptionId,
            notes: { ownerId: 'uid_alice_001', planSlug: 'starter' },
          },
        },
        payment: {
          entity: {
            id: 'pay_recurring_001',
            amount: 49900,
            currency: 'INR',
          },
        },
      },
    });
    assert.equal(chargedRes.status, 200);
    assert.equal(persistentStore.workspaceSubscriptions['uid_alice_001'].status, 'active');

    const replayRes = await sendRzpWebhook('evt_sub_charged_1', {
      event: 'subscription.charged',
      payload: {
        subscription: { entity: { id: created.subscriptionId } },
      },
    });
    const replayJson = (await replayRes.json()) as { duplicate: boolean };
    assert.equal(replayJson.duplicate, true);

    // 5. Cancel at period end
    const cancelRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/cancel-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-alice',
      },
      body: JSON.stringify({ cancelAtCycleEnd: true }),
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(persistentStore.workspaceSubscriptions['uid_alice_001'].cancelAtCycleEnd, true);

    const eventsRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/subscription-events`, {
      headers: { Authorization: 'Bearer token-alice' },
    });
    const eventsJson = (await eventsRes.json()) as { events: Array<{ eventType: string }> };
    assert.ok(eventsJson.events.length >= 4, 'Lifecycle events should be recorded');
  });

  it('keeps migration 010 strictly additive, UUID-aligned, and RLS-enabled', () => {
    const sql = fs.readFileSync(
      path.resolve('supabase/migrations/010_inbound_mailboxes_and_subscriptions.sql'),
      'utf8'
    );
    const sqlNoComments = sql.replace(/--.*$/gm, '');
    assert.ok(!/\bDROP\s+TABLE\b/i.test(sqlNoComments), 'Must not DROP tables');
    assert.ok(!/\bTRUNCATE\b/i.test(sqlNoComments), 'Must not TRUNCATE tables');
    assert.ok(!/\bDELETE\s+FROM\b/i.test(sqlNoComments), 'Must not DELETE data');
    for (const table of [
      'mailboxes',
      'message_threads',
      'inbound_messages',
      'inbound_attachments',
      'razorpay_plans',
      'razorpay_subscription_events',
    ]) {
      assert.ok(
        new RegExp(`ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`, 'i').test(sql) &&
          sql.includes(`public.${table}`),
        `Expected ${table} with RLS enabled`
      );
    }
    assert.ok(sql.includes('UUID NOT NULL REFERENCES public.profiles(id)'));
  });
});
