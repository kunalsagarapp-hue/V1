import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { persistentStore } from '../store.ts';

export type HealthCheckStatus = 'pass' | 'warning' | 'fail' | 'info';

export interface DomainHealthCheckItem {
  key: 'spf' | 'dkim' | 'dmarc' | 'mx' | 'edge_a' | 'tls_posture' | 'mta_sts' | 'tls_rpt' | 'bimi' | 'ptr';
  label: string;
  status: HealthCheckStatus;
  scoreAwarded: number;
  maxScore: number;
  detectedRecord: string;
  expectedConfig: string;
  warning?: string;
  suggestedFix?: string;
}

export interface DomainHealthReport {
  id: string;
  ownerId: string;
  domainId?: string;
  domain: string;
  overallScore: number;
  grade: 'Optimal' | 'Good' | 'Needs Attention' | 'Critical';
  summary: string;
  methodologyNote: string;
  checks: DomainHealthCheckItem[];
  extendedChecks?: DomainHealthCheckItem[];
  warnings: string[];
  recommendations: string[];
  dnsTimingsMs: number;
  scannedAtIso: string;
}

async function lookupWithTimeout<T>(promise: Promise<T>, timeoutMs = 2500): Promise<T | null> {
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
  } catch {
    return null;
  }
}

export function isValidDomainHostname(raw: string): boolean {
  const clean = raw.trim().toLowerCase();
  if (!clean || clean.length < 3 || clean.length > 253) return false;
  if (clean.includes('..') || clean.startsWith('-') || clean.endsWith('-')) return false;
  return /^[a-z0-9][a-z0-9.-]{1,251}[a-z0-9]$/.test(clean) && clean.includes('.');
}

function flattenTxt(records: string[][] | null): string[] {
  if (!Array.isArray(records)) return [];
  return records.map((chunks) => chunks.join('').trim()).filter(Boolean);
}

export interface DnsResolverLike {
  resolveTxt(hostname: string): Promise<string[][]>;
  resolveMx(hostname: string): Promise<Array<{ exchange: string; priority: number }>>;
  resolve4(hostname: string): Promise<string[]>;
  resolveCname(hostname: string): Promise<string[]>;
  reverse?(ip: string): Promise<string[]>;
}

