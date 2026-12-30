import crypto from 'node:crypto';
import {
  EMAIL_PROVIDER_IDS,
  PROVIDER_COST_PER_1K_USD,
  PROVIDER_DISPLAY_NAMES,
  dispatchEmailByProvider,
  getEmailProvidersCatalog,
  isEmailProviderConfigured,
  type EmailDispatchPayload,
  type EmailDispatchResult,
  type EmailErrorClass,
  type EmailProviderId,
} from '../providers/emailAdapter.ts';
import { resolveRegionRoute } from './regionRouter.ts';
import { alertAdminsDeduplicated } from '../services/autoEmailEngine.ts';
import {
  persistentStore,
  persistStoreSoon,
  type EmailRoutingMode,
  type ServerEmailRoutingConfig,
  type ServerProviderHealthMetric,
  type ServerRoutingDecisionLog,
} from '../store.ts';

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60_000;
const MAX_ROUTING_DECISIONS = 500;
const MAX_IDEMPOTENCY_ENTRIES = 2000;

const FAILOVER_SAFE_ERRORS: ReadonlySet<EmailErrorClass> = new Set([
  'quota_exhausted',
  'rate_limited',
  'auth_error',
  'network_pre_accept',
  'provider_5xx',
  'not_configured',
]);

export interface IntelligentRoutingRequest {
  ownerId: string;
  payload: EmailDispatchPayload;
  idempotencyKey?: string;
  forceSandbox?: boolean;
  /** Optional injection hook for deterministic unit tests */
  sendFn?: (
    providerId: EmailProviderId,
    payload: EmailDispatchPayload
  ) => Promise<EmailDispatchResult>;
}

export interface IntelligentRoutingResult extends EmailDispatchResult {
  routingDecisionId: string;
  routingMode: EmailRoutingMode | 'sandbox';
  attemptedProviders: string[];
  skippedProviders: Array<{ provider: string; reason: string }>;
  duplicateBlocked?: boolean;
}

export function getDefaultEmailRoutingConfig(ownerId: string): ServerEmailRoutingConfig {
  return {
    ownerId,
    mode: 'auto',
    preferredProvider: 'smtp',
    secondaryProvider: 'resend',
    fallbackOrder: ['smtp', 'ses', 'brevo', 'resend', 'sendgrid', 'mailgun', 'postmark', 'sparkpost'],
    allowVarkyroMta: true,
    providerDailyLimits: {},
    updatedAtIso: new Date().toISOString(),
  };
}

export function getEmailRoutingConfig(ownerId: string): ServerEmailRoutingConfig {
  const existing = persistentStore.emailRoutingConfigs[ownerId];
  if (existing) return existing;
  return getDefaultEmailRoutingConfig(ownerId);
}

export function updateEmailRoutingConfig(
  ownerId: string,
  patch: Partial<Omit<ServerEmailRoutingConfig, 'ownerId' | 'updatedAtIso'>>
): ServerEmailRoutingConfig {
  const current = getEmailRoutingConfig(ownerId);
  const validIds = new Set<string>(EMAIL_PROVIDER_IDS);
  const allowedModes = new Set<EmailRoutingMode>(['auto', 'health_aware', 'cost_aware', 'manual']);

  const mode = patch.mode && allowedModes.has(patch.mode) ? patch.mode : current.mode;
  const preferredProvider =
    patch.preferredProvider && validIds.has(patch.preferredProvider)
      ? patch.preferredProvider
      : current.preferredProvider;
  const secondaryProvider =
    patch.secondaryProvider === undefined
      ? current.secondaryProvider
      : patch.secondaryProvider && validIds.has(patch.secondaryProvider)
      ? patch.secondaryProvider
      : undefined;

  const fallbackOrder = Array.isArray(patch.fallbackOrder)
    ? Array.from(
        new Set(patch.fallbackOrder.filter((id): id is EmailProviderId => validIds.has(String(id))))
      )
    : current.fallbackOrder;

  const providerDailyLimits: Partial<Record<EmailProviderId, number>> = {
    ...(current.providerDailyLimits || {}),
  };
  if (patch.providerDailyLimits && typeof patch.providerDailyLimits === 'object') {
    for (const [k, v] of Object.entries(patch.providerDailyLimits)) {
      if (!validIds.has(k)) continue;
      const num = Number(v);
      if (Number.isFinite(num) && num >= 0) {
        providerDailyLimits[k as EmailProviderId] = Math.floor(num);
      } else if (v === null || v === undefined) {
        delete providerDailyLimits[k as EmailProviderId];
      }
    }
  }

  const next: ServerEmailRoutingConfig = {
    ownerId,
    mode,
    preferredProvider,
    secondaryProvider,
    fallbackOrder: fallbackOrder.length > 0 ? fallbackOrder : current.fallbackOrder,
    allowVarkyroMta:
      typeof patch.allowVarkyroMta === 'boolean' ? patch.allowVarkyroMta : current.allowVarkyroMta,
    providerDailyLimits,
    updatedAtIso: new Date().toISOString(),
  };

  persistentStore.emailRoutingConfigs[ownerId] = next;
  persistStoreSoon();
  return next;
}

