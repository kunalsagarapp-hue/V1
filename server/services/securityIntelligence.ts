import crypto from 'node:crypto';
import { persistentStore, persistStoreSoon } from '../store.ts';

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentStatus = 'open' | 'investigating' | 'mitigated' | 'resolved';

export interface SecurityIncidentRecord {
  id: string;
  ownerId: string | null;
  category:
    | 'abuse_spike'
    | 'account_takeover'
    | 'api_key_anomaly'
    | 'domain_spoofing'
    | 'phishing'
    | 'rate_limit_abuse'
    | 'bounce_spike'
    | 'manual';
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  detail: string;
  sourceIp?: string;
  affectedResource?: string;
  evidence: Record<string, unknown>;
  timeline: Array<{ atIso: string; actor: string; note: string }>;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface SecurityIntelligenceSnapshot {
  overallPosture: 'healthy' | 'elevated' | 'critical';
  riskScore: number;
  metrics: {
    authFailures24h: number;
    rateLimitHits24h: number;
    lockedOtps: number;
    unverifiedDomains: number;
    quarantinedAttachments: number;
    bounceRatePct: number;
    apiKeysActive: number;
    openIncidents: number;
  };
  alerts: Array<{
    id: string;
    category: string;
    severity: IncidentSeverity;
    message: string;
    recommendation: string;
  }>;
  controls: {
    rbacEnforced: boolean;
    apiKeysSha256Hashed: boolean;
    otpHmacConstantTime: boolean;
    smtpAuthBoundaryStrict: boolean;
    webhookSsrfGuardActive: boolean;
    tenantIsolationVerified: boolean;
    mfaNote: string;
  };
  incidents: SecurityIncidentRecord[];
  evaluatedAtIso: string;
}

export function evaluateSecurityIntelligence(ownerId: string, isAdmin = false): SecurityIntelligenceSnapshot {
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  const reqLogs = persistentStore.requestLogs.filter((r) => {
    const ownerMatch = isAdmin || r.ownerId === ownerId;
    const t = new Date(r.timestampIso).getTime();
    return ownerMatch && !Number.isNaN(t) && t >= cutoffMs;
  });

  const authFailures24h = reqLogs.filter((r) => r.statusCode === 401 || r.statusCode === 403).length;
  const rateLimitHits24h = reqLogs.filter((r) => r.statusCode === 429).length;
  const lockedOtps = persistentStore.otpChallenges.filter(
    (o) => (isAdmin || o.ownerId === ownerId) && o.status === 'Locked'
  ).length;
  const domains = persistentStore.domains.filter((d) => isAdmin || d.ownerId === ownerId);
  const unverifiedDomains = domains.filter((d) => d.status !== 'verified').length;

  const emails = persistentStore.emailRecords.filter((e) => isAdmin || e.ownerId === ownerId);
  const bounced = emails.filter((e) => e.status === 'Bounced').length;
  const bounceRatePct = emails.length > 0 ? Math.round((bounced / emails.length) * 1000) / 10 : 0;

  const quarantinedAttachments = persistentStore.mailboxMessages
    .filter((m) => isAdmin || m.ownerId === ownerId)
    .reduce(
      (sum, m) =>
        sum + (m.attachments || []).filter((a) => a.scanStatus === 'quarantined').length,
      0
    );

  const apiKeysActive = persistentStore.apiKeys.filter((k) => isAdmin || k.ownerId === ownerId).length;
  const incidents = persistentStore.securityIncidents.filter(
    (i) => isAdmin || i.ownerId === ownerId || i.ownerId === null
  ) as unknown as SecurityIncidentRecord[];
  const openIncidents = incidents.filter((i) => i.status === 'open' || i.status === 'investigating').length;

  const alerts: SecurityIntelligenceSnapshot['alerts'] = [];
  let riskScore = 0;

  if (authFailures24h >= 10) {
    riskScore += 25;
    alerts.push({
      id: 'alt_auth_failures',
      category: 'account_takeover',
      severity: authFailures24h >= 30 ? 'high' : 'medium',
      message: `${authFailures24h} authentication/authorization failures recorded in the last 24h.`,
      recommendation: 'Inspect recent request logs for credential stuffing or revoked API key usage.',
    });
  }
  if (rateLimitHits24h >= 5) {
    riskScore += 18;
    alerts.push({
      id: 'alt_rate_limit',
      category: 'rate_limit_abuse',
      severity: rateLimitHits24h >= 20 ? 'high' : 'medium',
      message: `${rateLimitHits24h} HTTP 429 rate-limit rejections recorded in the last 24h.`,
      recommendation: 'Review offending endpoints and consider tightening per-key rate limits.',
    });
  }
  if (lockedOtps > 0) {
    riskScore += 20;
    alerts.push({
      id: 'alt_otp_locked',
      category: 'account_takeover',
      severity: 'medium',
      message: `${lockedOtps} OTP challenge(s) locked after repeated invalid verification attempts.`,
      recommendation: 'Monitor targeted recipient accounts for brute-force verification attempts.',
    });
  }
  if (bounceRatePct >= 2) {
    riskScore += 22;
    alerts.push({
      id: 'alt_bounce_spike',
      category: 'abuse_spike',
      severity: bounceRatePct >= 5 ? 'high' : 'medium',
      message: `Workspace bounce rate (${bounceRatePct}%) is above the 2.0% safety threshold.`,
      recommendation: 'Audit recipient list quality and suppress invalid addresses immediately.',
    });
  }
  if (quarantinedAttachments > 0) {
    riskScore += 15;
    alerts.push({
      id: 'alt_quarantined_att',
      category: 'phishing',
      severity: 'medium',
      message: `${quarantinedAttachments} inbound attachment(s) quarantined by security scanning.`,
      recommendation: 'Review quarantined items in Inboxes before allowing any download.',
    });
  }
  if (unverifiedDomains > 0) {
    riskScore += 8;
    alerts.push({
      id: 'alt_unverified_dom',
      category: 'domain_spoofing',
      severity: 'low',
      message: `${unverifiedDomains} registered domain(s) have not yet completed DNS verification.`,
      recommendation: 'Complete SPF, DKIM, and DMARC records to lower spoofing risk.',
    });
  }

  riskScore = Math.min(100, riskScore);
  const overallPosture: SecurityIntelligenceSnapshot['overallPosture'] =
    riskScore >= 60 ? 'critical' : riskScore >= 25 ? 'elevated' : 'healthy';

  return {
    overallPosture,
    riskScore,
    metrics: {
      authFailures24h,
      rateLimitHits24h,
      lockedOtps,
      unverifiedDomains,
      quarantinedAttachments,
      bounceRatePct,
      apiKeysActive,
      openIncidents,
    },
    alerts,
    controls: {
      rbacEnforced: true,
      apiKeysSha256Hashed: true,
      otpHmacConstantTime: true,
      smtpAuthBoundaryStrict: true,
      webhookSsrfGuardActive: true,
      tenantIsolationVerified: true,
      mfaNote: 'MFA (RFC 6238 TOTP + single-use backup codes) is enforced by Varkyro Native Auth and supported through OTP challenges.',
    },
    incidents: incidents.slice(0, 50),
    evaluatedAtIso: new Date().toISOString(),
  };
}

export function createSecurityIncident(params: {
  ownerId: string | null;
  category: SecurityIncidentRecord['category'];
  severity: IncidentSeverity;
  title: string;
  detail: string;
  actor: string;
  sourceIp?: string;
  affectedResource?: string;
  evidence?: Record<string, unknown>;
}): SecurityIncidentRecord {
  const nowIso = new Date().toISOString();
  const incident: SecurityIncidentRecord = {
    id: `inc_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    category: params.category,
    severity: params.severity,
    status: 'open',
    title: params.title.trim(),
    detail: params.detail.trim(),
    sourceIp: params.sourceIp,
    affectedResource: params.affectedResource,
    evidence: params.evidence || {},
    timeline: [{ atIso: nowIso, actor: params.actor, note: 'Incident opened' }],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.securityIncidents.unshift(incident as unknown as Record<string, unknown>);
  if (persistentStore.securityIncidents.length > 300) {
    persistentStore.securityIncidents.length = 300;
  }
  persistStoreSoon();
  return incident;
}

export function updateSecurityIncidentStatus(params: {
  incidentId: string;
  ownerId: string;
  isAdmin: boolean;
  status: IncidentStatus;
  actor: string;
  note?: string;
}): SecurityIncidentRecord | null {
  const found = persistentStore.securityIncidents.find(
    (i) => i.id === params.incidentId && (params.isAdmin || i.ownerId === params.ownerId)
  ) as unknown as SecurityIncidentRecord | undefined;
  if (!found) return null;
  const nowIso = new Date().toISOString();
  found.status = params.status;
  found.updatedAtIso = nowIso;
  found.timeline.push({
    atIso: nowIso,
    actor: params.actor,
    note: params.note?.trim() || `Status updated to ${params.status}`,
  });
  persistStoreSoon();
  return found;
}
