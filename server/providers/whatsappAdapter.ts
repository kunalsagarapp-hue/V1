import crypto from 'node:crypto';

export type WhatsappProviderId =
  | 'meta'
  | 'aisensy'
  | 'twilio_production'
  | 'dialog360'
  | 'gupshup'
  | 'wati'
  | 'interakt'
  | 'twilio_sandbox';

export const WHATSAPP_PROVIDER_IDS: readonly WhatsappProviderId[] = [
  'meta',
  'aisensy',
  'twilio_production',
  'dialog360',
  'gupshup',
  'wati',
  'interakt',
  'twilio_sandbox',
] as const;

export const WHATSAPP_PRODUCTION_PROVIDER_IDS: readonly WhatsappProviderId[] = [
  'meta',
  'aisensy',
  'twilio_production',
  'dialog360',
  'gupshup',
  'wati',
  'interakt',
] as const;

const TWILIO_SANDBOX_NUMBER = '14155238886';

export interface WhatsappDispatchPayload {
  toPhone: string;
  templateName?: string;
  templateParams?: string[];
  bodyText?: string;
  otpCode?: string;
  languageCode?: string;
  recipientName?: string;
  idempotencyKey?: string;
  source?: string;
  /** Explicit provider override (defaults to WHATSAPP_PROVIDER env or 'meta'). */
  provider?: WhatsappProviderId;
  /**
   * Must be explicitly true to allow routing through Twilio Sandbox in production.
   * Prevents accidental production traffic on test sandboxes.
   */
  allowSandbox?: boolean;
}

export interface WhatsappDispatchResult {
  dispatched: boolean;
  configured: boolean;
  provider: WhatsappProviderId;
  sandbox: boolean;
  status: 'Sent' | 'Not Configured' | 'Failed' | 'Opt-In Required' | 'Blocked (Sandbox Guard)';
  externalMessageId?: string;
  providerStatus?: string;
  errorCode?: string;
  verificationHint?: string;
  idempotencyKey?: string;
  duplicate?: boolean;
  latencyMs: number;
  message: string;
  attemptedProviders?: WhatsappProviderId[];
  skippedProviders?: Array<{ provider: WhatsappProviderId; reason: string }>;
}

export interface WhatsappProviderStatusInfo {
  id: WhatsappProviderId;
  name: string;
  configured: boolean;
  active: boolean;
  sandboxOnly: boolean;
  statusLabel: 'Configured' | 'Not Configured' | 'Sandbox Ready' | 'Setup Required';
  envRequired: string[];
  freeTierNote: string;
  planWarning?: string;
  webhookPath: string;
}

export interface MetaOnboardingChecklistItem {
  id: string;
  label: string;
  configured: boolean;
  envHint?: string;
  description: string;
}

export interface WhatsappWebhookStatusUpdate {
  provider: WhatsappProviderId;
  externalMessageId: string;
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  recipientPhone?: string;
  errorCode?: string;
  errorMessage?: string;
  timestampIso: string;
}

const DEFAULT_FETCH_TIMEOUT_MS = 10_000;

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

export function normalizeE164Phone(raw: string): string {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/[^\d+]/g, '');
  if (/^\+[1-9]\d{6,14}$/.test(digits)) {
    return digits;
  }
  return '';
}

export function resolveWhatsappProvider(override?: string): WhatsappProviderId {
  const raw = (override || process.env.WHATSAPP_PROVIDER || 'meta').trim().toLowerCase();
  if (raw === 'aisensy') return 'aisensy';
  if (raw === 'twilio_production' || raw === 'twilio-production' || raw === 'twilio_prod') {
    return 'twilio_production';
  }
  if (raw === 'dialog360' || raw === '360dialog') return 'dialog360';
  if (raw === 'gupshup') return 'gupshup';
  if (raw === 'wati') return 'wati';
  if (raw === 'interakt') return 'interakt';
  if (raw === 'twilio' || raw === 'twilio_sandbox' || raw === 'twilio-sandbox') {
    return 'twilio_sandbox';
  }
  return 'meta';
}

export function isWhatsappCloudConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function isAiSensyConfigured(): boolean {
  return Boolean(
    process.env.AISENSY_API_KEY?.trim() && process.env.AISENSY_CAMPAIGN_NAME?.trim()
  );
}

export function isTwilioSandboxConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_WHATSAPP_FROM?.trim()
  );
}

export function isTwilioProductionConfigured(): boolean {
  const rawFrom = (process.env.TWILIO_WHATSAPP_PROD_FROM || '').replace(/\D/g, '');
  if (!rawFrom || rawFrom === TWILIO_SANDBOX_NUMBER) return false;
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() && process.env.TWILIO_AUTH_TOKEN?.trim()
  );
}

export function isDialog360Configured(): boolean {
  return Boolean(process.env.DIALOG360_API_KEY?.trim());
}

export function isGupshupConfigured(): boolean {
  return Boolean(
    process.env.GUPSHUP_API_KEY?.trim() &&
      process.env.GUPSHUP_APP_NAME?.trim() &&
      process.env.GUPSHUP_SOURCE_NUMBER?.trim()
  );
}

export function isWatiConfigured(): boolean {
  return Boolean(
    process.env.WATI_API_ENDPOINT?.trim() && process.env.WATI_ACCESS_TOKEN?.trim()
  );
}

export function isInteraktConfigured(): boolean {
  return Boolean(process.env.INTERAKT_API_KEY?.trim());
}