function metricKey(category: 'email' | 'whatsapp' | 'sms', providerId: string): string {
  return `${category}:${providerId}`;
}

export function getProviderHealthMetric(
  category: 'email' | 'whatsapp' | 'sms',
  providerId: string
): ServerProviderHealthMetric {
  const key = metricKey(category, providerId);
  const existing = persistentStore.providerHealthMetrics[key];
  if (existing) return existing;
  return {
    providerId,
    category,
    attempts: 0,
    successes: 0,
    failures: 0,
    ambiguousTimeouts: 0,
    quotaExhaustedCount: 0,
    consecutiveFailures: 0,
    avgLatencyMs: 0,
  };
}

export function recordProviderOutcome(params: {
  category: 'email' | 'whatsapp' | 'sms';
  providerId: string;
  success: boolean;
  latencyMs: number;
  errorClass?: string;
  errorMessage?: string;
}): ServerProviderHealthMetric {
  const key = metricKey(params.category, params.providerId);
  const current = getProviderHealthMetric(params.category, params.providerId);
  const nowIso = new Date().toISOString();

  const attempts = current.attempts + 1;
  const successes = current.successes + (params.success ? 1 : 0);
  const failures = current.failures + (params.success ? 0 : 1);
  const ambiguousTimeouts =
    current.ambiguousTimeouts + (params.errorClass === 'ambiguous_timeout' ? 1 : 0);
  const quotaExhaustedCount =
    current.quotaExhaustedCount + (params.errorClass === 'quota_exhausted' ? 1 : 0);
  const consecutiveFailures = params.success ? 0 : current.consecutiveFailures + 1;
  const avgLatencyMs =
    current.attempts === 0
      ? Math.round(params.latencyMs)
      : Math.round((current.avgLatencyMs * current.attempts + params.latencyMs) / attempts);

  let circuitOpenUntilIso = current.circuitOpenUntilIso;
  if (params.success) {
    circuitOpenUntilIso = undefined;
  } else if (
    consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD &&
    params.errorClass !== 'permanent_reject'
  ) {
    circuitOpenUntilIso = new Date(Date.now() + CIRCUIT_COOLDOWN_MS).toISOString();
  }

  const next: ServerProviderHealthMetric = {
    providerId: params.providerId,
    category: params.category,
    attempts,
    successes,
    failures,
    ambiguousTimeouts,
    quotaExhaustedCount,
    consecutiveFailures,
    avgLatencyMs,
    lastError: params.success ? current.lastError : params.errorMessage?.slice(0, 180),
    lastErrorAtIso: params.success ? current.lastErrorAtIso : nowIso,
    lastSuccessAtIso: params.success ? nowIso : current.lastSuccessAtIso,
    circuitOpenUntilIso,
  };

  persistentStore.providerHealthMetrics[key] = next;
  persistStoreSoon();
  return next;
}

