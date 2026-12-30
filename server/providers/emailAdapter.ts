import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { resolveRegionRoute, type RegionRoutingDecision } from '../routing/regionRouter.ts';
import { signMimeMessageWithDkim } from '../services/dkimKeyService.ts';
import type { IntegrationStatusRecord } from '../../src/lib/types.ts';

export type EmailProviderId =
  | 'smtp'
  | 'resend'
  | 'brevo'
  | 'ses'
  | 'sendgrid'
  | 'mailgun'
  | 'postmark'
  | 'sparkpost';

export type EmailProviderDisplayName =
  | 'SMTP'
  | 'Resend'
  | 'Brevo'
  | 'SES'
  | 'SendGrid'
  | 'Mailgun'
  | 'Postmark'
  | 'SparkPost'
  | 'Sandbox';

export type EmailErrorClass =
  | 'quota_exhausted'
  | 'rate_limited'
  | 'auth_error'
  | 'network_pre_accept'
  | 'ambiguous_timeout'
  | 'permanent_reject'
  | 'provider_5xx'
  | 'not_configured';

export interface EmailAttachmentInput {
  filename: string;
  contentType: string;
  contentBase64: string;
}

export interface EmailDispatchPayload {
  from: string;
  to: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  html?: string;
  text?: string;
  region?: string;
  strictResidency?: boolean;
  attachments?: EmailAttachmentInput[];
  headers?: Record<string, string>;
  ownerId?: string;
  requireDkimSignature?: boolean;
}

export interface EmailDispatchResult {
  dispatched: boolean;
  configured: boolean;
  providerId?: EmailProviderId | 'sandbox';
  providerName: EmailProviderDisplayName;
  status: 'Delivered' | 'Sent' | 'Queued (Sandbox)' | 'Failed' | 'Deferred';
  externalMessageId?: string;
  routing?: RegionRoutingDecision;
  latencyMs: number;
  message: string;
  errorClass?: EmailErrorClass;
  httpStatus?: number;
  ambiguousTimeout?: boolean;
  estimatedCostUsd?: number;
  dkimSigned?: boolean;
  dkimSelector?: string;
  dkimError?: string;
}

export interface EmailProviderCatalogEntry {
  id: EmailProviderId;
  displayName: Exclude<EmailProviderDisplayName, 'Sandbox'>;
  category: 'owned_mta' | 'api_relay' | 'cloud_email';
  configured: boolean;
  activeDefault: boolean;
  statusLabel: 'Configured' | 'Setup Required' | 'Not Configured';
  envRequired: string[];
  envOptional: string[];
  costPer1kUsd: number;
  costNote: string;
  regions: string[];
  failoverSafe: boolean;
  summary: string;
}

export type ChannelAdapterStatus = IntegrationStatusRecord;

export interface SmtpProbeResult {
  ok: boolean;
  configured: boolean;
  host: string;
  port: number;
  implicitTls: boolean;
  startTlsSupported: boolean;
  tlsEstablished: boolean;
  tlsProtocol?: string;
  greeting?: string;
  latencyMs: number;
  message: string;
  checkedAtIso: string;
}

export const EMAIL_PROVIDER_IDS: readonly EmailProviderId[] = [
  'smtp',
  'resend',
  'brevo',
  'ses',
  'sendgrid',
  'mailgun',
  'postmark',
  'sparkpost',
] as const;

export const PROVIDER_DISPLAY_NAMES: Record<EmailProviderId, Exclude<EmailProviderDisplayName, 'Sandbox'>> = {
  smtp: 'SMTP',
  resend: 'Resend',
  brevo: 'Brevo',
  ses: 'SES',
  sendgrid: 'SendGrid',
  mailgun: 'Mailgun',
  postmark: 'Postmark',
  sparkpost: 'SparkPost',
};

export const PROVIDER_COST_PER_1K_USD: Record<EmailProviderId, number> = {
  smtp: 0.05, // Self-hosted VPS/MTA amortized infra cost estimate
  ses: 0.1,
  brevo: 0.35,
  sparkpost: 0.55,
  mailgun: 0.8,
  resend: 0.9,
  sendgrid: 0.9,
  postmark: 1.5,
};

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

export function isSmtpConfigured(): boolean {
  const hasHost = Boolean(process.env.SMTP_HOST?.trim());
  const allowNoAuth = process.env.SMTP_ALLOW_NO_AUTH === 'true';
  const hasAuth = Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
  return hasHost && (hasAuth || allowNoAuth);
}

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function isBrevoConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY?.trim());
}

export function isSesConfigured(): boolean {
  return Boolean(
    process.env.AWS_ACCESS_KEY_ID?.trim() &&
      process.env.AWS_SECRET_ACCESS_KEY?.trim() &&
      (process.env.AWS_SES_REGION?.trim() || process.env.AWS_REGION?.trim())
  );
}

export function isSendGridConfigured(): boolean {
  return Boolean(process.env.SENDGRID_API_KEY?.trim());
}

export function isMailgunConfigured(): boolean {
  return Boolean(
    process.env.MAILGUN_API_KEY?.trim() && process.env.MAILGUN_DOMAIN?.trim()
  );
}

export function isPostmarkConfigured(): boolean {
  return Boolean(process.env.POSTMARK_SERVER_TOKEN?.trim());
}

export function isSparkPostConfigured(): boolean {
  return Boolean(process.env.SPARKPOST_API_KEY?.trim());
}

export function isEmailProviderConfigured(providerId: EmailProviderId): boolean {
  switch (providerId) {
    case 'smtp':
      return isSmtpConfigured();
    case 'resend':
      return isResendConfigured();
    case 'brevo':
      return isBrevoConfigured();
    case 'ses':
      return isSesConfigured();
    case 'sendgrid':
      return isSendGridConfigured();
    case 'mailgun':
      return isMailgunConfigured();
    case 'postmark':
      return isPostmarkConfigured();
    case 'sparkpost':
      return isSparkPostConfigured();
  }
}