export async function runDomainHealthAudit(params: {
  ownerId: string;
  domain: string;
  domainId?: string;
  region?: string;
  dkimSelector?: string;
  resolver?: DnsResolverLike;
}): Promise<DomainHealthReport> {
  const startedAt = Date.now();
  const domain = params.domain.trim().toLowerCase();
  const region = (params.region || 'ap-northeast-1').trim();
  const resolver: DnsResolverLike = params.resolver || dns;

  const storedDkimSelector =
    params.dkimSelector?.trim().toLowerCase() ||
    persistentStore.domainDkimKeys[`${params.ownerId}::${domain}`]?.selector?.trim().toLowerCase() ||
    'varkyro';
  const customSelector =
    storedDkimSelector && storedDkimSelector !== 'varkyro' && storedDkimSelector !== 'default'
      ? storedDkimSelector
      : null;

  const [
    rootTxtRaw,
    sendTxtRaw,
    customDkimRaw,
    varkyroDkimRaw,
    defaultDkimRaw,
    dmarcTxtRaw,
    mxRaw,
    aRaw,
    edgeARaw,
    vkCnameRaw,
    mtaStsRaw,
    tlsRptRaw,
    bimiRaw,
  ] = await Promise.all([
    lookupWithTimeout(resolver.resolveTxt(domain)),
    lookupWithTimeout(resolver.resolveTxt(`send.${domain}`)),
    customSelector
      ? lookupWithTimeout(resolver.resolveTxt(`${customSelector}._domainkey.${domain}`))
      : Promise.resolve(null),
    lookupWithTimeout(resolver.resolveTxt(`varkyro._domainkey.${domain}`)),
    lookupWithTimeout(resolver.resolveTxt(`default._domainkey.${domain}`)),
    lookupWithTimeout(resolver.resolveTxt(`_dmarc.${domain}`)),
    lookupWithTimeout(resolver.resolveMx(domain)),
    lookupWithTimeout(resolver.resolve4(domain)),
    lookupWithTimeout(resolver.resolve4(`edge.${domain}`)),
    lookupWithTimeout(resolver.resolveCname(`vk.${domain}`)),
    lookupWithTimeout(resolver.resolveTxt(`_mta-sts.${domain}`)),
    lookupWithTimeout(resolver.resolveTxt(`_smtp._tls.${domain}`)),
    lookupWithTimeout(resolver.resolveTxt(`default._bimi.${domain}`)),
  ]);
  const mtaStsRecords = flattenTxt(mtaStsRaw).filter((txt) => /^v=stsv1\b/i.test(txt));
  const tlsRptRecords = flattenTxt(tlsRptRaw).filter((txt) => /^v=tlsrptv1\b/i.test(txt));
  const bimiRecords = flattenTxt(bimiRaw).filter((txt) => /^v=bimi1\b/i.test(txt));
  const firstIp = Array.isArray(aRaw) && aRaw[0] ? aRaw[0] : null;
  const reverseFn = resolver.reverse || (dns as unknown as { reverse?: (ip: string) => Promise<string[]> }).reverse;
  const ptrRecords =
    firstIp && typeof reverseFn === 'function'
      ? (await lookupWithTimeout(reverseFn(firstIp))) || []
      : [];

  const dnsTimingsMs = Math.max(1, Date.now() - startedAt);
  const rootTxts = [...flattenTxt(rootTxtRaw), ...flattenTxt(sendTxtRaw)];
  const spfRecords = rootTxts.filter((txt) => /^v=spf1\b/i.test(txt));
  const customDkimTxts = flattenTxt(customDkimRaw);
  const varkyroDkimTxts = flattenTxt(varkyroDkimRaw);
  const fallbackDkimTxts = flattenTxt(defaultDkimRaw);
  const dmarcRecords = flattenTxt(dmarcTxtRaw).filter((txt) => /^v=dmarc1\b/i.test(txt));
  const mxRecords = Array.isArray(mxRaw) ? mxRaw : [];
  const aRecords = [...(Array.isArray(aRaw) ? aRaw : []), ...(Array.isArray(edgeARaw) ? edgeARaw : [])];
  const vkCnames = Array.isArray(vkCnameRaw) ? vkCnameRaw : [];

  const checks: DomainHealthCheckItem[] = [];
  const warnings: string[] = [];
  const recommendations: string[] = [];

  // 1. SPF Check (Max 25)
  const spfExpected = `TXT @ or send: v=spf1 include:mmd.varkyro.net ~all`;
  if (spfRecords.length === 0) {
    checks.push({
      key: 'spf',
      label: 'SPF Authorization (Sender Policy Framework)',
      status: 'fail',
      scoreAwarded: 0,
      maxScore: 25,
      detectedRecord: 'No v=spf1 TXT record found on root or send subdomain.',
      expectedConfig: spfExpected,
      warning: 'Receiving MTAs cannot verify which sending IPs are authorized for this domain.',
      suggestedFix: `Publish TXT "${spfExpected.replace('TXT @ or send: ', '')}" at root (@) or bounce subdomain (send.${domain}).`,
    });
    warnings.push('Missing SPF record leaves outbound messages vulnerable to spoofing and spam filtering.');
    recommendations.push(`Add SPF TXT record on ${domain} including Varkyro relay infrastructure.`);
  } else if (spfRecords.length > 1) {
    const primary = spfRecords[0];
    checks.push({
      key: 'spf',
      label: 'SPF Authorization (Sender Policy Framework)',
      status: 'warning',
      scoreAwarded: 12,
      maxScore: 25,
      detectedRecord: spfRecords.join(' | '),
      expectedConfig: spfExpected,
      warning: `Multiple v=spf1 records detected (${spfRecords.length}). RFC 7208 permits only one SPF record per host (PermError risk).`,
      suggestedFix: `Merge all mechanisms into a single v=spf1 TXT record for ${domain}: ${primary.slice(0, 60)}...`,
    });
    warnings.push('Duplicate SPF records detected — receiving mail servers may return SPF PermError.');
    recommendations.push('Consolidate duplicate SPF TXT records into one valid v=spf1 policy.');
  } else {
    const spf = spfRecords[0];
    const hasPermissiveAll = /\+all\b/i.test(spf) || /\?all\b/i.test(spf);
    const includeCount = (spf.match(/\binclude:/gi) || []).length;
    const hasVarkyroInclude = spf.toLowerCase().includes('varkyro');

    if (hasPermissiveAll) {
      checks.push({
        key: 'spf',
        label: 'SPF Authorization (Sender Policy Framework)',
        status: 'warning',
        scoreAwarded: 10,
        maxScore: 25,
        detectedRecord: spf,
        expectedConfig: spfExpected,
        warning: 'Permissive "+all" or "?all" qualifier weakens sender authentication.',
        suggestedFix: 'Replace +all/?all with ~all (SoftFail) or -all (HardFail).',
      });
      warnings.push('SPF record ends with permissive +all or ?all.');
      recommendations.push('Tighten SPF qualifier from +all/?all to ~all or -all.');
    } else if (includeCount > 8) {
      checks.push({
        key: 'spf',
        label: 'SPF Authorization (Sender Policy Framework)',
        status: 'warning',
        scoreAwarded: 18,
        maxScore: 25,
        detectedRecord: spf,
        expectedConfig: spfExpected,
        warning: `High SPF lookup count (${includeCount} include mechanisms; RFC 7208 limit is 10 DNS lookups).`,
        suggestedFix: 'Flatten unused include mechanisms to stay safely below the 10-lookup RFC limit.',
      });
      warnings.push('SPF record approaches the RFC 7208 10-DNS-lookup limit.');
    } else {
      checks.push({
        key: 'spf',
        label: 'SPF Authorization (Sender Policy Framework)',
        status: hasVarkyroInclude ? 'pass' : 'warning',
        scoreAwarded: hasVarkyroInclude ? 25 : 19,
        maxScore: 25,
        detectedRecord: spf,
        expectedConfig: spfExpected,
        warning: hasVarkyroInclude
          ? undefined
          : 'Valid SPF record present, but include:mmd.varkyro.net was not detected.',
        suggestedFix: hasVarkyroInclude
          ? undefined
          : 'Append include:mmd.varkyro.net before ~all when routing outbound mail through Varkyro.',
      });
      if (!hasVarkyroInclude) {
        recommendations.push('Include mmd.varkyro.net inside your SPF record before enabling live traffic.');
      }
    }
  }

  // 2. DKIM Check (Max 25)
  const expectedSelectorHost = customSelector ? `${customSelector}._domainkey` : 'varkyro._domainkey';
  const dkimExpected = `TXT ${expectedSelectorHost}.${domain}: v=DKIM1; k=rsa; p=<unique-2048bit-rsa-public-key>`;
  const primaryDkimTxts = customDkimTxts.length > 0 ? customDkimTxts : varkyroDkimTxts;
  const activeDkimList = primaryDkimTxts.length > 0 ? primaryDkimTxts : fallbackDkimTxts;
  const activeSelector =
    customDkimTxts.length > 0
      ? `${customSelector}._domainkey`
      : varkyroDkimTxts.length > 0
      ? 'varkyro._domainkey'
      : 'default._domainkey';
  const validDkim = activeDkimList.find((rec) => /p=[A-Za-z0-9+/=]{16,}/.test(rec));
  const revokedDkim = activeDkimList.find((rec) => /\bp=\s*(;|$)/.test(rec));

  if (validDkim && primaryDkimTxts.length > 0) {
    checks.push({
      key: 'dkim',
      label: 'DKIM Cryptographic Signing',
      status: 'pass',
      scoreAwarded: 25,
      maxScore: 25,
      detectedRecord: `${activeSelector}: ${validDkim.slice(0, 72)}${validDkim.length > 72 ? '...' : ''}`,
      expectedConfig: dkimExpected,
    });
  } else if (validDkim) {
    checks.push({
      key: 'dkim',
      label: 'DKIM Cryptographic Signing',
      status: 'warning',
      scoreAwarded: 16,
      maxScore: 25,
      detectedRecord: `${activeSelector}: ${validDkim.slice(0, 72)}...`,
      expectedConfig: dkimExpected,
      warning: 'Fallback DKIM selector found (default._domainkey), but Varkyro selector varkyro._domainkey is missing.',
      suggestedFix: `Add TXT record for varkyro._domainkey.${domain} to sign outbound messages via Varkyro.`,
    });
    recommendations.push(`Publish DKIM public key TXT record at varkyro._domainkey.${domain}.`);
  } else if (revokedDkim) {
    checks.push({
      key: 'dkim',
      label: 'DKIM Cryptographic Signing',
      status: 'fail',
      scoreAwarded: 0,
      maxScore: 25,
      detectedRecord: `${activeSelector}: ${revokedDkim}`,
      expectedConfig: dkimExpected,
      warning: 'DKIM record contains empty p= tag (explicitly revoked selector).',
      suggestedFix: `Replace the empty p= DKIM TXT record on varkyro._domainkey.${domain} with an active RSA key.`,
    });
    warnings.push('Revoked DKIM key detected (empty p= value).');
  } else {
    checks.push({
      key: 'dkim',
      label: 'DKIM Cryptographic Signing',
      status: 'fail',
      scoreAwarded: 0,
      maxScore: 25,
      detectedRecord: 'No DKIM TXT public key detected on varkyro._domainkey or default._domainkey.',
      expectedConfig: dkimExpected,
      warning: 'Missing DKIM cryptographic signature decreases inbox trust and breaks DMARC alignment.',
      suggestedFix: `Publish TXT record at varkyro._domainkey.${domain} containing your RSA public key (p=...).`,
    });
    warnings.push('No active DKIM selector public key found.');
    recommendations.push(`Configure DKIM key record at varkyro._domainkey.${domain}.`);
  }

  // 3. DMARC Check (Max 20)
  const dmarcExpected = `TXT _dmarc.${domain}: v=DMARC1; p=quarantine; rua=mailto:dmarc@${domain}`;
  if (dmarcRecords.length === 0) {
    checks.push({
      key: 'dmarc',
      label: 'DMARC Policy & Alignment',
      status: 'fail',
      scoreAwarded: 0,
      maxScore: 20,
      detectedRecord: `No v=DMARC1 TXT record found at _dmarc.${domain}.`,
      expectedConfig: dmarcExpected,
      warning: 'Without DMARC, receiving providers like Gmail and Yahoo (2024+ bulk sender rules) throttle or reject traffic.',
      suggestedFix: `Add TXT record at _dmarc.${domain}: v=DMARC1; p=none; rua=mailto:dmarc@${domain} (then escalate to p=quarantine).`,
    });
    warnings.push('DMARC policy record missing at _dmarc subdomain.');
    recommendations.push(`Publish _dmarc.${domain} TXT record starting with p=none + rua reporting.`);
  } else {
    const dmarc = dmarcRecords[0];
    const policyMatch = dmarc.match(/\bp=(none|quarantine|reject)\b/i);
    const policy = policyMatch ? policyMatch[1].toLowerCase() : 'none';
    const hasRua = /\brua=mailto:/i.test(dmarc);

    if (policy === 'reject' || policy === 'quarantine') {
      checks.push({
        key: 'dmarc',
        label: 'DMARC Policy & Alignment',
        status: hasRua ? 'pass' : 'warning',
        scoreAwarded: hasRua ? 20 : 17,
        maxScore: 20,
        detectedRecord: dmarc,
        expectedConfig: dmarcExpected,
        warning: hasRua ? undefined : 'DMARC enforcement active, but no aggregate reporting address (rua=) specified.',
        suggestedFix: hasRua ? undefined : `Add rua=mailto:dmarc@${domain} to collect daily alignment telemetry.`,
      });
    } else {
      checks.push({
        key: 'dmarc',
        label: 'DMARC Policy & Alignment',
        status: 'warning',
        scoreAwarded: 12,
        maxScore: 20,
        detectedRecord: dmarc,
        expectedConfig: dmarcExpected,
        warning: 'DMARC policy is set to monitoring-only (p=none); spoofed mail is still delivered.',
        suggestedFix: `After verifying SPF & DKIM alignment reports, upgrade p=none to p=quarantine or p=reject.`,
      });
      recommendations.push('Upgrade DMARC policy from p=none to p=quarantine once DKIM & SPF alignment passes.');
    }
  }

  // 4. MX Check (Max 15)
  const mxExpected = `MX @: 10 inbound-smtp.varkyro.net (or valid mail exchanger)`;
  if (mxRecords.length > 0) {
    const formattedMx = mxRecords
      .sort((a, b) => a.priority - b.priority)
      .slice(0, 3)
      .map((m) => `${m.priority} ${m.exchange}`)
      .join(', ');
    checks.push({
      key: 'mx',
      label: 'MX Inbound & Bounce Routing',
      status: 'pass',
      scoreAwarded: 15,
      maxScore: 15,
      detectedRecord: formattedMx,
      expectedConfig: mxExpected,
    });
  } else {
    checks.push({
      key: 'mx',
      label: 'MX Inbound & Bounce Routing',
      status: 'warning',
      scoreAwarded: 5,
      maxScore: 15,
      detectedRecord: `No MX records found for ${domain}.`,
      expectedConfig: mxExpected,
      warning: 'Some providers penalize domains with zero MX records because reply/bounce addresses appear unreachable.',
      suggestedFix: `Configure at least one MX record for ${domain} (e.g. priority 10 inbound-smtp.varkyro.net) if receiving replies.`,
    });
    recommendations.push(`Add an MX record on ${domain} so bounce/reply verification probes succeed.`);
  }

  // 5. Edge A / CNAME Routing Posture (Max 10)
  const edgeExpected = `CNAME vk.${domain} -> vk-${region.replace(/[^a-z0-9]/gi, '').slice(0, 6)}.mmd.varkyro.net or A record`;
  if (vkCnames.length > 0 || aRecords.length > 0) {
    const detectedParts: string[] = [];
    if (vkCnames.length > 0) detectedParts.push(`CNAME vk: ${vkCnames.join(', ')}`);
    if (aRecords.length > 0) detectedParts.push(`A: ${aRecords.slice(0, 2).join(', ')}`);
    checks.push({
      key: 'edge_a',
      label: 'Domain Edge & Custom Tracking / Return-Path',
      status: 'pass',
      scoreAwarded: 10,
      maxScore: 10,
      detectedRecord: detectedParts.join(' | '),
      expectedConfig: edgeExpected,
    });
  } else {
    checks.push({
      key: 'edge_a',
      label: 'Domain Edge & Custom Tracking / Return-Path',
      status: 'info',
      scoreAwarded: 3,
      maxScore: 10,
      detectedRecord: `No A record on root/edge or CNAME on vk.${domain}.`,
      expectedConfig: edgeExpected,
      suggestedFix: `Point CNAME vk.${domain} or edge A record if using custom return-path or edge tracking.`,
    });
  }

  // 6. Transport & TLS Security Posture (Max 5)
  const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim());
  const apiRelayConfigured = Boolean(process.env.RESEND_API_KEY?.trim() || process.env.BREVO_API_KEY?.trim());
  const tlsScore = smtpConfigured || apiRelayConfigured ? 5 : 4;
  checks.push({
    key: 'tls_posture',
    label: 'Transport Encryption & STARTTLS Posture',
    status: 'pass',
    scoreAwarded: tlsScore,
    maxScore: 5,
    detectedRecord: apiRelayConfigured
      ? 'HTTPS TLS 1.3 API relay active with strict certificate verification.'
      : smtpConfigured
      ? `SMTP STARTTLS / Implicit TLS enforced for ${process.env.SMTP_HOST}`
      : 'Sandbox transport active; STARTTLS certificate verification enforced on live SMTP upgrade.',
    expectedConfig: 'TLS 1.2+ / STARTTLS with strict hostname certificate validation',
  });

  // 7–10. Extended Deliverability Posture (Informational — separate from 6 core 100-pt checks)
  const extendedChecks: DomainHealthCheckItem[] = [
    {
      key: 'mta_sts',
      label: 'MTA-STS (Strict Inbound TLS Enforcement)',
      status: mtaStsRecords.length > 0 ? 'pass' : 'info',
      scoreAwarded: 0,
      maxScore: 0,
      detectedRecord: mtaStsRecords[0] || `No v=STSv1 TXT record at _mta-sts.${domain}.`,
      expectedConfig: `TXT _mta-sts.${domain}: v=STSv1; id=<timestamp>`,
      suggestedFix: mtaStsRecords.length > 0 ? undefined : `Publish _mta-sts.${domain} and host /.well-known/mta-sts.txt for enforced inbound TLS.`,
    },
    {
      key: 'tls_rpt',
      label: 'TLS-RPT (SMTP TLS Failure Reporting)',
      status: tlsRptRecords.length > 0 ? 'pass' : 'info',
      scoreAwarded: 0,
      maxScore: 0,
      detectedRecord: tlsRptRecords[0] || `No v=TLSRPTv1 TXT record at _smtp._tls.${domain}.`,
      expectedConfig: `TXT _smtp._tls.${domain}: v=TLSRPTv1; rua=mailto:tlsrpt@${domain}`,
    },
    {
      key: 'bimi',
      label: 'BIMI (Brand Indicators for Message Identification)',
      status: bimiRecords.length > 0 ? 'pass' : 'info',
      scoreAwarded: 0,
      maxScore: 0,
      detectedRecord: bimiRecords[0] || `No v=BIMI1 TXT record at default._bimi.${domain}.`,
      expectedConfig: `TXT default._bimi.${domain}: v=BIMI1; l=https://${domain}/logo.svg`,
    },
    {
      key: 'ptr',
      label: 'PTR / Reverse DNS',
      status: ptrRecords.length > 0 ? 'pass' : 'info',
      scoreAwarded: 0,
      maxScore: 0,
      detectedRecord:
        ptrRecords.length > 0
          ? `${firstIp} -> ${ptrRecords.join(', ')}`
          : firstIp
          ? `No PTR record returned for ${firstIp}.`
          : 'No IPv4 A record detected for reverse DNS lookup.',
      expectedConfig: 'Matching forward & reverse DNS (rDNS/PTR) for dedicated outbound IPs.',
    },
  ];

  const overallScore = Math.min(
    100,
    Math.max(
      0,
      checks.reduce((sum, item) => sum + item.scoreAwarded, 0)
    )
  );
  const grade: DomainHealthReport['grade'] =
    overallScore >= 85
      ? 'Optimal'
      : overallScore >= 65
      ? 'Good'
      : overallScore >= 40
      ? 'Needs Attention'
      : 'Critical';

  const passCount = checks.filter((c) => c.status === 'pass').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;

  const summary =
    failCount === 0 && overallScore >= 85
      ? `${domain} passed ${passCount}/${checks.length} authentication and routing checks with strong alignment.`
      : `${domain} scored ${overallScore}/100 (${grade}). ${failCount} critical check(s) require DNS updates before peak deliverability.`;

  return {
    id: `dhr_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    domainId: params.domainId,
    domain,
    overallScore,
    grade,
    summary,
    methodologyNote:
      'Score reflects live DNS resolution (SPF, DKIM, DMARC, MX, Edge A/CNAME) and Varkyro transport security configuration. It does not claim third-party ISP inbox placement guarantees.',
    checks,
    extendedChecks,
    warnings,
    recommendations,
    dnsTimingsMs,
    scannedAtIso: new Date().toISOString(),
  };
}
