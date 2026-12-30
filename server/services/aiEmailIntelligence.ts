import crypto from 'node:crypto';
import { persistentStore, persistStoreSoon } from '../store.ts';

export type EvidenceLevel = 'estimated' | 'calculated' | 'provider_confirmed';

export interface EmailIntelligenceInput {
  ownerId: string;
  subject: string;
  html?: string;
  text?: string;
  fromAddress?: string;
  recipientEmail?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export interface EmailIntelligenceReport {
  id: string;
  ownerId: string;
  subject: string;
  fromDomain: string | null;
  deliverabilityScore: number;
  spamRiskScore: number;
  bounceRiskScore: number;
  contentQualityScore: number;
  evidenceLevel: EvidenceLevel;
  inboxPlacementNote: string;
  spamTriggers: string[];
  subjectSuggestions: string[];
  recommendedSendWindowUtc: string;
  recommendedProvider: {
    providerId: string;
    reason: string;
    evidenceLevel: EvidenceLevel;
  };
  authHealth: {
    domainRegistered: boolean;
    domainVerified: boolean;
    dkimKeyPresent: boolean;
    reputationBounceRatePct: number;
    reputationComplaintRatePct: number;
  };
  findings: {
    textLength: number;
    htmlToTextRatio: number | null;
    linkCount: number;
    hasUnsubscribeLink: boolean;
    hasSuspiciousShortener: boolean;
    capsRatio: number;
    exclamationCount: number;
    historicalBounceCount: number;
    recipientSuppressed: boolean;
  };
  recommendations: string[];
  createdAtIso: string;
}

const SPAM_PHRASES = [
  'act now',
  'urgent action required',
  'free money',
  'guaranteed winner',
  'click here immediately',
  '100% free',
  'claim your prize',
  'wire transfer',
  'verify your password immediately',
  'account suspended click',
  'limited time only',
  'no obligation',
  'double your income',
  'risk-free',
  'buy direct',
  'congratulations you won',
  'secret method',
];

const URL_SHORTENERS = ['bit.ly/', 'tinyurl.com/', 't.co/', 'rb.gy/', 'is.gd/', 'shorturl.at/'];

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'yopmail.com',
  'trashmail.com',
]);

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDomain(email?: string): string | null {
  if (!email) return null;
  const match = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(email.trim());
  return match ? match[1].toLowerCase() : null;
}