export function isWhatsappProviderConfigured(provider?: WhatsappProviderId): boolean {
  const selected = provider || resolveWhatsappProvider();
  switch (selected) {
    case 'meta':
      return isWhatsappCloudConfigured();
    case 'aisensy':
      return isAiSensyConfigured();
    case 'twilio_production':
      return isTwilioProductionConfigured();
    case 'dialog360':
      return isDialog360Configured();
    case 'gupshup':
      return isGupshupConfigured();
    case 'wati':
      return isWatiConfigured();
    case 'interakt':
      return isInteraktConfigured();
    case 'twilio_sandbox':
      return isTwilioSandboxConfigured();
  }
}

/**
 * Selects eligible production WhatsApp BSPs strictly excluding twilio_sandbox
 * from automatic production routing.
 */
export function selectEligibleWhatsappProviders(
  preferred?: WhatsappProviderId,
  fallbackOrder?: WhatsappProviderId[],
  allowFallback = true,
  configuredCheck: (id: WhatsappProviderId) => boolean = isWhatsappProviderConfigured
): {
  candidates: WhatsappProviderId[];
  skipped: Array<{ provider: WhatsappProviderId; reason: string }>;
} {
  const skipped: Array<{ provider: WhatsappProviderId; reason: string }> = [];
  const start = preferred || resolveWhatsappProvider();
  const baseOrder: WhatsappProviderId[] = allowFallback
    ? Array.from(
        new Set([
          start,
          ...(fallbackOrder || []),
          ...WHATSAPP_PRODUCTION_PROVIDER_IDS,
        ])
      )
    : [start];

  const candidates: WhatsappProviderId[] = [];
  for (const id of baseOrder) {
    if (id === 'twilio_sandbox') {
      skipped.push({
        provider: id,
        reason: 'Sandbox provider is never auto-selected for production routing.',
      });
      continue;
    }
    if (!configuredCheck(id)) {
      skipped.push({ provider: id, reason: 'Provider credentials are not configured.' });
      continue;
    }
    candidates.push(id);
  }
  return { candidates, skipped };
}

export function getMetaOnboardingChecklist(): MetaOnboardingChecklistItem[] {
  return [
    {
      id: 'business_portfolio',
      label: 'Meta Business Portfolio ID',
      configured: Boolean(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim()),
      envHint: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
      description: 'Verify business legal details inside Meta Business Settings -> Security Center.',
    },
    {
      id: 'phone_number_id',
      label: 'Registered Phone Number ID',
      configured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
      envHint: 'WHATSAPP_PHONE_NUMBER_ID',
      description: 'Use an approved production phone number with verified display name.',
    },
    {
      id: 'permanent_token',
      label: 'Permanent System User Access Token',
      configured: Boolean(process.env.WHATSAPP_CLOUD_TOKEN?.trim()),
      envHint: 'WHATSAPP_CLOUD_TOKEN',
      description: 'Generate a non-expiring token with whatsapp_business_messaging permission.',
    },
    {
      id: 'app_secret',
      label: 'App Secret for Webhook Signatures',
      configured: Boolean(process.env.WHATSAPP_APP_SECRET?.trim()),
      envHint: 'WHATSAPP_APP_SECRET',
      description: 'Required to verify X-Hub-Signature-256 on Meta inbound status webhooks.',
    },
    {
      id: 'verify_token',
      label: 'Webhook Verify Token',
      configured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
      envHint: 'WHATSAPP_VERIFY_TOKEN',
      description: 'Matches the verify token registered at https://varkyro.com/api/v1/whatsapp/webhook.',
    },
  ];
}

