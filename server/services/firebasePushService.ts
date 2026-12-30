import crypto from 'node:crypto';
import { getSupabaseClient } from '../db/supabaseClient.ts';
import { encryptTotpSecret, decryptTotpSecret } from './authService.ts';

/**
 * VARKYRO EMAIL — Scoped Firebase Cloud Messaging (FCM HTTP v1) Service
 *
 * Responsibility boundary:
 * - Secondary infrastructure ONLY: push device registration, preferences,
 *   token lifecycle, and FCM HTTP v1 push notifications.
 * - NEVER used for authentication (native VARKYRO Auth remains authoritative).
 * - NEVER duplicates Supabase customer, billing, email, or workspace records.
 * - Device token metadata is stored authoritatively in Supabase `push_device_tokens`.
 */

export interface FcmNotificationPreferences {
  deliveryAlerts: boolean;
  securityAlerts: boolean;
  billingAlerts: boolean;
}

export interface FcmDeviceRecord {
  id: string;
  ownerId: string;
  platform: 'web' | 'android' | 'ios';
  deviceLabel: string;
  preferences: FcmNotificationPreferences;
  revokedAtIso?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

interface InternalFcmDevice extends FcmDeviceRecord {
  tokenHash: string;
  tokenEncrypted: string;
}

const fcmDeviceFallback = new Map<string, InternalFcmDevice>();

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function getFirebasePushConfig() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY?.trim() || '';
  const privateKey = rawPrivateKey ? rawPrivateKey.replace(/\\n/g, '\n') : '';
  const configured = Boolean(projectId && clientEmail && privateKey);
  return {
    configured,
    projectId: projectId || null,
    clientEmailConfigured: Boolean(clientEmail),
    privateKeyConfigured: Boolean(privateKey),
    role: 'secondary_push_notifications_only',
    authEnabled: false,
    firestoreMirroring: false,
  };
}

async function getFcmAccessToken(): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const cfg = getFirebasePushConfig();
  if (!cfg.configured || !cfg.projectId) {
    return {
      ok: false,
      error:
        'Firebase Cloud Messaging is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY on Render.',
    };
  }
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAtMs - 60_000) {
    return { ok: true, token: cachedAccessToken.token };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: process.env.FIREBASE_CLIENT_EMAIL!.trim(),
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  ).toString('base64url');
  const signingInput = `${header}.${claim}`;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY!.trim().replace(/\\n/g, '\n');

  let signature: string;
  try {
    signature = crypto.createSign('RSA-SHA256').update(signingInput).sign(privateKey, 'base64url');
  } catch (err) {
    return {
      ok: false,
      error: `Invalid FIREBASE_PRIVATE_KEY format: ${err instanceof Error ? err.message.slice(0, 120) : 'signing failed'}`,
    };
  }

  const jwt = `${signingInput}.${signature}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!res.ok || !data.access_token) {
      return { ok: false, error: data.error_description || `Google OAuth token exchange failed (HTTP ${res.status}).` };
    }
    cachedAccessToken = {
      token: data.access_token,
      expiresAtMs: Date.now() + Number(data.expires_in || 3600) * 1000,
    };
    return { ok: true, token: data.access_token };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 140) : 'FCM token fetch failed.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function registerPushDevice(params: {
  ownerId: string;
  fcmToken: string;
  platform: 'web' | 'android' | 'ios';
  deviceLabel?: string;
  preferences?: Partial<FcmNotificationPreferences>;
}): Promise<FcmDeviceRecord> {
  const rawToken = String(params.fcmToken || '').trim();
  if (rawToken.length < 20) {
    throw new Error('A valid FCM registration token is required.');
  }
  const platform =
    params.platform === 'android' || params.platform === 'ios' ? params.platform : 'web';
  const now = new Date().toISOString();
  const tokenHash = hashToken(rawToken);
  const id = `fcm_${crypto.randomBytes(10).toString('hex')}`;
  const prefs: FcmNotificationPreferences = {
    deliveryAlerts: params.preferences?.deliveryAlerts !== false,
    securityAlerts: params.preferences?.securityAlerts !== false,
    billingAlerts: params.preferences?.billingAlerts !== false,
  };
  const label = String(params.deviceLabel || `${platform} device`).trim().slice(0, 80);
  const encrypted = encryptTotpSecret(rawToken);

  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client
      .from('push_device_tokens')
      .upsert(
        {
          id,
          owner_id: params.ownerId,
          platform,
          fcm_token_hash: tokenHash,
          fcm_token_encrypted: encrypted,
          device_label: label,
          preferences_json: prefs,
          revoked_at: null,
          updated_at: now,
        },
        { onConflict: 'fcm_token_hash' }
      )
      .select('id, owner_id, platform, device_label, preferences_json, created_at, updated_at')
      .maybeSingle();
    if (error) {
      throw new Error(`Failed to persist push device in PostgreSQL: ${error.message}`);
    }
    const row = (data || {}) as Record<string, unknown>;
    return {
      id: String(row.id || id),
      ownerId: String(row.owner_id || params.ownerId),
      platform,
      deviceLabel: String(row.device_label || label),
      preferences: prefs,
      createdAtIso: String(row.created_at || now),
      updatedAtIso: String(row.updated_at || now),
    };
  }

  if (process.env.REQUIRE_SUPABASE === 'true') {
    throw new Error('REQUIRE_SUPABASE=true: PostgreSQL required for push device registration.');
  }
  const rec: InternalFcmDevice = {
    id,
    ownerId: params.ownerId,
    platform,
    deviceLabel: label,
    preferences: prefs,
    tokenHash,
    tokenEncrypted: encrypted,
    createdAtIso: now,
    updatedAtIso: now,
  };
  fcmDeviceFallback.set(id, rec);
  const { tokenHash: _th, tokenEncrypted: _te, ...pub } = rec;
  void _th;
  void _te;
  return pub;
}

export async function listPushDevices(ownerId: string): Promise<FcmDeviceRecord[]> {
  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client
      .from('push_device_tokens')
      .select('id, owner_id, platform, device_label, preferences_json, revoked_at, created_at, updated_at')
      .eq('owner_id', ownerId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Failed to list push devices: ${error.message}`);
    return (data || []).map((r: Record<string, unknown>) => ({
      id: String(r.id || ''),
      ownerId: String(r.owner_id || ''),
      platform: (r.platform === 'android' || r.platform === 'ios' ? r.platform : 'web') as FcmDeviceRecord['platform'],
      deviceLabel: String(r.device_label || 'device'),
      preferences: (r.preferences_json || {
        deliveryAlerts: true,
        securityAlerts: true,
        billingAlerts: true,
      }) as FcmNotificationPreferences,
      createdAtIso: String(r.created_at || ''),
      updatedAtIso: String(r.updated_at || ''),
    }));
  }
  return Array.from(fcmDeviceFallback.values())
    .filter((d) => d.ownerId === ownerId && !d.revokedAtIso)
    .map(({ tokenHash: _th, tokenEncrypted: _te, ...pub }) => {
      void _th;
      void _te;
      return pub;
    });
}

