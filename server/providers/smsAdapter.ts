import crypto from 'node:crypto';
import { normalizeE164Phone } from './whatsappAdapter.ts';

export type SmsProviderId =
  | 'twilio_sms'
  | 'vonage'
  | 'bird'
  | 'plivo'
  | 'textlocal'
  | 'msg91';

export const SMS_PROVIDER_IDS: readonly SmsProviderId[] = [
  'twilio_sms',
  'vonage',
  'bird',
  'plivo',
  'textlocal',
  'msg91',
] as const;

export interface SmsDispatchPayload {
  toPhone: string;
  bodyText: string;
  purpose: 'otp' | 'transactional' | 'notification';
  senderId?: string;
  templateId?: string;
  dltEntityId?: string;
  provider?: SmsProviderId;
  idempotencyKey?: string;
}

export interface SmsDispatchResult {
  dispatched: boolean;
  configured: boolean;
  provider: SmsProviderId;
  status: 'Sent' | 'Not Configured' | 'Failed' | 'Opt-In Required';
  externalMessageId?: string;
  estimatedCostUsd?: number;
  regulatoryWarning?: string;
  errorCode?: string;
  latencyMs: number;
  message: string;
  attemptedProviders?: SmsProviderId[];
  skippedProviders?: Array<{ provider: SmsProviderId; reason: string }>;
}

export interface SmsProviderStatusInfo {
  id: SmsProviderId;
  name: string;
  configured: boolean;
  active: boolean;
  statusLabel: 'Configured' | 'Not Configured' | 'Setup Required';
  envRequired: string[];
  envOptional: string[];
  estimatedCostPerSmsUsd: number;
  dltRequiredForIndia: boolean;
  regionCoverage: string;
  summary: string;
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

export const SMS_COST_PER_SEGMENT_USD: Record<SmsProviderId, number> = {
  twilio_sms: 0.0079,
  vonage: 0.0075,
  bird: 0.0068,
  plivo: 0.0055,
  textlocal: 0.004,
  msg91: 0.0025,
};

export function resolveSmsProvider(override?: string): SmsProviderId {
  const raw = (override || process.env.SMS_PROVIDER || 'twilio_sms').trim().toLowerCase();
  if (raw === 'vonage' || raw === 'nexmo') return 'vonage';
  if (raw === 'bird' || raw === 'messagebird') return 'bird';
  if (raw === 'plivo') return 'plivo';
  if (raw === 'textlocal') return 'textlocal';
  if (raw === 'msg91') return 'msg91';
  return 'twilio_sms';
}

export function isTwilioSmsConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_SMS_FROM?.trim()
  );
}

export function isVonageConfigured(): boolean {
  return Boolean(
    process.env.VONAGE_API_KEY?.trim() && process.env.VONAGE_API_SECRET?.trim()
  );
}

export function isBirdConfigured(): boolean {
  return Boolean(process.env.BIRD_ACCESS_KEY?.trim());
}

export function isPlivoConfigured(): boolean {
  return Boolean(
    process.env.PLIVO_AUTH_ID?.trim() &&
      process.env.PLIVO_AUTH_TOKEN?.trim() &&
      process.env.PLIVO_SMS_FROM?.trim()
  );
}

export function isTextlocalConfigured(): boolean {
  return Boolean(process.env.TEXTLOCAL_API_KEY?.trim());
}

export function isMsg91Configured(): boolean {
  return Boolean(
    process.env.MSG91_AUTH_KEY?.trim() && process.env.MSG91_SENDER_ID?.trim()
  );
}

export function isSmsProviderConfigured(provider?: SmsProviderId): boolean {
  const id = provider || resolveSmsProvider();
  switch (id) {
    case 'twilio_sms':
      return isTwilioSmsConfigured();
    case 'vonage':
      return isVonageConfigured();
    case 'bird':
      return isBirdConfigured();
    case 'plivo':
      return isPlivoConfigured();
    case 'textlocal':
      return isTextlocalConfigured();
    case 'msg91':
      return isMsg91Configured();
  }
}