export function getWhatsappProvidersStatus(): {
  activeProvider: WhatsappProviderId;
  activeConfigured: boolean;
  providers: WhatsappProviderStatusInfo[];
  metaChecklist: MetaOnboardingChecklistItem[];
} {
  const activeProvider = resolveWhatsappProvider();
  const metaConfigured = isWhatsappCloudConfigured();
  const aisensyConfigured = isAiSensyConfigured();
  const twilioProdConfigured = isTwilioProductionConfigured();
  const dialog360Configured = isDialog360Configured();
  const gupshupConfigured = isGupshupConfigured();
  const watiConfigured = isWatiConfigured();
  const interaktConfigured = isInteraktConfigured();
  const twilioSandboxConfigured = isTwilioSandboxConfigured();

  const providers: WhatsappProviderStatusInfo[] = [
    {
      id: 'meta',
      name: 'Meta WhatsApp Cloud API',
      configured: metaConfigured,
      active: activeProvider === 'meta',
      sandboxOnly: false,
      statusLabel: metaConfigured ? 'Configured' : 'Setup Required',
      envRequired: [
        'WHATSAPP_CLOUD_TOKEN',
        'WHATSAPP_PHONE_NUMBER_ID',
        'WHATSAPP_BUSINESS_ACCOUNT_ID',
        'WHATSAPP_APP_SECRET',
        'WHATSAPP_VERIFY_TOKEN',
      ],
      freeTierNote:
        'Meta provides 1,000 free service conversations/month per number. Template & utility/marketing messages are billed at Meta regional rates.',
      planWarning: metaConfigured
        ? undefined
        : 'Requires Meta Business verification, approved display name, and approved templates for business-initiated messages.',
      webhookPath: '/api/v1/whatsapp/webhook',
    },
    {
      id: 'aisensy',
      name: 'AiSensy Campaign API',
      configured: aisensyConfigured,
      active: activeProvider === 'aisensy',
      sandboxOnly: false,
      statusLabel: aisensyConfigured ? 'Configured' : 'Not Configured',
      envRequired: ['AISENSY_API_KEY', 'AISENSY_CAMPAIGN_NAME'],
      freeTierNote:
        'Free Forever plan covers inbox replies only — automated REST API campaigns require a paid AiSensy plan plus Meta template charges.',
      planWarning:
        'Verify your AiSensy plan includes programmatic API campaign entitlement before enabling in production.',
      webhookPath: '/api/v1/webhooks/provider/aisensy',
    },
    {
      id: 'twilio_production',
      name: 'Twilio WhatsApp Production API',
      configured: twilioProdConfigured,
      active: activeProvider === 'twilio_production',
      sandboxOnly: false,
      statusLabel: twilioProdConfigured ? 'Configured' : 'Setup Required',
      envRequired: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_PROD_FROM'],
      freeTierNote:
        'Production sender number billed per message by Twilio plus Meta conversation fees. Refuses sandbox number +14155238886.',
      planWarning:
        'Requires a dedicated WhatsApp-approved Twilio sender number (not the shared sandbox number).',
      webhookPath: '/api/v1/webhooks/provider/twilio_production',
    },
    {
      id: 'dialog360',
      name: '360dialog WhatsApp BSP',
      configured: dialog360Configured,
      active: activeProvider === 'dialog360',
      sandboxOnly: false,
      statusLabel: dialog360Configured ? 'Configured' : 'Not Configured',
      envRequired: ['DIALOG360_API_KEY'],
      freeTierNote:
        'Direct BSP proxy to Cloud API (waba-v2.360dialog.io/messages). Monthly channel license fee plus Meta conversation charges.',
      webhookPath: '/api/v1/webhooks/provider/dialog360',
    },
    {
      id: 'gupshup',
      name: 'Gupshup WhatsApp API',
      configured: gupshupConfigured,
      active: activeProvider === 'gupshup',
      sandboxOnly: false,
      statusLabel: gupshupConfigured ? 'Configured' : 'Not Configured',
      envRequired: ['GUPSHUP_API_KEY', 'GUPSHUP_APP_NAME', 'GUPSHUP_SOURCE_NUMBER'],
      freeTierNote:
        'Usage-based Gupshup platform fee per message plus Meta conversation charges. Requires an approved Gupshup app & source number.',
      webhookPath: '/api/v1/webhooks/provider/gupshup',
    },
    {
      id: 'wati',
      name: 'WATI WhatsApp API',
      configured: watiConfigured,
      active: activeProvider === 'wati',
      sandboxOnly: false,
      statusLabel: watiConfigured ? 'Configured' : 'Not Configured',
      envRequired: ['WATI_API_ENDPOINT', 'WATI_ACCESS_TOKEN'],
      freeTierNote:
        'Requires an active WATI workspace tenant endpoint & bearer token with approved template access.',
      webhookPath: '/api/v1/webhooks/provider/wati',
    },
    {
      id: 'interakt',
      name: 'Interakt WhatsApp API',
      configured: interaktConfigured,
      active: activeProvider === 'interakt',
      sandboxOnly: false,
      statusLabel: interaktConfigured ? 'Configured' : 'Not Configured',
      envRequired: ['INTERAKT_API_KEY'],
      freeTierNote:
        'Requires a paid Interakt plan with API access enabled and approved Meta message templates.',
      webhookPath: '/api/v1/webhooks/provider/interakt',
    },
    {
      id: 'twilio_sandbox',
      name: 'Twilio WhatsApp Sandbox (Dev/Test Only)',
      configured: twilioSandboxConfigured,
      active: activeProvider === 'twilio_sandbox',
      sandboxOnly: true,
      statusLabel: twilioSandboxConfigured ? 'Sandbox Ready' : 'Not Configured',
      envRequired: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'],
      freeTierNote:
        'Free trial sandbox only (recipients must text the sandbox join keyword; ~1 msg / 3s limit).',
      planWarning:
        'Testing only. Production sends are blocked from auto-routing through Twilio Sandbox unless allowSandbox=true is explicitly passed.',
      webhookPath: '/api/v1/webhooks/provider/twilio_sandbox',
    },
  ];

  return {
    activeProvider,
    activeConfigured: isWhatsappProviderConfigured(activeProvider),
    providers,
    metaChecklist: getMetaOnboardingChecklist(),
  };
}

function classifyMetaErrorHint(status: number, bodyText: string): {
  errorCode?: string;
  hint?: string;
} {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { code?: number; error_subcode?: number; message?: string };
    };
    const code = parsed.error?.code;
    const msg = parsed.error?.message || '';
    if (code === 190) {
      return {
        errorCode: '190',
        hint: 'Meta access token is expired or invalid. Generate a permanent System User token.',
      };
    }
    if (code === 131030) {
      return {
        errorCode: '131030',
        hint: 'Recipient phone number is not in the allowed test recipient list (Business verification or test list restriction).',
      };
    }
    if (code === 132000 || code === 132001) {
      return {
        errorCode: String(code),
        hint: 'Template name/language mismatch or template is not approved in Meta Business Manager.',
      };
    }
    if (code === 131042) {
      return {
        errorCode: '131042',
        hint: 'Business eligibility payment issue in Meta WhatsApp Manager.',
      };
    }
    if (code === 133010 || /not registered/i.test(msg)) {
      return {
        errorCode: code ? String(code) : undefined,
        hint: 'WhatsApp phone number is not registered or display name verification is pending.',
      };
    }
    if (code) {
      return { errorCode: String(code), hint: msg.slice(0, 180) || undefined };
    }
  } catch {
    // non-JSON response
  }
  if (status === 401 || status === 403) {
    return {
      errorCode: String(status),
      hint: 'Check Meta token permissions (whatsapp_business_messaging) and Business Portfolio verification.',
    };
  }
  return {};
}

