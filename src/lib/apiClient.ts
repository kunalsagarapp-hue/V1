import { getAuthHeaders, getCsrfTokenFromCookie, getStoredSessionToken, refreshAuthSession } from './authClient';
import type {
  AdminOverviewSnapshot,
  AnalyticsSummarySnapshot,
  ApiKeyRecord,
  AudienceContactRecord,
  AudiencePropertyRecord,
  AudienceSegmentRecord,
  AudienceSnapshot,
  AudienceTopicRecord,
  BackgroundJobRecord,
  BackgroundJobType,
  BillingCycle,
  BillingPaymentRecord,
  BillingProfileRecord,
  BillingRefundRecord,
  BillingSummarySnapshot,
  BroadcastRecord,
  DomainDnsCheckResponse,
  DomainHealthReport,
  EmailAttachmentInput,
  EmailLogRecord,
  EmailTemplateRecord,
  InboxRecord,
  IntegrationStatusRecord,
  MonitoringSnapshot,
  OtpChannel,
  OtpCodeRecord,
  OtpPurpose,
  PaymentMode,
  PricingPlanRecord,
  RazorpayCheckoutOrder,
  RegionMetadataItem,
  StorageAssetCategory,
  StorageAssetRecord,
  SuppressionRecord,
  SystemNotificationRecord,
  TemplateCategory,
  WebhookEventRecord,
  WhatsappConsentRecord,
  WhatsappMessageRecord,
  WhatsappStatusSnapshot,
  WorkspaceSettingsRecord,
} from './types';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').replace(/\/$/, '');

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

function endpoint(path: string): string {
  return resolveApiUrl(path);
}

async function authHeaders(explicitToken?: string): Promise<Record<string, string>> {
  return getAuthHeaders(explicitToken);
}

function buildHeadersWithToken(
  baseHeaders: HeadersInit | undefined,
  token: string
): Record<string, string> {
  const merged: Record<string, string> = { 'Content-Type': 'application/json' };
  if (baseHeaders instanceof Headers) {
    baseHeaders.forEach((v, k) => {
      merged[k] = v;
    });
  } else if (Array.isArray(baseHeaders)) {
    for (const [k, v] of baseHeaders) {
      merged[k] = v;
    }
  } else if (baseHeaders) {
    Object.assign(merged, baseHeaders);
  }
  if (token) {
    for (const key of Object.keys(merged)) {
      if (key.toLowerCase() === 'authorization' && key !== 'Authorization') {
        delete merged[key];
      }
    }
    merged.Authorization = `Bearer ${token}`;
  }
  const csrf = getCsrfTokenFromCookie();
  if (csrf && !Object.keys(merged).some((k) => k.toLowerCase() === 'x-csrf-token')) {
    merged['X-CSRF-Token'] = csrf;
  }
  return merged;
}

export interface AuthenticatedFetchDeps {
  fetchFn: typeof fetch;
  resolveUrl: (path: string) => string;
  getCurrentUser: () => { getIdToken: (forceRefresh?: boolean) => Promise<string> } | null;
  refreshCookieSession?: () => Promise<boolean>;
}

/**
 * Factory creating a non-recursive authenticated fetch helper.
 * Always calls deps.fetchFn (native fetch) directly for both the initial request
 * and the single retry after a 401 response. Never recurses into itself.
 */
export function createAuthenticatedFetch(deps: AuthenticatedFetchDeps) {
  return async function authenticatedFetchImpl(
    path: string,
    init: RequestInit = {},
    explicitToken?: string
  ): Promise<Response> {
    const url = deps.resolveUrl(path);
    const currentUser = deps.getCurrentUser();
    const initialToken =
      explicitToken || (currentUser ? await currentUser.getIdToken(false) : '');

    const firstResponse = await deps.fetchFn(url, {
      ...init,
      headers: buildHeadersWithToken(init.headers, initialToken),
    });

    const isApiKeyAuth =
      typeof initialToken === 'string' && initialToken.startsWith('vk_');
    if (firstResponse.status !== 401 || isApiKeyAuth) {
      return firstResponse;
    }

    let refreshedToken = '';
    if (!currentUser) {
      if (!deps.refreshCookieSession || explicitToken) {
        return firstResponse;
      }
      const refreshed = await deps.refreshCookieSession();
      if (!refreshed) {
        return firstResponse;
      }
    } else {
      try {
        refreshedToken = await currentUser.getIdToken(true);
      } catch {
        throw new Error('Your session has expired. Please sign in again.');
      }
      if (!refreshedToken) {
        return firstResponse;
      }
    }

    return deps.fetchFn(url, {
      ...init,
      headers: buildHeadersWithToken(init.headers, refreshedToken),
    });
  };
}

/**
 * Calls a protected backend endpoint using HttpOnly cookies (plus automatic silent refresh on 401).
 * Uses native fetch directly for the initial call and a single 401 retry.
 */
export const authenticatedFetch = createAuthenticatedFetch({
  fetchFn: (input, init) =>
    globalThis.fetch(input, {
      ...init,
      credentials: init?.credentials || 'include',
    }),
  resolveUrl: endpoint,
  getCurrentUser: () => {
    const token = getStoredSessionToken();
    return token ? { getIdToken: async () => token } : null;
  },
  refreshCookieSession: refreshAuthSession,
});

export interface BackendSessionPayload {
  authenticated: boolean;
  workspaceUid: string;
  email?: string;
  name?: string;
  picture?: string;
  provider?: string;
  emailVerified?: boolean;
  isAdmin?: boolean;
  role?: 'admin' | 'member';
  isolation: string;
}

export async function verifyBackendSession(idToken?: string): Promise<BackendSessionPayload> {
  const headers = await authHeaders(idToken);
  const res = await authenticatedFetch(
    '/api/v1/auth/session',
    { method: 'GET', headers },
    idToken
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Session verification failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Session verification failed.');
  }
  return (await res.json()) as BackendSessionPayload;
}

export async function simulateSandboxSend(
  to = 'delivered@varkyro.dev',
  timeoutMs = 10_000
): Promise<{
  id: string;
  status: string;
  target: string;
  sandbox: true;
  delivered: false;
  message?: string;
}> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(endpoint('/api/v1/mmd/sandbox/test-send'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`Timeout error: sandbox request exceeded ${timeoutMs}ms.`);
    }
    throw new Error('Backend unavailable: unable to reach the Varkyro sandbox API.');
  } finally {
    globalThis.clearTimeout(timer);
  }

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    target?: string;
    sandbox?: boolean;
    delivered?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(
      data.error || data.message || `Sandbox request failed with HTTP ${res.status}.`
    );
  }
  if (!data.id || !data.status) {
    throw new Error('Invalid sandbox response: backend did not return a confirmed message ID.');
  }
  return {
    id: data.id,
    status: data.status,
    target: data.target || to,
    sandbox: true,
    delivered: false,
    message: data.message,
  };
}

