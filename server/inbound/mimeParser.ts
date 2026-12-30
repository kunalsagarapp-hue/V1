import crypto from 'node:crypto';
import type { ServerMailboxAuthResults } from '../store.ts';

export interface ParsedMimeAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
  contentId?: string;
}

export interface ParsedEmailMessage {
  headers: Record<string, string[]>;
  from: string;
  to: string[];
  cc: string[];
  replyTo?: string;
  subject: string;
  messageId: string;
  inReplyTo?: string;
  references: string[];
  dateIso: string;
  textBody: string;
  htmlBodyRaw: string;
  htmlBodySanitized: string;
  snippet: string;
  attachments: ParsedMimeAttachment[];
  authResults: ServerMailboxAuthResults;
  spamScore: number;
  spamReasons: string[];
  isBounce: boolean;
  bounceReason?: string;
  rawSizeBytes: number;
}

function decodeEncodedWords(input: string): string {
  return input.replace(
    /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
    (_match, charset: string, encoding: string, text: string) => {
      try {
        const lowerCharset = charset.trim().toLowerCase();
        const bytes =
          encoding.toUpperCase() === 'B'
            ? Buffer.from(text, 'base64')
            : decodeQuotedPrintableToBuffer(text.replace(/_/g, ' '));
        if (lowerCharset === 'utf-8' || lowerCharset === 'utf8' || lowerCharset === 'us-ascii') {
          return bytes.toString('utf8');
        }
        return bytes.toString('latin1');
      } catch {
        return text;
      }
    }
  );
}

export function decodeQuotedPrintableToBuffer(input: string): Buffer {
  const unfolded = input.replace(/=\r?\n/g, '');
  const out: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    const ch = unfolded[i];
    if (ch === '=' && i + 2 < unfolded.length) {
      const hex = unfolded.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        out.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    out.push(unfolded.charCodeAt(i) & 0xff);
  }
  return Buffer.from(out);
}

function decodePartBody(rawBody: string, transferEncoding: string, charset = 'utf-8'): Buffer {
  const enc = (transferEncoding || '').trim().toLowerCase();
  if (enc === 'base64') {
    const cleaned = rawBody.replace(/\s+/g, '');
    return Buffer.from(cleaned, 'base64');
  }
  if (enc === 'quoted-printable') {
    return decodeQuotedPrintableToBuffer(rawBody);
  }
  return Buffer.from(rawBody, charset.toLowerCase() === 'latin1' ? 'latin1' : 'utf8');
}

function splitHeadersAndBody(raw: string): { headerBlock: string; bodyBlock: string } {
  const crlfIdx = raw.indexOf('\r\n\r\n');
  const lfIdx = raw.indexOf('\n\n');
  if (crlfIdx !== -1 && (lfIdx === -1 || crlfIdx < lfIdx)) {
    return {
      headerBlock: raw.slice(0, crlfIdx),
      bodyBlock: raw.slice(crlfIdx + 4),
    };
  }
  if (lfIdx !== -1) {
    return {
      headerBlock: raw.slice(0, lfIdx),
      bodyBlock: raw.slice(lfIdx + 2),
    };
  }
  return { headerBlock: raw, bodyBlock: '' };
}

function parseHeaders(headerBlock: string): Record<string, string[]> {
  const lines = headerBlock.replace(/\r\n/g, '\n').split('\n');
  const unfolded: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += ` ${line.trim()}`;
    } else if (line.trim()) {
      unfolded.push(line);
    }
  }
  const map: Record<string, string[]> = {};
  for (const line of unfolded) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const val = decodeEncodedWords(line.slice(colon + 1).trim());
    if (!map[name]) map[name] = [];
    map[name].push(val);
  }
  return map;
}

function getHeader(headers: Record<string, string[]>, key: string): string {
  const vals = headers[key.toLowerCase()];
  return vals && vals.length > 0 ? vals[0] : '';
}

