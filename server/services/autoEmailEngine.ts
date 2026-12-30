import crypto from 'node:crypto';
import { dispatchEmailWithIntelligentRouting } from '../routing/sendingRouter.ts';
import {
  persistentStore,
  persistStoreSoon,
  type ServerBackgroundJobItem,
  type ServerSystemNotificationRecord,
} from '../store.ts';

export type AutoEmailEventType =
  | 'welcome'
  | 'email_verification'
  | 'password_reset'
  | 'account_activated'
  | 'apikey_created'
  | 'apikey_revoked'
  | 'security_alert'
  | 'quota_warning_80'
  | 'quota_warning_90'
  | 'quota_exhausted_100'
  | 'quota_reset'
  | 'admin_quota_hit'
  | 'admin_all_providers_failed';

export interface TriggerAutoEmailParams {
  ownerId: string;
  recipientEmail: string;
  eventType: AutoEmailEventType;
  dedupKey?: string;
  cooldownMs?: number;
  metadata?: Record<string, string | number | boolean>;
}

const SYSTEM_FROM_ADDRESS =
  process.env.SYSTEM_FROM_EMAIL?.trim() || 'notifications@varkyro.com';

function buildAutoEmailContent(
  eventType: AutoEmailEventType,
  recipientEmail: string,
  meta: Record<string, string | number | boolean> = {}
): { subject: string; html: string; text: string } {
  const safeName = String(meta.name || recipientEmail.split('@')[0] || 'Developer');
  switch (eventType) {
    case 'welcome':
      return {
        subject: 'Welcome to Varkyro Email Infrastructure',
        text: `Hi ${safeName}, your Varkyro workspace is active. Register your sending domain, issue a scoped API key, and verify DNS posture from the console.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2 style="margin:0 0 12px;">Welcome to Varkyro, ${safeName}</h2><p>Your isolated Varkyro MMD Core workspace is ready. Next steps: register a domain, run a Domain Health audit, and issue an API key.</p></div>`,
      };
    case 'email_verification':
      return {
        subject: 'Verify your Varkyro workspace email',
        text: `Hi ${safeName}, please verify ${recipientEmail} to unlock full domain and API key management inside Varkyro.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Verify your email address</h2><p>Confirm ownership of <strong>${recipientEmail}</strong> from your Varkyro account settings to enable full production access.</p></div>`,
      };
    case 'password_reset':
      return {
        subject: 'Varkyro password reset requested',
        text: `A password reset request was triggered for ${recipientEmail}. If this was not you, revoke active sessions immediately.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Password Reset Request</h2><p>If you requested a password reset for ${recipientEmail}, use your Varkyro password reset link. Otherwise review your audit log and active sessions immediately.</p></div>`,
      };
    case 'account_activated':
      return {
        subject: 'Your Varkyro account is now verified and active',
        text: `Account ${recipientEmail} is verified and ready for transactional email, OTP dispatch, and webhook delivery.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Workspace Verified</h2><p>${recipientEmail} is now verified for full Varkyro MMD Core control plane access.</p></div>`,
      };
    case 'apikey_created':
      return {
        subject: `Security notice: New API key created (${String(meta.prefix || 'vk_live_...')})`,
        text: `A new API key "${String(meta.keyName || 'API Key')}" (${String(meta.prefix || 'vk_...')}) with permission ${String(meta.permission || 'full_access')} was created in your workspace.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>New API Key Created</h2><p>Key: <strong>${String(meta.keyName || 'API Key')}</strong> (${String(meta.prefix || 'vk_...')}) · Scope: ${String(meta.permission || 'full_access')}.</p></div>`,
      };
    case 'apikey_revoked':
      return {
        subject: `Security notice: API key revoked (${String(meta.prefix || 'vk_...')})`,
        text: `API key ${String(meta.prefix || 'vk_...')} was permanently revoked from your Varkyro workspace.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>API Key Revoked</h2><p>Key prefix <strong>${String(meta.prefix || 'vk_...')}</strong> has been invalidated and can no longer authenticate requests.</p></div>`,
      };
    case 'security_alert':
      return {
        subject: `Varkyro security alert: ${String(meta.action || 'Configuration changed')}`,
        text: `Security event recorded in your workspace: ${String(meta.detail || 'Workspace security posture updated')}.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Workspace Security Alert</h2><p>${String(meta.detail || 'A security-sensitive setting changed in your workspace.')}</p></div>`,
      };
    case 'quota_warning_80':
    case 'quota_warning_90':
    case 'quota_exhausted_100': {
      const pct = eventType === 'quota_exhausted_100' ? 100 : eventType === 'quota_warning_90' ? 90 : 80;
      const used = String(meta.used || 0);
      const limit = String(meta.limit || 0);
      return {
        subject:
          pct === 100
            ? 'Action required: Varkyro monthly email quota exhausted (100%)'
            : `Varkyro quota alert: ${pct}% of monthly sending capacity reached`,
        text: `Your ${String(meta.planName || 'current')} plan has used ${used} of ${limit} emails (${pct}%). Upgrade in Billing to prevent delivery throttling.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Quota Alert: ${pct}% Used</h2><p>Your <strong>${String(meta.planName || 'workspace')}</strong> plan has reached <strong>${used} / ${limit}</strong> emails this period.</p></div>`,
      };
    }
    case 'quota_reset':
      return {
        subject: 'Varkyro monthly email quota reset',
        text: `Your monthly email quota for ${String(meta.planName || 'workspace')} has reset for the new billing cycle.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Monthly Quota Reset</h2><p>Your sending counter has reset for the new billing period.</p></div>`,
      };
    case 'admin_quota_hit':
      return {
        subject: `[Admin Alert] Provider quota hit: ${String(meta.provider || 'email provider')}`,
        text: `Admin notice: Provider ${String(meta.provider)} hit quota limit for workspace ${String(meta.ownerId || 'unknown')}.`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>[Admin Alert] Provider Quota Hit</h2><p>Provider <strong>${String(meta.provider)}</strong> hit its quota limit for workspace <strong>${String(meta.ownerId || 'unknown')}</strong>.</p></div>`,
      };
    case 'admin_all_providers_failed':
      return {
        subject: `[Admin Alert] All email providers failed for workspace ${String(meta.ownerId || 'unknown')}`,
        text: `Admin notice: All configured email providers failed for workspace ${String(meta.ownerId || 'unknown')}. Last error: ${String(meta.error || 'Unknown error')}`,
        html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2 style="color:#ef4444;">[Admin Alert] All Email Providers Failed</h2><p>All configured email providers failed for workspace <strong>${String(meta.ownerId || 'unknown')}</strong>.</p><p>Last error: ${String(meta.error || 'Unknown error')}</p></div>`,
      };
  }
}