export async function submitEnterpriseInquiry(payload: {
  email: string;
  website: string;
  volume: string;
}): Promise<boolean> {
  try {
    const res = await fetch(endpoint('/api/v1/inquiries'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function checkBackendHealth(): Promise<{ status: string } | null> {
  try {
    const res = await fetch(endpoint('/api/health'));
    if (!res.ok) return null;
    return (await res.json()) as { status: string };
  } catch {
    return null;
  }
}

export async function verifyDomainDns(domain: string): Promise<DomainDnsCheckResponse> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mmd/domains/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({ domain }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'DNS verification lookup failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'DNS verification lookup failed.');
  }
  return (await res.json()) as DomainDnsCheckResponse;
}

export async function dispatchServerEmail(payload: {
  from: string;
  to: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  region?: string;
  strictResidency?: boolean;
  html?: string;
  text?: string;
  templateId?: string;
  variables?: Record<string, string>;
  attachments?: EmailAttachmentInput[];
  headers?: Record<string, string>;
}): Promise<EmailLogRecord & { quotaRemaining?: number | null }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mmd/email/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    ownerId?: string;
    from?: string;
    to?: string;
    cc?: string[];
    replyTo?: string;
    subject?: string;
    region?: string;
    routing?: EmailLogRecord['routing'];
    status?: EmailLogRecord['status'];
    provider?: string;
    configured?: boolean;
    message?: string;
    externalMessageId?: string;
    latencyMs?: number;
    createdAtIso?: string;
    quotaRemaining?: number | null;
    error?: string;
  };
  if (!res.ok || !data.id) {
    throw new Error(
      data.error || data.message || `Unable to dispatch email (HTTP ${res.status}).`
    );
  }
  return {
    id: data.id,
    ownerId: data.ownerId || '',
    direction: 'sending',
    fromAddress: data.from || payload.from,
    toAddress: data.to || payload.to,
    cc: data.cc || payload.cc,
    bcc: payload.bcc,
    replyTo: data.replyTo || payload.replyTo,
    subject: data.subject || payload.subject,
    status: data.status || 'Failed',
    provider: data.provider || 'Unconfigured',
    configured: data.configured,
    message: data.message,
    externalMessageId: data.externalMessageId,
    attachmentCount: payload.attachments?.length || 0,
    region: data.region || payload.region || 'ap-northeast-1',
    strictResidency: payload.strictResidency,
    routing: data.routing,
    latencyMs: Number(data.latencyMs || 0),
    createdAtIso: data.createdAtIso || new Date().toISOString(),
    quotaRemaining: data.quotaRemaining,
  };
}

export async function listServerEmails(
  direction: 'sending' | 'receiving' = 'sending'
): Promise<EmailLogRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch(`/api/v1/emails?direction=${direction}`, { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { emails?: EmailLogRecord[] };
    return data.emails || [];
  } catch {
    return [];
  }
}

export async function listServerApiKeys(): Promise<ApiKeyRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/apikeys', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { apiKeys?: ApiKeyRecord[] };
    return data.apiKeys || [];
  } catch {
    return [];
  }
}

export async function createServerApiKey(payload: {
  name: string;
  permission: 'full_access' | 'sending_access';
  domainScope: string;
}): Promise<{ record: ApiKeyRecord; fullSecret: string }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/apikeys', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Unable to create API key' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to create API key');
  }
  return (await res.json()) as { record: ApiKeyRecord; fullSecret: string };
}

export async function deleteServerApiKey(keyId: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/apikeys/${encodeURIComponent(keyId)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function fetchServerAnalytics(): Promise<AnalyticsSummarySnapshot> {
  const fallback: AnalyticsSummarySnapshot = {
    ownerId: '',
    totalSent: 0,
    hasData: false,
    deliverabilityRate: null,
    bounceRate: 0,
    complaintRate: 0,
    openRate: null,
    clickRate: 0,
    medianLatencyMs: 0,
    retentionDays: 90,
    generatedAt: new Date().toISOString(),
  };
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/mmd/analytics', { headers });
    if (!res.ok) return fallback;
    return (await res.json()) as AnalyticsSummarySnapshot;
  } catch {
    return fallback;
  }
}

// --- Audience, Broadcasts & Suppressions ---

export async function fetchAudienceSnapshot(): Promise<AudienceSnapshot> {
  const empty: AudienceSnapshot = {
    contacts: [],
    properties: [],
    segments: [],
    topics: [],
    suppressions: [],
    broadcasts: [],
  };
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/audience', { headers });
    if (!res.ok) return empty;
    return (await res.json()) as AudienceSnapshot;
  } catch {
    return empty;
  }
}

export async function createAudienceContact(payload: {
  email: string;
  firstName?: string;
  lastName?: string;
  subscribed?: boolean;
}): Promise<AudienceContactRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/audience/contacts', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to add contact' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to add contact');
  }
  const data = (await res.json()) as { contact: AudienceContactRecord };
  return data.contact;
}

export async function deleteAudienceContact(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/audience/contacts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function createAudienceProperty(payload: {
  label: string;
  type: 'string' | 'number' | 'boolean';
  defaultValue?: string;
}): Promise<AudiencePropertyRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/audience/properties', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to add property' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to add property');
  }
  const data = (await res.json()) as { property: AudiencePropertyRecord };
  return data.property;
}

export async function deleteAudienceProperty(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/audience/properties/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function createAudienceSegment(payload: {
  name: string;
  description?: string;
}): Promise<AudienceSegmentRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/audience/segments', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to create segment' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to create segment');
  }
  const data = (await res.json()) as { segment: AudienceSegmentRecord };
  return data.segment;
}

export async function deleteAudienceSegment(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/audience/segments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function createAudienceTopic(payload: {
  name: string;
  description?: string;
  visibility?: 'public' | 'private';
  defaultOptIn?: boolean;
}): Promise<AudienceTopicRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/audience/topics', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to create topic' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to create topic');
  }
  const data = (await res.json()) as { topic: AudienceTopicRecord };
  return data.topic;
}

export async function deleteAudienceTopic(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/audience/topics/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function createBroadcast(payload: {
  name: string;
  subject: string;
  fromAddress: string;
  segmentId?: string;
  audienceLabel?: string;
  html?: string;
  text?: string;
}): Promise<BroadcastRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/broadcasts', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to create broadcast' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to create broadcast');
  }
  const data = (await res.json()) as { broadcast: BroadcastRecord };
  return data.broadcast;
}

export async function importAudienceContacts(payload: {
  csvText?: string;
  segment?: string;
}): Promise<{
  importedCount: number;
  skippedCount: number;
  invalidCount: number;
  contacts: AudienceContactRecord[];
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/audience/contacts/import', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'CSV import failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'CSV import failed');
  }
  return (await res.json()) as {
    importedCount: number;
    skippedCount: number;
    invalidCount: number;
    contacts: AudienceContactRecord[];
  };
}

export async function sendBroadcastCampaign(
  id: string
): Promise<{ broadcast: BroadcastRecord; queuedCount: number }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/broadcasts/${encodeURIComponent(id)}/send`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to queue broadcast' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to queue broadcast');
  }
  return (await res.json()) as { broadcast: BroadcastRecord; queuedCount: number };
}

export async function pauseBroadcastCampaign(id: string): Promise<BroadcastRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/broadcasts/${encodeURIComponent(id)}/pause`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to pause broadcast' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to pause broadcast');
  }
  const data = (await res.json()) as { broadcast: BroadcastRecord };
  return data.broadcast;
}

export async function cancelBroadcastCampaign(id: string): Promise<BroadcastRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/broadcasts/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to cancel broadcast' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to cancel broadcast');
  }
  const data = (await res.json()) as { broadcast: BroadcastRecord };
  return data.broadcast;
}

export async function deleteBroadcast(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/broadcasts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function createSuppression(payload: {
  email: string;
  reason: 'hard_bounce' | 'spam_complaint' | 'manual_unsubscribe';
}): Promise<SuppressionRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/suppressions', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to add suppression' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to add suppression');
  }
  const data = (await res.json()) as { suppression: SuppressionRecord };
  return data.suppression;
}