export async function revokePushDevice(ownerId: string, deviceId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client
      .from('push_device_tokens')
      .update({ revoked_at: now, updated_at: now })
      .eq('owner_id', ownerId)
      .eq('id', deviceId)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`Failed to revoke push device: ${error.message}`);
    return Boolean(data);
  }
  const existing = fcmDeviceFallback.get(deviceId);
  if (!existing || existing.ownerId !== ownerId || existing.revokedAtIso) return false;
  existing.revokedAtIso = now;
  existing.updatedAtIso = now;
  return true;
}

export async function sendFcmPushToOwner(params: {
  ownerId: string;
  category: 'deliveryAlerts' | 'securityAlerts' | 'billingAlerts';
  title: string;
  body: string;
  data?: Record<string, string>;
}): Promise<{ ok: boolean; status: 'sent' | 'not_configured' | 'no_devices' | 'partial_or_failed'; delivered: number; failed: number; error?: string }> {
  const cfg = getFirebasePushConfig();
  if (!cfg.configured || !cfg.projectId) {
    return {
      ok: false,
      status: 'not_configured',
      delivered: 0,
      failed: 0,
      error: 'Firebase Cloud Messaging credentials are not configured.',
    };
  }

  let tokens: string[] = [];
  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client
      .from('push_device_tokens')
      .select('fcm_token_encrypted, preferences_json')
      .eq('owner_id', params.ownerId)
      .is('revoked_at', null);
    if (error) {
      return { ok: false, status: 'partial_or_failed', delivered: 0, failed: 0, error: error.message };
    }
    for (const r of (data || []) as Array<Record<string, unknown>>) {
      const prefs = (r.preferences_json || {}) as Record<string, unknown>;
      if (prefs[params.category] === false) continue;
      const dec = decryptTotpSecret(String(r.fcm_token_encrypted || ''));
      if (dec) tokens.push(dec);
    }
  } else {
    for (const d of fcmDeviceFallback.values()) {
      if (d.ownerId === params.ownerId && !d.revokedAtIso && d.preferences[params.category] !== false) {
        const dec = decryptTotpSecret(d.tokenEncrypted);
        if (dec) tokens.push(dec);
      }
    }
  }

  if (tokens.length === 0) {
    return { ok: true, status: 'no_devices', delivered: 0, failed: 0 };
  }

  const access = await getFcmAccessToken();
  if (!access.ok) {
    return { ok: false, status: 'partial_or_failed', delivered: 0, failed: tokens.length, error: access.error };
  }

  let delivered = 0;
  let failed = 0;
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`;
  for (const token of tokens) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${access.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token,
            notification: {
              title: String(params.title).slice(0, 100),
              body: String(params.body).slice(0, 300),
            },
            data: params.data || {},
          },
        }),
        signal: controller.signal,
      });
      if (res.ok) delivered += 1;
      else failed += 1;
    } catch {
      failed += 1;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: failed === 0 && delivered > 0,
    status: failed === 0 ? 'sent' : 'partial_or_failed',
    delivered,
    failed,
  };
}