function extractParam(headerValue: string, paramName: string): string | undefined {
  const regex = new RegExp(
    `(?:^|;)\\s*${paramName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^;\\s]+))`,
    'i'
  );
  const match = headerValue.match(regex);
  if (!match) return undefined;
  return (match[1] ?? match[2] ?? match[3] ?? '').trim();
}

export function extractEmailAddressList(raw: string): string[] {
  if (!raw) return [];
  const results: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === ',' && !inQuotes) {
      const addr = extractSingleEmail(current);
      if (addr) results.push(addr);
      current = '';
    } else {
      current += ch;
    }
  }
  const tail = extractSingleEmail(current);
  if (tail) results.push(tail);
  return Array.from(new Set(results));
}

export function extractSingleEmail(raw: string): string {
  if (!raw) return '';
  const angle = raw.match(/<([^>]+)>/);
  const candidate = (angle ? angle[1] : raw).trim().toLowerCase();
  const simple = candidate.match(/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i);
  return simple ? simple[0].toLowerCase() : candidate;
}

function extractMessageIds(raw: string): string[] {
  if (!raw) return [];
  const matches = raw.match(/<[^>]+>/g);
  if (matches && matches.length > 0) {
    return matches.map((m) => m.trim());
  }
  return raw
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseAuthenticationResults(headerVal: string): ServerMailboxAuthResults {
  const lower = (headerVal || '').toLowerCase();
  const spfMatch = lower.match(/\bspf=(pass|fail|softfail|neutral|none)\b/);
  const dkimMatch = lower.match(/\bdkim=(pass|fail|none)\b/);
  const dmarcMatch = lower.match(/\bdmarc=(pass|fail|none)\b/);
  return {
    spf: (spfMatch?.[1] as ServerMailboxAuthResults['spf']) || 'none',
    dkim: (dkimMatch?.[1] as ServerMailboxAuthResults['dkim']) || 'none',
    dmarc: (dmarcMatch?.[1] as ServerMailboxAuthResults['dmarc']) || 'none',
    ...(headerVal ? { rawHeader: headerVal.slice(0, 500) } : {}),
  };
}

/**
 * Strips executable/dangerous markup and URL schemes from untrusted email HTML.
 * In the browser, sanitized HTML must still be rendered inside a sandboxed iframe.
 */
export function sanitizeEmailHtml(html: string): string {
  if (!html) return '';
  let out = html;
  // Remove comments
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  // Drop dangerous container elements and their contents
  out = out.replace(
    /<\s*(script|style|iframe|frame|frameset|object|embed|applet|svg|math|form|noscript|template|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    ''
  );
  // Drop self-closing or unclosed dangerous tags
  out = out.replace(
    /<\s*(script|style|iframe|frame|frameset|object|embed|applet|svg|math|form|input|button|textarea|select|meta|link|base)\b[^>]*\/?>/gi,
    ''
  );
  // Remove inline event handler attributes (on*)
  out = out.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Remove style attributes with expression/javascript/vbscript/behavior/external url imports
  out = out.replace(
    /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (full, dQuoted: string | undefined, sQuoted: string | undefined) => {
      const val = (dQuoted ?? sQuoted ?? '')
        .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16) || 0))
        .replace(/&#([0-9]+);?/g, (_m, dec: string) => String.fromCharCode(parseInt(dec, 10) || 0))
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/[\s\x00-\x1f]+/g, '')
        .toLowerCase();
      if (
        val.includes('expression(') ||
        val.includes('javascript:') ||
        val.includes('vbscript:') ||
        val.includes('behavior:') ||
        val.includes('data:text/html') ||
        val.includes('data:image/svg') ||
        val.includes('@import') ||
        val.includes('-moz-binding')
      ) {
        return '';
      }
      return full;
    }
  );
  // Remove dangerous legacy attributes
  out = out.replace(
    /\s+(srcdoc|ping|background|dynsrc|lowsrc|xmlns|xlink:href)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    ''
  );
  // Neutralize dangerous URI schemes (including entity-encoded or whitespace-obfuscated variants) on href/src/action/formaction/poster
  out = out.replace(
    /\b(href|src|action|formaction|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, attr: string, dVal?: string, sVal?: string, bareVal?: string) => {
      const rawUrl = (dVal ?? sVal ?? bareVal ?? '').trim();
      const decoded = rawUrl
        .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16) || 0))
        .replace(/&#([0-9]+);?/g, (_m, dec: string) => String.fromCharCode(parseInt(dec, 10) || 0));
      const normalized = decoded.replace(/[\s\x00-\x1f]+/g, '').toLowerCase();
      if (
        normalized.startsWith('javascript:') ||
        normalized.startsWith('vbscript:') ||
        normalized.startsWith('file:') ||
        (normalized.startsWith('data:') &&
          !/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(normalized))
      ) {
        return `${attr}="#"`;
      }
      return full;
    }
  );
  // Strip any leftover raw <script or </script fragments
  out = out.replace(/<\s*\/?\s*script\b[^>]*>/gi, '');
  return out.trim();
}