function isCircuitOpen(metric: ServerProviderHealthMetric): boolean {
  if (!metric.circuitOpenUntilIso) return false;
  return Date.parse(metric.circuitOpenUntilIso) > Date.now();
}

export function getProviderDailyUsageKey(
  ownerId: string,
  providerId: EmailProviderId,
  dateStr?: string
): string {
  const day = dateStr || new Date().toISOString().slice(0, 10);
  return `${ownerId}:${providerId}:${day}`;
}

export function incrementProviderDailyUsage(ownerId: string, providerId: EmailProviderId): number {
  const key = getProviderDailyUsageKey(ownerId, providerId);
  const current = Number(persistentStore.providerDailyUsage[key] || 0);
  const next = current + 1;
  persistentStore.providerDailyUsage[key] = next;
  // Prune entries older than 7 days to keep store compact
  const keys = Object.keys(persistentStore.providerDailyUsage);
  if (keys.length > 2000) {
    const cutoffDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    for (const k of keys) {
      const datePart = k.slice(k.lastIndexOf(':') + 1);
      if (/^\d{4}-\d{2}-\d{2}$/.test(datePart) && datePart < cutoffDate) {
        delete persistentStore.providerDailyUsage[k];
      }
    }
  }
  persistStoreSoon();
  return next;
}

export function countProviderEmailsToday(ownerId: string, providerId: EmailProviderId): number {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  const key = getProviderDailyUsageKey(ownerId, providerId, todayPrefix);
  const counterCount = Number(persistentStore.providerDailyUsage[key] || 0);
  const displayLower = PROVIDER_DISPLAY_NAMES[providerId].toLowerCase();
  const recordsCount = persistentStore.emailRecords.filter(
    (rec) =>
      rec.ownerId === ownerId &&
      rec.direction === 'sending' &&
      rec.createdAtIso.startsWith(todayPrefix) &&
      rec.provider.toLowerCase() === displayLower &&
      (rec.status === 'Sent' || rec.status === 'Delivered' || rec.status === 'Accepted')
  ).length;
  return Math.max(counterCount, recordsCount);
}

function appendRoutingDecision(entry: ServerRoutingDecisionLog): void {
  persistentStore.routingDecisions.unshift(entry);
  if (persistentStore.routingDecisions.length > MAX_ROUTING_DECISIONS) {
    persistentStore.routingDecisions.length = MAX_ROUTING_DECISIONS;
  }
  persistStoreSoon();
}

function pruneIdempotencyLedger(): void {
  const keys = Object.keys(persistentStore.dispatchIdempotencyLedger);
  if (keys.length <= MAX_IDEMPOTENCY_ENTRIES) return;
  const sorted = keys
    .map((k) => ({ k, ts: persistentStore.dispatchIdempotencyLedger[k]?.updatedAtIso || '' }))
    .sort((a, b) => a.ts.localeCompare(b.ts));
  const dropCount = keys.length - MAX_IDEMPOTENCY_ENTRIES;
  for (let i = 0; i < dropCount; i++) {
    delete persistentStore.dispatchIdempotencyLedger[sorted[i].k];
  }
}