function validatePhoneAndConsent(
  provider: WhatsappProviderId,
  sandbox: boolean,
  configured: boolean,
  payload: WhatsappDispatchPayload,
  hasOptInConsent: boolean
): { phone: string } | WhatsappDispatchResult {
  const normalizedPhone = normalizeE164Phone(payload.toPhone);
  if (!normalizedPhone) {
    return {
      dispatched: false,
      configured,
      provider,
      sandbox,
      status: 'Failed',
      latencyMs: 1,
      message: 'Valid E.164 phone number required (e.g. +919876543210).',
    };
  }
  if (!hasOptInConsent) {
    return {
      dispatched: false,
      configured,
      provider,
      sandbox,
      status: 'Opt-In Required',
      latencyMs: 1,
      message: `WhatsApp opt-in consent has not been recorded for ${normalizedPhone}.`,
    };
  }
  return { phone: normalizedPhone };
}

function buildCloudApiMessageBody(payload: WhatsappDispatchPayload, normalizedPhone: string) {
  const toDigits = normalizedPhone.replace(/^\+/, '');
  const templateParams =
    payload.templateParams && payload.templateParams.length > 0
      ? payload.templateParams
      : payload.otpCode
      ? [payload.otpCode]
      : [];

  return payload.templateName
    ? {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'template',
        template: {
          name: payload.templateName,
          language: { code: payload.languageCode || 'en_US' },
          ...(templateParams.length > 0
            ? {
                components: [
                  {
                    type: 'body',
                    parameters: templateParams.map((text) => ({ type: 'text', text: String(text) })),
                  },
                ],
              }
            : {}),
        },
      }
    : {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: (payload.bodyText || 'Varkyro notification').slice(0, 1024),
        },
      };
}

export async function dispatchWhatsappCloudMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('meta', false, isWhatsappCloudConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const token = process.env.WHATSAPP_CLOUD_TOKEN?.trim() || '';
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  if (!token || !phoneNumberId) {
    return {
      dispatched: false,
      configured: false,
      provider: 'meta',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: Math.max(1, Date.now() - started),
      verificationHint: 'Set WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID from a verified Meta Business App.',
      message: 'Meta WhatsApp Cloud API is not configured. Set WHATSAPP_CLOUD_TOKEN and WHATSAPP_PHONE_NUMBER_ID.',
    };
  }

  const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`;
  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildCloudApiMessageBody(payload, check.phone)),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => 'WhatsApp Graph API error');
      const classified = classifyMetaErrorHint(res.status, errText);
      return {
        dispatched: false,
        configured: true,
        provider: 'meta',
        sandbox: false,
        status: 'Failed',
        errorCode: classified.errorCode,
        verificationHint: classified.hint,
        latencyMs,
        message: `Meta WhatsApp Cloud API rejected request (${res.status}): ${errText.slice(0, 180)}`,
      };
    }
    const json = (await res.json()) as {
      messages?: Array<{ id?: string; message_status?: string }>;
    };
    const msgId = json.messages?.[0]?.id;
    if (!msgId) {
      return {
        dispatched: false,
        configured: true,
        provider: 'meta',
        sandbox: false,
        status: 'Failed',
        latencyMs,
        message: 'Meta WhatsApp Cloud API returned HTTP 200 without a message ID.',
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'meta',
      sandbox: false,
      status: 'Sent',
      externalMessageId: msgId,
      providerStatus: json.messages?.[0]?.message_status || 'accepted',
      latencyMs,
      message: 'Accepted by Meta WhatsApp Cloud API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'meta',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Meta Graph API.',
    };
  }
}

export async function dispatchAiSensyMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('aisensy', false, isAiSensyConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.AISENSY_API_KEY?.trim() || '';
  const campaignName = (payload.templateName || process.env.AISENSY_CAMPAIGN_NAME || '').trim();
  if (!apiKey || !campaignName) {
    return {
      dispatched: false,
      configured: false,
      provider: 'aisensy',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: Math.max(1, Date.now() - started),
      verificationHint: 'Requires AISENSY_API_KEY and a live AISENSY_CAMPAIGN_NAME.',
      message: 'AiSensy provider is not configured. Set AISENSY_API_KEY and AISENSY_CAMPAIGN_NAME.',
    };
  }

  const endpoint =
    process.env.AISENSY_API_ENDPOINT?.trim() || 'https://backend.aisensy.com/campaign/t1/api/v2';
  const templateParams =
    payload.templateParams && payload.templateParams.length > 0
      ? payload.templateParams
      : payload.otpCode
      ? [payload.otpCode]
      : payload.bodyText
      ? [payload.bodyText.slice(0, 250)]
      : [];

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey,
        campaignName,
        destination: check.phone,
        userName: (payload.recipientName || 'Varkyro User').slice(0, 100),
        source: (payload.source || 'varkyro-api').slice(0, 60),
        ...(templateParams.length > 0 ? { templateParams } : {}),
      }),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const rawText = await res.text().catch(() => '');
    let parsed: { success?: boolean | string; message?: string; submitted_message_id?: string } = {};
    try {
      parsed = JSON.parse(rawText) as typeof parsed;
    } catch {
      // non-JSON response
    }
    const explicitFailure =
      !res.ok || parsed.success === false || String(parsed.success).toLowerCase() === 'false';
    if (explicitFailure) {
      return {
        dispatched: false,
        configured: true,
        provider: 'aisensy',
        sandbox: false,
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `AiSensy rejected request (${res.status}): ${(parsed.message || rawText).slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'aisensy',
      sandbox: false,
      status: 'Sent',
      externalMessageId:
        parsed.submitted_message_id || `aisensy_${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: 'submitted',
      latencyMs,
      message: 'Accepted by AiSensy Campaign API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'aisensy',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach AiSensy API.',
    };
  }
}

export async function dispatchTwilioProductionMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent(
    'twilio_production',
    false,
    isTwilioProductionConfigured(),
    payload,
    hasOptInConsent
  );
  if (!('phone' in check)) return check;

  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const rawFrom = process.env.TWILIO_WHATSAPP_PROD_FROM?.trim() || '';
  const digitsFrom = rawFrom.replace(/\D/g, '');

  if (digitsFrom === TWILIO_SANDBOX_NUMBER) {
    return {
      dispatched: false,
      configured: false,
      provider: 'twilio_production',
      sandbox: false,
      status: 'Blocked (Sandbox Guard)',
      latencyMs: 1,
      verificationHint: 'Replace TWILIO_WHATSAPP_PROD_FROM with your dedicated WhatsApp-approved Twilio sender number.',
      message: 'Refused to use Twilio Sandbox number (+14155238886) for twilio_production.',
    };
  }
  if (!accountSid || !authToken || !rawFrom) {
    return {
      dispatched: false,
      configured: false,
      provider: 'twilio_production',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: Math.max(1, Date.now() - started),
      verificationHint: 'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_WHATSAPP_PROD_FROM.',
      message: 'Twilio WhatsApp Production API is not configured.',
    };
  }

  const fromValue = rawFrom.startsWith('whatsapp:') ? rawFrom : `whatsapp:${rawFrom}`;
  const toValue = `whatsapp:${check.phone}`;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;

  const params = new URLSearchParams();
  params.set('From', fromValue);
  params.set('To', toValue);
  if (payload.templateName && payload.templateName.startsWith('HX')) {
    params.set('ContentSid', payload.templateName);
    if (payload.templateParams && payload.templateParams.length > 0) {
      const vars: Record<string, string> = {};
      payload.templateParams.forEach((v, idx) => {
        vars[String(idx + 1)] = String(v);
      });
      params.set('ContentVariables', JSON.stringify(vars));
    }
  } else {
    params.set(
      'Body',
      (payload.bodyText || (payload.otpCode ? `Your verification code is ${payload.otpCode}` : 'Varkyro notification')).slice(0, 1024)
    );
  }

  try {
    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const json = (await res.json().catch(() => ({}))) as {
      sid?: string;
      status?: string;
      code?: number | string;
      message?: string;
    };
    if (!res.ok || !json.sid) {
      return {
        dispatched: false,
        configured: true,
        provider: 'twilio_production',
        sandbox: false,
        status: 'Failed',
        errorCode: json.code ? String(json.code) : String(res.status),
        latencyMs,
        message: `Twilio WhatsApp Production rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'twilio_production',
      sandbox: false,
      status: 'Sent',
      externalMessageId: json.sid,
      providerStatus: json.status || 'queued',
      latencyMs,
      message: 'Accepted by Twilio WhatsApp Production API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'twilio_production',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Twilio REST API.',
    };
  }
}