export function resolveConfiguredEmailProvider(): EmailProviderDisplayName {
  const preferred = (process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
  if (preferred === 'sandbox') return 'Sandbox';

  if ((EMAIL_PROVIDER_IDS as readonly string[]).includes(preferred)) {
    const id = preferred as EmailProviderId;
    return isEmailProviderConfigured(id) ? PROVIDER_DISPLAY_NAMES[id] : 'Sandbox';
  }

  // Default auto resolution: prefer explicit Varkyro-owned SMTP MTA when configured,
  // then low-cost/standard HTTP API relays.
  const autoOrder: EmailProviderId[] = [
    'smtp',
    'resend',
    'brevo',
    'ses',
    'sendgrid',
    'mailgun',
    'postmark',
    'sparkpost',
  ];
  for (const id of autoOrder) {
    if (isEmailProviderConfigured(id)) return PROVIDER_DISPLAY_NAMES[id];
  }
  return 'Sandbox';
}

export function getEmailProvidersCatalog(): EmailProviderCatalogEntry[] {
  const defaultDisplay = resolveConfiguredEmailProvider();
  return [
    {
      id: 'smtp',
      displayName: 'SMTP',
      category: 'owned_mta',
      configured: isSmtpConfigured(),
      activeDefault: defaultDisplay === 'SMTP',
      statusLabel: isSmtpConfigured() ? 'Configured' : 'Setup Required',
      envRequired: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
      envOptional: ['SMTP_PORT', 'SMTP_SECURE', 'SMTP_ALLOW_NO_AUTH', 'SMTP_ALLOW_SELF_SIGNED'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.smtp,
      costNote: 'Amortized self-hosted MTA infrastructure (depends on VPS, IP warmup & PTR).',
      regions: ['us-east-1', 'eu-west-1', 'ap-south-1', 'ap-northeast-1', 'sa-east-1'],
      failoverSafe: true,
      summary: 'Varkyro-owned TLS 1.2+ / STARTTLS SMTP MTA transport with full MIME & attachment support.',
    },
    {
      id: 'resend',
      displayName: 'Resend',
      category: 'api_relay',
      configured: isResendConfigured(),
      activeDefault: defaultDisplay === 'Resend',
      statusLabel: isResendConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['RESEND_API_KEY'],
      envOptional: [],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.resend,
      costNote: 'Estimated list rate after free tier (~3,000/mo free).',
      regions: ['us-east-1', 'eu-west-1', 'ap-northeast-1', 'sa-east-1'],
      failoverSafe: true,
      summary: 'Official Resend REST API adapter (api.resend.com/emails).',
    },
    {
      id: 'brevo',
      displayName: 'Brevo',
      category: 'api_relay',
      configured: isBrevoConfigured(),
      activeDefault: defaultDisplay === 'Brevo',
      statusLabel: isBrevoConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['BREVO_API_KEY'],
      envOptional: [],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.brevo,
      costNote: 'Estimated list rate (free tier includes ~300 emails/day).',
      regions: ['eu-west-1', 'us-east-1'],
      failoverSafe: true,
      summary: 'Official Brevo Transactional SMTP HTTP API adapter (api.brevo.com/v3/smtp/email).',
    },
    {
      id: 'ses',
      displayName: 'SES',
      category: 'cloud_email',
      configured: isSesConfigured(),
      activeDefault: defaultDisplay === 'SES',
      statusLabel: isSesConfigured() ? 'Configured' : 'Setup Required',
      envRequired: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SES_REGION'],
      envOptional: ['AWS_SESSION_TOKEN', 'AWS_SES_CONFIGURATION_SET'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.ses,
      costNote: '$0.10 / 1,000 emails (AWS SES v2 outbound API, excludes EC2/data egress).',
      regions: ['us-east-1', 'eu-west-1', 'ap-south-1', 'ap-northeast-1', 'sa-east-1'],
      failoverSafe: true,
      summary: 'Official Amazon SES v2 API with native AWS SigV4 (AWS4-HMAC-SHA256) request signing.',
    },
    {
      id: 'sendgrid',
      displayName: 'SendGrid',
      category: 'api_relay',
      configured: isSendGridConfigured(),
      activeDefault: defaultDisplay === 'SendGrid',
      statusLabel: isSendGridConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['SENDGRID_API_KEY'],
      envOptional: ['SENDGRID_SANDBOX_MODE'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.sendgrid,
      costNote: 'Estimated Essentials list rate after trial quota.',
      regions: ['us-east-1', 'eu-west-1'],
      failoverSafe: true,
      summary: 'Official Twilio SendGrid v3 Mail Send API adapter (api.sendgrid.com/v3/mail/send).',
    },
    {
      id: 'mailgun',
      displayName: 'Mailgun',
      category: 'api_relay',
      configured: isMailgunConfigured(),
      activeDefault: defaultDisplay === 'Mailgun',
      statusLabel: isMailgunConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['MAILGUN_API_KEY', 'MAILGUN_DOMAIN'],
      envOptional: ['MAILGUN_EU_REGION'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.mailgun,
      costNote: 'Estimated Foundation list rate (~$0.80/1k beyond base plan).',
      regions: ['us-east-1', 'eu-west-1'],
      failoverSafe: true,
      summary: 'Official Mailgun v3 Messages API adapter (US & EU regional endpoints).',
    },
    {
      id: 'postmark',
      displayName: 'Postmark',
      category: 'api_relay',
      configured: isPostmarkConfigured(),
      activeDefault: defaultDisplay === 'Postmark',
      statusLabel: isPostmarkConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['POSTMARK_SERVER_TOKEN'],
      envOptional: ['POSTMARK_MESSAGE_STREAM'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.postmark,
      costNote: 'High-deliverability transactional stream (~$1.50/1k standard rate).',
      regions: ['us-east-1'],
      failoverSafe: true,
      summary: 'Official Postmark Email API adapter (api.postmarkapp.com/email).',
    },
    {
      id: 'sparkpost',
      displayName: 'SparkPost',
      category: 'api_relay',
      configured: isSparkPostConfigured(),
      activeDefault: defaultDisplay === 'SparkPost',
      statusLabel: isSparkPostConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['SPARKPOST_API_KEY'],
      envOptional: ['SPARKPOST_EU_REGION'],
      costPer1kUsd: PROVIDER_COST_PER_1K_USD.sparkpost,
      costNote: 'Estimated Starter list rate (US & EU Transmissions API).',
      regions: ['us-east-1', 'eu-west-1'],
      failoverSafe: true,
      summary: 'Official SparkPost Transmissions v1 API adapter (US & EU endpoints).',
    },
  ];
}

function sanitizeHeaderValue(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

function sanitizeAddress(val: string): string {
  return val.replace(/[\r\n<>]/g, '').trim();
}

function dotStuffSmtp(raw: string): string {
  return raw
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

function classifyHttpError(status: number, bodyText: string): EmailErrorClass {
  const lower = bodyText.toLowerCase();
  if (
    status === 402 ||
    (status === 403 && /quota|credit|limit|exceeded|insufficient/i.test(lower)) ||
    (status === 429 && /daily|monthly|quota|limit exceeded|account limit/i.test(lower))
  ) {
    return 'quota_exhausted';
  }
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'auth_error';
  if (status >= 500) return 'provider_5xx';
  return 'permanent_reject';
}

function classifyFetchException(err: unknown): { errorClass: EmailErrorClass; ambiguousTimeout: boolean; message: string } {
  const message = err instanceof Error ? err.message : 'Network error calling provider API.';
  const name = err instanceof Error ? err.name : '';
  const code = (err as { code?: string; cause?: { code?: string } })?.code ||
    (err as { cause?: { code?: string } })?.cause?.code || '';

  // Pre-accept errors: DNS failure, connection refused, TLS handshake failed before request body reached provider
  if (
    ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code) ||
    /econnrefused|enotfound|eai_again|tls/i.test(message)
  ) {
    return { errorClass: 'network_pre_accept', ambiguousTimeout: false, message };
  }

  // Post-request timeout / socket reset / abort: provider may already have accepted & queued the email!
  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    ['ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(code) ||
    /timeout|timed out|abort|socket hang up|econnreset/i.test(message)
  ) {
    return {
      errorClass: 'ambiguous_timeout',
      ambiguousTimeout: true,
      message: `Ambiguous timeout after request dispatch (refusing automatic duplicate failover): ${message}`,
    };
  }

  // Default conservatively to ambiguous_timeout so we never double-send when delivery state is unknown
  return {
    errorClass: 'ambiguous_timeout',
    ambiguousTimeout: true,
    message: `Uncertain network failure after request dispatch: ${message}`,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildMimeMessage(payload: EmailDispatchPayload): string {
  const cleanFrom = sanitizeAddress(payload.from);
  const cleanTo = sanitizeAddress(payload.to);
  const cleanCc = (payload.cc || []).map(sanitizeAddress).filter(Boolean);
  const cleanReplyTo = payload.replyTo ? sanitizeAddress(payload.replyTo) : '';
  const cleanSubject = sanitizeHeaderValue(payload.subject);
  const textBody = payload.text || payload.subject;
  const htmlBody = payload.html || `<p>${escapeHtml(textBody)}</p>`;
  const altBoundary = `vk_alt_${crypto.randomBytes(8).toString('hex')}`;
  const mixedBoundary = `vk_mix_${crypto.randomBytes(8).toString('hex')}`;
  const messageId = `<${crypto.randomUUID()}@varkyro.com>`;

  const headers: string[] = [
    `From: <${cleanFrom}>`,
    `To: <${cleanTo}>`,
    ...(cleanCc.length > 0 ? [`Cc: ${cleanCc.map((addr) => `<${addr}>`).join(', ')}`] : []),
    ...(cleanReplyTo ? [`Reply-To: <${cleanReplyTo}>`] : []),
    `Subject: ${cleanSubject}`,
    `Message-ID: ${messageId}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
  ];

  if (payload.headers) {
    for (const [k, v] of Object.entries(payload.headers)) {
      const cleanKey = sanitizeHeaderValue(k).replace(/[^a-zA-Z0-9-]/g, '');
      const cleanVal = sanitizeHeaderValue(v);
      if (cleanKey && cleanVal) {
        headers.push(`${cleanKey}: ${cleanVal}`);
      }
    }
  }

  const altPart = [
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    ``,
    `--${altBoundary}`,
    `Content-Type: text/plain; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    textBody,
    ``,
    `--${altBoundary}`,
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    ``,
    htmlBody,
    ``,
    `--${altBoundary}--`,
  ].join('\r\n');

  const attachments = (payload.attachments || []).filter(
    (a) => a.filename && a.contentBase64
  );

  if (attachments.length === 0) {
    return `${headers.join('\r\n')}\r\n${altPart}\r\n`;
  }

  const attachmentSections = attachments.map((att) => {
    const safeName = sanitizeHeaderValue(att.filename).replace(/"/g, '');
    const safeType = sanitizeHeaderValue(att.contentType || 'application/octet-stream');
    const wrappedB64 = (att.contentBase64.match(/.{1,76}/g) || [att.contentBase64]).join('\r\n');
    return [
      `--${mixedBoundary}`,
      `Content-Type: ${safeType}; name="${safeName}"`,
      `Content-Transfer-Encoding: base64`,
      `Content-Disposition: attachment; filename="${safeName}"`,
      ``,
      wrappedB64,
    ].join('\r\n');
  });

  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    ``,
    `--${mixedBoundary}`,
    altPart,
    ``,
    ...attachmentSections,
    `--${mixedBoundary}--`,
    ``,
  ].join('\r\n');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

/**
 * Generates AWS Signature Version 4 headers for Amazon SES v2 REST calls
 * using pure node:crypto with zero external SDK dependencies.
 */
export function buildAwsSigV4Headers(params: {
  method: string;
  host: string;
  canonicalUri: string;
  service: string;
  region: string;
  body: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now || new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(params.body);

  const headerMap: Record<string, string> = {
    'content-type': 'application/json',
    host: params.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.sessionToken) {
    headerMap['x-amz-security-token'] = params.sessionToken;
  }

  const sortedKeys = Object.keys(headerMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headerMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');
  const canonicalRequest = [
    params.method.toUpperCase(),
    params.canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/${params.service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, params.service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    'Content-Type': 'application/json',
    Host: params.host,
    'X-Amz-Date': amzDate,
    'X-Amz-Content-Sha256': payloadHash,
    ...(params.sessionToken ? { 'X-Amz-Security-Token': params.sessionToken } : {}),
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

async function sendViaResend(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'resend',
      providerName: 'Resend',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Resend is not configured (missing RESEND_API_KEY).',
    };
  }
  try {
    const res = await fetchWithTimeout('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: payload.from,
        to: [payload.to],
        ...(payload.cc && payload.cc.length > 0 ? { cc: payload.cc } : {}),
        ...(payload.bcc && payload.bcc.length > 0 ? { bcc: payload.bcc } : {}),
        ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
        subject: payload.subject,
        html: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`,
        text: payload.text || payload.subject,
        ...(payload.headers ? { headers: payload.headers } : {}),
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              attachments: payload.attachments.map((a) => ({
                filename: a.filename,
                content: a.contentBase64,
              })),
            }
          : {}),
      }),
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream Resend error');
      const errorClass = classifyHttpError(res.status, errText);
      return {
        dispatched: false,
        configured: true,
        providerId: 'resend',
        providerName: 'Resend',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass,
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `Upstream Resend rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { id?: string };
    return {
      dispatched: true,
      configured: true,
      providerId: 'resend',
      providerName: 'Resend',
      status: 'Sent',
      externalMessageId: json.id,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.resend / 1000,
      routing,
      latencyMs,
      message: `Dispatched via Resend (${routing.resolvedRegion}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'resend',
      providerName: 'Resend',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

async function sendViaBrevo(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const apiKey = process.env.BREVO_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'brevo',
      providerName: 'Brevo',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Brevo is not configured (missing BREVO_API_KEY).',
    };
  }
  try {
    const res = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { email: payload.from },
        to: [{ email: payload.to }],
        ...(payload.cc && payload.cc.length > 0
          ? { cc: payload.cc.map((email) => ({ email })) }
          : {}),
        ...(payload.bcc && payload.bcc.length > 0
          ? { bcc: payload.bcc.map((email) => ({ email })) }
          : {}),
        ...(payload.replyTo ? { replyTo: { email: payload.replyTo } } : {}),
        subject: payload.subject,
        htmlContent: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`,
        textContent: payload.text || payload.subject,
        ...(payload.headers ? { headers: payload.headers } : {}),
        ...(payload.attachments && payload.attachments.length > 0
          ? {
              attachment: payload.attachments.map((a) => ({
                name: a.filename,
                content: a.contentBase64,
              })),
            }
          : {}),
      }),
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream Brevo error');
      const errorClass = classifyHttpError(res.status, errText);
      return {
        dispatched: false,
        configured: true,
        providerId: 'brevo',
        providerName: 'Brevo',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass,
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `Upstream Brevo error (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { messageId?: string };
    return {
      dispatched: true,
      configured: true,
      providerId: 'brevo',
      providerName: 'Brevo',
      status: 'Sent',
      externalMessageId: json.messageId,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.brevo / 1000,
      routing,
      latencyMs,
      message: `Dispatched via Brevo (${routing.resolvedRegion}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'brevo',
      providerName: 'Brevo',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export async function sendViaSes(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim() || '';
  const sessionToken = process.env.AWS_SESSION_TOKEN?.trim() || undefined;
  const region = (process.env.AWS_SES_REGION || process.env.AWS_REGION || '').trim();
  const configSet = process.env.AWS_SES_CONFIGURATION_SET?.trim() || undefined;

  if (!accessKeyId || !secretAccessKey || !region) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'ses',
      providerName: 'SES',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Amazon SES is not configured (requires AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SES_REGION).',
    };
  }

  const host = `email.${region}.amazonaws.com`;
  const canonicalUri = '/v2/email/outbound-emails';
  const useRawMime = Boolean(payload.attachments && payload.attachments.length > 0);
  const sesBody = useRawMime
    ? {
        FromEmailAddress: payload.from,
        Destination: {
          ToAddresses: [payload.to],
          ...(payload.cc && payload.cc.length > 0 ? { CcAddresses: payload.cc } : {}),
          ...(payload.bcc && payload.bcc.length > 0 ? { BccAddresses: payload.bcc } : {}),
        },
        ...(payload.replyTo ? { ReplyToAddresses: [payload.replyTo] } : {}),
        ...(configSet ? { ConfigurationSetName: configSet } : {}),
        Content: {
          Raw: {
            Data: Buffer.from(buildMimeMessage(payload), 'utf8').toString('base64'),
          },
        },
      }
    : {
        FromEmailAddress: payload.from,
        Destination: {
          ToAddresses: [payload.to],
          ...(payload.cc && payload.cc.length > 0 ? { CcAddresses: payload.cc } : {}),
          ...(payload.bcc && payload.bcc.length > 0 ? { BccAddresses: payload.bcc } : {}),
        },
        ...(payload.replyTo ? { ReplyToAddresses: [payload.replyTo] } : {}),
        ...(configSet ? { ConfigurationSetName: configSet } : {}),
        Content: {
          Simple: {
            Subject: { Data: payload.subject, Charset: 'UTF-8' },
            Body: {
              Text: { Data: payload.text || payload.subject, Charset: 'UTF-8' },
              Html: { Data: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`, Charset: 'UTF-8' },
            },
            ...(payload.headers
              ? {
                  Headers: Object.entries(payload.headers).map(([Name, Value]) => ({
                    Name: sanitizeHeaderValue(Name),
                    Value: sanitizeHeaderValue(Value),
                  })),
                }
              : {}),
          },
        },
      };

  const bodyStr = JSON.stringify(sesBody);
  const headers = buildAwsSigV4Headers({
    method: 'POST',
    host,
    canonicalUri,
    service: 'ses',
    region,
    body: bodyStr,
    accessKeyId,
    secretAccessKey,
    sessionToken,
  });

  try {
    const res = await fetchWithTimeout(`https://${host}${canonicalUri}`, {
      method: 'POST',
      headers,
      body: bodyStr,
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream Amazon SES error');
      return {
        dispatched: false,
        configured: true,
        providerId: 'ses',
        providerName: 'SES',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass: classifyHttpError(res.status, errText),
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `Amazon SES rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { MessageId?: string };
    return {
      dispatched: true,
      configured: true,
      providerId: 'ses',
      providerName: 'SES',
      status: 'Sent',
      externalMessageId: json.MessageId,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.ses / 1000,
      routing,
      latencyMs,
      message: `Dispatched via Amazon SES (${region}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'ses',
      providerName: 'SES',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export async function sendViaSendGrid(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const apiKey = process.env.SENDGRID_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'sendgrid',
      providerName: 'SendGrid',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'SendGrid is not configured (missing SENDGRID_API_KEY).',
    };
  }
  const content: Array<{ type: string; value: string }> = [
    { type: 'text/plain', value: payload.text || payload.subject },
    { type: 'text/html', value: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>` },
  ];
  const body = {
    personalizations: [
      {
        to: [{ email: sanitizeAddress(payload.to) }],
        ...(payload.cc && payload.cc.length > 0
          ? { cc: payload.cc.map((email) => ({ email: sanitizeAddress(email) })) }
          : {}),
        ...(payload.bcc && payload.bcc.length > 0
          ? { bcc: payload.bcc.map((email) => ({ email: sanitizeAddress(email) })) }
          : {}),
      },
    ],
    from: { email: sanitizeAddress(payload.from) },
    ...(payload.replyTo ? { reply_to: { email: sanitizeAddress(payload.replyTo) } } : {}),
    subject: sanitizeHeaderValue(payload.subject),
    content,
    ...(payload.headers ? { headers: payload.headers } : {}),
    ...(payload.attachments && payload.attachments.length > 0
      ? {
          attachments: payload.attachments.map((a) => ({
            content: a.contentBase64,
            filename: a.filename,
            type: a.contentType || 'application/octet-stream',
            disposition: 'attachment',
          })),
        }
      : {}),
    ...(process.env.SENDGRID_SANDBOX_MODE === 'true'
      ? { mail_settings: { sandbox_mode: { enable: true } } }
      : {}),
  };

  try {
    const res = await fetchWithTimeout('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream SendGrid error');
      return {
        dispatched: false,
        configured: true,
        providerId: 'sendgrid',
        providerName: 'SendGrid',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass: classifyHttpError(res.status, errText),
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `SendGrid rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const msgId = res.headers.get('x-message-id') || `sg_${crypto.randomUUID().slice(0, 12)}`;
    return {
      dispatched: true,
      configured: true,
      providerId: 'sendgrid',
      providerName: 'SendGrid',
      status: 'Sent',
      externalMessageId: msgId,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.sendgrid / 1000,
      routing,
      latencyMs,
      message: `Dispatched via SendGrid (${routing.resolvedRegion}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'sendgrid',
      providerName: 'SendGrid',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export async function sendViaMailgun(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const apiKey = process.env.MAILGUN_API_KEY?.trim() || '';
  const domain = process.env.MAILGUN_DOMAIN?.trim() || '';
  if (!apiKey || !domain) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'mailgun',
      providerName: 'Mailgun',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Mailgun is not configured (requires MAILGUN_API_KEY and MAILGUN_DOMAIN).',
    };
  }
  const host =
    process.env.MAILGUN_EU_REGION === 'true' ? 'api.eu.mailgun.net' : 'api.mailgun.net';
  const form = new FormData();
  form.set('from', payload.from);
  form.set('to', payload.to);
  if (payload.cc && payload.cc.length > 0) form.set('cc', payload.cc.join(','));
  if (payload.bcc && payload.bcc.length > 0) form.set('bcc', payload.bcc.join(','));
  if (payload.replyTo) form.set('h:Reply-To', payload.replyTo);
  form.set('subject', payload.subject);
  form.set('text', payload.text || payload.subject);
  form.set('html', payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`);
  if (payload.headers) {
    for (const [k, v] of Object.entries(payload.headers)) {
      form.set(`h:${sanitizeHeaderValue(k)}`, sanitizeHeaderValue(v));
    }
  }
  if (payload.attachments && payload.attachments.length > 0) {
    for (const att of payload.attachments) {
      const bytes = Buffer.from(att.contentBase64, 'base64');
      form.append(
        'attachment',
        new Blob([bytes], { type: att.contentType || 'application/octet-stream' }),
        att.filename
      );
    }
  }

  try {
    const auth = Buffer.from(`api:${apiKey}`).toString('base64');
    const res = await fetchWithTimeout(`https://${host}/v3/${encodeURIComponent(domain)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}` },
      body: form,
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream Mailgun error');
      return {
        dispatched: false,
        configured: true,
        providerId: 'mailgun',
        providerName: 'Mailgun',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass: classifyHttpError(res.status, errText),
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `Mailgun rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { id?: string };
    return {
      dispatched: true,
      configured: true,
      providerId: 'mailgun',
      providerName: 'Mailgun',
      status: 'Sent',
      externalMessageId: json.id,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.mailgun / 1000,
      routing,
      latencyMs,
      message: `Dispatched via Mailgun (${host}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'mailgun',
      providerName: 'Mailgun',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export async function sendViaPostmark(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const serverToken = process.env.POSTMARK_SERVER_TOKEN?.trim() || '';
  if (!serverToken) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'postmark',
      providerName: 'Postmark',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Postmark is not configured (missing POSTMARK_SERVER_TOKEN).',
    };
  }

  const body = {
    From: payload.from,
    To: payload.to,
    ...(payload.cc && payload.cc.length > 0 ? { Cc: payload.cc.join(',') } : {}),
    ...(payload.bcc && payload.bcc.length > 0 ? { Bcc: payload.bcc.join(',') } : {}),
    ...(payload.replyTo ? { ReplyTo: payload.replyTo } : {}),
    Subject: payload.subject,
    TextBody: payload.text || payload.subject,
    HtmlBody: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`,
    MessageStream: process.env.POSTMARK_MESSAGE_STREAM?.trim() || 'outbound',
    ...(payload.headers
      ? {
          Headers: Object.entries(payload.headers).map(([Name, Value]) => ({ Name, Value })),
        }
      : {}),
    ...(payload.attachments && payload.attachments.length > 0
      ? {
          Attachments: payload.attachments.map((a) => ({
            Name: a.filename,
            Content: a.contentBase64,
            ContentType: a.contentType || 'application/octet-stream',
          })),
        }
      : {}),
  };

  try {
    const res = await fetchWithTimeout('https://api.postmarkapp.com/email', {
      method: 'POST',
      headers: {
        'X-Postmark-Server-Token': serverToken,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream Postmark error');
      return {
        dispatched: false,
        configured: true,
        providerId: 'postmark',
        providerName: 'Postmark',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass: classifyHttpError(res.status, errText),
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `Postmark rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { MessageID?: string };
    return {
      dispatched: true,
      configured: true,
      providerId: 'postmark',
      providerName: 'Postmark',
      status: 'Sent',
      externalMessageId: json.MessageID,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.postmark / 1000,
      routing,
      latencyMs,
      message: `Dispatched via Postmark (${routing.resolvedRegion}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'postmark',
      providerName: 'Postmark',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export async function sendViaSparkPost(
  payload: EmailDispatchPayload,
  routing: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const apiKey = process.env.SPARKPOST_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'sparkpost',
      providerName: 'SparkPost',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'SparkPost is not configured (missing SPARKPOST_API_KEY).',
    };
  }
  const endpoint =
    process.env.SPARKPOST_EU_REGION === 'true'
      ? 'https://api.eu.sparkpost.com/api/v1/transmissions'
      : 'https://api.sparkpost.com/api/v1/transmissions';

  const recipients: Array<{ address: { email: string; header_to?: string } }> = [
    { address: { email: sanitizeAddress(payload.to) } },
    ...(payload.cc || []).map((email) => ({
      address: { email: sanitizeAddress(email), header_to: sanitizeAddress(payload.to) },
    })),
    ...(payload.bcc || []).map((email) => ({
      address: { email: sanitizeAddress(email), header_to: sanitizeAddress(payload.to) },
    })),
  ];

  const body = {
    recipients,
    content: {
      from: sanitizeAddress(payload.from),
      ...(payload.replyTo ? { reply_to: sanitizeAddress(payload.replyTo) } : {}),
      subject: payload.subject,
      text: payload.text || payload.subject,
      html: payload.html || `<p>${escapeHtml(payload.text || payload.subject)}</p>`,
      ...(payload.headers ? { headers: payload.headers } : {}),
      ...(payload.attachments && payload.attachments.length > 0
        ? {
            attachments: payload.attachments.map((a) => ({
              name: a.filename,
              type: a.contentType || 'application/octet-stream',
              data: a.contentBase64,
            })),
          }
        : {}),
    },
  };

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const latencyMs = Math.max(12, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'Upstream SparkPost error');
      return {
        dispatched: false,
        configured: true,
        providerId: 'sparkpost',
        providerName: 'SparkPost',
        status: res.status === 429 || res.status >= 500 ? 'Deferred' : 'Failed',
        errorClass: classifyHttpError(res.status, errText),
        httpStatus: res.status,
        routing,
        latencyMs,
        message: `SparkPost rejected request (${res.status}): ${errText.slice(0, 140)}`,
      };
    }
    const json = (await res.json()) as { results?: { id?: string } };
    return {
      dispatched: true,
      configured: true,
      providerId: 'sparkpost',
      providerName: 'SparkPost',
      status: 'Sent',
      externalMessageId: json.results?.id,
      estimatedCostUsd: PROVIDER_COST_PER_1K_USD.sparkpost / 1000,
      routing,
      latencyMs,
      message: `Dispatched via SparkPost (${routing.resolvedRegion}).`,
    };
  } catch (err) {
    const classified = classifyFetchException(err);
    return {
      dispatched: false,
      configured: true,
      providerId: 'sparkpost',
      providerName: 'SparkPost',
      status: 'Deferred',
      errorClass: classified.errorClass,
      ambiguousTimeout: classified.ambiguousTimeout,
      routing,
      latencyMs: Math.max(15, Date.now() - started),
      message: classified.message,
    };
  }
}

export interface SmtpRuntimeOverride {
  host?: string;
  port?: number;
  user?: string;
  pass?: string;
  secure?: boolean;
  allowInsecure?: boolean;
}

export async function probeSmtpConnectivity(
  override?: SmtpRuntimeOverride
): Promise<SmtpProbeResult> {
  const started = Date.now();
  const checkedAtIso = new Date().toISOString();
  const host = (override?.host ?? process.env.SMTP_HOST?.trim()) || '';
  const port = Number(override?.port ?? process.env.SMTP_PORT ?? 587);
  const implicitTls = override?.secure ?? (process.env.SMTP_SECURE === 'true' || port === 465);
  const rejectUnauthorized = process.env.SMTP_ALLOW_SELF_SIGNED !== 'true';

  if (!host) {
    return {
      ok: false,
      configured: false,
      host: '',
      port,
      implicitTls,
      startTlsSupported: false,
      tlsEstablished: false,
      latencyMs: 0,
      message: 'SMTP_HOST is not configured. Configure Varkyro MTA host/credentials before running a live handshake probe.',
      checkedAtIso,
    };
  }

  return new Promise((resolve) => {
    let activeSocket: net.Socket | tls.TLSSocket | null = null;
    let settled = false;
    let startTlsSupported = false;
    let tlsEstablished = implicitTls;
    let tlsProtocol: string | undefined;
    let greeting: string | undefined;
    let step: 'greeting' | 'ehlo' | 'starttls' | 'ehlo_tls' = 'greeting';
    let lineBuffer = '';
    let ehloCapabilities = '';

    const finish = (result: SmtpProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        activeSocket?.end();
        activeSocket?.destroy();
      } catch {
        // ignore socket cleanup failure
      }
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({
        ok: false,
        configured: true,
        host,
        port,
        implicitTls,
        startTlsSupported,
        tlsEstablished,
        tlsProtocol,
        greeting,
        latencyMs: Math.max(5, Date.now() - started),
        message: `SMTP probe timed out connecting to ${host}:${port}.`,
        checkedAtIso,
      });
    }, 5000);

    const attach = (sock: net.Socket | tls.TLSSocket) => {
      activeSocket = sock;
      sock.on('error', (err) => {
        finish({
          ok: false,
          configured: true,
          host,
          port,
          implicitTls,
          startTlsSupported,
          tlsEstablished: false,
          greeting,
          latencyMs: Math.max(5, Date.now() - started),
          message: `SMTP probe socket error: ${err.message}`,
          checkedAtIso,
        });
      });

      sock.on('data', (chunk) => {
        lineBuffer += chunk.toString('utf8');
        const lines = lineBuffer.split('\r\n');
        lineBuffer = lines.pop() || '';
        for (const rawLine of lines) {
          if (!rawLine) continue;
          const code = Number(rawLine.slice(0, 3));
          const cont = rawLine.length > 3 && rawLine[3] === '-';
          if (step === 'ehlo' || step === 'ehlo_tls') {
            ehloCapabilities += `${rawLine}\n`;
          }
          if (cont) continue;

          if (step === 'greeting' && code === 220) {
            greeting = rawLine.slice(0, 120);
            step = implicitTls ? 'ehlo_tls' : 'ehlo';
            ehloCapabilities = '';
            sock.write('EHLO varkyro.com\r\n');
          } else if (step === 'ehlo' && code === 250) {
            startTlsSupported = /STARTTLS/i.test(ehloCapabilities);
            if (startTlsSupported) {
              step = 'starttls';
              sock.write('STARTTLS\r\n');
            } else {
              sock.write('QUIT\r\n');
              finish({
                ok: false,
                configured: true,
                host,
                port,
                implicitTls,
                startTlsSupported: false,
                tlsEstablished: false,
                greeting,
                latencyMs: Math.max(5, Date.now() - started),
                message: `Connected to ${host}:${port} but STARTTLS was not advertised.`,
                checkedAtIso,
              });
            }
          } else if (step === 'starttls' && code === 220) {
            sock.removeAllListeners('data');
            sock.removeAllListeners('error');
            const tlsSock = tls.connect(
              {
                socket: sock as net.Socket,
                host,
                servername: host,
                rejectUnauthorized,
                minVersion: 'TLSv1.2',
              },
              () => {
                tlsEstablished = true;
                tlsProtocol = tlsSock.getProtocol() || 'TLSv1.2+';
                step = 'ehlo_tls';
                ehloCapabilities = '';
                tlsSock.write('EHLO varkyro.com\r\n');
              }
            );
            attach(tlsSock);
            return;
          } else if (step === 'ehlo_tls' && code === 250) {
            if (implicitTls && sock instanceof tls.TLSSocket) {
              tlsProtocol = sock.getProtocol() || 'TLSv1.2+';
              tlsEstablished = true;
            }
            sock.write('QUIT\r\n');
            finish({
              ok: true,
              configured: true,
              host,
              port,
              implicitTls,
              startTlsSupported: implicitTls || startTlsSupported,
              tlsEstablished,
              tlsProtocol,
              greeting,
              latencyMs: Math.max(5, Date.now() - started),
              message: `SMTP TLS handshake verified against ${host}:${port} (${tlsProtocol || 'TLS'}).`,
              checkedAtIso,
            });
          } else {
            finish({
              ok: false,
              configured: true,
              host,
              port,
              implicitTls,
              startTlsSupported,
              tlsEstablished,
              greeting,
              latencyMs: Math.max(5, Date.now() - started),
              message: `Unexpected SMTP response (${code}): ${rawLine.slice(0, 120)}`,
              checkedAtIso,
            });
          }
        }
      });
    };

    try {
      const sock = implicitTls
        ? tls.connect({
            host,
            port,
            servername: host,
            rejectUnauthorized,
            minVersion: 'TLSv1.2',
          })
        : net.connect({ host, port });
      attach(sock);
    } catch (err) {
      finish({
        ok: false,
        configured: true,
        host,
        port,
        implicitTls,
        startTlsSupported: false,
        tlsEstablished: false,
        latencyMs: Math.max(5, Date.now() - started),
        message: err instanceof Error ? err.message : 'Unable to open SMTP socket.',
        checkedAtIso,
      });
    }
  });
}

export async function sendViaSmtp(
  payload: EmailDispatchPayload,
  routing?: RegionRoutingDecision,
  override?: SmtpRuntimeOverride
): Promise<EmailDispatchResult> {
  const started = Date.now();
  const host = (override?.host ?? process.env.SMTP_HOST?.trim()) || '';
  const port = Number(override?.port ?? process.env.SMTP_PORT ?? 587);
  const user = (override?.user ?? process.env.SMTP_USER?.trim()) || '';
  const pass = (override?.pass ?? process.env.SMTP_PASS?.trim()) || '';
  const implicitTls = override?.secure ?? (process.env.SMTP_SECURE === 'true' || port === 465);
  const allowInsecure =
    override?.allowInsecure ?? (process.env.SMTP_ALLOW_INSECURE === 'true' && process.env.NODE_ENV !== 'production');
  const rejectUnauthorized = process.env.SMTP_ALLOW_SELF_SIGNED !== 'true';

  if (!host) {
    return {
      dispatched: false,
      configured: false,
      providerId: 'smtp',
      providerName: 'SMTP',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message: 'Varkyro SMTP MTA is not configured (missing SMTP_HOST).',
    };
  }

  const cleanFrom = sanitizeAddress(payload.from);
  const recipients = [
    sanitizeAddress(payload.to),
    ...(payload.cc || []).map(sanitizeAddress),
    ...(payload.bcc || []).map(sanitizeAddress),
  ].filter(Boolean);

  return new Promise((resolve) => {
    let activeSocket: net.Socket | tls.TLSSocket | null = null;
    let settled = false;
    let step:
      | 'greeting'
      | 'ehlo_plain'
      | 'starttls'
      | 'ehlo_tls'
      | 'auth'
      | 'mail_from'
      | 'rcpt'
      | 'data_cmd'
      | 'data_body'
      | 'done' = 'greeting';

    const finish = (res: EmailDispatchResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      try {
        activeSocket?.end();
        activeSocket?.unref?.();
      } catch {
        try {
          activeSocket?.destroy();
        } catch {
          // ignore socket cleanup failure
        }
      }
      resolve(res);
    };

    const timeout = setTimeout(() => {
      const isAmbiguous = step === 'data_body';
      finish({
        dispatched: false,
        configured: true,
        providerId: 'smtp',
        providerName: 'SMTP',
        status: 'Deferred',
        errorClass: isAmbiguous ? 'ambiguous_timeout' : 'network_pre_accept',
        ambiguousTimeout: isAmbiguous,
        routing,
        latencyMs: Math.max(15, Date.now() - started),
        message: isAmbiguous
          ? `SMTP timeout waiting for DATA acceptance from ${host}:${port} (refusing automatic duplicate failover).`
          : `SMTP connection timeout to ${host}:${port}`,
      });
    }, 8000);

    let rcptIdx = 0;
    let lineBuffer = '';
    let ehloCapabilities = '';
    let smtpDkimMeta: { signed?: boolean; selector?: string; error?: string } = {};

    const attachSocketHandlers = (sock: net.Socket | tls.TLSSocket) => {
      activeSocket = sock;

      sock.on('error', (err) => {
        const isAmbiguous = step === 'data_body';
        finish({
          dispatched: false,
          configured: true,
          providerId: 'smtp',
          providerName: 'SMTP',
          status: 'Deferred',
          errorClass: isAmbiguous ? 'ambiguous_timeout' : 'network_pre_accept',
          ambiguousTimeout: isAmbiguous,
          routing,
          latencyMs: Math.max(15, Date.now() - started),
          message: `SMTP socket error: ${err.message}`,
        });
      });

      sock.on('data', (chunk) => {
        lineBuffer += chunk.toString('utf8');
        const lines = lineBuffer.split('\r\n');
        lineBuffer = lines.pop() || '';

        for (const rawLine of lines) {
          if (!rawLine) continue;
          const code = Number(rawLine.slice(0, 3));
          const isContinuation = rawLine.length > 3 && rawLine[3] === '-';

          if (step === 'ehlo_plain' || step === 'ehlo_tls') {
            ehloCapabilities += `${rawLine}\n`;
          }
          if (isContinuation) continue;

          if (Number.isNaN(code) || code >= 400) {
            const errorClass: EmailErrorClass =
              code === 535 || code === 534
                ? 'auth_error'
                : code === 452 || code === 552
                ? 'quota_exhausted'
                : code >= 400 && code < 500
                ? 'provider_5xx'
                : 'permanent_reject';
            finish({
              dispatched: false,
              configured: true,
              providerId: 'smtp',
              providerName: 'SMTP',
              status: code >= 400 && code < 500 ? 'Deferred' : 'Failed',
              errorClass,
              httpStatus: code,
              routing,
              latencyMs: Math.max(15, Date.now() - started),
              message: `SMTP rejected command (${code}): ${rawLine.slice(0, 140)}`,
            });
            return;
          }

          if (step === 'greeting' && code === 220) {
            step = implicitTls ? 'ehlo_tls' : 'ehlo_plain';
            ehloCapabilities = '';
            sock.write(`EHLO varkyro.com\r\n`);
          } else if (step === 'ehlo_plain' && code === 250) {
            const supportsStartTls = /STARTTLS/i.test(ehloCapabilities);
            if (supportsStartTls) {
              step = 'starttls';
              sock.write(`STARTTLS\r\n`);
            } else if (allowInsecure) {
              if (user && pass) {
                step = 'auth';
                const authToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
                sock.write(`AUTH PLAIN ${authToken}\r\n`);
              } else {
                step = 'mail_from';
                sock.write(`MAIL FROM:<${cleanFrom}>\r\n`);
              }
            } else {
              finish({
                dispatched: false,
                configured: true,
                providerId: 'smtp',
                providerName: 'SMTP',
                status: 'Failed',
                errorClass: 'auth_error',
                routing,
                latencyMs: Math.max(15, Date.now() - started),
                message: `SMTP server ${host}:${port} does not advertise STARTTLS; refusing plaintext credentials.`,
              });
              return;
            }
          } else if (step === 'starttls' && code === 220) {
            sock.removeAllListeners('data');
            sock.removeAllListeners('error');
            const tlsSocket = tls.connect(
              {
                socket: sock as net.Socket,
                host,
                servername: host,
                rejectUnauthorized,
                minVersion: 'TLSv1.2',
              },
              () => {
                step = 'ehlo_tls';
                ehloCapabilities = '';
                tlsSocket.write(`EHLO varkyro.com\r\n`);
              }
            );
            attachSocketHandlers(tlsSocket);
            return;
          } else if (step === 'ehlo_tls' && code === 250) {
            if (user && pass) {
              step = 'auth';
              const authToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
              sock.write(`AUTH PLAIN ${authToken}\r\n`);
            } else if (process.env.SMTP_ALLOW_NO_AUTH === 'true') {
              step = 'mail_from';
              sock.write(`MAIL FROM:<${cleanFrom}>\r\n`);
            } else {
              finish({
                dispatched: false,
                configured: true,
                providerId: 'smtp',
                providerName: 'SMTP',
                status: 'Failed',
                errorClass: 'auth_error',
                routing,
                latencyMs: Math.max(15, Date.now() - started),
                message: `SMTP authentication credentials are missing for ${host}:${port}.`,
              });
              return;
            }
          } else if (step === 'auth' && code === 235) {
            step = 'mail_from';
            sock.write(`MAIL FROM:<${cleanFrom}>\r\n`);
          } else if (step === 'mail_from' && code === 250) {
            step = 'rcpt';
            rcptIdx = 0;
            sock.write(`RCPT TO:<${recipients[rcptIdx]}>\r\n`);
          } else if (step === 'rcpt' && (code === 250 || code === 251)) {
            rcptIdx += 1;
            if (rcptIdx < recipients.length) {
              sock.write(`RCPT TO:<${recipients[rcptIdx]}>\r\n`);
            } else {
              step = 'data_cmd';
              sock.write(`DATA\r\n`);
            }
          } else if (step === 'data_cmd' && code === 354) {
            step = 'data_body';
            const rawMime = buildMimeMessage(payload);
            let outgoingMime = rawMime;
            const fromDomain = cleanFrom.split('@')[1]?.trim().toLowerCase() || '';
            if (payload.ownerId && fromDomain) {
              const dkimRes = signMimeMessageWithDkim({
                rawMime,
                ownerId: payload.ownerId,
                domainName: fromDomain,
              });
              if (dkimRes.signed) {
                outgoingMime = dkimRes.signedMime;
                smtpDkimMeta = { signed: true, selector: dkimRes.selector };
              } else {
                smtpDkimMeta = { signed: false, error: dkimRes.error };
                if (payload.requireDkimSignature) {
                  finish({
                    dispatched: false,
                    configured: true,
                    providerId: 'smtp',
                    providerName: 'SMTP',
                    status: 'Failed',
                    errorClass: 'auth_error',
                    dkimSigned: false,
                    dkimError: dkimRes.error,
                    routing,
                    latencyMs: Math.max(15, Date.now() - started),
                    message: `DKIM signature required but failed: ${dkimRes.error}`,
                  });
                  return;
                }
              }
            }
            const mimeBody = dotStuffSmtp(outgoingMime);
            sock.write(`${mimeBody}\r\n.\r\n`);
          } else if (step === 'data_body' && code === 250) {
            step = 'done';
            sock.write(`QUIT\r\n`);
            finish({
              dispatched: true,
              configured: true,
              providerId: 'smtp',
              providerName: 'SMTP',
              status: 'Sent',
              externalMessageId: `smtp_${crypto.randomUUID().slice(0, 12)}`,
              estimatedCostUsd: PROVIDER_COST_PER_1K_USD.smtp / 1000,
              dkimSigned: smtpDkimMeta.signed,
              ...(smtpDkimMeta.selector ? { dkimSelector: smtpDkimMeta.selector } : {}),
              ...(smtpDkimMeta.error ? { dkimError: smtpDkimMeta.error } : {}),
              routing,
              latencyMs: Math.max(15, Date.now() - started),
              message: `Sent via TLS-secured SMTP (${host}:${port})${
                smtpDkimMeta.signed ? ` [DKIM signed s=${smtpDkimMeta.selector}]` : ''
              }.`,
            });
          }
        }
      });
    };

    try {
      const initialSocket = implicitTls
        ? tls.connect({
            host,
            port,
            servername: host,
            rejectUnauthorized,
            minVersion: 'TLSv1.2',
          })
        : net.connect({ host, port });

      attachSocketHandlers(initialSocket);
    } catch (err) {
      finish({
        dispatched: false,
        configured: true,
        providerId: 'smtp',
        providerName: 'SMTP',
        status: 'Failed',
        errorClass: 'network_pre_accept',
        routing,
        latencyMs: Math.max(15, Date.now() - started),
        message: err instanceof Error ? err.message : 'SMTP initialization failed.',
      });
    }
  });
}

export async function dispatchEmailByProvider(
  providerId: EmailProviderId,
  payload: EmailDispatchPayload,
  routing?: RegionRoutingDecision
): Promise<EmailDispatchResult> {
  const effectiveRouting =
    routing ||
    resolveRegionRoute({
      requestedRegion: payload.region,
      strictResidency: payload.strictResidency,
      availableProvider: PROVIDER_DISPLAY_NAMES[providerId],
    });

  switch (providerId) {
    case 'smtp':
      return sendViaSmtp(payload, effectiveRouting);
    case 'resend':
      return sendViaResend(payload, effectiveRouting);
    case 'brevo':
      return sendViaBrevo(payload, effectiveRouting);
    case 'ses':
      return sendViaSes(payload, effectiveRouting);
    case 'sendgrid':
      return sendViaSendGrid(payload, effectiveRouting);
    case 'mailgun':
      return sendViaMailgun(payload, effectiveRouting);
    case 'postmark':
      return sendViaPostmark(payload, effectiveRouting);
    case 'sparkpost':
      return sendViaSparkPost(payload, effectiveRouting);
  }
}

export async function dispatchEmailThroughAdapter(
  payload: EmailDispatchPayload,
  forceSandbox = false
): Promise<EmailDispatchResult> {
  const provider = forceSandbox ? 'Sandbox' : resolveConfiguredEmailProvider();
  const routing = resolveRegionRoute({
    requestedRegion: payload.region,
    strictResidency: payload.strictResidency,
    availableProvider: provider,
  });

  if (provider !== 'Sandbox') {
    const entry = EMAIL_PROVIDER_IDS.find((id) => PROVIDER_DISPLAY_NAMES[id] === provider);
    if (entry) {
      return dispatchEmailByProvider(entry, payload, routing);
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (!forceSandbox && isProd) {
    const preferred = (process.env.EMAIL_PROVIDER || 'auto').trim().toLowerCase();
    return {
      dispatched: false,
      configured: false,
      providerId: 'sandbox',
      providerName: 'Sandbox',
      status: 'Failed',
      errorClass: 'not_configured',
      routing,
      latencyMs: 0,
      message:
        preferred !== 'auto' && preferred !== 'sandbox'
          ? `Configured EMAIL_PROVIDER="${preferred}" is missing required credentials; live email was not sent.`
          : 'No live email transport configured in production. Configure SMTP_HOST/SMTP_USER/SMTP_PASS or a supported API provider (Resend, Brevo, SES, SendGrid, Mailgun, Postmark, SparkPost).',
    };
  }

  return {
    dispatched: true,
    configured: false,
    providerId: 'sandbox',
    providerName: 'Sandbox',
    status: 'Queued (Sandbox)',
    externalMessageId: `sbx_${crypto.randomUUID().slice(0, 12)}`,
    routing,
    latencyMs: 12,
    message:
      'Recorded in Varkyro Sandbox log (no external SMTP or email API transport keys configured).',
  };
}

export function getIntegrationAdapterStatuses(): IntegrationStatusRecord[] {
  const catalog = getEmailProvidersCatalog();
  const activeProvider = resolveConfiguredEmailProvider();
  const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  const waProvider = (process.env.WHATSAPP_PROVIDER || 'meta').trim().toLowerCase();
  const hasMetaWa = Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
  const hasAiSensy = Boolean(
    process.env.AISENSY_API_KEY && process.env.AISENSY_CAMPAIGN_NAME
  );
  const hasTwilioWa = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_FROM
  );
  const hasTwilioProd = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_WHATSAPP_PROD_FROM
  );
  const hasDialog360 = Boolean(process.env.DIALOG360_API_KEY?.trim());
  const hasGupshup = Boolean(
    process.env.GUPSHUP_API_KEY?.trim() &&
      process.env.GUPSHUP_APP_NAME?.trim() &&
      process.env.GUPSHUP_SOURCE_NUMBER?.trim()
  );
  const hasWati = Boolean(
    process.env.WATI_API_ENDPOINT?.trim() && process.env.WATI_ACCESS_TOKEN?.trim()
  );
  const hasInterakt = Boolean(process.env.INTERAKT_API_KEY?.trim());

  const hasAnySms = Boolean(
    (process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_SMS_FROM?.trim()) ||
      (process.env.VONAGE_API_KEY?.trim() && process.env.VONAGE_API_SECRET?.trim()) ||
      process.env.BIRD_ACCESS_KEY?.trim() ||
      (process.env.PLIVO_AUTH_ID?.trim() && process.env.PLIVO_AUTH_TOKEN?.trim()) ||
      process.env.TEXTLOCAL_API_KEY?.trim() ||
      (process.env.MSG91_AUTH_KEY?.trim() && process.env.MSG91_SENDER_ID?.trim())
  );

  const hasWhatsapp =
    hasMetaWa || hasAiSensy || hasTwilioProd || hasDialog360 || hasGupshup || hasWati || hasInterakt;

  const hasEmailAdapter = catalog.some((c) => c.configured);
  const emailAdapterSummary = hasEmailAdapter
    ? `Configured routes: ${catalog
        .filter((c) => c.configured)
        .map((c) => c.displayName)
        .join(', ')}`
    : 'Sandbox mode active. Configure SMTP or any supported email provider (Resend, Brevo, SES, SendGrid, Mailgun, Postmark, SparkPost).';

  const whatsappSummary = hasWhatsapp
    ? `One or more production WhatsApp BSPs configured (active env: ${waProvider}).`
    : hasTwilioWa
    ? 'Only Twilio Sandbox (Dev/Test Only) detected. Configure a production BSP for live traffic.'
    : 'Modular WhatsApp adapters ready: Meta Cloud, AiSensy, Twilio Production, 360dialog, Gupshup, WATI, Interakt.';

  const smsSummary = hasAnySms
    ? 'At least one official SMS provider is configured.'
    : 'Modular SMS adapters ready: Twilio SMS, Vonage, Bird, Plivo, Textlocal, MSG91.';

  const supabaseSummary = hasSupabase
    ? 'PostgreSQL project credentials detected for durable persistence.'
    : 'Attach SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for durable PostgreSQL persistence.';

  const mcpSummary =
    'Connect Varkyro MMD Core tools via Model Context Protocol endpoint (https://varkyro.com/mcp).';

  const vercelSummary =
    'Sync Varkyro API keys with Vercel or Netlify deployment environment variables.';

  return [
    {
      key: 'email-adapter',
      name: `Transactional Email Router (${activeProvider})`,
      category: 'email',
      configured: hasEmailAdapter,
      status: hasEmailAdapter ? 'Configured' : 'Setup Required',
      description: 'Unified outbound routing, failover, DKIM signing, and live SMTP/API delivery.',
      detail: emailAdapterSummary,
      envRequired: ['SMTP_HOST', 'RESEND_API_KEY', 'BREVO_API_KEY', 'AWS_ACCESS_KEY_ID'],
    },
    ...catalog.map((c): IntegrationStatusRecord => ({
      key: `email-${c.id}`,
      name: c.id === 'smtp' ? 'Varkyro SMTP MTA (TLS 1.2+ / STARTTLS)' : `${c.displayName} Email API`,
      category: 'email',
      configured: c.configured,
      status: c.statusLabel === 'Not Configured' ? 'Not Connected' : c.statusLabel,
      description: c.summary,
      detail: c.configured
        ? `${c.displayName} transport credentials detected (${c.costNote}). Regions: ${c.regions.join(', ')}.`
        : `${c.summary} (${c.costNote}). Regions: ${c.regions.join(', ')}.`,
      envRequired: Array.isArray(c.envRequired) ? [...c.envRequired] : [],
    })),
    {
      key: 'whatsapp',
      name: `WhatsApp Business Providers (7 BSPs + Sandbox)`,
      category: 'messaging',
      configured: hasWhatsapp,
      status: hasWhatsapp ? 'Configured' : hasTwilioWa ? 'Setup Required' : 'Not Connected',
      description: 'Modular WhatsApp Cloud, AiSensy, Twilio, 360dialog, Gupshup, WATI, and Interakt adapters.',
      detail: whatsappSummary,
      envRequired: ['WHATSAPP_CLOUD_TOKEN', 'AISENSY_API_KEY', 'DIALOG360_API_KEY', 'GUPSHUP_API_KEY'],
    },
    {
      key: 'sms-otp',
      name: 'SMS / OTP Gateways (6 Providers)',
      category: 'messaging',
      configured: hasAnySms,
      status: hasAnySms ? 'Configured' : 'Not Connected',
      description: 'Multi-provider transactional SMS & OTP delivery across global and India DLT routes.',
      detail: smsSummary,
      envRequired: ['TWILIO_SMS_FROM', 'VONAGE_API_KEY', 'MSG91_AUTH_KEY'],
    },
    {
      key: 'supabase',
      name: 'Supabase PostgreSQL',
      category: 'infrastructure',
      configured: hasSupabase,
      status: hasSupabase ? 'Configured' : 'Setup Required',
      description: 'Durable PostgreSQL state repository, RLS policies, and scheduled backup targets.',
      detail: supabaseSummary,
      envRequired: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    },
    {
      key: 'mcp',
      name: 'MCP Server',
      category: 'developer',
      configured: false,
      status: 'Setup Required',
      description: 'Model Context Protocol bridge for IDE & automated email tooling.',
      detail: mcpSummary,
      envRequired: ['VARKYRO_KEY'],
    },
    {
      key: 'vercel',
      name: 'Vercel Deployment',
      category: 'developer',
      configured: false,
      status: 'Setup Required',
      description: 'Frontend & edge environment variable synchronization for preview/production.',
      detail: vercelSummary,
      envRequired: ['VITE_API_BASE_URL'],
    },
  ];
}
