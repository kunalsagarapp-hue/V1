import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import {
  persistentStore,
  persistStoreNow,
  type MailboxFolder,
  type ServerAttachmentMeta,
  type ServerEmailRecord,
  type ServerMailboxMessageRecord,
} from '../store.ts';
import {
  saveInboundAttachment,
  saveInboundAttachmentAsync,
} from './attachmentStore.ts';
import {
  extractSingleEmail,
  normalizeSubjectForThreading,
  parseRawMimeEmail,
} from './mimeParser.ts';

export const MAX_INBOUND_MESSAGE_BYTES = 15 * 1024 * 1024; // 15 MB
export const SPAM_FOLDER_THRESHOLD = 5;

export interface InboundSmtpStatus {
  running: boolean;
  host: string;
  port: number | null;
  tlsEnabled: boolean;
  hostname: string;
  configuredViaEnv: boolean;
  acceptAllDev: boolean;
  receivedCount: number;
  rejectedCount: number;
  spamCount: number;
  bounceCount: number;
  lastError: string | null;
  startedAtIso: string | null;
}

export interface IngestInboundResult {
  accepted: boolean;
  messageId?: string;
  threadId?: string;
  ownerId?: string;
  folder?: MailboxFolder;
  spamScore?: number;
  isBounce?: boolean;
  attachmentCount?: number;
  quarantinedAttachmentCount?: number;
  rejectReason?: string;
}

let activeServer: net.Server | null = null;
let serverRunning = false;
let boundHost = '0.0.0.0';
let boundPort: number | null = null;
let tlsReady = false;
let serverHostname = 'mail.varkyro.com';
let startedAtIso: string | null = null;
let lastError: string | null = null;
let receivedCount = 0;
let rejectedCount = 0;
let spamCount = 0;
let bounceCount = 0;
let inboundWebhookNotifier:
  | ((ownerId: string, eventType: string, payload: Record<string, unknown>) => void)
  | null = null;

export function registerInboundWebhookNotifier(
  fn: (ownerId: string, eventType: string, payload: Record<string, unknown>) => void
): void {
  inboundWebhookNotifier = fn;
}

export function getInboundSmtpStatus(): InboundSmtpStatus {
  return {
    running: serverRunning,
    host: boundHost,
    port: boundPort,
    tlsEnabled: tlsReady,
    hostname: serverHostname,
    configuredViaEnv: process.env.INBOUND_SMTP_ENABLED === 'true',
    acceptAllDev: process.env.INBOUND_SMTP_ACCEPT_ALL_DEV === 'true',
    receivedCount,
    rejectedCount,
    spamCount,
    bounceCount,
    lastError,
    startedAtIso,
  };
}

function getDomainFromAddress(email: string): string {
  const clean = extractSingleEmail(email);
  const at = clean.lastIndexOf('@');
  if (at < 0) return '';
  return clean.slice(at + 1).trim().toLowerCase();
}

export function resolveOwnerForRecipient(
  recipientAddress: string,
  options?: { allowFallbackOwnerId?: string; acceptAllDev?: boolean }
): { ownerId: string; domainName: string; mailboxId?: string; canonicalAddress?: string } | null {
  const cleanRecipient = extractSingleEmail(recipientAddress).toLowerCase();
  const domainName = getDomainFromAddress(cleanRecipient);
  if (!domainName) return null;

  // Check explicit hosted mailbox or alias first
  const hostedMatch = persistentStore.hostedMailboxes.find(
    (m) =>
      m.address.toLowerCase() === cleanRecipient ||
      m.aliases.some((alias) => alias.toLowerCase() === cleanRecipient)
  );
  if (hostedMatch) {
    if (hostedMatch.suspended) {
      return null;
    }
    const matchingDomain = persistentStore.domains.find(
      (d) =>
        d.ownerId === hostedMatch.ownerId &&
        d.domainName.trim().toLowerCase() === domainName
    );
    if (
      matchingDomain &&
      matchingDomain.enableReceiving === false
    ) {
      return null;
    }
    return {
      ownerId: hostedMatch.ownerId,
      domainName,
      mailboxId: hostedMatch.id,
      canonicalAddress: hostedMatch.address,
    };
  }

  const matched = persistentStore.domains.find(
    (d) =>
      d.domainName.trim().toLowerCase() === domainName &&
      d.enableReceiving !== false &&
      (d.status === 'verified' || process.env.INBOUND_SMTP_ALLOW_UNVERIFIED === 'true' || options?.acceptAllDev)
  );
  if (matched) {
    return { ownerId: matched.ownerId, domainName };
  }

  if (options?.allowFallbackOwnerId) {
    return { ownerId: options.allowFallbackOwnerId, domainName };
  }

  const allowUnverifiedDomain = persistentStore.domains.find(
    (d) => d.domainName.trim().toLowerCase() === domainName
  );
  if (allowUnverifiedDomain && process.env.NODE_ENV !== 'production' && options?.acceptAllDev) {
    return { ownerId: allowUnverifiedDomain.ownerId, domainName };
  }

  return null;
}