export function selectCandidateProviders(
  config: ServerEmailRoutingConfig,
  ownerId: string,
  configuredCheck: (id: EmailProviderId) => boolean = isEmailProviderConfigured
): {
  candidates: EmailProviderId[];
  skipped: Array<{ provider: string; reason: string }>;
} {
  const skipped: Array<{ provider: string; reason: string }> = [];

  let ordered: EmailProviderId[] = [];
  if (config.mode === 'manual') {
    ordered = [config.preferredProvider];
  } else {
    const base = [
      config.preferredProvider,
      ...(config.secondaryProvider ? [config.secondaryProvider] : []),
      ...config.fallbackOrder,
      ...EMAIL_PROVIDER_IDS,
    ];
    ordered = Array.from(new Set(base));
  }

  const eligible: EmailProviderId[] = [];
  for (const id of ordered) {
    if (id === 'smtp' && !config.allowVarkyroMta) {
      skipped.push({ provider: id, reason: 'Varkyro MTA route disabled in routing policy.' });
      continue;
    }
    if (!configuredCheck(id)) {
      skipped.push({ provider: id, reason: 'Provider credentials are not configured.' });
      continue;
    }
    const metric = getProviderHealthMetric('email', id);
    if (isCircuitOpen(metric)) {
      skipped.push({
        provider: id,
        reason: `Circuit breaker open until ${metric.circuitOpenUntilIso}.`,
      });
      continue;
    }
    const dailyCap = config.providerDailyLimits?.[id];
    if (typeof dailyCap === 'number' && dailyCap > 0) {
      const usedToday = countProviderEmailsToday(ownerId, id);
      if (usedToday >= dailyCap) {
        skipped.push({
          provider: id,
          reason: `Daily cap reached (${usedToday}/${dailyCap}).`,
        });
        continue;
      }
    }
    eligible.push(id);
  }

  if (config.mode === 'cost_aware') {
    eligible.sort((a, b) => PROVIDER_COST_PER_1K_USD[a] - PROVIDER_COST_PER_1K_USD[b]);
  } else if (config.mode === 'health_aware') {
    eligible.sort((a, b) => {
      const ma = getProviderHealthMetric('email', a);
      const mb = getProviderHealthMetric('email', b);
      const rateA = ma.attempts > 0 ? ma.successes / ma.attempts : 0.95;
      const rateB = mb.attempts > 0 ? mb.successes / mb.attempts : 0.95;
      if (Math.abs(rateB - rateA) > 0.02) return rateB - rateA;
      return (ma.avgLatencyMs || 250) - (mb.avgLatencyMs || 250);
    });
  }

  return { candidates: eligible, skipped };
}