export async function deleteSuppression(id: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/suppressions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
}

export function normalizeIntegrationStatusRecord(
  item: Partial<IntegrationStatusRecord> & {
    statusLabel?: IntegrationStatusRecord['status'];
    envHints?: unknown;
  }
): IntegrationStatusRecord {
  const configured = Boolean(item?.configured);
  const status =
    item?.status ?? item?.statusLabel ?? (configured ? 'Configured' : 'Not Connected');
  const detail = typeof item?.detail === 'string' ? item.detail : '';
  const description =
    typeof item?.description === 'string' && item.description.trim().length > 0
      ? item.description
      : detail;
  const rawEnv = Array.isArray(item?.envRequired)
    ? item.envRequired
    : Array.isArray(item?.envHints)
      ? item.envHints
      : [];

  return {
    key: String(item?.key ?? ''),
    name: String(item?.name ?? 'Integration Adapter'),
    category: typeof item?.category === 'string' && item.category ? item.category : 'developer',
    description,
    status,
    configured,
    detail: detail || description,
    envRequired: rawEnv.filter((v): v is string => typeof v === 'string' && v.trim().length > 0),
  };
}

export async function fetchIntegrationsStatus(): Promise<IntegrationStatusRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/integrations', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { integrations?: Array<Partial<IntegrationStatusRecord>> };
    const list = Array.isArray(data.integrations) ? data.integrations : [];
    return list.map((entry) => normalizeIntegrationStatusRecord(entry));
  } catch {
    return [];
  }
}

export async function fetchWorkspaceSettings(): Promise<WorkspaceSettingsRecord | null> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/workspace/settings', { headers });
    if (!res.ok) return null;
    const data = (await res.json()) as { settings: WorkspaceSettingsRecord };
    return data.settings;
  } catch {
    return null;
  }
}

export async function updateWorkspaceSettings(
  payload: Partial<
    Pick<
      WorkspaceSettingsRecord,
      'workspaceName' | 'mfaEnforced' | 'unsubscribeTitle' | 'unsubscribeSubtitle' | 'unsubscribeShowTopics'
    >
  >
): Promise<WorkspaceSettingsRecord | null> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/workspace/settings', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { settings: WorkspaceSettingsRecord };
  return data.settings;
}

// --- Monitoring, Background Queue & Admin Console ---

export async function fetchMonitoringDiagnostics(): Promise<MonitoringSnapshot> {
  const nowIso = new Date().toISOString();
  let errorDetail = 'Backend diagnostics endpoint unreachable.';
  let statusCode = 0;
  try {
    const res = await fetch(endpoint('/api/v1/monitoring/diagnostics'));
    if (res.ok) {
      return (await res.json()) as MonitoringSnapshot;
    }
    statusCode = res.status;
    errorDetail = `Backend diagnostics returned HTTP ${res.status}.`;
  } catch (err) {
    errorDetail =
      err instanceof Error ? err.message : 'Backend diagnostics endpoint unreachable.';
  }
  return {
    status: 'degraded',
    uptimeSeconds: 0,
    p50LatencyMs: 0,
    p95LatencyMs: 0,
    errorRatePercent: 0,
    requestsLastWindow: 0,
    queueDepth: { queued: 0, retrying: 0, failed: 0, completed: 0 },
    memoryMb: 0,
    services: [
      { name: 'Email Engine', status: 'degraded', latencyMs: 0, uptimePercent: 0, region: 'unreachable' },
      { name: 'OTP Service', status: 'degraded', latencyMs: 0, uptimePercent: 0, region: 'unreachable' },
      { name: 'DNS Verification', status: 'degraded', latencyMs: 0, uptimePercent: 0, region: 'unreachable' },
    ],
    recentErrors: [
      {
        id: 'diag_unreachable',
        route: '/api/v1/monitoring/diagnostics',
        statusCode,
        message: errorDetail,
        timestampIso: nowIso,
      },
    ],
    timestampIso: nowIso,
  };
}

export async function listBackgroundJobs(_uid: string): Promise<BackgroundJobRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/jobs', { headers });
    if (res.ok) {
      const data = (await res.json()) as { jobs: BackgroundJobRecord[] };
      return data.jobs || [];
    }
  } catch {
    // fallback
  }
  return [];
}

export async function enqueueBackgroundJob(
  _uid: string,
  jobType: BackgroundJobType,
  payloadSummary: string,
  delaySeconds = 0
): Promise<BackgroundJobRecord | null> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/jobs/enqueue', {
    method: 'POST',
    headers,
    body: JSON.stringify({ jobType, payloadSummary, delaySeconds }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { job: BackgroundJobRecord };
  return data.job;
}

export async function retryBackgroundJob(_uid: string, jobId: string): Promise<BackgroundJobRecord | null> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { job: BackgroundJobRecord };
  return data.job;
}

export async function recoverFailedJobs(_uid: string): Promise<number> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/jobs/recover-failed', {
    method: 'POST',
    headers,
  });
  if (!res.ok) return 0;
  const data = (await res.json()) as { recoveredCount: number };
  return data.recoveredCount;
}

export async function listStorageAssets(_uid: string): Promise<StorageAssetRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/storage/assets', { headers });
    if (res.ok) {
      const data = (await res.json()) as { assets: StorageAssetRecord[] };
      return data.assets || [];
    }
  } catch {
    // fallback
  }
  return [];
}

export async function uploadStorageAsset(
  _uid: string,
  payload: {
    fileName: string;
    category: StorageAssetCategory;
    mimeType: string;
    contentBase64?: string;
  }
): Promise<StorageAssetRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/storage/upload', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Upload failed' }))) as { error?: string };
    throw new Error(err.error || 'Upload failed');
  }
  const data = (await res.json()) as { asset: StorageAssetRecord };
  return data.asset;
}

export async function deleteStorageAsset(_uid: string, assetId: string): Promise<void> {
  const headers = await authHeaders();
  await authenticatedFetch(`/api/v1/storage/assets/${encodeURIComponent(assetId)}`, {
    method: 'DELETE',
    headers,
  });
}

export async function fetchAdminOverview(_uid: string): Promise<AdminOverviewSnapshot> {
  try {
    const headers = await authHeaders();
    if (headers.Authorization) {
      const res = await authenticatedFetch('/api/v1/admin/overview', { headers });
      if (res.ok) {
        return (await res.json()) as AdminOverviewSnapshot;
      }
    }
  } catch {
    // Honest empty admin snapshot when unreachable
  }
  return {
    totalWorkersOnline: 0,
    totalStorageBytes: 0,
    queueCompletedCount: 0,
    queueFailedCount: 0,
    auditLogs: [],
  };
}

// --- Dynamic Pricing & Razorpay Billing API ---

export async function fetchBillingPlans(): Promise<{
  plans: PricingPlanRecord[];
  source: string;
  razorpayMode: 'live' | 'sandbox';
}> {
  const res = await fetch(endpoint('/api/v1/billing/plans'));
  if (!res.ok) {
    throw new Error('Unable to load pricing catalog.');
  }
  return (await res.json()) as {
    plans: PricingPlanRecord[];
    source: string;
    razorpayMode: 'live' | 'sandbox';
  };
}

export async function fetchBillingSummary(_uid: string): Promise<BillingSummarySnapshot> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/summary', {
    headers,
  });
  if (!res.ok) {
    throw new Error('Unable to load billing summary.');
  }
  return (await res.json()) as BillingSummarySnapshot;
}

