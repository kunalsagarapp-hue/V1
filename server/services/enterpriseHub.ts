import crypto from 'node:crypto';
import { persistentStore, persistStoreSoon } from '../store.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { getDatabaseMonitoringSnapshot } from '../db/supabaseClient.ts';
import { getDistributedQueueStatus } from '../workers/distributedQueue.ts';
import { getAntivirusScannerConfig } from '../inbound/attachmentScanner.ts';
import { getObjectStorageConfig } from '../inbound/objectStorage.ts';
import { listIpPoolsForOwner } from './ipWarmupService.ts';
import { evaluateSecurityIntelligence } from './securityIntelligence.ts';
import { getAgentWorkforceSnapshot } from './aiAgentWorkforce.ts';
import { listWorkflows } from './automationEngine.ts';
import { selectBestProviderIntelligence, recommendOptimalSendWindow } from './aiEmailIntelligence.ts';
import { REGION_CATALOG } from '../routing/regionRouter.ts';

export function getOrganizationBranding(ownerId: string) {
  const existing = persistentStore.organizationBranding[ownerId];
  return (
    existing || {
      ownerId,
      brandName: 'Varkyro',
      logoUrl: null,
      primaryColor: '#09090B',
      customDashboardDomain: null,
      whiteLabelEnabled: false,
      supportEmail: null,
      updatedAtIso: new Date().toISOString(),
    }
  );
}

export function updateOrganizationBranding(params: {
  ownerId: string;
  brandName?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  customDashboardDomain?: string | null;
  whiteLabelEnabled?: boolean;
  supportEmail?: string | null;
}) {
  const current = getOrganizationBranding(params.ownerId);
  const safeLogoUrl =
    typeof params.logoUrl === 'string' && /^https:\/\//i.test(params.logoUrl.trim())
      ? params.logoUrl.trim()
      : params.logoUrl === null
      ? null
      : current.logoUrl;
  const updated: Record<string, unknown> = {
    ...current,
    brandName:
      typeof params.brandName === 'string' && params.brandName.trim()
        ? params.brandName.trim().slice(0, 80)
        : current.brandName,
    logoUrl: safeLogoUrl,
    primaryColor:
      typeof params.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.primaryColor.trim())
        ? params.primaryColor.trim()
        : current.primaryColor,
    customDashboardDomain:
      params.customDashboardDomain === null
        ? null
        : typeof params.customDashboardDomain === 'string'
        ? params.customDashboardDomain.trim().slice(0, 120) || null
        : current.customDashboardDomain,
    whiteLabelEnabled:
      typeof params.whiteLabelEnabled === 'boolean'
        ? params.whiteLabelEnabled
        : current.whiteLabelEnabled,
    supportEmail:
      params.supportEmail === null
        ? null
        : typeof params.supportEmail === 'string'
        ? params.supportEmail.trim().slice(0, 120) || null
        : current.supportEmail,
    updatedAtIso: new Date().toISOString(),
  };
  persistentStore.organizationBranding[params.ownerId] = updated;
  persistStoreSoon();
  return updated;
}

export function listSupportTickets(ownerId: string, isAdmin = false) {
  return persistentStore.supportTickets
    .filter((t) => isAdmin || t.ownerId === ownerId)
    .sort((a, b) => String(b.updatedAtIso).localeCompare(String(a.updatedAtIso)));
}