export async function dispatchEmailWithIntelligentRouting(
  req: IntelligentRoutingRequest
): Promise<IntelligentRoutingResult> {
  const started = Date.now();
  const decisionId = `rt_${crypto.randomUUID().slice(0, 12)}`;
  const config = getEmailRoutingConfig(req.ownerId);
  const nowIso = new Date().toISOString();

  // Explicit Sandbox path (e.g. Free plan sandbox-only restriction)
  if (req.forceSandbox) {
    const routing = resolveRegionRoute({
      requestedRegion: req.payload.region,
      strictResidency: req.payload.strictResidency,
      availableProvider: 'Sandbox',
    });
    appendRoutingDecision({
      id: decisionId,
      ownerId: req.ownerId,
      channel: 'email',
      idempotencyKey: req.idempotencyKey,
      mode: 'sandbox',
      selectedProvider: 'sandbox',
      attemptedProviders: ['sandbox'],
      skippedProviders: [],
      outcome: 'queued',
      latencyMs: 5,
      reason: 'Forced sandbox mode (plan restriction or explicit sandbox request).',
      createdAtIso: nowIso,
    });
    return {
      dispatched: true,
      configured: false,
      providerId: 'sandbox',
      providerName: 'Sandbox',
      status: 'Queued (Sandbox)',
      externalMessageId: `sbx_${crypto.randomUUID().slice(0, 12)}`,
      routing,
      latencyMs: 5,
      message: 'Recorded in Varkyro Sandbox log.',
      routingDecisionId: decisionId,
      routingMode: 'sandbox',
      attemptedProviders: ['sandbox'],
      skippedProviders: [],
    };
  }

  // Strict idempotency guard: prevent duplicate sends across retries or timeouts
  const idemKey = req.idempotencyKey ? `${req.ownerId}:email:${req.idempotencyKey.trim()}` : '';
  if (idemKey) {
    const existing = persistentStore.dispatchIdempotencyLedger[idemKey];
    if (existing) {
      if (existing.status === 'accepted' || existing.status === 'delivered' || existing.status === 'in_flight') {
        appendRoutingDecision({
          id: decisionId,
          ownerId: req.ownerId,
          channel: 'email',
          idempotencyKey: req.idempotencyKey,
          mode: config.mode,
          selectedProvider: existing.provider,
          attemptedProviders: [],
          skippedProviders: [],
          outcome: 'duplicate_blocked',
          latencyMs: 1,
          reason: `Idempotency key already ${existing.status} via ${existing.provider}; prevented duplicate send.`,
          createdAtIso: nowIso,
        });
        return {
          dispatched: existing.status === 'accepted' || existing.status === 'delivered',
          configured: true,
          providerId: (EMAIL_PROVIDER_IDS as readonly string[]).includes(existing.provider)
            ? (existing.provider as EmailProviderId)
            : 'sandbox',
          providerName: (EMAIL_PROVIDER_IDS as readonly string[]).includes(existing.provider)
            ? PROVIDER_DISPLAY_NAMES[existing.provider as EmailProviderId]
            : 'Sandbox',
          status: existing.status === 'delivered' ? 'Delivered' : 'Sent',
          externalMessageId: existing.externalMessageId,
          latencyMs: 1,
          message: `Duplicate dispatch prevented by idempotency ledger (original status: ${existing.status}).`,
          routingDecisionId: decisionId,
          routingMode: config.mode,
          attemptedProviders: [],
          skippedProviders: [],
          duplicateBlocked: true,
        };
      }
      if (existing.status === 'ambiguous_timeout') {
        appendRoutingDecision({
          id: decisionId,
          ownerId: req.ownerId,
          channel: 'email',
          idempotencyKey: req.idempotencyKey,
          mode: config.mode,
          selectedProvider: existing.provider,
          attemptedProviders: [],
          skippedProviders: [],
          outcome: 'ambiguous_timeout',
          latencyMs: 1,
          reason: `Previous attempt via ${existing.provider} ended in ambiguous_timeout; refusing blind failover to avoid duplicate delivery.`,
          createdAtIso: nowIso,
        });
        return {
          dispatched: false,
          configured: true,
          providerId: (EMAIL_PROVIDER_IDS as readonly string[]).includes(existing.provider)
            ? (existing.provider as EmailProviderId)
            : 'sandbox',
          providerName: (EMAIL_PROVIDER_IDS as readonly string[]).includes(existing.provider)
            ? PROVIDER_DISPLAY_NAMES[existing.provider as EmailProviderId]
            : 'Sandbox',
          status: 'Deferred',
          errorClass: 'ambiguous_timeout',
          ambiguousTimeout: true,
          latencyMs: 1,
          message: `Delivery status from ${existing.provider} is ambiguous after timeout. Reconcile provider logs before retrying to prevent duplicate email.`,
          routingDecisionId: decisionId,
          routingMode: config.mode,
          attemptedProviders: [],
          skippedProviders: [],
        };
      }
    }
  }

  // If a custom sendFn is injected (tests), treat candidates as all allowed in config
  const { candidates, skipped } = selectCandidateProviders(
    config,
    req.ownerId,
    req.sendFn ? () => true : isEmailProviderConfigured
  );

  // No configured live providers
  if (candidates.length === 0) {
    const isProd = process.env.NODE_ENV === 'production';
    const routing = resolveRegionRoute({
      requestedRegion: req.payload.region,
      strictResidency: req.payload.strictResidency,
      availableProvider: 'Sandbox',
    });
    const outcome = isProd ? 'failed' : 'queued';
    appendRoutingDecision({
      id: decisionId,
      ownerId: req.ownerId,
      channel: 'email',
      idempotencyKey: req.idempotencyKey,
      mode: config.mode,
      selectedProvider: 'sandbox',
      attemptedProviders: [],
      skippedProviders: skipped,
      outcome,
      latencyMs: Math.max(1, Date.now() - started),
      reason: isProd
        ? 'No eligible configured email transport in production.'
        : 'No external email transport configured; recorded in Sandbox log.',
      createdAtIso: nowIso,
    });
    if (isProd) {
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
          'No eligible live email provider configured in production. Configure Varkyro SMTP MTA or one of Resend, Brevo, SES, SendGrid, Mailgun, Postmark, SparkPost.',
        routingDecisionId: decisionId,
        routingMode: config.mode,
        attemptedProviders: [],
        skippedProviders: skipped,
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
      message: 'Recorded in Varkyro Sandbox log (no external SMTP or API provider configured).',
      routingDecisionId: decisionId,
      routingMode: config.mode,
      attemptedProviders: [],
      skippedProviders: skipped,
    };
  }

  const attemptedProviders: string[] = [];
  let lastResult: EmailDispatchResult | null = null;

  for (const providerId of candidates) {
    attemptedProviders.push(providerId);
    const routing = resolveRegionRoute({
      requestedRegion: req.payload.region,
      strictResidency: req.payload.strictResidency,
      availableProvider: PROVIDER_DISPLAY_NAMES[providerId],
    });

    if (idemKey) {
      persistentStore.dispatchIdempotencyLedger[idemKey] = {
        idempotencyKey: req.idempotencyKey!.trim(),
        ownerId: req.ownerId,
        channel: 'email',
        provider: providerId,
        status: 'in_flight',
        attempts: attemptedProviders.length,
        createdAtIso: persistentStore.dispatchIdempotencyLedger[idemKey]?.createdAtIso || nowIso,
        updatedAtIso: new Date().toISOString(),
      };
      pruneIdempotencyLedger();
      persistStoreSoon();
    }

    const result = req.sendFn
      ? await req.sendFn(providerId, req.payload)
      : await dispatchEmailByProvider(providerId, req.payload, routing);

    lastResult = result;
    recordProviderOutcome({
      category: 'email',
      providerId,
      success: result.dispatched,
      latencyMs: result.latencyMs,
      errorClass: result.errorClass,
      errorMessage: result.message,
    });

    if (result.dispatched) {
      // Count EVERY dispatched email (including OTP, auth, system mail) toward daily provider caps,
      // independent of the capped emailRecords history array.
      incrementProviderDailyUsage(req.ownerId, providerId);
      if (idemKey) {
        persistentStore.dispatchIdempotencyLedger[idemKey] = {
          idempotencyKey: req.idempotencyKey!.trim(),
          ownerId: req.ownerId,
          channel: 'email',
          provider: providerId,
          status: 'accepted',
          externalMessageId: result.externalMessageId,
          attempts: attemptedProviders.length,
          createdAtIso: persistentStore.dispatchIdempotencyLedger[idemKey]?.createdAtIso || nowIso,
          updatedAtIso: new Date().toISOString(),
        };
        persistStoreSoon();
      }
      appendRoutingDecision({
        id: decisionId,
        ownerId: req.ownerId,
        channel: 'email',
        idempotencyKey: req.idempotencyKey,
        mode: config.mode,
        selectedProvider: providerId,
        attemptedProviders,
        skippedProviders: skipped,
        outcome: 'sent',
        estimatedCostUsd: result.estimatedCostUsd ?? PROVIDER_COST_PER_1K_USD[providerId] / 1000,
        latencyMs: Math.max(1, Date.now() - started),
        reason:
          attemptedProviders.length > 1
            ? `Failed over to ${providerId} after earlier unambiguous failure(s).`
            : `Selected ${providerId} under ${config.mode} routing mode.`,
        createdAtIso: nowIso,
      });
      return {
        ...result,
        routingDecisionId: decisionId,
        routingMode: config.mode,
        attemptedProviders,
        skippedProviders: skipped,
      };
    }

    // CRITICAL: Never blindly fail over when timeout/drop occurred after request dispatch!
    if (result.ambiguousTimeout || result.errorClass === 'ambiguous_timeout') {
      if (idemKey) {
        persistentStore.dispatchIdempotencyLedger[idemKey] = {
          idempotencyKey: req.idempotencyKey!.trim(),
          ownerId: req.ownerId,
          channel: 'email',
          provider: providerId,
          status: 'ambiguous_timeout',
          attempts: attemptedProviders.length,
          lastError: result.message.slice(0, 180),
          createdAtIso: persistentStore.dispatchIdempotencyLedger[idemKey]?.createdAtIso || nowIso,
          updatedAtIso: new Date().toISOString(),
        };
        persistStoreSoon();
      }
      appendRoutingDecision({
        id: decisionId,
        ownerId: req.ownerId,
        channel: 'email',
        idempotencyKey: req.idempotencyKey,
        mode: config.mode,
        selectedProvider: providerId,
        attemptedProviders,
        skippedProviders: skipped,
        outcome: 'ambiguous_timeout',
        latencyMs: Math.max(1, Date.now() - started),
        reason: `Stopped failover after ambiguous_timeout on ${providerId} to prevent duplicate delivery.`,
        createdAtIso: nowIso,
      });
      return {
        ...result,
        routingDecisionId: decisionId,
        routingMode: config.mode,
        attemptedProviders,
        skippedProviders: skipped,
      };
    }

    const canFailover =
      config.mode !== 'manual' &&
      Boolean(result.errorClass && FAILOVER_SAFE_ERRORS.has(result.errorClass));

    if (!canFailover) {
      if (idemKey) {
        persistentStore.dispatchIdempotencyLedger[idemKey] = {
          idempotencyKey: req.idempotencyKey!.trim(),
          ownerId: req.ownerId,
          channel: 'email',
          provider: providerId,
          status: result.errorClass === 'permanent_reject' ? 'failed_permanent' : 'failed_retryable',
          attempts: attemptedProviders.length,
          lastError: result.message.slice(0, 180),
          createdAtIso: persistentStore.dispatchIdempotencyLedger[idemKey]?.createdAtIso || nowIso,
          updatedAtIso: new Date().toISOString(),
        };
        persistStoreSoon();
      }
      break;
    }
  }

  const finalRes: EmailDispatchResult = lastResult || {
    dispatched: false,
    configured: true,
    providerId: 'sandbox',
    providerName: 'Sandbox',
    status: 'Failed',
    errorClass: 'provider_5xx',
    latencyMs: Math.max(1, Date.now() - started),
    message: 'All eligible email providers failed.',
  };

  // Alert admins deduplicated daily when all providers fail
  await alertAdminsDeduplicated({
    ownerId: req.ownerId,
    eventType: 'admin_all_providers_failed',
    dedupTag: 'all_providers_failed',
    metadata: {
      ownerId: req.ownerId,
      attempted: attemptedProviders.join(', '),
      error: finalRes.message,
    },
  }).catch(() => {});

  if (idemKey && persistentStore.dispatchIdempotencyLedger[idemKey]?.status === 'in_flight') {
    persistentStore.dispatchIdempotencyLedger[idemKey].status =
      finalRes.errorClass === 'permanent_reject' ? 'failed_permanent' : 'failed_retryable';
    persistentStore.dispatchIdempotencyLedger[idemKey].lastError = finalRes.message.slice(0, 180);
    persistentStore.dispatchIdempotencyLedger[idemKey].updatedAtIso = new Date().toISOString();
    persistStoreSoon();
  }

  appendRoutingDecision({
    id: decisionId,
    ownerId: req.ownerId,
    channel: 'email',
    idempotencyKey: req.idempotencyKey,
    mode: config.mode,
    selectedProvider: attemptedProviders[attemptedProviders.length - 1] || 'none',
    attemptedProviders,
    skippedProviders: skipped,
    outcome: finalRes.status === 'Deferred' ? 'deferred' : 'failed',
    latencyMs: Math.max(1, Date.now() - started),
    reason: `All attempted providers failed (${attemptedProviders.join(' -> ')}).`,
    createdAtIso: nowIso,
  });

  return {
    ...finalRes,
    routingDecisionId: decisionId,
    routingMode: config.mode,
    attemptedProviders,
    skippedProviders: skipped,
  };
}