export async function updateBillingProfile(payload: {
  billingEmail: string;
  billingAddress: string;
  taxIdGstin: string;
}): Promise<BillingProfileRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/profile', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error('Unable to save billing profile.');
  }
  const data = (await res.json()) as { profile: BillingProfileRecord };
  return data.profile;
}

export async function createRazorpayOrder(
  _uid: string,
  payload: {
    planSlug: string;
    billingCycle: BillingCycle;
    paymentMode: PaymentMode;
  }
): Promise<RazorpayCheckoutOrder> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/create-order', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Order creation failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Order creation failed');
  }
  return (await res.json()) as RazorpayCheckoutOrder;
}

export async function verifyRazorpayPayment(
  _uid: string,
  payload: {
    orderId: string;
    paymentId: string;
    signature: string;
  }
): Promise<{
  verified: boolean;
  payment: BillingPaymentRecord;
  summary: BillingSummarySnapshot;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Signature verification failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Signature verification failed');
  }
  return (await res.json()) as {
    verified: boolean;
    payment: BillingPaymentRecord;
    summary: BillingSummarySnapshot;
  };
}

export async function requestRazorpayRefund(
  _uid: string,
  paymentId: string,
  reason: string
): Promise<{
  refund: BillingRefundRecord;
  summary: BillingSummarySnapshot;
  requiresAdminApproval?: boolean;
  message?: string;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/refund', {
    method: 'POST',
    headers,
    body: JSON.stringify({ paymentId, reason }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Refund failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Refund failed');
  }
  const data = (await res.json()) as {
    refund: BillingRefundRecord;
    summary: BillingSummarySnapshot;
    requiresAdminApproval?: boolean;
    message?: string;
  };
  return {
    ...data,
    requiresAdminApproval:
      res.status === 202 || Boolean(data.requiresAdminApproval) || data.refund.status === 'pending_approval',
  };
}

export async function listAdminRefundRequests(status?: string): Promise<BillingRefundRecord[]> {
  const headers = await authHeaders();
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await authenticatedFetch(`/api/v1/admin/billing/refunds${qs}`, { headers });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Failed to load refunds' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Failed to load refund requests');
  }
  const data = (await res.json()) as { refunds?: BillingRefundRecord[] };
  return data.refunds || [];
}

export async function approveAdminRefund(refundId: string): Promise<BillingRefundRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/admin/billing/refunds/${encodeURIComponent(refundId)}/approve`,
    { method: 'POST', headers }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Approval failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to approve refund.');
  }
  const data = (await res.json()) as { refund: BillingRefundRecord };
  return data.refund;
}

export async function rejectAdminRefund(refundId: string): Promise<BillingRefundRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/admin/billing/refunds/${encodeURIComponent(refundId)}/reject`,
    { method: 'POST', headers }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Rejection failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to reject refund.');
  }
  const data = (await res.json()) as { refund: BillingRefundRecord };
  return data.refund;
}

export interface RazorpaySubscriptionEventRecord {
  id: string;
  ownerId: string;
  subscriptionId: string;
  eventId: string;
  eventType: string;
  previousStatus?: string;
  newStatus: string;
  payloadSummary: string;
  createdAtIso: string;
}

export interface CreateRazorpaySubscriptionResponse {
  mode: 'live' | 'sandbox';
  keyId?: string;
  subscriptionId: string;
  planId: string;
  planSlug: string;
  planName: string;
  amountMinor: number;
  amountFormatted: string;
  currency: string;
  status: string;
  shortUrl?: string;
  previewPaymentId?: string;
  previewSignature?: string;
}

export async function createRazorpaySubscription(planSlug: string): Promise<CreateRazorpaySubscriptionResponse> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/create-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ planSlug }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Subscription creation failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Subscription creation failed');
  }
  return (await res.json()) as CreateRazorpaySubscriptionResponse;
}

export async function verifyRazorpaySubscription(payload: {
  subscriptionId: string;
  paymentId: string;
  signature: string;
  planSlug: string;
}): Promise<{ verified: boolean; summary: BillingSummarySnapshot }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/verify-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Subscription verification failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Subscription verification failed');
  }
  return (await res.json()) as { verified: boolean; summary: BillingSummarySnapshot };
}

export async function cancelRazorpaySubscription(
  cancelAtCycleEnd = true
): Promise<{
  cancelled: boolean;
  mode: 'live' | 'sandbox';
  cancelAtCycleEnd: boolean;
  summary: BillingSummarySnapshot;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/cancel-subscription', {
    method: 'POST',
    headers,
    body: JSON.stringify({ cancelAtCycleEnd }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Cancellation failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Cancellation failed');
  }
  return (await res.json()) as {
    cancelled: boolean;
    mode: 'live' | 'sandbox';
    cancelAtCycleEnd: boolean;
    summary: BillingSummarySnapshot;
  };
}

export async function fetchRazorpaySubscriptionEvents(): Promise<RazorpaySubscriptionEventRecord[]> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/billing/razorpay/subscription-events', { headers });
  if (!res.ok) return [];
  const data = (await res.json()) as { events?: RazorpaySubscriptionEventRecord[] };
  return Array.isArray(data.events) ? data.events : [];
}

// --- Inbound SMTP & Full SaaS Mailbox API ---

export type MailboxFolderType = 'inbox' | 'sent' | 'drafts' | 'archive' | 'spam' | 'trash';

export interface MailboxAttachmentMeta {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  scanStatus: 'clean' | 'quarantined' | 'scan_pending';
  quarantineReason?: string;
  createdAtIso: string;
}

export interface MailboxMessageItem {
  id: string;
  threadId: string;
  mailboxAddress: string;
  folder: MailboxFolderType;
  direction: 'inbound' | 'outbound' | 'draft';
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  replyTo?: string;
  subject: string;
  textBody: string;
  htmlBodySanitized: string;
  snippet: string;
  messageIdHeader: string;
  inReplyTo?: string;
  read: boolean;
  starred: boolean;
  labels?: string[];
  scheduledForIso?: string;
  deletedAtIso?: string;
  attachments: MailboxAttachmentMeta[];
  spamScore: number;
  spamReasons: string[];
  isBounce: boolean;
  bounceReason?: string;
  authResults: {
    spf: 'pass' | 'fail' | 'softfail' | 'neutral' | 'none';
    dkim: 'pass' | 'fail' | 'none';
    dmarc: 'pass' | 'fail' | 'none';
  };
  source?: string;
  rawSizeBytes: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface MailboxStatusSnapshot {
  smtpServer: {
    running: boolean;
    host: string;
    port: number | null;
    tlsEnabled: boolean;
    hostname: string;
    configuredViaEnv: boolean;
    receivedCount: number;
    rejectedCount: number;
    spamCount: number;
    bounceCount: number;
    lastError: string | null;
  };
  folderCounts: Record<MailboxFolderType, number>;
  unreadInbox: number;
  receivingDomains: Array<{ id: string; domainName: string; status: string }>;
}

export async function fetchMailboxStatus(): Promise<MailboxStatusSnapshot> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mailbox/status', { headers });
  if (!res.ok) throw new Error('Unable to load mailbox status.');
  return (await res.json()) as MailboxStatusSnapshot;
}

export async function fetchMailboxMessages(params: {
  folder: MailboxFolderType;
  q?: string;
  label?: string;
  unread?: boolean;
  starred?: boolean;
}): Promise<{ messages: MailboxMessageItem[]; total: number }> {
  const headers = await authHeaders();
  const qs = new URLSearchParams({ folder: params.folder });
  if (params.q) qs.set('q', params.q);
  if (params.label) qs.set('label', params.label);
  if (params.unread) qs.set('unread', 'true');
  if (params.starred) qs.set('starred', 'true');
  const res = await authenticatedFetch(`/api/v1/mailbox/messages?${qs.toString()}`, { headers });
  if (!res.ok) throw new Error('Unable to load mailbox messages.');
  return (await res.json()) as { messages: MailboxMessageItem[]; total: number };
}