export async function dispatchDialog360Message(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('dialog360', false, isDialog360Configured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.DIALOG360_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      provider: 'dialog360',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: 0,
      verificationHint: 'Set DIALOG360_API_KEY from your 360dialog Client Hub.',
      message: '360dialog WhatsApp BSP is not configured.',
    };
  }
  const endpoint = process.env.DIALOG360_API_ENDPOINT?.trim() || 'https://waba-v2.360dialog.io/messages';
  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'D360-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(buildCloudApiMessageBody(payload, check.phone)),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok) {
      const errText = await res.text().catch(() => '360dialog error');
      return {
        dispatched: false,
        configured: true,
        provider: 'dialog360',
        sandbox: false,
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `360dialog rejected request (${res.status}): ${errText.slice(0, 180)}`,
      };
    }
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return {
      dispatched: true,
      configured: true,
      provider: 'dialog360',
      sandbox: false,
      status: 'Sent',
      externalMessageId: json.messages?.[0]?.id || `d360_${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: 'accepted',
      latencyMs,
      message: 'Accepted by 360dialog WhatsApp API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'dialog360',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach 360dialog API.',
    };
  }
}

export async function dispatchGupshupMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('gupshup', false, isGupshupConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.GUPSHUP_API_KEY?.trim() || '';
  const appName = process.env.GUPSHUP_APP_NAME?.trim() || '';
  const sourceNumber = process.env.GUPSHUP_SOURCE_NUMBER?.trim() || '';
  if (!apiKey || !appName || !sourceNumber) {
    return {
      dispatched: false,
      configured: false,
      provider: 'gupshup',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: 0,
      verificationHint: 'Set GUPSHUP_API_KEY, GUPSHUP_APP_NAME, and GUPSHUP_SOURCE_NUMBER.',
      message: 'Gupshup WhatsApp API is not configured.',
    };
  }

  const dest = check.phone.replace(/^\+/, '');
  const src = sourceNumber.replace(/^\+/, '');
  const endpoint = payload.templateName
    ? 'https://api.gupshup.io/wa/api/v1/template/msg'
    : 'https://api.gupshup.io/wa/api/v1/msg';

  const form = new URLSearchParams();
  form.set('channel', 'whatsapp');
  form.set('source', src);
  form.set('destination', dest);
  form.set('src.name', appName);
  if (payload.templateName) {
    const params = payload.templateParams?.length
      ? payload.templateParams
      : payload.otpCode
      ? [payload.otpCode]
      : [];
    form.set('template', JSON.stringify({ id: payload.templateName, params }));
  } else {
    form.set(
      'message',
      JSON.stringify({ type: 'text', text: (payload.bodyText || 'Varkyro notification').slice(0, 1024) })
    );
  }

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      messageId?: string;
      message?: string;
    };
    if (!res.ok || (json.status && json.status !== 'submitted')) {
      return {
        dispatched: false,
        configured: true,
        provider: 'gupshup',
        sandbox: false,
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `Gupshup rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'gupshup',
      sandbox: false,
      status: 'Sent',
      externalMessageId: json.messageId || `gs_${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: json.status || 'submitted',
      latencyMs,
      message: 'Accepted by Gupshup WhatsApp API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'gupshup',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Gupshup API.',
    };
  }
}

export async function dispatchWatiMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('wati', false, isWatiConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const baseEndpoint = (process.env.WATI_API_ENDPOINT?.trim() || '').replace(/\/+$/, '');
  const accessToken = process.env.WATI_ACCESS_TOKEN?.trim() || '';
  if (!baseEndpoint || !accessToken) {
    return {
      dispatched: false,
      configured: false,
      provider: 'wati',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: 0,
      verificationHint: 'Set WATI_API_ENDPOINT and WATI_ACCESS_TOKEN.',
      message: 'WATI WhatsApp API is not configured.',
    };
  }

  const phoneDigits = check.phone.replace(/^\+/, '');
  const useTemplate = Boolean(payload.templateName);
  const url = useTemplate
    ? `${baseEndpoint}/api/v1/sendTemplateMessage?whatsappNumber=${encodeURIComponent(phoneDigits)}`
    : `${baseEndpoint}/api/v1/sendSessionMessage/${encodeURIComponent(phoneDigits)}`;

  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        Authorization: accessToken.startsWith('Bearer ') ? accessToken : `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        useTemplate
          ? {
              template_name: payload.templateName,
              broadcast_name: payload.source || 'varkyro_api',
              parameters: (payload.templateParams || (payload.otpCode ? [payload.otpCode] : [])).map(
                (value, idx) => ({ name: String(idx + 1), value: String(value) })
              ),
            }
          : {
              messageText: (payload.bodyText || 'Varkyro notification').slice(0, 1024),
            }
      ),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const json = (await res.json().catch(() => ({}))) as {
      result?: boolean;
      info?: string;
      message?: { id?: string };
    };
    if (!res.ok || json.result === false) {
      return {
        dispatched: false,
        configured: true,
        provider: 'wati',
        sandbox: false,
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `WATI rejected request (${res.status}): ${(json.info || 'Unknown error').slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'wati',
      sandbox: false,
      status: 'Sent',
      externalMessageId: json.message?.id || `wati_${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: 'submitted',
      latencyMs,
      message: 'Accepted by WATI WhatsApp API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'wati',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach WATI API.',
    };
  }
}