export async function triggerSystemAutoEmail(
  params: TriggerAutoEmailParams
): Promise<{ queued: boolean; reason?: string; notification?: ServerSystemNotificationRecord }> {
  const email = params.recipientEmail.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return { queued: false, reason: 'invalid_recipient_email' };
  }

  // Deduplication check (independent internal system notification tracking)
  if (params.dedupKey) {
    const existing = persistentStore.systemEmailNotifications.find(
      (n) => n.dedupKey === params.dedupKey
    );
    if (existing) {
      return { queued: false, reason: 'deduplicated' };
    }
  }

  if (params.cooldownMs && params.cooldownMs > 0) {
    const cutoff = Date.now() - params.cooldownMs;
    const recent = persistentStore.systemEmailNotifications.find(
      (n) =>
        n.ownerId === params.ownerId &&
        n.eventType === params.eventType &&
        Date.parse(n.createdAtIso) > cutoff
    );
    if (recent) {
      return { queued: false, reason: 'cooldown_active' };
    }
  }

  const content = buildAutoEmailContent(params.eventType, email, params.metadata);
  const nowIso = new Date().toISOString();
  const notifId = `sys_${crypto.randomUUID().slice(0, 12)}`;

  // Dispatch through intelligent email router cleanly (never consumes user sending quota)
  const result = await dispatchEmailWithIntelligentRouting({
    ownerId: params.ownerId,
    idempotencyKey: params.dedupKey,
    payload: {
      ownerId: params.ownerId,
      from: SYSTEM_FROM_ADDRESS,
      to: email,
      subject: content.subject,
      html: content.html,
      text: content.text,
    },
  });

  const notification: ServerSystemNotificationRecord = {
    id: notifId,
    ownerId: params.ownerId,
    recipientEmail: email,
    eventType: params.eventType,
    subject: content.subject,
    status: result.dispatched ? (result.configured ? 'Sent' : 'Queued (Sandbox)') : 'Failed',
    provider: result.providerName,
    dedupKey: params.dedupKey,
    createdAtIso: nowIso,
  };

  persistentStore.systemEmailNotifications.unshift(notification);
  if (persistentStore.systemEmailNotifications.length > 400) {
    persistentStore.systemEmailNotifications.length = 400;
  }

  // Also record background job audit item for operator visibility
  const job: ServerBackgroundJobItem = {
    id: `job_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    jobType: 'auto_email',
    status: result.dispatched ? 'completed' : 'queued',
    attempts: 1,
    maxAttempts: 3,
    idempotencyKey: params.dedupKey,
    payloadSummary: `AutoEmail[${params.eventType}] -> ${email.replace(/(.{2}).*(@.*)/, '$1***$2')}`,
    payload: {
      notificationId: notifId,
      from: SYSTEM_FROM_ADDRESS,
      to: email,
      subject: content.subject,
      html: content.html,
      text: content.text,
    },
    scheduledForIso: nowIso,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.jobQueue.unshift(job);
  if (persistentStore.jobQueue.length > 300) {
    persistentStore.jobQueue.length = 300;
  }

  persistStoreSoon();
  return { queued: true, notification };
}

export function getAdminEmailsList(): string[] {
  const envRaw = process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || '';
  const parsed = envRaw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e && e.includes('@'));
  if (parsed.length > 0) return Array.from(new Set(parsed));
  return ['admin@varkyro.com'];
}

export async function alertAdminsDeduplicated(params: {
  ownerId: string;
  eventType: 'admin_quota_hit' | 'admin_all_providers_failed';
  dedupTag: string;
  metadata: Record<string, string | number | boolean>;
}): Promise<void> {
  const adminEmails = getAdminEmailsList();
  const todayDateStr = new Date().toISOString().slice(0, 10);
  const dedupKey = `${params.eventType}:${params.ownerId}:${params.dedupTag}:${todayDateStr}`;

  // Deduplicate daily across ADMIN_EMAILS
  for (const adminEmail of adminEmails) {
    await triggerSystemAutoEmail({
      ownerId: params.ownerId,
      recipientEmail: adminEmail,
      eventType: params.eventType,
      dedupKey: `${dedupKey}:${adminEmail}`,
      metadata: params.metadata,
    });
  }
}

export async function checkAndTriggerQuotaAlerts(params: {
  ownerId: string;
  recipientEmail?: string;
  planName: string;
  emailsUsed: number;
  emailsLimit: number | null;
  periodStartIso: string;
}): Promise<void> {
  if (!params.emailsLimit || params.emailsLimit <= 0 || !params.recipientEmail) return;
  const ratio = params.emailsUsed / params.emailsLimit;
  const periodTag = params.periodStartIso.slice(0, 10);

  let eventType: AutoEmailEventType | null = null;
  if (ratio >= 1) {
    eventType = 'quota_exhausted_100';
  } else if (ratio >= 0.9) {
    eventType = 'quota_warning_90';
  } else if (ratio >= 0.8) {
    eventType = 'quota_warning_80';
  }
  if (!eventType) return;

  await triggerSystemAutoEmail({
    ownerId: params.ownerId,
    recipientEmail: params.recipientEmail,
    eventType,
    dedupKey: `${eventType}:${params.ownerId}:${periodTag}`,
    metadata: {
      planName: params.planName,
      used: params.emailsUsed,
      limit: params.emailsLimit,
    },
  });

  if (ratio >= 1) {
    await alertAdminsDeduplicated({
      ownerId: params.ownerId,
      eventType: 'admin_quota_hit',
      dedupTag: 'quota_hit',
      metadata: {
        provider: params.planName,
        ownerId: params.ownerId,
        used: params.emailsUsed,
        limit: params.emailsLimit,
      },
    });
  }
}