export async function fetchMailboxMessageDetail(id: string): Promise<{
  message: MailboxMessageItem;
  threadMessages: MailboxMessageItem[];
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/mailbox/messages/${encodeURIComponent(id)}`, {
    headers,
  });
  if (!res.ok) throw new Error('Unable to load email thread.');
  return (await res.json()) as {
    message: MailboxMessageItem;
    threadMessages: MailboxMessageItem[];
  };
}

export async function updateMailboxMessage(
  id: string,
  patch: {
    read?: boolean;
    starred?: boolean;
    folder?: MailboxFolderType;
    labels?: string[];
    scheduledForIso?: string;
  }
): Promise<MailboxMessageItem> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/mailbox/messages/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error('Unable to update message.');
  const data = (await res.json()) as { message: MailboxMessageItem };
  return data.message;
}

export async function recoverMailboxMessage(id: string): Promise<{
  recovered: boolean;
  folder: MailboxFolderType;
  message: MailboxMessageItem;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/mailbox/messages/${encodeURIComponent(id)}/recover`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) throw new Error('Unable to recover message from Trash.');
  return (await res.json()) as {
    recovered: boolean;
    folder: MailboxFolderType;
    message: MailboxMessageItem;
  };
}

export async function bulkMailboxAction(payload: {
  messageIds: string[];
  action:
    | 'markRead'
    | 'markUnread'
    | 'archive'
    | 'spam'
    | 'trash'
    | 'restore'
    | 'deletePermanent'
    | 'addLabel'
    | 'removeLabel';
  label?: string;
}): Promise<{ updatedCount: number; action: string }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mailbox/messages/bulk', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Bulk mailbox action failed' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Bulk mailbox action failed.');
  }
  return (await res.json()) as { updatedCount: number; action: string };
}

export async function deleteMailboxMessage(
  id: string,
  permanent = false
): Promise<{ deleted: boolean; movedToTrash?: boolean }> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/mailbox/messages/${encodeURIComponent(id)}${permanent ? '?permanent=true' : ''}`,
    { method: 'DELETE', headers }
  );
  if (!res.ok) throw new Error('Unable to delete message.');
  return (await res.json()) as { deleted: boolean; movedToTrash?: boolean };
}

export async function saveMailboxDraft(payload: {
  id?: string;
  from?: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  labels?: string[];
  scheduledForIso?: string;
  attachmentIds?: string[];
  threadId?: string;
  inReplyTo?: string;
}): Promise<MailboxMessageItem> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mailbox/drafts', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('Unable to save draft.');
  const data = (await res.json()) as { draft: MailboxMessageItem };
  return data.draft;
}

export async function sendMailboxMessage(payload: {
  mode: 'compose' | 'reply' | 'reply_all' | 'forward';
  draftId?: string;
  from?: string;
  to: string;
  cc?: string;
  subject: string;
  text: string;
  labels?: string[];
  scheduledForIso?: string;
  attachmentIds?: string[];
  threadId?: string;
  inReplyTo?: string;
}): Promise<{
  sent: boolean;
  scheduled?: boolean;
  scheduledForIso?: string;
  provider?: string;
  error?: string;
  message: MailboxMessageItem;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mailbox/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    scheduled?: boolean;
    scheduledForIso?: string;
    provider?: string;
    error?: string;
    message?: MailboxMessageItem;
  };
  if (!res.ok && res.status !== 202) {
    throw new Error(data.error || 'Failed to send message.');
  }
  return {
    sent: Boolean(data.sent),
    scheduled: Boolean(data.scheduled),
    scheduledForIso: data.scheduledForIso,
    provider: data.provider,
    error: data.error,
    message: data.message as MailboxMessageItem,
  };
}

export async function uploadMailboxAttachment(payload: {
  filename: string;
  contentType: string;
  contentBase64: string;
  messageId?: string;
}): Promise<MailboxAttachmentMeta> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mailbox/attachments/upload', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    attachment?: MailboxAttachmentMeta;
    error?: string;
  };
  if (!res.ok || !data.attachment) {
    throw new Error(data.error || 'Attachment upload failed.');
  }
  return data.attachment;
}

export async function getMailboxAttachmentSignedUrl(id: string): Promise<{
  url: string;
  expiresAtIso: string;
  provider?: string;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/mailbox/attachments/${encodeURIComponent(id)}/signed-url`,
    { method: 'POST', headers }
  );
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    expiresAtIso?: string;
    provider?: string;
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Failed to generate signed URL.');
  }
  return {
    url: data.url,
    expiresAtIso: data.expiresAtIso || new Date().toISOString(),
    provider: data.provider,
  };
}

export async function downloadMailboxAttachment(id: string, filename: string): Promise<void> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/mailbox/attachments/${encodeURIComponent(id)}/download`,
    { headers }
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Download blocked' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Download failed.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// --- Hosted Custom Domain Mailboxes (Inboxes) ---
export async function fetchServerInboxes(): Promise<InboxRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/inboxes', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { mailboxes?: InboxRecord[] };
    return data.mailboxes || [];
  } catch {
    return [];
  }
}

export async function createServerInbox(payload: {
  displayName: string;
  localPart: string;
  domainName: string;
  aliases?: string[];
  forwardTo?: string[];
}): Promise<InboxRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/inboxes', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { mailbox?: InboxRecord; error?: string };
  if (!res.ok || !data.mailbox) {
    throw new Error(data.error || 'Unable to provision hosted mailbox.');
  }
  return data.mailbox;
}

export async function updateServerInbox(
  id: string,
  patch: {
    displayName?: string;
    aliases?: string[];
    forwardTo?: string[];
    suspended?: boolean;
  }
): Promise<InboxRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/inboxes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as { mailbox?: InboxRecord; error?: string };
  if (!res.ok || !data.mailbox) {
    throw new Error(data.error || 'Unable to update hosted mailbox.');
  }
  return data.mailbox;
}

export async function deleteServerInbox(id: string): Promise<void> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/inboxes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Unable to delete mailbox' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to delete hosted mailbox.');
  }
}


export interface LiveWorkspaceApiTestResult {
  status: number;
  statusText: string;
  durationMs: number;
  requestId?: string;
  headers: Record<string, string>;
  body: unknown;
}

export async function executeLiveWorkspaceApiTest(params: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  customApiKey?: string;
}): Promise<LiveWorkspaceApiTestResult> {
  const normalizedPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  const customKey = params.customApiKey?.trim();
  const headers: Record<string, string> = customKey
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${customKey}` }
    : await authHeaders();

  const startedAt = performance.now();
  const res = await fetch(endpoint(normalizedPath), {
    method: params.method,
    headers,
    body:
      params.method === 'POST' || params.method === 'PATCH'
        ? JSON.stringify(params.body ?? {})
        : undefined,
  });
  const durationMs = Math.max(1, Math.round(performance.now() - startedAt));

  const capturedHeaders: Record<string, string> = {};
  for (const h of [
    'x-varkyro-request-id',
    'x-ratelimit-limit',
    'x-ratelimit-remaining',
    'x-ratelimit-reset',
    'retry-after',
    'content-type',
  ]) {
    const val = res.headers.get(h);
    if (val) capturedHeaders[h] = val;
  }

  let parsedBody: unknown;
  const rawText = await res.text();
  try {
    parsedBody = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsedBody = rawText;
  }

  return {
    status: res.status,
    statusText: res.statusText || (res.ok ? 'OK' : 'Error'),
    durationMs,
    requestId: res.headers.get('x-varkyro-request-id') || undefined,
    headers: capturedHeaders,
    body: parsedBody,
  };
}