export function resolveThreadIdForMessage(input: {
  ownerId: string;
  inReplyTo?: string;
  references: string[];
  subject: string;
}): string {
  const candidateIds = new Set<string>();
  if (input.inReplyTo) candidateIds.add(input.inReplyTo.trim());
  for (const ref of input.references) {
    if (ref.trim()) candidateIds.add(ref.trim());
  }

  if (candidateIds.size > 0) {
    const existingByRef = persistentStore.mailboxMessages.find(
      (m) =>
        m.ownerId === input.ownerId &&
        (candidateIds.has(m.messageIdHeader) || m.references.some((r) => candidateIds.has(r)))
    );
    if (existingByRef) return existingByRef.threadId;
  }

  const normSubj = normalizeSubjectForThreading(input.subject);
  if (normSubj && normSubj !== '(no subject)') {
    const existingBySubj = persistentStore.mailboxMessages.find(
      (m) =>
        m.ownerId === input.ownerId &&
        normalizeSubjectForThreading(m.subject) === normSubj
    );
    if (existingBySubj) return existingBySubj.threadId;
  }

  return `thr_${crypto.randomUUID().slice(0, 12)}`;
}

export interface IngestInboundInput {
  rawMime: string | Buffer;
  envelopeFrom?: string;
  envelopeRecipients?: string[];
  source: 'inbound_smtp' | 'inbound_webhook';
  explicitOwnerId?: string;
  acceptAllDev?: boolean;
  trustedAuthBoundary?: boolean;
}