export function getMailInfrastructureSnapshot(ownerId: string) {
  const catalog = getEmailProvidersCatalog();
  const routingConfig = getEmailRoutingConfig(ownerId);
  const configuredCount = catalog.filter((c) => c.configured).length;
  const smtpEntry = catalog.find((c) => c.id === 'smtp')!;

  const ownerJobs = persistentStore.jobQueue.filter((j) => j.ownerId === ownerId);
  const queueDepth = ownerJobs.filter((j) => j.status === 'queued' || j.status === 'processing' || j.status === 'retrying').length;
  const deadLetterCount = ownerJobs.filter((j) => j.status === 'failed').length;

  const ownerEmails = persistentStore.emailRecords.filter(
    (e) => e.ownerId === ownerId && e.direction === 'sending'
  );
  const bouncedCount = ownerEmails.filter((e) => e.status === 'Bounced').length;
  const deferredCount = ownerEmails.filter((e) => e.status === 'Deferred').length;
  const sentCount = ownerEmails.filter((e) => e.status === 'Sent' || e.status === 'Delivered' || e.status === 'Accepted').length;
  const suppressionCount = persistentStore.suppressions.filter((s) => s.ownerId === ownerId).length;
  const complaintCount = persistentStore.suppressions.filter(
    (s) => s.ownerId === ownerId && s.reason === 'spam_complaint'
  ).length;

  const healthByProvider: Record<string, ServerProviderHealthMetric> = {};
  for (const id of EMAIL_PROVIDER_IDS) {
    healthByProvider[id] = getProviderHealthMetric('email', id);
  }

  const recentDecisions = persistentStore.routingDecisions
    .filter((d) => d.ownerId === ownerId)
    .slice(0, 25);

  const ambiguousCount = Object.values(persistentStore.dispatchIdempotencyLedger).filter(
    (e) => e.ownerId === ownerId && e.status === 'ambiguous_timeout'
  ).length;

  return {
    overallStatus: configuredCount > 0 ? 'Configured (Live Verification Pending)' : 'Setup Required',
    readinessNote:
      configuredCount > 0
        ? `${configuredCount} of ${catalog.length} email routes have credentials configured. Run SMTP handshake / live canary sends to verify deliverability.`
        : 'No external SMTP MTA or email API provider credentials are configured in this runtime. Operating in honest Sandbox / Setup Required mode.',
    varkyroMta: {
      configured: smtpEntry.configured,
      enabledInRouter: routingConfig.allowVarkyroMta,
      hostConfigured: Boolean(process.env.SMTP_HOST?.trim()),
      hostDisplay: process.env.SMTP_HOST?.trim() || null,
      port: Number(process.env.SMTP_PORT || 587),
      implicitTls: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT || 587) === 465,
      authConfigured: Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()),
      allowNoAuth: process.env.SMTP_ALLOW_NO_AUTH === 'true',
      dkimRotationReady: persistentStore.domains.some(
        (d) => d.ownerId === ownerId && d.records.some((r) => r.category === 'DKIM' && r.status === 'Verified')
      ),
      prerequisites: [
        'Provision dedicated Linux/cloud mail server (e.g. Postfix/Haraka/PowerMTA) with static IP.',
        'Configure matching Forward & Reverse DNS (rDNS / PTR) pointing to your EHLO hostname.',
        'Publish SPF, DKIM (2048-bit RSA), and DMARC TXT records for every sending domain.',
        'Verify outbound TCP port 25/587 egress is unblocked and warm up IP reputation gradually.',
      ],
    },
    routingConfig,
    providers: catalog.map((p) => ({
      ...p,
      health: healthByProvider[p.id],
      sentToday: countProviderEmailsToday(ownerId, p.id),
      dailyLimit: routingConfig.providerDailyLimits?.[p.id] ?? null,
    })),
    queueStats: {
      queueDepth,
      deadLetterCount,
      deferredCount,
      ambiguousTimeoutCount: ambiguousCount,
    },
    deliverabilityStats: {
      sentCount,
      bouncedCount,
      complaintCount,
      suppressionCount,
    },
    recentDecisions,
    checkedAtIso: new Date().toISOString(),
  };
}