// --- Domain Health & Deliverability Intelligence ---

export async function scanDomainHealth(payload: {
  domain: string;
  region?: string;
}): Promise<DomainHealthReport> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/domain-health/scan', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    report?: DomainHealthReport;
    error?: string;
  };
  if (!res.ok || !data.report) {
    throw new Error(data.error || 'Domain Health audit failed.');
  }
  return data.report;
}

export async function fetchDomainHealthHistory(domain?: string): Promise<DomainHealthReport[]> {
  try {
    const headers = await authHeaders();
    const qs = domain ? `?domain=${encodeURIComponent(domain)}` : '';
    const res = await authenticatedFetch(`/api/v1/domain-health/history${qs}`, { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { reports?: DomainHealthReport[] };
    return data.reports || [];
  } catch {
    return [];
  }
}

export async function scanSavedDomainHealth(domainId: string): Promise<DomainHealthReport> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/domains/${encodeURIComponent(domainId)}/health`, {
    method: 'POST',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    report?: DomainHealthReport;
    error?: string;
  };
  if (!res.ok || !data.report) {
    throw new Error(data.error || 'Domain Health audit failed.');
  }
  return data.report;
}

// --- Hardened Server-Verified OTP ---

export async function fetchOtpChallenges(): Promise<OtpCodeRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/mmd/otp', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { challenges?: OtpCodeRecord[] };
    return data.challenges || [];
  } catch {
    return [];
  }
}

export async function issueOtpChallenge(payload: {
  recipient: string;
  channel?: OtpChannel;
  purpose?: OtpPurpose;
}): Promise<OtpCodeRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mmd/otp/issue', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as OtpCodeRecord & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to issue OTP challenge.');
  }
  return data;
}

export async function verifyOtpChallenge(payload: {
  otpId?: string;
  recipient?: string;
  purpose?: OtpPurpose;
  code: string;
}): Promise<{
  verified: boolean;
  otpId?: string;
  status?: string;
  attemptsRemaining?: number;
  verifiedAtIso?: string;
  error?: string;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/mmd/otp/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified?: boolean;
    otpId?: string;
    status?: string;
    attemptsRemaining?: number;
    verifiedAtIso?: string;
    error?: string;
  };
  return {
    verified: Boolean(data.verified),
    otpId: data.otpId,
    status: data.status,
    attemptsRemaining: data.attemptsRemaining,
    verifiedAtIso: data.verifiedAtIso,
    error: data.error,
  };
}

// --- Templates Editing, Variable Preview & Test Dispatch ---

export async function updateEmailTemplate(
  id: string,
  payload: {
    name?: string;
    subject?: string;
    bodyPreview?: string;
    html?: string;
    category?: TemplateCategory;
  }
): Promise<EmailTemplateRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/templates/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    template?: EmailTemplateRecord;
    error?: string;
  };
  if (!res.ok || !data.template) {
    throw new Error(data.error || 'Failed to update template.');
  }
  return data.template;
}

export async function previewEmailTemplate(
  id: string,
  variables: Record<string, string>
): Promise<{
  templateId: string;
  version: number;
  renderedSubject: string;
  renderedHtml: string;
  renderedText: string;
  variables: Record<string, string>;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/templates/${encodeURIComponent(id)}/preview`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ variables }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    templateId: string;
    version: number;
    renderedSubject: string;
    renderedHtml: string;
    renderedText: string;
    variables: Record<string, string>;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Template preview failed.');
  }
  return data;
}

export async function testSendEmailTemplate(
  id: string,
  payload: {
    to: string;
    from?: string;
    variables?: Record<string, string>;
    region?: string;
  }
): Promise<EmailLogRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(`/api/v1/templates/${encodeURIComponent(id)}/test`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as EmailLogRecord & {
    from?: string;
    to?: string;
    error?: string;
  };
  if (!res.ok || !data.id) {
    throw new Error(data.error || `Template test dispatch failed (HTTP ${res.status}).`);
  }
  return {
    ...data,
    fromAddress: data.fromAddress || data.from || payload.from || 'onboarding@varkyro.app',
    toAddress: data.toAddress || data.to || payload.to,
  };
}

// --- Webhook Events, Regions, WhatsApp Cloud & Auto Notifications ---

export async function fetchWebhookEvents(limitCount = 25): Promise<WebhookEventRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch(`/api/v1/webhooks/events?limit=${limitCount}`, { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { events?: WebhookEventRecord[] };
    return data.events || [];
  } catch {
    return [];
  }
}

export async function fetchRegions(): Promise<RegionMetadataItem[]> {
  try {
    const res = await fetch(endpoint('/api/v1/regions'));
    if (!res.ok) return [];
    const data = (await res.json()) as { regions?: RegionMetadataItem[] };
    return data.regions || [];
  } catch {
    return [];
  }
}

export async function fetchWhatsappStatus(): Promise<WhatsappStatusSnapshot | null> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/whatsapp/status', { headers });
    if (!res.ok) return null;
    return (await res.json()) as WhatsappStatusSnapshot;
  } catch {
    return null;
  }
}

export async function fetchWhatsappConsents(): Promise<WhatsappConsentRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/whatsapp/consents', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { consents?: WhatsappConsentRecord[] };
    return data.consents || [];
  } catch {
    return [];
  }
}

export async function upsertWhatsappConsent(payload: {
  phone: string;
  optedIn: boolean;
  source?: string;
}): Promise<WhatsappConsentRecord> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/whatsapp/consents', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    consent?: WhatsappConsentRecord;
    error?: string;
  };
  if (!res.ok || !data.consent) {
    throw new Error(data.error || 'Failed to update WhatsApp consent.');
  }
  return data.consent;
}

export async function sendWhatsappTestMessage(payload: {
  to: string;
  message?: string;
  templateName?: string;
  templateParams?: string[];
  recipientName?: string;
  provider?:
    | 'meta'
    | 'aisensy'
    | 'twilio_production'
    | 'dialog360'
    | 'gupshup'
    | 'wati'
    | 'interakt'
    | 'twilio_sandbox';
  allowSandbox?: boolean;
  idempotencyKey?: string;
}): Promise<{
  dispatched: boolean;
  status: string;
  provider?: string;
  sandbox?: boolean;
  duplicate?: boolean;
  externalMessageId?: string;
  message?: string;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/whatsapp/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    dispatched?: boolean;
    status?: string;
    provider?: string;
    sandbox?: boolean;
    duplicate?: boolean;
    externalMessageId?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok && res.status !== 503 && res.status !== 422) {
    throw new Error(data.error || data.message || 'WhatsApp send failed.');
  }
  return {
    dispatched: Boolean(data.dispatched),
    status: data.status || (res.status === 503 ? 'Not Configured' : 'Failed'),
    provider: data.provider,
    sandbox: data.sandbox,
    duplicate: data.duplicate,
    externalMessageId: data.externalMessageId,
    message: data.message || data.error,
  };
}

export async function fetchWhatsappMessages(): Promise<WhatsappMessageRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/whatsapp/messages', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { messages?: WhatsappMessageRecord[] };
    return data.messages || [];
  } catch {
    return [];
  }
}