function clamp(n: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function recommendOptimalSendWindow(ownerId: string): {
  windowUtc: string;
  rationale: string;
  evidenceLevel: EvidenceLevel;
} {
  const logs = persistentStore.emailRecords.filter(
    (e) => e.ownerId === ownerId && (e.status === 'Delivered' || e.status === 'Sent')
  );
  if (logs.length < 5) {
    return {
      windowUtc: '09:00–11:00 UTC (Tue–Thu)',
      rationale: 'Default transactional/engagement heuristic; fewer than 5 historical sends exist for this workspace.',
      evidenceLevel: 'estimated',
    };
  }
  const hourBuckets = new Array<number>(24).fill(0);
  for (const log of logs) {
    const dt = new Date(log.createdAtIso);
    if (!Number.isNaN(dt.getTime())) {
      hourBuckets[dt.getUTCHours()] += 1;
    }
  }
  let bestHour = 9;
  let bestCount = -1;
  hourBuckets.forEach((count, hour) => {
    if (count > bestCount) {
      bestCount = count;
      bestHour = hour;
    }
  });
  const pad = (h: number) => String(h % 24).padStart(2, '0');
  return {
    windowUtc: `${pad(bestHour)}:00–${pad(bestHour + 2)}:00 UTC`,
    rationale: `Calculated from ${logs.length} workspace send records peaking around ${pad(bestHour)}:00 UTC.`,
    evidenceLevel: 'calculated',
  };
}

export function selectBestProviderIntelligence(ownerId: string): {
  providerId: string;
  reason: string;
  evidenceLevel: EvidenceLevel;
  candidates: Array<{
    providerId: string;
    totalEvents: number;
    successRatePct: number | null;
    avgLatencyMs: number | null;
    score: number;
    evidenceLevel: EvidenceLevel;
  }>;
} {
  const metrics = Object.values(persistentStore.providerHealthMetrics).filter(
    (m) => m.category === 'email'
  );
  if (metrics.length === 0) {
    return {
      providerId: process.env.EMAIL_PROVIDER || 'auto',
      reason: 'No historical provider health telemetry recorded yet; using configured EMAIL_PROVIDER routing.',
      evidenceLevel: 'estimated',
      candidates: [],
    };
  }
  const scored = metrics.map((m) => {
    const successCount = (m as { successCount?: number }).successCount ?? 0;
    const failureCount = (m as { failureCount?: number }).failureCount ?? 0;
    const total = successCount + failureCount;
    const successRatePct = total > 0 ? Math.round((successCount / total) * 1000) / 10 : null;
    const avgLatencyMs = (m as { avgLatencyMs?: number }).avgLatencyMs ?? null;
    const score =
      (successRatePct ?? 70) * 0.75 +
      Math.max(0, 100 - ((avgLatencyMs ?? 400) / 20)) * 0.25;
    return {
      providerId: m.providerId,
      totalEvents: total,
      successRatePct,
      avgLatencyMs,
      score: clamp(score),
      evidenceLevel: (total > 0 ? 'calculated' : 'estimated') as EvidenceLevel,
    };
  });
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const ownerDomainCount = persistentStore.domains.filter((d) => d.ownerId === ownerId).length;
  return {
    providerId: top.providerId,
    reason: `Ranked highest (${top.score}/100) across ${scored.length} tracked email providers (${ownerDomainCount} workspace domain${ownerDomainCount === 1 ? '' : 's'}).`,
    evidenceLevel: top.evidenceLevel,
    candidates: scored,
  };
}

export function analyzeEmailIntelligence(input: EmailIntelligenceInput): EmailIntelligenceReport {
  const subject = (input.subject || '').trim();
  const html = input.html || '';
  const text = (input.text || stripHtml(html)).trim();
  const combinedLower = `${subject}\n${text}`.toLowerCase();
  const fromDomain = extractDomain(input.fromAddress);
  const recipientDomain = extractDomain(input.recipientEmail);

  const spamTriggers = SPAM_PHRASES.filter((phrase) => combinedLower.includes(phrase));
  const exclamationCount = (subject.match(/!/g) || []).length + (text.match(/!/g) || []).length;
  const alphaChars = subject.replace(/[^a-zA-Z]/g, '');
  const upperChars = alphaChars.replace(/[^A-Z]/g, '');
  const capsRatio = alphaChars.length > 0 ? upperChars.length / alphaChars.length : 0;

  const linkMatches = `${html}\n${text}`.match(/https?:\/\/[^\s"'<>]+/gi) || [];
  const hasSuspiciousShortener = linkMatches.some((u) =>
    URL_SHORTENERS.some((short) => u.toLowerCase().includes(short))
  );
  const hasUnsubscribeLink =
    /unsubscribe|manage preferences|opt[- ]out/i.test(`${html}\n${text}`) ||
    Object.keys(input.headers || {}).some((k) => k.toLowerCase() === 'list-unsubscribe');

  const htmlToTextRatio =
    html.length > 0 ? Math.round((text.length / Math.max(1, html.length)) * 100) / 100 : null;

  // Real domain authentication state from workspace store
  const workspaceDomain = fromDomain
    ? persistentStore.domains.find(
        (d) => d.ownerId === input.ownerId && d.domainName.toLowerCase() === fromDomain
      )
    : undefined;
  const dkimKeyKey = fromDomain ? `${input.ownerId}::${fromDomain}` : '';
  const dkimKeyPresent = Boolean(dkimKeyKey && persistentStore.domainDkimKeys[dkimKeyKey]);
  const rep = fromDomain
    ? persistentStore.domainReputation[`${input.ownerId}::${fromDomain}`] ||
      persistentStore.domainReputation[`${input.ownerId}:${fromDomain}`]
    : undefined;
  const repSent = rep ? Math.max(1, (rep as { sent?: number }).sent ?? 0) : 0;
  const repBounced = rep ? (rep as { bounced?: number }).bounced ?? 0 : 0;
  const repComplaints = rep ? (rep as { complaints?: number }).complaints ?? 0 : 0;
  const reputationBounceRatePct = repSent > 0 ? Math.round((repBounced / repSent) * 1000) / 10 : 0;
  const reputationComplaintRatePct =
    repSent > 0 ? Math.round((repComplaints / repSent) * 10000) / 100 : 0;

  // Recipient bounce / suppression signals from real records
  const recipientLower = (input.recipientEmail || '').trim().toLowerCase();
  const recipientSuppressed = recipientLower
    ? persistentStore.suppressions.some(
        (s) => s.ownerId === input.ownerId && s.email.toLowerCase() === recipientLower
      )
    : false;
  const historicalBounceCount = persistentStore.emailRecords.filter(
    (e) =>
      e.ownerId === input.ownerId &&
      e.status === 'Bounced' &&
      (recipientLower ? e.toAddress.toLowerCase() === recipientLower : true)
  ).length;

  // Scoring
  let spamRisk = spamTriggers.length * 14;
  if (capsRatio > 0.5 && subject.length >= 8) spamRisk += 18;
  if (exclamationCount >= 3) spamRisk += 10;
  if (hasSuspiciousShortener) spamRisk += 22;
  if (linkMatches.length > 12) spamRisk += 12;
  if (htmlToTextRatio !== null && htmlToTextRatio < 0.15) spamRisk += 15;
  if (!hasUnsubscribeLink && linkMatches.length > 2) spamRisk += 8;
  spamRisk = clamp(spamRisk);

  let bounceRisk = 8;
  if (recipientSuppressed) bounceRisk += 80;
  if (recipientDomain && DISPOSABLE_DOMAINS.has(recipientDomain)) bounceRisk += 45;
  if (historicalBounceCount > 0 && recipientLower) bounceRisk += Math.min(50, historicalBounceCount * 20);
  if (reputationBounceRatePct >= 2) bounceRisk += 20;
  if (fromDomain && !workspaceDomain) bounceRisk += 18;
  bounceRisk = clamp(bounceRisk);

  let contentQuality = 92;
  if (subject.length === 0) contentQuality -= 30;
  else if (subject.length < 10 || subject.length > 78) contentQuality -= 10;
  if (text.length < 40) contentQuality -= 18;
  if (spamTriggers.length > 0) contentQuality -= Math.min(35, spamTriggers.length * 10);
  if (capsRatio > 0.45 && subject.length >= 8) contentQuality -= 12;
  if (hasSuspiciousShortener) contentQuality -= 18;
  if (html.length > 0 && text.length === 0) contentQuality -= 20;
  contentQuality = clamp(contentQuality);

  const authBonus =
    (workspaceDomain?.status === 'verified' ? 12 : 0) + (dkimKeyPresent ? 8 : 0);
  const deliverabilityScore = clamp(
    100 - spamRisk * 0.42 - bounceRisk * 0.35 - (100 - contentQuality) * 0.2 - 15 + authBonus
  );

  const recommendations: string[] = [];
  if (!workspaceDomain) {
    recommendations.push('Register your sending domain in Varkyro Domains to configure SPF, DKIM, and DMARC records.');
  } else if (workspaceDomain.status !== 'verified') {
    recommendations.push(`Complete DNS verification for ${workspaceDomain.domainName} before scaling volume.`);
  }
  if (!dkimKeyPresent && fromDomain) {
    recommendations.push(`Generate and publish a unique 2048-bit RSA DKIM key for ${fromDomain}.`);
  }
  if (spamTriggers.length > 0) {
    recommendations.push(`Remove or soften spam-trigger phrases: ${spamTriggers.slice(0, 4).join(', ')}.`);
  }
  if (hasSuspiciousShortener) {
    recommendations.push('Replace public URL shorteners with full HTTPS links on your own verified domain.');
  }
  if (capsRatio > 0.45 && subject.length >= 8) {
    recommendations.push('Use sentence case in the subject line instead of excessive uppercase characters.');
  }
  if (recipientSuppressed) {
    recommendations.push('Do not send: this recipient is currently on your workspace suppression list.');
  }
  if (reputationBounceRatePct >= 2) {
    recommendations.push(`Domain bounce rate (${reputationBounceRatePct}%) exceeds the 2% healthy threshold; clean recipient lists.`);
  }
  if (reputationComplaintRatePct >= 0.1) {
    recommendations.push(`Complaint rate (${reputationComplaintRatePct}%) exceeds 0.1%; review consent and unsubscribe visibility.`);
  }
  if (!hasUnsubscribeLink && linkMatches.length > 2) {
    recommendations.push('Include a visible unsubscribe link and List-Unsubscribe header for bulk or marketing messages.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Content and authentication hygiene look strong. Verify live inbox placement with real provider feedback before high-volume rollout.');
  }

  const subjectSuggestions: string[] = [];
  if (subject) {
    const cleaned = subject
      .replace(/!+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const sentenceCase =
      cleaned.length > 0
        ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
        : cleaned;
    if (sentenceCase !== subject) {
      subjectSuggestions.push(sentenceCase);
    }
    if (cleaned.length > 55) {
      subjectSuggestions.push(cleaned.slice(0, 52).trim() + '...');
    }
    if (spamTriggers.length > 0) {
      let deSpammed = sentenceCase;
      for (const phrase of spamTriggers) {
        deSpammed = deSpammed.replace(new RegExp(phrase, 'ig'), '').replace(/\s+/g, ' ').trim();
      }
      if (deSpammed.length >= 5) {
        subjectSuggestions.push(deSpammed);
      }
    }
  }
  if (subjectSuggestions.length === 0 && subject) {
    subjectSuggestions.push(subject);
  }

  const sendWindow = recommendOptimalSendWindow(input.ownerId);
  const providerRec = selectBestProviderIntelligence(input.ownerId);

  const report: EmailIntelligenceReport = {
    id: `eint_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: input.ownerId,
    subject,
    fromDomain,
    deliverabilityScore,
    spamRiskScore: spamRisk,
    bounceRiskScore: bounceRisk,
    contentQualityScore: contentQuality,
    evidenceLevel: workspaceDomain || repSent > 0 || historicalBounceCount > 0 ? 'calculated' : 'estimated',
    inboxPlacementNote:
      'Scores reflect calculated content, authentication, and workspace history signals. Varkyro never claims inbox delivery without provider-confirmed or recipient-side evidence.',
    spamTriggers,
    subjectSuggestions: [...new Set(subjectSuggestions)].slice(0, 3),
    recommendedSendWindowUtc: sendWindow.windowUtc,
    recommendedProvider: {
      providerId: providerRec.providerId,
      reason: providerRec.reason,
      evidenceLevel: providerRec.evidenceLevel,
    },
    authHealth: {
      domainRegistered: Boolean(workspaceDomain),
      domainVerified: workspaceDomain?.status === 'verified',
      dkimKeyPresent,
      reputationBounceRatePct,
      reputationComplaintRatePct,
    },
    findings: {
      textLength: text.length,
      htmlToTextRatio,
      linkCount: linkMatches.length,
      hasUnsubscribeLink,
      hasSuspiciousShortener,
      capsRatio: Math.round(capsRatio * 100) / 100,
      exclamationCount,
      historicalBounceCount,
      recipientSuppressed,
    },
    recommendations,
    createdAtIso: new Date().toISOString(),
  };

  persistentStore.emailIntelligenceReports.unshift(report as unknown as Record<string, unknown>);
  if (persistentStore.emailIntelligenceReports.length > 500) {
    persistentStore.emailIntelligenceReports.length = 500;
  }
  persistStoreSoon();
  return report;
}

export function listEmailIntelligenceHistory(ownerId: string, limit = 25): EmailIntelligenceReport[] {
  return persistentStore.emailIntelligenceReports
    .filter((r) => r.ownerId === ownerId)
    .slice(0, Math.max(1, Math.min(limit, 100))) as unknown as EmailIntelligenceReport[];
}

export interface InboundClassificationResult {
  category: 'transactional' | 'support' | 'billing' | 'security' | 'marketing' | 'bounce' | 'spam_suspicious';
  phishingRiskScore: number;
  suspiciousSignals: string[];
  quarantineRecommended: boolean;
  confidence: EvidenceLevel;
}

export function classifyInboundEmail(params: {
  fromAddress: string;
  subject: string;
  textBody: string;
  spamScore?: number;
  spf?: string;
  dkim?: string;
  dmarc?: string;
  isBounce?: boolean;
}): InboundClassificationResult {
  const textLower = `${params.subject}\n${params.textBody}`.toLowerCase();
  const fromLower = params.fromAddress.toLowerCase();
  const suspiciousSignals: string[] = [];
  let phishingRisk = 0;

  if (params.spf === 'fail') {
    phishingRisk += 25;
    suspiciousSignals.push('SPF authentication failed at trusted receiver');
  }
  if (params.dkim === 'fail') {
    phishingRisk += 25;
    suspiciousSignals.push('DKIM signature failed at trusted receiver');
  }
  if (params.dmarc === 'fail') {
    phishingRisk += 30;
    suspiciousSignals.push('DMARC alignment failed at trusted receiver');
  }
  if (/password|reset your bank|verify account now|seed phrase|gift card|urgent wire/.test(textLower)) {
    phishingRisk += 28;
    suspiciousSignals.push('Credential-harvest or payment-urgency phrasing detected');
  }
  if (URL_SHORTENERS.some((s) => textLower.includes(s))) {
    phishingRisk += 15;
    suspiciousSignals.push('Obfuscated URL shortener present in body');
  }
  if ((params.spamScore ?? 0) >= 6) {
    phishingRisk += 20;
    suspiciousSignals.push(`Elevated spam score (${params.spamScore})`);
  }
  phishingRisk = clamp(phishingRisk);

  let category: InboundClassificationResult['category'] = 'transactional';
  if (params.isBounce || /mailer-daemon|undeliverable|delivery status notification/.test(fromLower + ' ' + textLower)) {
    category = 'bounce';
  } else if (phishingRisk >= 55) {
    category = 'spam_suspicious';
  } else if (/invoice|receipt|payment|subscription|refund|billing/.test(textLower)) {
    category = 'billing';
  } else if (/otp|verification code|security alert|login attempt|two-factor|mfa/.test(textLower)) {
    category = 'security';
  } else if (/ticket|help|issue|support|error|bug/.test(textLower)) {
    category = 'support';
  } else if (/unsubscribe|newsletter|promo|discount|sale/.test(textLower)) {
    category = 'marketing';
  }

  return {
    category,
    phishingRiskScore: phishingRisk,
    suspiciousSignals,
    quarantineRecommended: phishingRisk >= 60,
    confidence:
      params.spf === 'pass' || params.dkim === 'pass' || params.spf === 'fail' || params.dkim === 'fail'
        ? 'provider_confirmed'
        : 'calculated',
  };
}

export function listInboundRulesForOwner(ownerId: string): Array<Record<string, unknown>> {
  return persistentStore.inboundRules
    .filter((r) => r.ownerId === ownerId)
    .sort((a, b) => Number(a.priority ?? 100) - Number(b.priority ?? 100));
}

export function createInboundRule(params: {
  ownerId: string;
  name: string;
  priority?: number;
  conditions: { fromContains?: string; subjectContains?: string; category?: string; minPhishingRisk?: number };
  action: 'deliver_inbox' | 'quarantine' | 'tag_category' | 'route_folder' | 'forward_webhook' | 'reject';
  actionTarget?: string;
}): Record<string, unknown> {
  const nowIso = new Date().toISOString();
  const rule: Record<string, unknown> = {
    id: `inrule_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    name: params.name.trim(),
    enabled: true,
    priority: Math.max(1, Math.min(999, Number(params.priority ?? 100))),
    conditions: params.conditions || {},
    action: params.action,
    actionTarget: params.actionTarget?.trim() || null,
    matchCount: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.inboundRules.push(rule);
  persistStoreSoon();
  return rule;
}

export function deleteInboundRule(ownerId: string, ruleId: string): boolean {
  const idx = persistentStore.inboundRules.findIndex(
    (r) => r.ownerId === ownerId && r.id === ruleId
  );
  if (idx === -1) return false;
  persistentStore.inboundRules.splice(idx, 1);
  persistStoreSoon();
  return true;
}

export function searchInboundIntelligence(ownerId: string, query: string, category?: string) {
  const q = query.trim().toLowerCase();
  const matches = persistentStore.mailboxMessages
    .filter((m) => m.ownerId === ownerId && m.direction === 'inbound')
    .map((m) => {
      const classification = classifyInboundEmail({
        fromAddress: m.fromAddress,
        subject: m.subject,
        textBody: m.textBody,
        spamScore: m.spamScore,
        spf: m.authResults?.spf,
        dkim: m.authResults?.dkim,
        dmarc: m.authResults?.dmarc,
        isBounce: m.isBounce,
      });
      return {
        id: m.id,
        threadId: m.threadId,
        fromAddress: m.fromAddress,
        subject: m.subject,
        snippet: m.snippet,
        folder: m.folder,
        attachmentCount: m.attachments?.length ?? 0,
        authResults: m.authResults,
        classification,
        createdAtIso: m.createdAtIso,
      };
    })
    .filter((item) => {
      if (category && item.classification.category !== category) return false;
      if (!q) return true;
      return (
        item.subject.toLowerCase().includes(q) ||
        item.fromAddress.toLowerCase().includes(q) ||
        item.snippet.toLowerCase().includes(q) ||
        item.classification.category.toLowerCase().includes(q)
      );
    })
    .slice(0, 50);

  return matches;
}