export async function dispatchInteraktMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const check = validatePhoneAndConsent('interakt', false, isInteraktConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.INTERAKT_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      provider: 'interakt',
      sandbox: false,
      status: 'Not Configured',
      latencyMs: 0,
      verificationHint: 'Set INTERAKT_API_KEY from your Interakt Developer Settings.',
      message: 'Interakt WhatsApp API is not configured.',
    };
  }

  const endpoint =
    process.env.INTERAKT_API_ENDPOINT?.trim() || 'https://api.interakt.ai/v1/public/message/';
  const fullDigits = check.phone.replace(/^\+/, '');
  const countryCode = check.phone.startsWith('+91') ? '+91' : check.phone.slice(0, Math.min(3, check.phone.length - 7));
  const localNumber = fullDigits.slice(countryCode.replace('+', '').length);

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        countryCode,
        phoneNumber: localNumber,
        type: payload.templateName ? 'Template' : 'Text',
        ...(payload.templateName
          ? {
              template: {
                name: payload.templateName,
                languageCode: payload.languageCode || 'en',
                bodyValues: payload.templateParams || (payload.otpCode ? [payload.otpCode] : []),
              },
            }
          : {
              data: { message: (payload.bodyText || 'Varkyro notification').slice(0, 1024) },
            }),
      }),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const json = (await res.json().catch(() => ({}))) as {
      result?: boolean;
      id?: string;
      message?: string;
    };
    if (!res.ok || json.result === false) {
      return {
        dispatched: false,
        configured: true,
        provider: 'interakt',
        sandbox: false,
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `Interakt rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'interakt',
      sandbox: false,
      status: 'Sent',
      externalMessageId: json.id || `int_${crypto.randomUUID().slice(0, 12)}`,
      providerStatus: 'submitted',
      latencyMs,
      message: 'Accepted by Interakt WhatsApp API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'interakt',
      sandbox: false,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Interakt API.',
    };
  }
}

export async function dispatchTwilioSandboxMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const started = Date.now();
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && payload.allowSandbox !== true) {
    return {
      dispatched: false,
      configured: isTwilioSandboxConfigured(),
      provider: 'twilio_sandbox',
      sandbox: true,
      status: 'Blocked (Sandbox Guard)',
      latencyMs: 1,
      verificationHint:
        'Twilio WhatsApp Sandbox is restricted to development/testing. Pass allowSandbox=true explicitly for a manual test message, or switch WHATSAPP_PROVIDER to a verified production BSP.',
      message: 'Refused to route production WhatsApp traffic through Twilio Sandbox automatically.',
    };
  }

  const check = validatePhoneAndConsent(
    'twilio_sandbox',
    true,
    isTwilioSandboxConfigured(),
    payload,
    hasOptInConsent
  );
  if (!('phone' in check)) return check;

  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const rawFrom = process.env.TWILIO_WHATSAPP_FROM?.trim() || '';
  if (!accountSid || !authToken || !rawFrom) {
    return {
      dispatched: false,
      configured: false,
      provider: 'twilio_sandbox',
      sandbox: true,
      status: 'Not Configured',
      latencyMs: Math.max(1, Date.now() - started),
      verificationHint:
        'Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_WHATSAPP_FROM (e.g. whatsapp:+14155238886) for Sandbox testing.',
      message: 'Twilio WhatsApp Sandbox is not configured.',
    };
  }

  const fromValue = rawFrom.startsWith('whatsapp:') ? rawFrom : `whatsapp:${rawFrom}`;
  const toValue = `whatsapp:${check.phone}`;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;

  const params = new URLSearchParams();
  params.set('From', fromValue);
  params.set('To', toValue);
  if (payload.templateName && payload.templateName.startsWith('HX')) {
    params.set('ContentSid', payload.templateName);
    if (payload.templateParams && payload.templateParams.length > 0) {
      const vars: Record<string, string> = {};
      payload.templateParams.forEach((v, idx) => {
        vars[String(idx + 1)] = String(v);
      });
      params.set('ContentVariables', JSON.stringify(vars));
    }
  } else {
    params.set(
      'Body',
      (
        payload.bodyText ||
        (payload.otpCode
          ? `Varkyro Sandbox verification code: ${payload.otpCode}`
          : 'Varkyro Twilio Sandbox test message')
      ).slice(0, 1024)
    );
  }

  try {
    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });
    const latencyMs = Math.max(5, Date.now() - started);
    const json = (await res.json().catch(() => ({}))) as {
      sid?: string;
      status?: string;
      code?: number | string;
      message?: string;
    };
    if (!res.ok || !json.sid) {
      const errCode = json.code ? String(json.code) : String(res.status);
      return {
        dispatched: false,
        configured: true,
        provider: 'twilio_sandbox',
        sandbox: true,
        status: 'Failed',
        errorCode: errCode,
        latencyMs,
        message: `Twilio Sandbox rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 180)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'twilio_sandbox',
      sandbox: true,
      status: 'Sent',
      externalMessageId: json.sid,
      providerStatus: json.status || 'queued',
      latencyMs,
      message: 'Accepted by Twilio WhatsApp Sandbox (dev/testing only).',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'twilio_sandbox',
      sandbox: true,
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Twilio REST API.',
    };
  }
}