export function createSupportTicket(params: {
  ownerId: string;
  actorEmail: string;
  subject: string;
  category?: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  message: string;
}) {
  const nowIso = new Date().toISOString();
  const ticket: Record<string, unknown> = {
    id: `tkt_${crypto.randomUUID().slice(0, 10)}`,
    ownerId: params.ownerId,
    subject: params.subject.trim().slice(0, 160),
    category: (params.category || 'general').trim().slice(0, 40),
    priority: params.priority || 'normal',
    status: 'open',
    messages: [{ id: `msg_${crypto.randomUUID().slice(0, 8)}`, author: params.actorEmail, body: params.message.trim().slice(0, 2000), createdAtIso: nowIso }],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.supportTickets.unshift(ticket);
  persistStoreSoon();
  return ticket;
}

export function getEnterpriseAnalytics(params: {
  ownerId: string;
  isAdmin?: boolean;
  fromIso?: string;
  toIso?: string;
}) {
  const fromMs = params.fromIso ? new Date(params.fromIso).getTime() : 0;
  const toMs = params.toIso ? new Date(params.toIso).getTime() : Number.POSITIVE_INFINITY;

  const emails = persistentStore.emailRecords.filter((e) => {
    if (!params.isAdmin && e.ownerId !== params.ownerId) return false;
    const t = new Date(e.createdAtIso).getTime();
    return Number.isNaN(t) || (t >= fromMs && t <= toMs);
  });

  const totalSent = emails.length;
  const delivered = emails.filter((e) => e.status === 'Delivered' || e.status === 'Sent').length;
  const bounced = emails.filter((e) => e.status === 'Bounced').length;
  const failed = emails.filter((e) => e.status === 'Failed').length;
  const sandbox = emails.filter((e) => String(e.status).toLowerCase().includes('sandbox')).length;

  const deliveryRatePct =
    totalSent > 0 ? Math.round((delivered / totalSent) * 1000) / 10 : null;
  const bounceRatePct =
    totalSent > 0 ? Math.round((bounced / totalSent) * 1000) / 10 : null;

  const payments = persistentStore.billingPaymentsStore.filter(
    (p) => (params.isAdmin || p.ownerId === params.ownerId) && p.status === 'captured'
  );
  const totalRevenueMinor = payments.reduce((sum, p) => sum + (p.amountMinor || 0), 0);

  const estimatedUnitCostInr = 0.08;
  const estimatedSendingCostInr = Math.round(totalSent * estimatedUnitCostInr * 100) / 100;

  const apiRequests = persistentStore.requestLogs.filter(
    (r) => params.isAdmin || r.ownerId === params.ownerId
  ).length;
  const workflows = listWorkflows(params.ownerId);
  const workflowConversions = workflows.reduce((sum, w) => sum + (w.stats?.conversions || 0), 0);
  const contacts = persistentStore.contacts.filter(
    (c) => params.isAdmin || c.ownerId === params.ownerId
  ).length;

  const providerIntel = selectBestProviderIntelligence(params.ownerId);
  const sendWindow = recommendOptimalSendWindow(params.ownerId);

  return {
    window: { fromIso: params.fromIso || null, toIso: params.toIso || null },
    email: {
      totalSent,
      delivered,
      bounced,
      failed,
      sandboxQueued: sandbox,
      deliveryRatePct,
      bounceRatePct,
      evidenceLevel: totalSent > 0 ? 'calculated' : 'estimated',
    },
    revenue: {
      capturedPayments: payments.length,
      totalRevenueMinor,
      currency: 'INR',
      evidenceLevel: 'provider_confirmed',
    },
    cost: {
      estimatedSendingCostInr,
      unitRateAssumedInr: estimatedUnitCostInr,
      evidenceLevel: 'estimated',
    },
    growth: {
      totalContacts: contacts,
      totalWorkflows: workflows.length,
      workflowConversions,
      apiRequestsLogged: apiRequests,
      evidenceLevel: 'calculated',
    },
    providerComparison: providerIntel.candidates,
    recommendedSendWindow: sendWindow,
    generatedAtIso: new Date().toISOString(),
  };
}

export function exportAnalyticsCsv(ownerId: string, isAdmin = false): string {
  const analytics = getEnterpriseAnalytics({ ownerId, isAdmin });
  const rows = [
    ['metric', 'value', 'evidence_level'],
    ['email_total_sent', String(analytics.email.totalSent), analytics.email.evidenceLevel],
    ['email_delivered', String(analytics.email.delivered), analytics.email.evidenceLevel],
    ['email_bounced', String(analytics.email.bounced), analytics.email.evidenceLevel],
    ['email_failed', String(analytics.email.failed), analytics.email.evidenceLevel],
    ['email_sandbox_queued', String(analytics.email.sandboxQueued), analytics.email.evidenceLevel],
    ['email_delivery_rate_pct', String(analytics.email.deliveryRatePct ?? 'no_data'), analytics.email.evidenceLevel],
    ['email_bounce_rate_pct', String(analytics.email.bounceRatePct ?? 'no_data'), analytics.email.evidenceLevel],
    ['revenue_captured_minor_inr', String(analytics.revenue.totalRevenueMinor), analytics.revenue.evidenceLevel],
    ['cost_estimated_inr', String(analytics.cost.estimatedSendingCostInr), analytics.cost.evidenceLevel],
    ['contacts_total', String(analytics.growth.totalContacts), analytics.growth.evidenceLevel],
    ['workflow_conversions', String(analytics.growth.workflowConversions), analytics.growth.evidenceLevel],
    ['api_requests_logged', String(analytics.growth.apiRequestsLogged), analytics.growth.evidenceLevel],
  ];
  return rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
}

export function getMultiChannelStatus(ownerId: string) {
  const waConsents = persistentStore.whatsappConsents.filter((c) => c.ownerId === ownerId && c.optedIn).length;
  const smsConsents = persistentStore.smsConsents.filter((c) => c.ownerId === ownerId && c.optedIn).length;
  const pushSubs = persistentStore.pushSubscriptions.filter((p) => p.ownerId === ownerId && p.optedIn === true).length;
  const emailDomains = persistentStore.domains.filter((d) => d.ownerId === ownerId && d.status === 'verified').length;

  return {
    channels: [
      {
        channel: 'email',
        configured: Boolean(process.env.RESEND_API_KEY || process.env.BREVO_API_KEY || process.env.SMTP_HOST),
        verifiedTargets: emailDomains,
        failoverOrder: 1,
        note: emailDomains > 0 ? `${emailDomains} verified domain(s)` : 'Sandbox queue until ESP/SMTP credentials are configured',
      },
      {
        channel: 'whatsapp',
        configured: Boolean(process.env.WHATSAPP_PROVIDER && process.env.WHATSAPP_API_KEY) || Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
        verifiedTargets: waConsents,
        failoverOrder: 2,
        note: `${waConsents} opted-in E.164 recipient(s)`,
      },
      {
        channel: 'sms',
        configured: Boolean(process.env.SMS_PROVIDER_API_KEY || process.env.TWILIO_AUTH_TOKEN),
        verifiedTargets: smsConsents,
        failoverOrder: 3,
        note: `${smsConsents} opted-in SMS recipient(s) (DLT metadata supported)`,
      },
      {
        channel: 'push',
        configured: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
        verifiedTargets: pushSubs,
        failoverOrder: 4,
        note: pushSubs > 0 ? `${pushSubs} push subscription(s)` : 'Configure VAPID keys for live web push delivery',
      },
    ],
  };
}

function maskContactValue(value: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '***';
  if (trimmed.includes('@')) {
    const [local, domain] = trimmed.split('@');
    return `${(local || '').slice(0, 2)}***@${domain || '***'}`;
  }
  if (trimmed.length > 6) {
    return `${trimmed.slice(0, 3)}***${trimmed.slice(-2)}`;
  }
  return '***';
}

export function getUnifiedCommunicationHistory(params: {
  ownerId: string;
  channel?: string;
  limit?: number;
}) {
  const maxItems = Math.max(1, Math.min(params.limit ?? 50, 200));
  const filterChannel = (params.channel || '').trim().toLowerCase();

  type UnifiedEntry = {
    id: string;
    channel: 'email' | 'whatsapp' | 'sms' | 'otp';
    direction: 'outbound' | 'inbound';
    maskedRecipient: string;
    summary: string;
    status: string;
    provider: string;
    createdAtIso: string;
  };

  const items: UnifiedEntry[] = [];

  if (!filterChannel || filterChannel === 'email') {
    for (const e of persistentStore.emailRecords) {
      if (e.ownerId !== params.ownerId) continue;
      items.push({
        id: e.id,
        channel: 'email',
        direction: e.direction === 'receiving' ? 'inbound' : 'outbound',
        maskedRecipient: maskContactValue(e.direction === 'receiving' ? e.fromAddress : e.toAddress),
        summary: e.subject,
        status: e.status,
        provider: e.provider,
        createdAtIso: e.createdAtIso,
      });
    }
  }

  if (!filterChannel || filterChannel === 'whatsapp') {
    for (const w of persistentStore.whatsappMessages) {
      if (w.ownerId !== params.ownerId) continue;
      items.push({
        id: w.id,
        channel: 'whatsapp',
        direction: 'outbound',
        maskedRecipient: maskContactValue(w.toPhone),
        summary: w.templateName || 'WhatsApp message',
        status: w.status,
        provider: w.provider,
        createdAtIso: w.createdAtIso,
      });
    }
  }

  if (!filterChannel || filterChannel === 'sms') {
    for (const s of persistentStore.smsMessages) {
      if (s.ownerId !== params.ownerId) continue;
      items.push({
        id: s.id,
        channel: 'sms',
        direction: 'outbound',
        maskedRecipient: maskContactValue(s.toPhone),
        summary: `${s.purpose} SMS`,
        status: s.status,
        provider: s.provider,
        createdAtIso: s.createdAtIso,
      });
    }
  }

  if (!filterChannel || filterChannel === 'otp') {
    for (const o of persistentStore.otpChallenges) {
      if (o.ownerId !== params.ownerId) continue;
      items.push({
        id: o.id,
        channel: 'otp',
        direction: 'outbound',
        maskedRecipient: maskContactValue(o.recipient),
        summary: `OTP (${o.purpose}) via ${o.channel}`,
        status: o.status,
        provider: o.channel,
        createdAtIso: o.createdAtIso,
      });
    }
  }

  items.sort((a, b) => Date.parse(b.createdAtIso) - Date.parse(a.createdAtIso));
  return {
    items: items.slice(0, maxItems),
    total: items.length,
    channelFilter: filterChannel || 'all',
  };
}

export function getSreOperationsSnapshot() {
  const obs = getObservabilitySnapshot();
  const db = getDatabaseMonitoringSnapshot();
  const queue = getDistributedQueueStatus();
  const errorRatePct =
    obs.totalRequestsObserved > 0
      ? Math.round((obs.total5xxObserved / obs.totalRequestsObserved) * 10000) / 100
      : null;
  const availabilityPct =
    errorRatePct === null ? null : Math.round((100 - errorRatePct) * 1000) / 1000;

  return {
    slos: [
      {
        id: 'slo_api_availability',
        service: 'varkyro-api',
        metric: 'availability_pct',
        targetPct: 99.9,
        currentPct: availabilityPct,
        status:
          availabilityPct === null
            ? 'no_data'
            : availabilityPct >= 99.9
            ? 'healthy'
            : availabilityPct >= 99.0
            ? 'at_risk'
            : 'breached',
      },
      {
        id: 'slo_api_p95',
        service: 'varkyro-api',
        metric: 'p95_latency_ms',
        targetMs: 500,
        currentMs: obs.totalRequestsObserved > 0 ? obs.latencyMs.p95 : null,
        status:
          obs.totalRequestsObserved === 0
            ? 'no_data'
            : obs.latencyMs.p95 <= 500
            ? 'healthy'
            : obs.latencyMs.p95 <= 1200
            ? 'at_risk'
            : 'breached',
      },
    ],
    observability: obs,
    database: db,
    queue,
    antivirus: getAntivirusScannerConfig(),
    objectStorage: getObjectStorageConfig(),
    regions: Object.values(REGION_CATALOG),
    deploymentHonestyNote:
      'Multi-region routing policies are active in code; physical multi-region cluster deployment must be verified per target cloud region before claiming active geo-redundancy.',
  };
}

export function getUnifiedControlCenterSnapshot(ownerId: string, isAdmin = false) {
  const security = evaluateSecurityIntelligence(ownerId, isAdmin);
  const analytics = getEnterpriseAnalytics({ ownerId, isAdmin });
  const channels = getMultiChannelStatus(ownerId);
  const sre = getSreOperationsSnapshot();
  const agents = getAgentWorkforceSnapshot(ownerId, isAdmin);
  const workflows = listWorkflows(ownerId);
  const ipPools = listIpPoolsForOwner(ownerId);
  const branding = getOrganizationBranding(ownerId);
  const tickets = listSupportTickets(ownerId, isAdmin);

  const domains = persistentStore.domains.filter((d) => isAdmin || d.ownerId === ownerId);
  const apiKeys = persistentStore.apiKeys.filter((k) => isAdmin || k.ownerId === ownerId);
  const onboardingSteps = [
    { id: 'ob_domain', label: 'Add a sending domain', completed: domains.length > 0 },
    { id: 'ob_verify', label: 'Verify domain DNS records', completed: domains.some((d) => d.status === 'verified') },
    { id: 'ob_apikey', label: 'Create a scoped API key', completed: apiKeys.length > 0 },
    { id: 'ob_workflow', label: 'Create an automation workflow', completed: workflows.length > 0 },
    { id: 'ob_send', label: 'Send your first email', completed: analytics.email.totalSent > 0 },
  ];

  return {
    generatedAtIso: new Date().toISOString(),
    branding,
    onboardingSteps,
    summary: {
      domainsTotal: domains.length,
      domainsVerified: domains.filter((d) => d.status === 'verified').length,
      ipPoolsCount: ipPools.pools.length,
      dedicatedIpsCount: ipPools.ips.length,
      activeWorkflows: workflows.filter((w) => w.status === 'active').length,
      totalWorkflows: workflows.length,
      openTickets: tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed').length,
      securityPosture: security.overallPosture,
      securityRiskScore: security.riskScore,
      pendingAgentApprovals: agents.pendingApprovals.length,
      agentsCount: agents.agents.length,
      databaseDurable: sre.database.durable,
      databaseState: sre.database.state,
    },
    analytics,
    security,
    channels,
    sre,
    agents: {
      count: agents.agents.length,
      pendingApprovalsCount: agents.pendingApprovals.length,
      conflictsCount: agents.conflicts.length,
    },
    developerPlatform: {
      apiVersion: 'v1',
      sdks: [
        { name: 'Node / TypeScript', path: 'sdks/node', status: 'tested_and_verified' },
        { name: 'JavaScript', path: 'sdks/javascript', status: 'tested_and_verified' },
        { name: 'Python', path: 'sdks/python', status: 'tested_and_verified' },
        { name: 'Go', path: 'sdks/go', status: 'implemented_runtime_missing' },
        { name: 'PHP', path: 'sdks/php', status: 'implemented_runtime_missing' },
        { name: 'Ruby', path: 'sdks/ruby', status: 'implemented_runtime_missing' },
      ],
      recentRequestsCount: persistentStore.requestLogs.filter((r) => isAdmin || r.ownerId === ownerId).length,
      webhooksCount: persistentStore.webhooks.filter((w) => isAdmin || w.ownerId === ownerId).length,
      errorDiagnostics: [
        { code: 401, cause: 'Missing or invalid Bearer token / API key', fix: 'Pass Authorization: Bearer <vk_key_or_varkyro_session_token> or sign in via Varkyro session cookie.' },
        { code: 403, cause: 'Insufficient scope or admin privilege required', fix: 'Use a full_access API key or sign in with an authorized admin account.' },
        { code: 422, cause: 'Recipient is suppressed or payload failed validation', fix: 'Check workspace suppression list and required fields.' },
        { code: 429, cause: 'Rate limit or daily/monthly quota reached', fix: 'Respect Retry-After and batch outbound traffic.' },
        { code: 503, cause: 'Production DB or required signing secret unavailable', fix: 'Verify Supabase connectivity and required environment secrets.' },
      ],
    },
  };
}