export async function retryWhatsappMessage(
  messageId: string,
  allowSandbox = false
): Promise<{
  dispatched: boolean;
  status: string;
  provider?: string;
  message?: string;
  record?: WhatsappMessageRecord;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(
    `/api/v1/whatsapp/messages/${encodeURIComponent(messageId)}/retry`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ allowSandbox }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    dispatched?: boolean;
    status?: string;
    provider?: string;
    message?: string;
    error?: string;
    record?: WhatsappMessageRecord;
  };
  if (!res.ok && res.status !== 503 && res.status !== 422) {
    throw new Error(data.error || data.message || 'Retry failed.');
  }
  return {
    dispatched: Boolean(data.dispatched),
    status: data.status || 'Failed',
    provider: data.provider,
    message: data.message || data.error,
    record: data.record,
  };
}

export async function fetchSystemNotifications(): Promise<SystemNotificationRecord[]> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/notifications/system', { headers });
    if (!res.ok) return [];
    const data = (await res.json()) as { notifications?: SystemNotificationRecord[] };
    return data.notifications || [];
  } catch {
    return [];
  }
}

export async function triggerVerificationEmailNotice(): Promise<{
  dispatched: boolean;
  notification?: SystemNotificationRecord;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/auth/verification-email', {
    method: 'POST',
    headers,
  });
  return (await res.json()) as {
    dispatched: boolean;
    notification?: SystemNotificationRecord;
  };
}

export async function triggerPasswordResetNotice(email?: string): Promise<{
  dispatched: boolean;
  notification?: SystemNotificationRecord;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/auth/password-reset-email', {
    method: 'POST',
    headers,
    body: JSON.stringify(email ? { email } : {}),
  });
  return (await res.json()) as {
    dispatched: boolean;
    notification?: SystemNotificationRecord;
  };
}


export async function submitPublicUnsubscribe(payload: {
  email?: string;
  contactId?: string;
}): Promise<{ success: boolean; message?: string }> {
  const res = await fetch(endpoint('/api/v1/public/unsubscribe'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || data.message || 'Unsubscribe request failed.');
  }
  return {
    success: Boolean(data.success),
    message: data.message,
  };
}

// --- Varkyro Mail Infrastructure, Intelligent Sending Router & SMS Gateways ---

export type EmailRouteId =
  | 'smtp'
  | 'resend'
  | 'brevo'
  | 'ses'
  | 'sendgrid'
  | 'mailgun'
  | 'postmark'
  | 'sparkpost';

export type EmailRoutingMode = 'auto' | 'health_aware' | 'cost_aware' | 'manual';

export interface MailInfrastructureSnapshot {
  overallStatus: string;
  readinessNote: string;
  varkyroMta: {
    configured: boolean;
    enabledInRouter: boolean;
    hostConfigured: boolean;
    hostDisplay: string | null;
    port: number;
    implicitTls: boolean;
    authConfigured: boolean;
    allowNoAuth: boolean;
    dkimRotationReady: boolean;
    prerequisites: string[];
  };
  routingConfig: {
    ownerId: string;
    mode: EmailRoutingMode;
    preferredProvider: EmailRouteId;
    secondaryProvider?: EmailRouteId;
    fallbackOrder: EmailRouteId[];
    allowVarkyroMta: boolean;
    providerDailyLimits: Partial<Record<EmailRouteId, number>>;
    updatedAtIso: string;
  };
  providers: Array<{
    id: EmailRouteId;
    displayName: string;
    category: 'owned_mta' | 'api_relay' | 'cloud_email';
    configured: boolean;
    activeDefault: boolean;
    statusLabel: string;
    envRequired: string[];
    envOptional: string[];
    costPer1kUsd: number;
    costNote: string;
    regions: string[];
    summary: string;
    sentToday: number;
    dailyLimit: number | null;
    health: {
      attempts: number;
      successes: number;
      failures: number;
      ambiguousTimeouts: number;
      quotaExhaustedCount: number;
      consecutiveFailures: number;
      avgLatencyMs: number;
      lastError?: string;
      circuitOpenUntilIso?: string;
    };
  }>;
  queueStats: {
    queueDepth: number;
    deadLetterCount: number;
    deferredCount: number;
    ambiguousTimeoutCount: number;
  };
  deliverabilityStats: {
    sentCount: number;
    bouncedCount: number;
    complaintCount: number;
    suppressionCount: number;
  };
  recentDecisions: Array<{
    id: string;
    channel: string;
    idempotencyKey?: string;
    mode: string;
    selectedProvider: string;
    attemptedProviders: string[];
    skippedProviders: Array<{ provider: string; reason: string }>;
    outcome: string;
    estimatedCostUsd?: number;
    latencyMs: number;
    reason: string;
    createdAtIso: string;
  }>;
  checkedAtIso: string;
}

export interface SmtpProbeResponse {
  ok: boolean;
  configured: boolean;
  host: string;
  port: number;
  implicitTls: boolean;
  startTlsSupported: boolean;
  tlsEstablished: boolean;
  tlsProtocol?: string;
  greeting?: string;
  latencyMs: number;
  message: string;
  checkedAtIso: string;
}

export interface SmsProvidersSnapshot {
  activeProvider: string;
  activeConfigured: boolean;
  anyConfigured: boolean;
  consentsCount: number;
  routingConfig: {
    preferredProvider: string;
    fallbackOrder: string[];
    allowFallback: boolean;
    updatedAtIso: string;
  };
  providers: Array<{
    id: string;
    name: string;
    configured: boolean;
    active: boolean;
    statusLabel: string;
    envRequired: string[];
    envOptional: string[];
    estimatedCostPerSmsUsd: number;
    dltRequiredForIndia: boolean;
    regionCoverage: string;
    summary: string;
  }>;
}

export async function fetchMailInfrastructure(): Promise<MailInfrastructureSnapshot | null> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/infrastructure/mail', { headers });
    if (!res.ok) return null;
    return (await res.json()) as MailInfrastructureSnapshot;
  } catch {
    return null;
  }
}

export async function updateEmailRoutingPolicy(payload: {
  mode?: EmailRoutingMode;
  preferredProvider?: EmailRouteId;
  secondaryProvider?: EmailRouteId;
  fallbackOrder?: EmailRouteId[];
  allowVarkyroMta?: boolean;
  providerDailyLimits?: Partial<Record<EmailRouteId, number>>;
}): Promise<MailInfrastructureSnapshot['routingConfig']> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/infrastructure/routing', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    routingConfig?: MailInfrastructureSnapshot['routingConfig'];
    error?: string;
  };
  if (!res.ok || !data.routingConfig) {
    throw new Error(data.error || 'Failed to update email routing policy.');
  }
  return data.routingConfig;
}

export async function verifySmtpHandshake(): Promise<SmtpProbeResponse> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/infrastructure/smtp/verify', {
    method: 'POST',
    headers,
  });
  return (await res.json()) as SmtpProbeResponse;
}

export async function updateWhatsappRoutingPolicy(payload: {
  preferredProvider: string;
  fallbackOrder?: string[];
  allowFallback?: boolean;
}): Promise<void> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/whatsapp/routing', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to update WhatsApp routing.');
  }
}

export async function fetchSmsProviders(): Promise<SmsProvidersSnapshot | null> {
  try {
    const headers = await authHeaders();
    const res = await authenticatedFetch('/api/v1/sms/providers', { headers });
    if (!res.ok) return null;
    return (await res.json()) as SmsProvidersSnapshot;
  } catch {
    return null;
  }
}

