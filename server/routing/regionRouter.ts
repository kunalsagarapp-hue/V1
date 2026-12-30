export type VarkyroRegionCode =
  | 'us-east-1'
  | 'eu-west-1'
  | 'ap-south-1'
  | 'ap-northeast-1'
  | 'sa-east-1';

export type RegionTransportName =
  | 'Resend'
  | 'Brevo'
  | 'SMTP'
  | 'SES'
  | 'SendGrid'
  | 'Mailgun'
  | 'Postmark'
  | 'SparkPost'
  | 'Sandbox';

export interface RegionMetadata {
  code: VarkyroRegionCode;
  name: string;
  residencyZone: 'US' | 'EU' | 'APAC' | 'SA';
  endpointHost: string;
  supportedTransports: RegionTransportName[];
}

export const REGION_CATALOG: Record<VarkyroRegionCode, RegionMetadata> = {
  'us-east-1': {
    code: 'us-east-1',
    name: 'North America (Virginia)',
    residencyZone: 'US',
    endpointHost: 'use1.mmd.varkyro.net',
    supportedTransports: ['SMTP', 'Resend', 'SES', 'SendGrid', 'Mailgun', 'Postmark', 'SparkPost', 'Brevo', 'Sandbox'],
  },
  'eu-west-1': {
    code: 'eu-west-1',
    name: 'Europe West (Ireland / GDPR Residency)',
    residencyZone: 'EU',
    endpointHost: 'euw1.mmd.varkyro.net',
    supportedTransports: ['Brevo', 'SMTP', 'SES', 'Mailgun', 'SparkPost', 'Resend', 'Sandbox'],
  },
  'ap-south-1': {
    code: 'ap-south-1',
    name: 'Asia Pacific South (Mumbai)',
    residencyZone: 'APAC',
    endpointHost: 'aps1.mmd.varkyro.net',
    supportedTransports: ['SMTP', 'SES', 'Resend', 'Brevo', 'SendGrid', 'Sandbox'],
  },
  'ap-northeast-1': {
    code: 'ap-northeast-1',
    name: 'Asia Pacific Northeast (Tokyo)',
    residencyZone: 'APAC',
    endpointHost: 'apne1.mmd.varkyro.net',
    supportedTransports: ['SMTP', 'SES', 'Resend', 'Brevo', 'Sandbox'],
  },
  'sa-east-1': {
    code: 'sa-east-1',
    name: 'South America (Sao Paulo)',
    residencyZone: 'SA',
    endpointHost: 'sae1.mmd.varkyro.net',
    supportedTransports: ['SMTP', 'SES', 'Resend', 'Brevo', 'Sandbox'],
  },
};

const REGION_FAILOVER_ORDER: Record<VarkyroRegionCode, VarkyroRegionCode[]> = {
  'us-east-1': ['us-east-1', 'sa-east-1', 'eu-west-1', 'ap-northeast-1'],
  'eu-west-1': ['eu-west-1', 'us-east-1', 'ap-south-1'],
  'ap-south-1': ['ap-south-1', 'ap-northeast-1', 'eu-west-1', 'us-east-1'],
  'ap-northeast-1': ['ap-northeast-1', 'ap-south-1', 'us-east-1', 'eu-west-1'],
  'sa-east-1': ['sa-east-1', 'us-east-1', 'eu-west-1'],
};

export interface RegionRoutingDecision {
  requestedRegion: string;
  resolvedRegion: VarkyroRegionCode;
  residencyZone: RegionMetadata['residencyZone'];
  endpointHost: string;
  strictResidency: boolean;
  fallbackApplied: boolean;
  preferredTransport: RegionTransportName;
  note: string;
  decidedAtIso: string;
}

export function isSupportedRegion(region: string): region is VarkyroRegionCode {
  return Object.prototype.hasOwnProperty.call(REGION_CATALOG, region);
}

export function resolveRegionRoute(params: {
  requestedRegion?: string;
  strictResidency?: boolean;
  availableProvider: RegionTransportName;
}): RegionRoutingDecision {
  const raw = (params.requestedRegion || 'ap-northeast-1').trim().toLowerCase();
  const valid = isSupportedRegion(raw);
  const strictResidency = Boolean(params.strictResidency);

  const resolvedRegion: VarkyroRegionCode = valid ? raw : 'ap-northeast-1';
  const meta = REGION_CATALOG[resolvedRegion];

  const fallbackApplied = !valid;
  let note = `Routed via ${meta.code} (${meta.endpointHost}) using ${params.availableProvider}.`;
  if (strictResidency) {
    note = `Strict ${meta.residencyZone} residency active on ${meta.code} (${meta.endpointHost}). Cross-zone failover prohibited.`;
  } else if (fallbackApplied) {
    note = `Unrecognized region "${raw}" defaulted to ${meta.code} (${meta.endpointHost}).`;
  }

  return {
    requestedRegion: raw,
    resolvedRegion,
    residencyZone: meta.residencyZone,
    endpointHost: meta.endpointHost,
    strictResidency,
    fallbackApplied,
    preferredTransport: params.availableProvider,
    note,
    decidedAtIso: new Date().toISOString(),
  };
}

/**
 * Health-aware regional failover that strictly enforces residency zones when strictResidency=true.
 */
export function resolveRegionFailoverRoute(params: {
  requestedRegion: string;
  strictResidency?: boolean;
  availableProvider: RegionTransportName;
  unhealthyRegions?: ReadonlySet<VarkyroRegionCode>;
}): RegionRoutingDecision & { residencyBlocked: boolean } {
  const base = resolveRegionRoute(params);
  const unhealthy = params.unhealthyRegions || new Set<VarkyroRegionCode>();
  if (!unhealthy.has(base.resolvedRegion)) {
    return { ...base, residencyBlocked: false };
  }

  const primaryZone = REGION_CATALOG[base.resolvedRegion].residencyZone;
  const candidates = REGION_FAILOVER_ORDER[base.resolvedRegion] || [base.resolvedRegion];
  for (const candidate of candidates) {
    if (unhealthy.has(candidate)) continue;
    const candidateZone = REGION_CATALOG[candidate].residencyZone;
    if (params.strictResidency && candidateZone !== primaryZone) {
      continue;
    }
    const meta = REGION_CATALOG[candidate];
    return {
      requestedRegion: base.requestedRegion,
      resolvedRegion: candidate,
      residencyZone: meta.residencyZone,
      endpointHost: meta.endpointHost,
      strictResidency: Boolean(params.strictResidency),
      fallbackApplied: candidate !== base.resolvedRegion,
      preferredTransport: params.availableProvider,
      note: `Failed over from unhealthy ${base.resolvedRegion} to healthy ${candidate} (${meta.endpointHost}) within allowed residency policy.`,
      decidedAtIso: new Date().toISOString(),
      residencyBlocked: false,
    };
  }

  return {
    ...base,
    note: params.strictResidency
      ? `Primary region ${base.resolvedRegion} is unhealthy and strict ${primaryZone} residency blocks cross-zone failover.`
      : `All candidate regions are currently unhealthy.`,
    residencyBlocked: Boolean(params.strictResidency),
  };
}