export function isAnySmsProviderConfigured(): boolean {
  return SMS_PROVIDER_IDS.some((id) => isSmsProviderConfigured(id));
}

export function getSmsProvidersStatus(): {
  activeProvider: SmsProviderId;
  activeConfigured: boolean;
  anyConfigured: boolean;
  providers: SmsProviderStatusInfo[];
} {
  const activeProvider = resolveSmsProvider();
  const providers: SmsProviderStatusInfo[] = [
    {
      id: 'twilio_sms',
      name: 'Twilio Programmable SMS',
      configured: isTwilioSmsConfigured(),
      active: activeProvider === 'twilio_sms',
      statusLabel: isTwilioSmsConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SMS_FROM'],
      envOptional: ['TWILIO_MESSAGING_SERVICE_SID'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.twilio_sms,
      dltRequiredForIndia: true,
      regionCoverage: 'Global (200+ countries)',
      summary: 'Official Twilio REST Messages API for transactional SMS & OTP.',
    },
    {
      id: 'vonage',
      name: 'Vonage (Nexmo) SMS API',
      configured: isVonageConfigured(),
      active: activeProvider === 'vonage',
      statusLabel: isVonageConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['VONAGE_API_KEY', 'VONAGE_API_SECRET'],
      envOptional: ['VONAGE_SMS_FROM'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.vonage,
      dltRequiredForIndia: true,
      regionCoverage: 'Global',
      summary: 'Official Vonage SMS REST API (rest.nexmo.com/sms/json).',
    },
    {
      id: 'bird',
      name: 'MessageBird / Bird SMS',
      configured: isBirdConfigured(),
      active: activeProvider === 'bird',
      statusLabel: isBirdConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['BIRD_ACCESS_KEY'],
      envOptional: ['BIRD_SMS_ORIGINATOR'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.bird,
      dltRequiredForIndia: true,
      regionCoverage: 'Global (Strong EU)',
      summary: 'Official MessageBird / Bird Messages REST API.',
    },
    {
      id: 'plivo',
      name: 'Plivo SMS API',
      configured: isPlivoConfigured(),
      active: activeProvider === 'plivo',
      statusLabel: isPlivoConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['PLIVO_AUTH_ID', 'PLIVO_AUTH_TOKEN', 'PLIVO_SMS_FROM'],
      envOptional: ['PLIVO_DLT_ENTITY_ID', 'PLIVO_DLT_TEMPLATE_ID'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.plivo,
      dltRequiredForIndia: true,
      regionCoverage: 'Global & India DLT',
      summary: 'Official Plivo v1 Message REST API with optional India DLT headers.',
    },
    {
      id: 'textlocal',
      name: 'Textlocal SMS Gateway',
      configured: isTextlocalConfigured(),
      active: activeProvider === 'textlocal',
      statusLabel: isTextlocalConfigured() ? 'Configured' : 'Not Configured',
      envRequired: ['TEXTLOCAL_API_KEY'],
      envOptional: ['TEXTLOCAL_SENDER_ID', 'TEXTLOCAL_REGION'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.textlocal,
      dltRequiredForIndia: true,
      regionCoverage: 'India & UK',
      summary: 'Official Textlocal send API (requires approved DLT template/sender in India).',
    },
    {
      id: 'msg91',
      name: 'MSG91 Flow / OTP SMS',
      configured: isMsg91Configured(),
      active: activeProvider === 'msg91',
      statusLabel: isMsg91Configured() ? 'Configured' : 'Not Configured',
      envRequired: ['MSG91_AUTH_KEY', 'MSG91_SENDER_ID'],
      envOptional: ['MSG91_FLOW_ID', 'MSG91_DLT_TE_ID'],
      estimatedCostPerSmsUsd: SMS_COST_PER_SEGMENT_USD.msg91,
      dltRequiredForIndia: true,
      regionCoverage: 'India & Global',
      summary: 'Official MSG91 v5 Flow API supporting DLT template IDs for Indian carriers.',
    },
  ];
  return {
    activeProvider,
    activeConfigured: isSmsProviderConfigured(activeProvider),
    anyConfigured: providers.some((p) => p.configured),
    providers,
  };
}

function getRegulatoryWarning(phoneE164: string, templateId?: string): string | undefined {
  if (phoneE164.startsWith('+91') && !templateId) {
    return 'India (+91) SMS delivery requires TRAI DLT-registered entity, sender header, and approved template ID.';
  }
  return undefined;
}

function estimateSegments(text: string): number {
  const len = Math.max(1, text.length);
  return len <= 160 ? 1 : Math.ceil(len / 153);
}

function validateSmsRequest(
  provider: SmsProviderId,
  configured: boolean,
  payload: SmsDispatchPayload,
  hasOptInConsent: boolean
): { phone: string } | SmsDispatchResult {
  const phone = normalizeE164Phone(payload.toPhone);
  if (!phone) {
    return {
      dispatched: false,
      configured,
      provider,
      status: 'Failed',
      latencyMs: 1,
      message: 'Valid E.164 phone number required for SMS (e.g. +919876543210).',
    };
  }
  if (!hasOptInConsent) {
    return {
      dispatched: false,
      configured,
      provider,
      status: 'Opt-In Required',
      latencyMs: 1,
      message: `SMS opt-in consent has not been recorded for ${phone}.`,
    };
  }
  if (!payload.bodyText || payload.bodyText.trim().length < 2) {
    return {
      dispatched: false,
      configured,
      provider,
      status: 'Failed',
      latencyMs: 1,
      message: 'SMS bodyText is required.',
    };
  }
  return { phone };
}

async function sendViaTwilioSms(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('twilio_sms', isTwilioSmsConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const sid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const token = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const from = process.env.TWILIO_SMS_FROM?.trim() || '';
  if (!sid || !token || !from) {
    return {
      dispatched: false,
      configured: false,
      provider: 'twilio_sms',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'Twilio SMS is not configured (requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_SMS_FROM).',
    };
  }

  const params = new URLSearchParams({
    From: payload.senderId || from,
    To: check.phone,
    Body: payload.bodyText.slice(0, 1600),
  });
  try {
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetchWithTimeout(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      }
    );
    const json = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok || !json.sid) {
      return {
        dispatched: false,
        configured: true,
        provider: 'twilio_sms',
        status: 'Failed',
        errorCode: json.code ? String(json.code) : String(res.status),
        latencyMs,
        message: `Twilio SMS rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'twilio_sms',
      status: 'Sent',
      externalMessageId: json.sid,
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.twilio_sms,
      regulatoryWarning: getRegulatoryWarning(check.phone, payload.templateId),
      latencyMs,
      message: 'Accepted by Twilio SMS API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'twilio_sms',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Twilio SMS API.',
    };
  }
}

async function sendViaVonage(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('vonage', isVonageConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.VONAGE_API_KEY?.trim() || '';
  const apiSecret = process.env.VONAGE_API_SECRET?.trim() || '';
  if (!apiKey || !apiSecret) {
    return {
      dispatched: false,
      configured: false,
      provider: 'vonage',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'Vonage SMS is not configured (requires VONAGE_API_KEY, VONAGE_API_SECRET).',
    };
  }

  try {
    const res = await fetchWithTimeout('https://rest.nexmo.com/sms/json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        api_secret: apiSecret,
        from: payload.senderId || process.env.VONAGE_SMS_FROM?.trim() || 'Varkyro',
        to: check.phone.replace(/^\+/, ''),
        text: payload.bodyText.slice(0, 1600),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ status?: string; 'message-id'?: string; 'error-text'?: string }>;
    };
    const latencyMs = Math.max(5, Date.now() - started);
    const first = json.messages?.[0];
    if (!res.ok || !first || first.status !== '0') {
      return {
        dispatched: false,
        configured: true,
        provider: 'vonage',
        status: 'Failed',
        errorCode: first?.status || String(res.status),
        latencyMs,
        message: `Vonage SMS rejected request: ${(first?.['error-text'] || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'vonage',
      status: 'Sent',
      externalMessageId: first['message-id'] || `vn_${crypto.randomUUID().slice(0, 12)}`,
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.vonage,
      regulatoryWarning: getRegulatoryWarning(check.phone, payload.templateId),
      latencyMs,
      message: 'Accepted by Vonage SMS API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'vonage',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Vonage SMS API.',
    };
  }
}

async function sendViaBird(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('bird', isBirdConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const accessKey = process.env.BIRD_ACCESS_KEY?.trim() || '';
  if (!accessKey) {
    return {
      dispatched: false,
      configured: false,
      provider: 'bird',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'MessageBird / Bird SMS is not configured (requires BIRD_ACCESS_KEY).',
    };
  }
  try {
    const res = await fetchWithTimeout('https://rest.messagebird.com/messages', {
      method: 'POST',
      headers: {
        Authorization: `AccessKey ${accessKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        originator: payload.senderId || process.env.BIRD_SMS_ORIGINATOR?.trim() || 'Varkyro',
        recipients: [check.phone.replace(/^\+/, '')],
        body: payload.bodyText.slice(0, 1600),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      errors?: Array<{ description?: string; code?: number }>;
    };
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok || !json.id) {
      return {
        dispatched: false,
        configured: true,
        provider: 'bird',
        status: 'Failed',
        errorCode: json.errors?.[0]?.code ? String(json.errors[0].code) : String(res.status),
        latencyMs,
        message: `Bird SMS rejected request (${res.status}): ${(json.errors?.[0]?.description || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'bird',
      status: 'Sent',
      externalMessageId: json.id,
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.bird,
      regulatoryWarning: getRegulatoryWarning(check.phone, payload.templateId),
      latencyMs,
      message: 'Accepted by MessageBird / Bird SMS API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'bird',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Bird SMS API.',
    };
  }
}

async function sendViaPlivo(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('plivo', isPlivoConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const authId = process.env.PLIVO_AUTH_ID?.trim() || '';
  const authToken = process.env.PLIVO_AUTH_TOKEN?.trim() || '';
  const from = process.env.PLIVO_SMS_FROM?.trim() || '';
  if (!authId || !authToken || !from) {
    return {
      dispatched: false,
      configured: false,
      provider: 'plivo',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'Plivo SMS is not configured (requires PLIVO_AUTH_ID, PLIVO_AUTH_TOKEN, PLIVO_SMS_FROM).',
    };
  }

  try {
    const basicAuth = Buffer.from(`${authId}:${authToken}`).toString('base64');
    const dltEntityId = payload.dltEntityId || process.env.PLIVO_DLT_ENTITY_ID?.trim();
    const dltTemplateId = payload.templateId || process.env.PLIVO_DLT_TEMPLATE_ID?.trim();
    const res = await fetchWithTimeout(
      `https://api.plivo.com/v1/Account/${encodeURIComponent(authId)}/Message/`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          src: payload.senderId || from,
          dst: check.phone.replace(/^\+/, ''),
          text: payload.bodyText.slice(0, 1600),
          ...(dltEntityId ? { dlt_entity_id: dltEntityId } : {}),
          ...(dltTemplateId ? { dlt_template_id: dltTemplateId } : {}),
        }),
      }
    );
    const json = (await res.json().catch(() => ({}))) as { message_uuid?: string[]; error?: string };
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok || !json.message_uuid?.[0]) {
      return {
        dispatched: false,
        configured: true,
        provider: 'plivo',
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `Plivo SMS rejected request (${res.status}): ${(json.error || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'plivo',
      status: 'Sent',
      externalMessageId: json.message_uuid[0],
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.plivo,
      regulatoryWarning: getRegulatoryWarning(check.phone, dltTemplateId),
      latencyMs,
      message: 'Accepted by Plivo SMS API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'plivo',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Plivo SMS API.',
    };
  }
}

async function sendViaTextlocal(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('textlocal', isTextlocalConfigured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const apiKey = process.env.TEXTLOCAL_API_KEY?.trim() || '';
  if (!apiKey) {
    return {
      dispatched: false,
      configured: false,
      provider: 'textlocal',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'Textlocal SMS is not configured (requires TEXTLOCAL_API_KEY).',
    };
  }

  const endpoint =
    (process.env.TEXTLOCAL_REGION || 'in').toLowerCase() === 'uk'
      ? 'https://api.txtlocal.com/send/'
      : 'https://api.textlocal.in/send/';

  const params = new URLSearchParams({
    apikey: apiKey,
    numbers: check.phone.replace(/^\+/, ''),
    sender: payload.senderId || process.env.TEXTLOCAL_SENDER_ID?.trim() || 'VARKYR',
    message: payload.bodyText.slice(0, 918),
  });

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      batch_id?: number;
      errors?: Array<{ code?: number; message?: string }>;
    };
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok || json.status !== 'success') {
      return {
        dispatched: false,
        configured: true,
        provider: 'textlocal',
        status: 'Failed',
        errorCode: json.errors?.[0]?.code ? String(json.errors[0].code) : String(res.status),
        latencyMs,
        message: `Textlocal rejected request: ${(json.errors?.[0]?.message || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'textlocal',
      status: 'Sent',
      externalMessageId: json.batch_id ? `tl_${json.batch_id}` : `tl_${crypto.randomUUID().slice(0, 12)}`,
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.textlocal,
      regulatoryWarning: getRegulatoryWarning(check.phone, payload.templateId),
      latencyMs,
      message: 'Accepted by Textlocal SMS Gateway.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'textlocal',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach Textlocal API.',
    };
  }
}

async function sendViaMsg91(payload: SmsDispatchPayload, hasOptInConsent: boolean): Promise<SmsDispatchResult> {
  const started = Date.now();
  const check = validateSmsRequest('msg91', isMsg91Configured(), payload, hasOptInConsent);
  if (!('phone' in check)) return check;

  const authKey = process.env.MSG91_AUTH_KEY?.trim() || '';
  const sender = payload.senderId || process.env.MSG91_SENDER_ID?.trim() || '';
  if (!authKey || !sender) {
    return {
      dispatched: false,
      configured: false,
      provider: 'msg91',
      status: 'Not Configured',
      latencyMs: 0,
      message: 'MSG91 SMS is not configured (requires MSG91_AUTH_KEY and MSG91_SENDER_ID).',
    };
  }

  const flowId = payload.templateId || process.env.MSG91_FLOW_ID?.trim() || '';
  const body = flowId
    ? {
        template_id: flowId,
        sender,
        recipients: [{ mobiles: check.phone.replace(/^\+/, ''), message: payload.bodyText.slice(0, 500) }],
      }
    : {
        sender,
        route: '4',
        country: check.phone.startsWith('+91') ? '91' : '0',
        sms: [{ message: payload.bodyText.slice(0, 500), to: [check.phone.replace(/^\+/, '')] }],
      };

  try {
    const res = await fetchWithTimeout('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        authkey: authKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { type?: string; request_id?: string; message?: string };
    const latencyMs = Math.max(5, Date.now() - started);
    if (!res.ok || json.type === 'error') {
      return {
        dispatched: false,
        configured: true,
        provider: 'msg91',
        status: 'Failed',
        errorCode: String(res.status),
        latencyMs,
        message: `MSG91 rejected request (${res.status}): ${(json.message || 'Unknown error').slice(0, 160)}`,
      };
    }
    return {
      dispatched: true,
      configured: true,
      provider: 'msg91',
      status: 'Sent',
      externalMessageId: json.request_id || `m91_${crypto.randomUUID().slice(0, 12)}`,
      estimatedCostUsd: estimateSegments(payload.bodyText) * SMS_COST_PER_SEGMENT_USD.msg91,
      regulatoryWarning: getRegulatoryWarning(check.phone, flowId || process.env.MSG91_DLT_TE_ID),
      latencyMs,
      message: 'Accepted by MSG91 SMS API.',
    };
  } catch (err) {
    return {
      dispatched: false,
      configured: true,
      provider: 'msg91',
      status: 'Failed',
      latencyMs: Math.max(5, Date.now() - started),
      message: err instanceof Error ? err.message : 'Unable to reach MSG91 API.',
    };
  }
}

export async function dispatchSmsByProvider(
  provider: SmsProviderId,
  payload: SmsDispatchPayload,
  hasOptInConsent = true
): Promise<SmsDispatchResult> {
  switch (provider) {
    case 'vonage':
      return sendViaVonage(payload, hasOptInConsent);
    case 'bird':
      return sendViaBird(payload, hasOptInConsent);
    case 'plivo':
      return sendViaPlivo(payload, hasOptInConsent);
    case 'textlocal':
      return sendViaTextlocal(payload, hasOptInConsent);
    case 'msg91':
      return sendViaMsg91(payload, hasOptInConsent);
    case 'twilio_sms':
    default:
      return sendViaTwilioSms(payload, hasOptInConsent);
  }
}

export async function dispatchSmsWithRouting(params: {
  payload: SmsDispatchPayload;
  hasOptInConsent: boolean;
  preferredProvider?: SmsProviderId;
  fallbackOrder?: SmsProviderId[];
  allowFallback?: boolean;
  sendFn?: (provider: SmsProviderId, payload: SmsDispatchPayload) => Promise<SmsDispatchResult>;
}): Promise<SmsDispatchResult> {
  const start = params.payload.provider || params.preferredProvider || resolveSmsProvider();
  const order: SmsProviderId[] = (params.allowFallback ?? true)
    ? Array.from(new Set([start, ...(params.fallbackOrder || []), ...SMS_PROVIDER_IDS]))
    : [start];

  const skipped: Array<{ provider: SmsProviderId; reason: string }> = [];
  const candidates: SmsProviderId[] = [];
  for (const id of order) {
    if (!params.sendFn && !isSmsProviderConfigured(id)) {
      skipped.push({ provider: id, reason: 'Provider credentials are not configured.' });
      continue;
    }
    candidates.push(id);
  }

  if (candidates.length === 0) {
    return {
      dispatched: false,
      configured: false,
      provider: start,
      status: 'Not Configured',
      latencyMs: 1,
      attemptedProviders: [],
      skippedProviders: skipped,
      message: 'No SMS gateway is configured. Configure one of Twilio SMS, Vonage, Bird, Plivo, Textlocal, or MSG91.',
    };
  }

  const attempted: SmsProviderId[] = [];
  let lastRes: SmsDispatchResult | null = null;
  for (const id of candidates) {
    attempted.push(id);
    const res = params.sendFn
      ? await params.sendFn(id, { ...params.payload, provider: id })
      : await dispatchSmsByProvider(id, { ...params.payload, provider: id }, params.hasOptInConsent);
    lastRes = res;
    if (res.dispatched || res.status === 'Opt-In Required') {
      return { ...res, attemptedProviders: attempted, skippedProviders: skipped };
    }
  }
  return {
    ...(lastRes as SmsDispatchResult),
    attemptedProviders: attempted,
    skippedProviders: skipped,
  };
}