export async function updateSmsRoutingPolicy(payload: {
  preferredProvider: string;
  fallbackOrder?: string[];
  allowFallback?: boolean;
}): Promise<void> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/sms/routing', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to update SMS routing.');
  }
}

export async function upsertSmsConsent(payload: {
  phone: string;
  optedIn: boolean;
  source?: string;
}): Promise<void> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/sms/consents', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to save SMS consent.');
  }
}

export async function sendSmsTestMessage(payload: {
  to: string;
  message: string;
  provider?: string;
  templateId?: string;
}): Promise<{
  dispatched: boolean;
  status: string;
  provider?: string;
  regulatoryWarning?: string;
  message?: string;
}> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/sms/send', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    dispatched?: boolean;
    status?: string;
    provider?: string;
    regulatoryWarning?: string;
    message?: string;
    error?: string;
  };
  if (!res.ok && res.status !== 503 && res.status !== 422) {
    throw new Error(data.error || data.message || 'SMS send failed.');
  }
  return {
    dispatched: Boolean(data.dispatched),
    status: data.status || 'Not Configured',
    provider: data.provider,
    regulatoryWarning: data.regulatoryWarning,
    message: data.message || data.error,
  };
}

// --- Varkyro Ultimate Power-Up Control Center API Helpers ---

async function ccJson<T = Record<string, any>>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders();
  const res = await authenticatedFetch(path, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const fetchControlCenterSnapshot = () => ccJson('/api/v1/control-center');
export const analyzeEmailWithAi = (payload: {
  subject: string;
  text?: string;
  html?: string;
  fromAddress?: string;
  recipientEmail?: string;
}) => ccJson('/api/v1/intelligence/analyze', { method: 'POST', body: JSON.stringify(payload) });
export const fetchIntelligenceHistory = () => ccJson('/api/v1/intelligence/history');

export const searchInboundIntelligenceApi = (q = '', category = '') => {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (category) params.set('category', category);
  const qs = params.toString();
  return ccJson(`/api/v1/inbound/search${qs ? `?${qs}` : ''}`);
};
export const fetchInboundRulesApi = () => ccJson('/api/v1/inbound/rules');
export const createInboundRuleApi = (payload: {
  name: string;
  priority?: number;
  conditions: { fromContains?: string; subjectContains?: string; category?: string; minPhishingRisk?: number };
  action: 'deliver_inbox' | 'quarantine' | 'tag_category' | 'route_folder' | 'forward_webhook' | 'reject';
  actionTarget?: string;
}) => ccJson('/api/v1/inbound/rules', { method: 'POST', body: JSON.stringify(payload) });
export const deleteInboundRuleApi = (id: string) => ccJson(`/api/v1/inbound/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const fetchWorkflowsApi = () => ccJson('/api/v1/workflows');
export const createWorkflowApi = (payload: Record<string, unknown>) =>
  ccJson('/api/v1/workflows', { method: 'POST', body: JSON.stringify(payload) });
export const updateWorkflowStatusApi = (id: string, status: 'draft' | 'active' | 'paused' | 'archived') =>
  ccJson(`/api/v1/workflows/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
export const testRunWorkflowApi = (id: string, payload: { recipient?: string; mode?: 'test' | 'dry_run'; recordConversion?: boolean }) =>
  ccJson(`/api/v1/workflows/${encodeURIComponent(id)}/test-run`, { method: 'POST', body: JSON.stringify(payload) });
export const deleteWorkflowApi = (id: string) => ccJson(`/api/v1/workflows/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const fetchSecurityIntelligenceApi = () => ccJson('/api/v1/security/intelligence');
export const createSecurityIncidentApi = (payload: { title: string; detail: string; severity: string; category: string }) =>
  ccJson('/api/v1/security/incidents', { method: 'POST', body: JSON.stringify(payload) });
export const updateSecurityIncidentApi = (id: string, status: string, note?: string) =>
  ccJson(`/api/v1/security/incidents/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status, note }) });

export const fetchAgentWorkforceApi = () => ccJson('/api/v1/agents');
export const createAgentApi = (payload: { name: string; department: string; specialty: string }) =>
  ccJson('/api/v1/agents', { method: 'POST', body: JSON.stringify(payload) });
export const assignAgentTaskApi = (payload: {
  agentId: string;
  title: string;
  objective: string;
  actionCategory: string;
}) => ccJson('/api/v1/agents/tasks', { method: 'POST', body: JSON.stringify(payload) });
export const decideAgentApprovalApi = (taskId: string, decision: 'approved' | 'rejected', note?: string) =>
  ccJson(`/api/v1/agents/tasks/${encodeURIComponent(taskId)}/approval`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });

export const fetchEnterpriseAnalyticsApi = () => ccJson('/api/v1/enterprise/analytics');
export async function downloadAnalyticsCsvApi(): Promise<string> {
  const headers = await authHeaders();
  const res = await authenticatedFetch('/api/v1/enterprise/analytics/export.csv', { method: 'GET', headers });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  return res.text();
}
export const fetchOrganizationBrandingApi = () => ccJson('/api/v1/enterprise/branding');
export const updateOrganizationBrandingApi = (payload: Record<string, unknown>) =>
  ccJson('/api/v1/enterprise/branding', { method: 'PATCH', body: JSON.stringify(payload) });
export const fetchSupportTicketsApi = () => ccJson('/api/v1/enterprise/support-tickets');
export const createSupportTicketApi = (payload: { subject: string; message: string; priority: string; category?: string }) =>
  ccJson('/api/v1/enterprise/support-tickets', { method: 'POST', body: JSON.stringify(payload) });

export async function runApiPlaygroundRequest(method: 'GET' | 'POST', path: string, bodyText?: string): Promise<{ status: number; traceId: string | null; body: string }> {
  const safePath = path.startsWith('/api/') ? path : `/api/${path.replace(/^\/+/, '')}`;
  const headers = await authHeaders();
  const res = await authenticatedFetch(safePath, {
    method,
    headers,
    body: method === 'POST' && bodyText?.trim() ? bodyText : undefined,
  });
  const traceId = res.headers.get('x-varkyro-trace-id');
  const text = await res.text();
  return { status: res.status, traceId, body: text };
}

// --- Global Festival Intelligence & Dynamic Brand Transformation Helpers ---

export async function fetchActiveFestivalApi(queryString: string): Promise<Response> {
  return fetch(endpoint(`/api/v1/festivals/active?${queryString}`));
}

export async function updateUserFestivalPreferencesApi(
  payload: Record<string, unknown>
): Promise<Response> {
  const headers = await authHeaders();
  return authenticatedFetch('/api/v1/festivals/preferences', {
    method: 'PUT',
    headers,
    body: JSON.stringify(payload),
  });
}

export const fetchFestivalAdminOverviewApi = (queryString = '') =>
  ccJson(`/api/v1/festivals/admin/overview${queryString ? `?${queryString}` : ''}`);

export const createAdminFestivalApi = (payload: Record<string, unknown>) =>
  ccJson('/api/v1/festivals/admin/festivals', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const updateAdminFestivalApi = (id: string, patch: Record<string, unknown>) =>
  ccJson(`/api/v1/festivals/admin/festivals/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });

export const deleteAdminFestivalApi = (id: string) =>
  ccJson(`/api/v1/festivals/admin/festivals/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const syncFestivalYearApi = (year: number) =>
  ccJson('/api/v1/festivals/admin/sync', {
    method: 'POST',
    body: JSON.stringify({ year }),
  });