function finalizeInboundMessage(params: {
  input: IngestInboundInput;
  parsed: ReturnType<typeof parseRawMimeEmail>;
  recipients: string[];
  primaryRecipient: string;
  ownerId: string;
  msgId: string;
  threadId: string;
  savedAttachments: ServerAttachmentMeta[];
  quarantinedAttachmentCount: number;
}): IngestInboundResult {
  const {
    input,
    parsed,
    recipients,
    primaryRecipient,
    ownerId,
    msgId,
    threadId,
    savedAttachments,
    quarantinedAttachmentCount,
  } = params;

  const folder: MailboxFolder =
    parsed.spamScore >= SPAM_FOLDER_THRESHOLD ? 'spam' : 'inbox';
  const nowIso = new Date().toISOString();
  const fromAddr =
    parsed.from !== 'unknown@unknown.invalid'
      ? parsed.from
      : extractSingleEmail(input.envelopeFrom || '') || 'unknown@unknown.invalid';

  const record: ServerMailboxMessageRecord = {
    id: msgId,
    ownerId,
    threadId,
    mailboxAddress: primaryRecipient,
    folder,
    direction: 'inbound',
    fromAddress: fromAddr,
    toAddresses: parsed.to.length > 0 ? parsed.to : recipients,
    ccAddresses: parsed.cc,
    bccAddresses: [],
    replyTo: parsed.replyTo,
    subject: parsed.subject,
    textBody: parsed.textBody,
    htmlBodySanitized: parsed.htmlBodySanitized,
    snippet: parsed.snippet,
    messageIdHeader: parsed.messageId,
    inReplyTo: parsed.inReplyTo,
    references: parsed.references,
    read: false,
    starred: false,
    attachments: savedAttachments,
    spamScore: parsed.spamScore,
    spamReasons: parsed.spamReasons,
    isBounce: parsed.isBounce,
    bounceReason: parsed.bounceReason,
    authResults: parsed.authResults,
    source: input.source,
    rawSizeBytes: parsed.rawSizeBytes,
    createdAtIso: parsed.dateIso || nowIso,
    updatedAtIso: nowIso,
  };

  persistentStore.mailboxMessages.unshift(record);

  // Update hosted mailbox storage usage & enqueue automatic forwarding jobs if configured
  const cleanPrimary = primaryRecipient.toLowerCase();
  const hostedBox = persistentStore.hostedMailboxes.find(
    (m) =>
      m.ownerId === ownerId &&
      !m.suspended &&
      (m.address.toLowerCase() === cleanPrimary ||
        m.aliases.some((a) => a.toLowerCase() === cleanPrimary))
  );
  if (hostedBox) {
    const addedBytes =
      parsed.rawSizeBytes + savedAttachments.reduce((sum, a) => sum + (a.sizeBytes || 0), 0);
    hostedBox.storageUsedBytes = (hostedBox.storageUsedBytes || 0) + addedBytes;
    hostedBox.updatedAtIso = nowIso;
    record.mailboxAddress = hostedBox.address;
    if (Array.isArray(hostedBox.forwardTo) && hostedBox.forwardTo.length > 0 && folder !== 'spam') {
      for (const fwdTarget of hostedBox.forwardTo) {
        if (fwdTarget && fwdTarget.toLowerCase() !== cleanPrimary) {
          persistentStore.jobQueue.unshift({
            id: `job_fwd_${crypto.randomUUID().slice(0, 10)}`,
            ownerId,
            jobType: 'email_send',
            status: 'queued',
            attempts: 0,
            maxAttempts: 2,
            idempotencyKey: `fwd_${msgId}_${fwdTarget}`,
            payloadSummary: `Forwarding inbound mail from ${hostedBox.address} to ${fwdTarget}`,
            payload: {
              from: hostedBox.address,
              to: fwdTarget,
              subject: `Fwd: ${parsed.subject}`,
              text: `--- Forwarded message from ${fromAddr} ---\n\n${parsed.textBody}`,
              html: parsed.htmlBodySanitized || undefined,
            },
            scheduledForIso: nowIso,
            createdAtIso: nowIso,
            updatedAtIso: nowIso,
          });
        }
      }
    }
  }

  // Mirror into emailRecords so existing logs/analytics reflect real received mail
  const emailLog: ServerEmailRecord = {
    id: `eml_in_${crypto.randomUUID().slice(0, 10)}`,
    ownerId,
    direction: 'receiving',
    fromAddress: fromAddr,
    toAddress: primaryRecipient,
    subject: parsed.subject,
    status: parsed.isBounce ? 'Bounced' : 'Received',
    provider: input.source === 'inbound_smtp' ? 'Varkyro Inbound SMTP' : 'Varkyro Inbound Webhook',
    region: 'ap-northeast-1',
    latencyMs: 0,
    externalMessageId: parsed.messageId,
    attachmentCount: savedAttachments.length,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.emailRecords.unshift(emailLog);

  // Track counters
  receivedCount += 1;
  if (folder === 'spam') spamCount += 1;
  if (parsed.isBounce) bounceCount += 1;

  // Record inbound webhook event
  persistentStore.webhookEvents.unshift({
    id: `whevt_${crypto.randomUUID().slice(0, 10)}`,
    ownerId,
    provider: input.source,
    eventType: parsed.isBounce ? 'email.bounced' : 'email.received',
    maskedRecipient: primaryRecipient,
    emailId: emailLog.id,
    statusCode: 200,
    idempotencyKey: `in_${parsed.messageId}`,
    timestampIso: nowIso,
  });

  if (inboundWebhookNotifier) {
    try {
      inboundWebhookNotifier(ownerId, parsed.isBounce ? 'email.bounced' : 'email.received', {
        messageId: msgId,
        threadId,
        from: fromAddr,
        to: recipients,
        subject: parsed.subject,
        folder,
        spamScore: parsed.spamScore,
        isBounce: parsed.isBounce,
        bounceReason: parsed.bounceReason,
        attachmentCount: savedAttachments.length,
      });
    } catch {
      // Do not fail SMTP reception because of outbound webhook error
    }
  }

  persistStoreNow();

  return {
    accepted: true,
    messageId: msgId,
    threadId,
    ownerId,
    folder,
    spamScore: parsed.spamScore,
    isBounce: parsed.isBounce,
    attachmentCount: savedAttachments.length,
    quarantinedAttachmentCount,
  };
}

function prepareInboundEnvelope(input: IngestInboundInput):
  | { ok: false; result: IngestInboundResult }
  | {
      ok: true;
      parsed: ReturnType<typeof parseRawMimeEmail>;
      recipients: string[];
      primaryRecipient: string;
      ownerId: string;
      msgId: string;
      threadId: string;
    } {
  const rawBuffer = Buffer.isBuffer(input.rawMime)
    ? input.rawMime
    : Buffer.from(input.rawMime, 'utf8');

  if (rawBuffer.byteLength === 0) {
    rejectedCount += 1;
    return { ok: false, result: { accepted: false, rejectReason: 'Empty email payload' } };
  }
  if (rawBuffer.byteLength > MAX_INBOUND_MESSAGE_BYTES) {
    rejectedCount += 1;
    return {
      ok: false,
      result: {
        accepted: false,
        rejectReason: `Message exceeds maximum inbound size (${Math.round(
          MAX_INBOUND_MESSAGE_BYTES / (1024 * 1024)
        )} MB)`,
      },
    };
  }

  const trustedAuth =
    input.trustedAuthBoundary === true && input.source === 'inbound_webhook';
  const parsed = parseRawMimeEmail(rawBuffer, { trustedAuthBoundary: trustedAuth });
  const recipients =
    input.envelopeRecipients && input.envelopeRecipients.length > 0
      ? input.envelopeRecipients.map((r) => extractSingleEmail(r)).filter(Boolean)
      : parsed.to;

  if (recipients.length === 0) {
    rejectedCount += 1;
    return {
      ok: false,
      result: { accepted: false, rejectReason: 'No valid recipient address specified' },
    };
  }

  const primaryRecipient = recipients[0];
  const resolved = input.explicitOwnerId
    ? { ownerId: input.explicitOwnerId, domainName: getDomainFromAddress(primaryRecipient) }
    : resolveOwnerForRecipient(primaryRecipient, {
        acceptAllDev:
          input.acceptAllDev ?? process.env.INBOUND_SMTP_ACCEPT_ALL_DEV === 'true',
      });

  if (!resolved) {
    rejectedCount += 1;
    return {
      ok: false,
      result: {
        accepted: false,
        rejectReason: `Domain for ${primaryRecipient} is not registered/enabled for receiving`,
      },
    };
  }

  const { ownerId } = resolved;
  const msgId = `msg_${crypto.randomUUID().slice(0, 12)}`;
  const threadId = resolveThreadIdForMessage({
    ownerId,
    inReplyTo: parsed.inReplyTo,
    references: parsed.references,
    subject: parsed.subject,
  });

  return {
    ok: true,
    parsed,
    recipients,
    primaryRecipient,
    ownerId,
    msgId,
    threadId,
  };
}

export function ingestInboundEmail(input: IngestInboundInput): IngestInboundResult {
  const prep = prepareInboundEnvelope(input);
  if (!prep.ok) return prep.result;

  const savedAttachments: ServerAttachmentMeta[] = [];
  let quarantinedAttachmentCount = 0;
  for (const att of prep.parsed.attachments) {
    const meta = saveInboundAttachment({
      ownerId: prep.ownerId,
      messageId: prep.msgId,
      filename: att.filename,
      contentType: att.contentType,
      content: att.content,
    });
    if (meta.scanStatus === 'quarantined') quarantinedAttachmentCount += 1;
    savedAttachments.push(meta);
  }

  return finalizeInboundMessage({
    input,
    parsed: prep.parsed,
    recipients: prep.recipients,
    primaryRecipient: prep.primaryRecipient,
    ownerId: prep.ownerId,
    msgId: prep.msgId,
    threadId: prep.threadId,
    savedAttachments,
    quarantinedAttachmentCount,
  });
}

export async function ingestInboundEmailAsync(
  input: IngestInboundInput
): Promise<IngestInboundResult> {
  const prep = prepareInboundEnvelope(input);
  if (!prep.ok) return prep.result;

  const savedAttachments: ServerAttachmentMeta[] = [];
  let quarantinedAttachmentCount = 0;
  for (const att of prep.parsed.attachments) {
    const meta = await saveInboundAttachmentAsync({
      ownerId: prep.ownerId,
      messageId: prep.msgId,
      filename: att.filename,
      contentType: att.contentType,
      content: att.content,
    });
    if (meta.scanStatus === 'quarantined') quarantinedAttachmentCount += 1;
    savedAttachments.push(meta);
  }

  return finalizeInboundMessage({
    input,
    parsed: prep.parsed,
    recipients: prep.recipients,
    primaryRecipient: prep.primaryRecipient,
    ownerId: prep.ownerId,
    msgId: prep.msgId,
    threadId: prep.threadId,
    savedAttachments,
    quarantinedAttachmentCount,
  });
}

function loadTlsOptionsFromEnv(customCert?: string | Buffer, customKey?: string | Buffer): tls.TlsOptions | null {
  try {
    if (customCert && customKey) {
      return { cert: customCert, key: customKey };
    }
    const certPath = process.env.INBOUND_SMTP_TLS_CERT_PATH?.trim();
    const keyPath = process.env.INBOUND_SMTP_TLS_KEY_PATH?.trim();
    if (certPath && keyPath && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
      return {
        cert: fs.readFileSync(certPath),
        key: fs.readFileSync(keyPath),
      };
    }
    return null;
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Failed to load inbound SMTP TLS certificate';
    return null;
  }
}

export interface StartInboundSmtpOptions {
  host?: string;
  port?: number;
  hostname?: string;
  acceptAllDev?: boolean;
  tlsCert?: string | Buffer;
  tlsKey?: string | Buffer;
}

export async function startInboundSmtpServer(
  options?: StartInboundSmtpOptions
): Promise<InboundSmtpStatus> {
  if (activeServer && serverRunning) {
    return getInboundSmtpStatus();
  }

  const host = options?.host || process.env.INBOUND_SMTP_HOST || '0.0.0.0';
  const port =
    typeof options?.port === 'number'
      ? options.port
      : Number(process.env.INBOUND_SMTP_PORT || 2525);
  const hostname = options?.hostname || process.env.INBOUND_SMTP_HOSTNAME || 'mail.varkyro.com';
  const acceptAllDev =
    options?.acceptAllDev ?? process.env.INBOUND_SMTP_ACCEPT_ALL_DEV === 'true';
  const tlsOpts = loadTlsOptionsFromEnv(options?.tlsCert, options?.tlsKey);

  const serverHostnameVal = hostname;
  boundHost = host;
  serverHostname = serverHostnameVal;
  tlsReady = Boolean(tlsOpts);
  lastError = null;
  const requireTls =
    process.env.INBOUND_SMTP_REQUIRE_TLS === 'true' ||
    (process.env.NODE_ENV === 'production' && Boolean(tlsOpts));
  const maxConcurrentConnections = Number(process.env.INBOUND_SMTP_MAX_CONNECTIONS || 100);
  const maxPerIpPerMinute = Number(process.env.INBOUND_SMTP_MAX_PER_IP_MIN || 30);
  const ipRateBuckets = new Map<string, { count: number; resetAt: number }>();
  let openConnections = 0;

  const allowIpConnection = (ip: string): boolean => {
    const now = Date.now();
    const cur = ipRateBuckets.get(ip);
    if (!cur || now >= cur.resetAt) {
      ipRateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (cur.count >= maxPerIpPerMinute) return false;
    cur.count += 1;
    return true;
  };

  const attachSessionHandlers = (initialSocket: net.Socket) => {
    const remoteIp = initialSocket.remoteAddress || 'unknown';
    if (openConnections >= maxConcurrentConnections || !allowIpConnection(remoteIp)) {
      initialSocket.write('421 4.7.0 Too many connections; try again later\r\n');
      initialSocket.end();
      return;
    }
    openConnections += 1;
    let decremented = false;
    const onClosed = () => {
      if (!decremented) {
        decremented = true;
        openConnections = Math.max(0, openConnections - 1);
      }
    };
    initialSocket.once('close', onClosed);

    let socket: net.Socket | tls.TLSSocket = initialSocket;
    let isTlsActive = initialSocket instanceof tls.TLSSocket;
    let lineBuffer = '';
    let inDataMode = false;
    let dataChunks: string[] = [];
    let dataByteCount = 0;
    let mailFrom = '';
    let rcptToList: string[] = [];
    let greeted = false;
    let invalidCommandCount = 0;

    const writeLine = (line: string) => {
      if (!socket.destroyed && socket.writable) {
        socket.write(`${line}\r\n`);
      }
    };

    const resetTransaction = () => {
      inDataMode = false;
      dataChunks = [];
      dataByteCount = 0;
      mailFrom = '';
      rcptToList = [];
    };

    let commandQueue: Promise<void> = Promise.resolve();

    const processLine = async (rawLine: string) => {
      if (inDataMode) {
        if (rawLine === '.') {
          inDataMode = false;
          const mimeText = dataChunks.join('\r\n');
          const capturedFrom = mailFrom;
          const capturedTo = [...rcptToList];
          resetTransaction();
          const result = await ingestInboundEmailAsync({
            rawMime: mimeText,
            envelopeFrom: capturedFrom,
            envelopeRecipients: capturedTo,
            source: 'inbound_smtp',
            acceptAllDev,
          });
          if (result.accepted) {
            writeLine(`250 2.0.0 OK queued as ${result.messageId}`);
          } else {
            writeLine(`550 5.7.1 ${result.rejectReason || 'Message rejected'}`);
          }
          return;
        }
        // RFC 5321 dot-unstuffing
        const unstuffed = rawLine.startsWith('..') ? rawLine.slice(1) : rawLine;
        dataByteCount += Buffer.byteLength(unstuffed, 'utf8') + 2;
        if (dataByteCount > MAX_INBOUND_MESSAGE_BYTES) {
          resetTransaction();
          writeLine('552 5.3.4 Message size exceeds fixed maximum message size');
          return;
        }
        dataChunks.push(unstuffed);
        return;
      }

      const trimmed = rawLine.trim();
      if (!trimmed) return;
      const spaceIdx = trimmed.indexOf(' ');
      const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toUpperCase();
      const arg = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

      if (cmd === 'EHLO') {
        greeted = true;
        writeLine(`250-${hostname} Hello ${arg || 'client'}`);
        writeLine(`250-SIZE ${MAX_INBOUND_MESSAGE_BYTES}`);
        writeLine('250-8BITMIME');
        if (tlsOpts && !isTlsActive) {
          writeLine('250-STARTTLS');
        }
        writeLine('250 PIPELINING');
        return;
      }

      if (cmd === 'HELO') {
        greeted = true;
        writeLine(`250 ${hostname} Hello ${arg || 'client'}`);
        return;
      }

      if (cmd === 'STARTTLS') {
        if (!tlsOpts || isTlsActive) {
          writeLine('454 4.7.0 TLS not available');
          return;
        }
        writeLine('220 2.0.0 Ready to start TLS');
        const rawTcp = socket as net.Socket;
        rawTcp.removeAllListeners('data');
        const tlsSocket = new tls.TLSSocket(rawTcp, {
          isServer: true,
          cert: tlsOpts.cert,
          key: tlsOpts.key,
        });
        socket = tlsSocket;
        isTlsActive = true;
        greeted = false;
        resetTransaction();
        lineBuffer = '';
        tlsSocket.on('data', handleChunk);
        tlsSocket.on('error', () => {
          tlsSocket.destroy();
        });
        return;
      }

      if (cmd === 'MAIL') {
        if (!greeted) {
          writeLine('503 5.5.1 Send EHLO/HELO first');
          return;
        }
        if (requireTls && !isTlsActive) {
          writeLine('530 5.7.0 Must issue a STARTTLS command first');
          return;
        }
        const match = arg.match(/^FROM:\s*<([^>]*)>/i) || arg.match(/^FROM:\s*(\S+)/i);
        if (!match) {
          invalidCommandCount += 1;
          writeLine('501 5.5.4 Syntax: MAIL FROM:<address>');
          return;
        }
        resetTransaction();
        mailFrom = match[1].trim();
        writeLine('250 2.1.0 OK');
        return;
      }

      if (cmd === 'RCPT') {
        if (!greeted) {
          writeLine('503 5.5.1 Send EHLO/HELO first');
          return;
        }
        const match = arg.match(/^TO:\s*<([^>]+)>/i) || arg.match(/^TO:\s*(\S+)/i);
        if (!match) {
          writeLine('501 5.5.4 Syntax: RCPT TO:<address>');
          return;
        }
        const rcpt = extractSingleEmail(match[1]);
        const resolved = resolveOwnerForRecipient(rcpt, { acceptAllDev });
        if (!resolved) {
          rejectedCount += 1;
          writeLine(`550 5.1.1 <${rcpt}>: Recipient address rejected (domain not enabled for receiving)`);
          return;
        }
        if (rcptToList.length >= 50) {
          writeLine('452 4.5.3 Too many recipients');
          return;
        }
        rcptToList.push(rcpt);
        writeLine('250 2.1.5 OK');
        return;
      }

      if (cmd === 'DATA') {
        if (rcptToList.length === 0) {
          writeLine('503 5.5.1 Need RCPT command first');
          return;
        }
        inDataMode = true;
        dataChunks = [];
        dataByteCount = 0;
        writeLine('354 End data with <CR><LF>.<CR><LF>');
        return;
      }

      if (cmd === 'RSET') {
        resetTransaction();
        writeLine('250 2.0.0 OK');
        return;
      }

      if (cmd === 'NOOP') {
        writeLine('250 2.0.0 OK');
        return;
      }

      if (cmd === 'QUIT') {
        writeLine('221 2.0.0 Bye');
        socket.end();
        return;
      }

      invalidCommandCount += 1;
      if (invalidCommandCount >= 5) {
        writeLine('421 4.7.0 Too many unrecognized commands; closing connection');
        socket.end();
        return;
      }
      writeLine('502 5.5.1 Command not recognized');
    };

    const handleChunk = (chunk: Buffer) => {
      lineBuffer += chunk.toString('utf8');
      let nlIdx: number;
      while ((nlIdx = lineBuffer.indexOf('\n')) !== -1) {
        let line = lineBuffer.slice(0, nlIdx);
        lineBuffer = lineBuffer.slice(nlIdx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        const capturedLine = line;
        commandQueue = commandQueue
          .then(() => processLine(capturedLine))
          .catch(() => {
            writeLine('451 4.3.0 Requested action aborted: local processing error');
          });
      }
      // Guard against unbounded single-line flooding
      if (lineBuffer.length > 64 * 1024) {
        writeLine('500 5.5.2 Line too long');
        socket.destroy();
      }
    };

    socket.setTimeout(60_000, () => {
      writeLine('421 4.4.2 Connection timed out');
      socket.end();
    });

    socket.on('data', handleChunk);
    socket.on('error', () => {
      socket.destroy();
    });

    writeLine(`220 ${hostname} ESMTP Varkyro Inbound MTA ready`);
  };

  const server = net.createServer(attachSessionHandlers);
  activeServer = server;

  await new Promise<void>((resolve, reject) => {
    server.once('error', (err) => {
      lastError = err.message;
      serverRunning = false;
      reject(err);
    });
    server.listen(port, host, () => {
      const addr = server.address();
      boundPort = addr && typeof addr === 'object' ? addr.port : port;
      serverRunning = true;
      startedAtIso = new Date().toISOString();
      resolve();
    });
  });

  return getInboundSmtpStatus();
}

export async function stopInboundSmtpServer(): Promise<void> {
  if (!activeServer) {
    serverRunning = false;
    boundPort = null;
    return;
  }
  const srv = activeServer;
  activeServer = null;
  await new Promise<void>((resolve) => {
    srv.close(() => resolve());
  });
  serverRunning = false;
  boundPort = null;
  startedAtIso = null;
}