export function stripHtmlToText(html: string): string {
  if (!html) return '';
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

const RISKY_EXTENSION_REGEX = /\.(exe|bat|cmd|sh|scr|msi|vbs|vbe|js|jse|ps1|dll|jar|com|pif|hta|wsf|reg)$/i;

export function evaluateSpamScore(input: {
  from: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  headers: Record<string, string[]>;
  authResults: ServerMailboxAuthResults;
  attachments: ParsedMimeAttachment[];
}): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  if (input.authResults.spf === 'fail') {
    score += 2.5;
    reasons.push('SPF authentication failed');
  } else if (input.authResults.spf === 'softfail') {
    score += 1;
    reasons.push('SPF softfail');
  }
  if (input.authResults.dkim === 'fail') {
    score += 2.5;
    reasons.push('DKIM signature failed');
  }
  if (input.authResults.dmarc === 'fail') {
    score += 3;
    reasons.push('DMARC policy check failed');
  }

  const combined = `${input.subject}\n${input.textBody}`.toLowerCase();
  const spamPatterns: Array<[RegExp, number, string]> = [
    [/\b(claim your prize|you have won|lottery winner|million dollars|wire transfer now)\b/i, 3, 'High-risk scam phrase detected'],
    [/\b(urgent action required|verify your account immediately|password expires today|suspended account)\b/i, 2.5, 'Phishing urgency phrase detected'],
    [/\b(viagra|cialis|crypto giveaway|guaranteed return|double your bitcoin|100% free cash)\b/i, 3, 'Spam promotional phrase detected'],
    [/\b(click here now|act immediately|limited time offer)\b/i, 1, 'Aggressive solicitation phrase'],
  ];
  for (const [regex, pts, label] of spamPatterns) {
    if (regex.test(combined)) {
      score += pts;
      reasons.push(label);
    }
  }

  const spamFlagHeader = getHeader(input.headers, 'x-spam-flag').toLowerCase();
  if (spamFlagHeader === 'yes' || spamFlagHeader === 'true') {
    score += 4;
    reasons.push('Upstream X-Spam-Flag: YES');
  }

  const linkCount = (input.htmlBody.match(/https?:\/\//gi) || []).length;
  if (linkCount > 15) {
    score += 1.5;
    reasons.push(`High outbound link density (${linkCount})`);
  }

  if (input.attachments.some((a) => RISKY_EXTENSION_REGEX.test(a.filename))) {
    score += 3;
    reasons.push('Executable or script attachment detected');
  }

  return { score: Math.round(score * 10) / 10, reasons };
}

export function detectBounceMessage(input: {
  from: string;
  subject: string;
  contentType: string;
  textBody: string;
}): { isBounce: boolean; reason?: string } {
  const lowerFrom = input.from.toLowerCase();
  const lowerSubj = input.subject.toLowerCase();
  const lowerCt = input.contentType.toLowerCase();
  const isSenderBounce =
    lowerFrom.includes('mailer-daemon') ||
    lowerFrom.includes('postmaster@') ||
    lowerFrom === '<>' ||
    lowerFrom === '';
  const isDsnType = lowerCt.includes('multipart/report') && lowerCt.includes('delivery-status');
  const isSubjBounce =
    lowerSubj.includes('undeliverable') ||
    lowerSubj.includes('delivery status notification') ||
    lowerSubj.includes('mail delivery failed') ||
    lowerSubj.includes('returned mail') ||
    lowerSubj.includes('message not delivered');

  if (isDsnType || (isSenderBounce && isSubjBounce) || lowerSubj.includes('delivery status notification (failure)')) {
    const diagMatch = input.textBody.match(/Diagnostic-Code:\s*([^\r\n]+)/i);
    const statusMatch = input.textBody.match(/Status:\s*(5\.\d+\.\d+|4\.\d+\.\d+)/i);
    const reason = diagMatch?.[1]?.trim() || statusMatch?.[1]?.trim() || input.subject || 'Delivery failure DSN';
    return { isBounce: true, reason: reason.slice(0, 200) };
  }
  return { isBounce: false };
}

const MAX_MIME_PARTS = 64;

function parseMimeEntity(
  rawEntity: string,
  textParts: string[],
  htmlParts: string[],
  attachments: ParsedMimeAttachment[],
  depth = 0,
  counter = { parts: 0 }
): void {
  if (depth > 8) return;
  counter.parts += 1;
  if (counter.parts > MAX_MIME_PARTS) return;
  const { headerBlock, bodyBlock } = splitHeadersAndBody(rawEntity);
  const headers = parseHeaders(headerBlock);
  const contentTypeRaw = getHeader(headers, 'content-type') || 'text/plain; charset=utf-8';
  const mediaType = contentTypeRaw.split(';')[0].trim().toLowerCase();
  const boundary = extractParam(contentTypeRaw, 'boundary');
  const transferEncoding = getHeader(headers, 'content-transfer-encoding');
  const disposition = getHeader(headers, 'content-disposition');
  const filename =
    extractParam(disposition, 'filename') ||
    extractParam(contentTypeRaw, 'name');
  const charset = extractParam(contentTypeRaw, 'charset') || 'utf-8';

  if (mediaType.startsWith('multipart/') && boundary) {
    const escapedBoundary = boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const splitter = new RegExp(`(?:^|\\r?\\n)--${escapedBoundary}(?:--)?\\s*(?:\\r?\\n|$)`);
    const segments = bodyBlock.split(splitter);
    // Skip preamble (index 0) and trailing epilogue after closing boundary
    for (let i = 1; i < segments.length; i++) {
      if (counter.parts >= MAX_MIME_PARTS) break;
      const segment = segments[i];
      if (!segment.trim() || segment.trim() === '--') continue;
      parseMimeEntity(segment, textParts, htmlParts, attachments, depth + 1, counter);
    }
    return;
  }

  const isAttachment =
    Boolean(filename) ||
    disposition.toLowerCase().startsWith('attachment') ||
    (mediaType !== 'text/plain' &&
      mediaType !== 'text/html' &&
      mediaType !== 'message/delivery-status' &&
      !mediaType.startsWith('multipart/'));

  if (isAttachment) {
    const content = decodePartBody(bodyBlock, transferEncoding, charset);
    const safeName = (filename || `attachment-${attachments.length + 1}.bin`)
      .replace(/[/\\]/g, '_')
      .slice(0, 180);
    attachments.push({
      filename: safeName,
      contentType: mediaType || 'application/octet-stream',
      content,
      contentId: getHeader(headers, 'content-id').replace(/[<>]/g, '') || undefined,
    });
    return;
  }

  const decoded = decodePartBody(bodyBlock, transferEncoding, charset).toString('utf8');
  if (mediaType === 'text/html') {
    htmlParts.push(decoded);
  } else {
    textParts.push(decoded);
  }
}

export function parseRawMimeEmail(
  rawInput: string | Buffer,
  options?: { trustedAuthBoundary?: boolean }
): ParsedEmailMessage {
  const rawBuffer = Buffer.isBuffer(rawInput) ? rawInput : Buffer.from(rawInput, 'utf8');
  const rawStr = rawBuffer.toString('utf8');
  const { headerBlock } = splitHeadersAndBody(rawStr);
  const headers = parseHeaders(headerBlock);

  const textParts: string[] = [];
  const htmlParts: string[] = [];
  const attachments: ParsedMimeAttachment[] = [];

  parseMimeEntity(rawStr, textParts, htmlParts, attachments, 0, { parts: 0 });

  const from = extractSingleEmail(getHeader(headers, 'from')) || 'unknown@unknown.invalid';
  const to = extractEmailAddressList(getHeader(headers, 'to'));
  const cc = extractEmailAddressList(getHeader(headers, 'cc'));
  const replyToRaw = getHeader(headers, 'reply-to');
  const replyTo = replyToRaw ? extractSingleEmail(replyToRaw) : undefined;
  const subject = getHeader(headers, 'subject') || '(No subject)';
  const rawMessageId = getHeader(headers, 'message-id').trim();
  const messageId =
    rawMessageId ||
    `<${crypto.randomUUID()}@inbound.varkyro.com>`;
  const inReplyTo = getHeader(headers, 'in-reply-to').trim() || undefined;
  const references = extractMessageIds(getHeader(headers, 'references'));

  const dateRaw = getHeader(headers, 'date');
  const parsedDate = dateRaw ? new Date(dateRaw) : new Date();
  const dateIso = Number.isNaN(parsedDate.getTime())
    ? new Date().toISOString()
    : parsedDate.toISOString();

  const htmlBodyRaw = htmlParts.join('\n');
  const htmlBodySanitized = sanitizeEmailHtml(htmlBodyRaw);
  const textBody = (textParts.join('\n\n') || stripHtmlToText(htmlBodySanitized)).trim();
  const snippet = textBody.replace(/\s+/g, ' ').slice(0, 160);

  // Never trust arbitrary sender-supplied Authentication-Results headers on direct untrusted SMTP!
  const rawAuthHeader = getHeader(headers, 'authentication-results');
  const authResults = options?.trustedAuthBoundary
    ? parseAuthenticationResults(rawAuthHeader)
    : {
        spf: 'none' as const,
        dkim: 'none' as const,
        dmarc: 'none' as const,
        ...(rawAuthHeader
          ? { rawHeader: `[untrusted-sender-header-ignored] ${rawAuthHeader.slice(0, 200)}` }
          : {}),
      };
  const spam = evaluateSpamScore({
    from,
    subject,
    textBody,
    htmlBody: htmlBodyRaw,
    headers,
    authResults,
    attachments,
  });
  const bounce = detectBounceMessage({
    from,
    subject,
    contentType: getHeader(headers, 'content-type'),
    textBody,
  });

  return {
    headers,
    from,
    to,
    cc,
    replyTo,
    subject,
    messageId,
    inReplyTo,
    references,
    dateIso,
    textBody,
    htmlBodyRaw,
    htmlBodySanitized,
    snippet,
    attachments,
    authResults,
    spamScore: spam.score,
    spamReasons: spam.reasons,
    isBounce: bounce.isBounce,
    bounceReason: bounce.reason,
    rawSizeBytes: rawBuffer.byteLength,
  };
}

export function normalizeSubjectForThreading(subject: string): string {
  return (subject || '')
    .replace(/^(?:\s*(?:re|fwd?|aw|wg)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase();
}