export async function dispatchWhatsappMessage(
  payload: WhatsappDispatchPayload,
  hasOptInConsent = true
): Promise<WhatsappDispatchResult> {
  const provider = resolveWhatsappProvider(payload.provider);
  switch (provider) {
    case 'aisensy':
      return dispatchAiSensyMessage({ ...payload, provider }, hasOptInConsent);
    case 'twilio_production':
      return dispatchTwilioProductionMessage({ ...payload, provider }, hasOptInConsent);
    case 'dialog360':
      return dispatchDialog360Message({ ...payload, provider }, hasOptInConsent);
    case 'gupshup':
      return dispatchGupshupMessage({ ...payload, provider }, hasOptInConsent);
    case 'wati':
      return dispatchWatiMessage({ ...payload, provider }, hasOptInConsent);
    case 'interakt':
      return dispatchInteraktMessage({ ...payload, provider }, hasOptInConsent);
    case 'twilio_sandbox':
      return dispatchTwilioSandboxMessage({ ...payload, provider }, hasOptInConsent);
    case 'meta':
    default:
      return dispatchWhatsappCloudMessage({ ...payload, provider: 'meta' }, hasOptInConsent);
  }
}

export async function dispatchWhatsappWithRouting(params: {
  payload: WhatsappDispatchPayload;
  hasOptInConsent: boolean;
  preferredProvider?: WhatsappProviderId;
  fallbackOrder?: WhatsappProviderId[];
  allowFallback?: boolean;
}): Promise<WhatsappDispatchResult> {
  if (params.payload.provider === 'twilio_sandbox' && params.payload.allowSandbox === true) {
    return dispatchTwilioSandboxMessage(params.payload, params.hasOptInConsent);
  }
  const { candidates, skipped } = selectEligibleWhatsappProviders(
    params.payload.provider || params.preferredProvider,
    params.fallbackOrder,
    params.allowFallback ?? false
  );
  if (candidates.length === 0) {
    const primary = resolveWhatsappProvider(params.payload.provider || params.preferredProvider);
    if (primary === 'twilio_sandbox') {
      return {
        dispatched: false,
        configured: isTwilioSandboxConfigured(),
        provider: 'twilio_sandbox',
        sandbox: true,
        status: 'Blocked (Sandbox Guard)',
        latencyMs: 1,
        attemptedProviders: [],
        skippedProviders: skipped,
        message: 'Refused to auto-route production WhatsApp traffic through Twilio Sandbox.',
      };
    }
    return {
      dispatched: false,
      configured: false,
      provider: primary,
      sandbox: false,
      status: 'Not Configured',
      latencyMs: 1,
      attemptedProviders: [],
      skippedProviders: skipped,
      message: 'No production WhatsApp BSP is configured. Configure Meta Cloud, AiSensy, Twilio Production, 360dialog, Gupshup, WATI, or Interakt.',
    };
  }

  const attempted: WhatsappProviderId[] = [];
  let lastRes: WhatsappDispatchResult | null = null;
  for (const id of candidates) {
    attempted.push(id);
    const res = await dispatchWhatsappMessage({ ...params.payload, provider: id }, params.hasOptInConsent);
    lastRes = res;
    if (res.dispatched || res.status === 'Opt-In Required') {
      return { ...res, attemptedProviders: attempted, skippedProviders: skipped };
    }
  }
  return {
    ...(lastRes as WhatsappDispatchResult),
    attemptedProviders: attempted,
    skippedProviders: skipped,
  };
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string | undefined
): boolean {
  const secret = (appSecret || '').trim();
  const provided = (signatureHeader || '').replace(/^sha256=/, '').trim();
  if (!secret || !provided) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(provided, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function parseWhatsappWebhookStatusUpdates(
  provider: WhatsappProviderId,
  body: Record<string, unknown>
): WhatsappWebhookStatusUpdate[] {
  const nowIso = new Date().toISOString();
  const updates: WhatsappWebhookStatusUpdate[] = [];

  if (provider === 'meta' || provider === 'dialog360') {
    const entries = Array.isArray(body.entry) ? body.entry : [];
    for (const entry of entries) {
      const changes = Array.isArray((entry as Record<string, unknown>)?.changes)
        ? ((entry as Record<string, unknown>).changes as Array<Record<string, unknown>>)
        : [];
      for (const change of changes) {
        const value = (change.value || {}) as Record<string, unknown>;
        const statuses = Array.isArray(value.statuses)
          ? (value.statuses as Array<Record<string, unknown>>)
          : [];
        for (const s of statuses) {
          const extId = String(s.id || '').trim();
          const rawStatus = String(s.status || '').toLowerCase();
          if (!extId) continue;
          const mapped: WhatsappWebhookStatusUpdate['status'] =
            rawStatus === 'delivered'
              ? 'delivered'
              : rawStatus === 'read'
              ? 'read'
              : rawStatus === 'failed'
              ? 'failed'
              : rawStatus === 'sent'
              ? 'sent'
              : 'queued';
          const errors = Array.isArray(s.errors) ? (s.errors as Array<Record<string, unknown>>) : [];
          updates.push({
            provider,
            externalMessageId: extId,
            status: mapped,
            recipientPhone: s.recipient_id ? `+${String(s.recipient_id).replace(/^\+/, '')}` : undefined,
            errorCode: errors[0]?.code ? String(errors[0].code) : undefined,
            errorMessage: errors[0]?.title ? String(errors[0].title) : undefined,
            timestampIso: nowIso,
          });
        }
      }
    }
    return updates;
  }

  if (provider === 'twilio_sandbox' || provider === 'twilio_production') {
    const extId = String(body.MessageSid || body.SmsSid || body.id || '').trim();
    const rawStatus = String(body.MessageStatus || body.SmsStatus || '').toLowerCase();
    if (extId) {
      const mapped: WhatsappWebhookStatusUpdate['status'] =
        rawStatus === 'delivered'
          ? 'delivered'
          : rawStatus === 'read'
          ? 'read'
          : rawStatus === 'failed' || rawStatus === 'undelivered'
          ? 'failed'
          : rawStatus === 'sent'
          ? 'sent'
          : 'queued';
      updates.push({
        provider,
        externalMessageId: extId,
        status: mapped,
        recipientPhone: body.To ? String(body.To).replace(/^whatsapp:/, '') : undefined,
        errorCode: body.ErrorCode ? String(body.ErrorCode) : undefined,
        errorMessage: body.ErrorMessage ? String(body.ErrorMessage) : undefined,
        timestampIso: nowIso,
      });
    }
    return updates;
  }

  // AiSensy / Gupshup / WATI / Interakt normalized status parsing
  const extId = String(
    body.message_id || body.submitted_message_id || body.gsId || body.whatsappMessageId || body.id || ''
  ).trim();
  const rawStatus = String(body.status || body.event || body.type || '').toLowerCase();
  if (extId) {
    const mapped: WhatsappWebhookStatusUpdate['status'] =
      rawStatus.includes('deliver')
        ? 'delivered'
        : rawStatus.includes('read')
        ? 'read'
        : rawStatus.includes('fail') || rawStatus.includes('reject')
        ? 'failed'
        : rawStatus.includes('sent')
        ? 'sent'
        : 'queued';
    updates.push({
      provider,
      externalMessageId: extId,
      status: mapped,
      recipientPhone: body.destination
        ? String(body.destination)
        : body.waId
        ? `+${String(body.waId).replace(/^\+/, '')}`
        : undefined,
      errorMessage: body.reason ? String(body.reason) : undefined,
      timestampIso: nowIso,
    });
  }
  return updates;
}

export function shouldApplyWhatsappStatusUpdate(
  currentStatus: string,
  nextStatus: WhatsappWebhookStatusUpdate['status']
): boolean {
  const current = String(currentStatus || '').toLowerCase();
  if (current === nextStatus) return false;
  if (current === 'read') return false;
  if (current === 'delivered') return nextStatus === 'read';
  if (current === 'sent') {
    return nextStatus === 'delivered' || nextStatus === 'read' || nextStatus === 'failed';
  }
  return true;
}

export function computeTwilioSignature(
  authToken: string,
  fullUrl: string,
  params: Record<string, unknown>
): string {
  const cleanUrl = fullUrl.trim();
  const sortedKeys = Object.keys(params).sort();
  let data = cleanUrl;
  for (const key of sortedKeys) {
    const rawValue = params[key];
    if (Array.isArray(rawValue)) {
      const sortedValues = rawValue.map((v) => String(v ?? '')).sort();
      for (const v of sortedValues) {
        data += key + v;
      }
    } else if (rawValue !== undefined && rawValue !== null) {
      data += key + String(rawValue);
    }
  }
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64');
}

export function verifyTwilioWebhookSignature(
  authToken: string | undefined,
  fullUrl: string | undefined,
  params: Record<string, unknown>,
  providedSignature: string | undefined
): boolean {
  const token = (authToken || '').trim();
  const url = (fullUrl || '').trim();
  const provided = (providedSignature || '').trim();
  if (!token || !url || !provided) return false;
  const expected = computeTwilioSignature(token, url, params);
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
