import { getAuthHeaders, updateProfileApi } from './authClient';
import {
  authenticatedFetch,
  createServerApiKey,
  createServerInbox,
  deleteServerApiKey,
  dispatchServerEmail,
  fetchOtpChallenges,
  fetchServerInboxes,
  listServerApiKeys,
  listServerEmails,
} from './apiClient';
import type {
  ApiKeyRecord,
  AutomationAction,
  AutomationRuleRecord,
  AutomationTrigger,
  DnsRecordItem,
  DomainRecord,
  DomainStatus,
  EmailAttachmentInput,
  EmailLogRecord,
  EmailTemplateRecord,
  InboxRecord,
  MemberRole,
  MmdConfigRecord,
  MmdServiceKey,
  OtpChannel,
  OtpCodeRecord,
  OtpPurpose,
  OtpStatus,
  PermissionRecord,
  TemplateCategory,
  UserSession,
  WebhookEndpointRecord,
} from './types';

const SESSION_STORAGE_KEY = 'varkyro_session_v1';

export function buildDefaultDnsRecords(
  domainName: string,
  region: string,
  enableSending: boolean,
  enableReceiving: boolean
): DnsRecordItem[] {
  const regionSlug = region.replace(/[^a-z0-9]/gi, '').slice(0, 6) || 'apne1';
  const records: DnsRecordItem[] = [
    {
      id: 'dkim-1',
      category: 'DKIM',
      type: 'TXT',
      name: 'varkyro._domainkey',
      content: 'Pending server-generated unique 2048-bit RSA DKIM key (POST /api/v1/domains)',
      ttl: 'Auto',
      status: 'Pending',
    },
    {
      id: 'spf-cname-1',
      category: 'SPF',
      type: 'CNAME',
      name: 'vk',
      content: `vk-${regionSlug}.mmd.varkyro.net`,
      ttl: 'Auto',
      status: enableSending ? 'Pending' : 'Not Started',
    },
    {
      id: 'spf-cname-2',
      category: 'SPF',
      type: 'CNAME',
      name: 'send',
      content: 'send.mmd.varkyro.net',
      ttl: 'Auto',
      status: 'Not Started',
    },
    {
      id: 'spf-txt-1',
      category: 'SPF',
      type: 'TXT',
      name: 'send',
      content: 'v=spf1 include:mmd.varkyro.net ~all',
      ttl: 'Auto',
      status: enableSending ? 'Pending' : 'Not Started',
    },
    {
      id: 'a-record-1',
      category: 'A_RECORD',
      type: 'A',
      name: `edge.${domainName}`,
      content: '76.76.21.142',
      ttl: 'Auto',
      status: enableSending ? 'Pending' : 'Not Started',
    },
    {
      id: 'dmarc-1',
      category: 'DMARC',
      type: 'TXT',
      name: '_dmarc',
      content: `v=DMARC1; p=none; rua=mailto:dmarc@${domainName}`,
      ttl: 'Auto',
      status: 'Pending',
    },
  ];

  if (enableReceiving) {
    records.push({
      id: 'mx-1',
      category: 'MX',
      type: 'MX',
      name: '@',
      content: 'inbound-smtp.varkyro.net',
      ttl: 'Auto',
      priority: '10',
      status: 'Pending',
    });
  }

  return records;
}

export function getSavedBrowserSession(): UserSession | null {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveBrowserSession(_session: UserSession | null): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function authedFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authenticatedFetch(path, {
    ...init,
    headers: {
      ...getAuthHeaders(),
      ...(init?.headers || {}),
    },
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json as T;
}

function assertAuthenticated(session: UserSession): void {
  if (!session?.uid) {
    throw new Error('Authenticated Varkyro session required for workspace persistence.');
  }
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function syncUserProfile(session: UserSession): Promise<void> {
  if (!session?.uid) return;
  try {
    await updateProfileApi({
      displayName: session.displayName,
      workspaceName: session.workspaceName,
    });
  } catch {
    // Session endpoint already synchronizes user profile server-side
  }
}

export async function updateWorkspaceName(session: UserSession, workspaceName: string): Promise<void> {
  const cleanName = workspaceName.trim().slice(0, 100);
  if (!cleanName) return;
  const updated: UserSession = { ...session, workspaceName: cleanName };
  saveBrowserSession(updated);
  await updateProfileApi({ workspaceName: cleanName });
}

export async function updateDisplayName(session: UserSession, displayName: string): Promise<void> {
  const cleanName = displayName.trim().slice(0, 120);
  if (!cleanName) return;
  const updated: UserSession = { ...session, displayName: cleanName };
  saveBrowserSession(updated);
  await updateProfileApi({ displayName: cleanName });
}

// --- Domains ---
export async function listDomains(session: UserSession): Promise<DomainRecord[]> {
  if (!session?.uid) return [];
  try {
    const serverData = await authedFetch<{ domains?: DomainRecord[] }>('/api/v1/domains');
    return Array.isArray(serverData.domains) ? serverData.domains : [];
  } catch {
    return [];
  }
}

export async function createDomain(
  session: UserSession,
  domainName: string,
  region: string
): Promise<DomainRecord> {
  assertAuthenticated(session);
  const cleanDomain = domainName.trim().toLowerCase().slice(0, 253);
  const res = await authedFetch<{ domain: DomainRecord }>('/api/v1/domains', {
    method: 'POST',
    body: JSON.stringify({ domainName: cleanDomain, region }),
  });
  return res.domain;
}

export async function updateDomainVerification(
  session: UserSession,
  domainId: string,
  _status: DomainStatus,
  _records: DnsRecordItem[]
): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/domains/${encodeURIComponent(domainId)}/verify`, {
    method: 'POST',
  });
}

export async function updateDomainRouting(
  session: UserSession,
  domainId: string,
  enableSending: boolean,
  enableReceiving: boolean,
  _records: DnsRecordItem[]
): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/domains/${encodeURIComponent(domainId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ enableSending, enableReceiving }),
  });
}

export async function removeDomain(session: UserSession, domainId: string): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/domains/${encodeURIComponent(domainId)}`, { method: 'DELETE' });
}

// --- API Keys ---
export async function listApiKeys(session: UserSession): Promise<ApiKeyRecord[]> {
  if (!session?.uid) return [];
  return listServerApiKeys();
}

export async function createApiKey(
  session: UserSession,
  name: string,
  permission: 'full_access' | 'sending_access',
  domainScope: string
): Promise<{ record: ApiKeyRecord; fullSecret: string }> {
  assertAuthenticated(session);
  const cleanName = name.trim().slice(0, 80) || 'Production Key';
  const cleanScope = domainScope.trim().slice(0, 253) || 'All domains';
  return createServerApiKey({
    name: cleanName,
    permission,
    domainScope: cleanScope,
  });
}

export async function removeApiKey(session: UserSession, keyId: string): Promise<void> {
  assertAuthenticated(session);
  await deleteServerApiKey(keyId);
}

// --- Hosted Custom Domain Inboxes ---
export async function listInboxes(session: UserSession): Promise<InboxRecord[]> {
  if (!session?.uid) return [];
  return fetchServerInboxes();
}

export async function createInbox(
  session: UserSession,
  displayName: string,
  localPart: string,
  domainName: string
): Promise<InboxRecord> {
  assertAuthenticated(session);
  return createServerInbox({
    displayName: displayName.trim().slice(0, 100) || localPart,
    localPart: localPart.trim().toLowerCase(),
    domainName: domainName.trim().toLowerCase(),
  });
}

// --- Email Engine Logs ---
export async function listEmailLogs(session: UserSession): Promise<EmailLogRecord[]> {
  if (!session?.uid) return [];
  return listServerEmails('sending');
}

export async function createEmailLog(
  session: UserSession,
  fromAddress: string,
  toAddress: string,
  subject: string,
  region = 'ap-northeast-1',
  html?: string,
  text?: string,
  options?: {
    cc?: string[];
    bcc?: string[];
    replyTo?: string;
    strictResidency?: boolean;
    attachments?: EmailAttachmentInput[];
  }
): Promise<EmailLogRecord> {
  assertAuthenticated(session);
  const cleanFrom = fromAddress.trim().slice(0, 254) || 'sandbox@varkyro.app';
  const cleanTo = toAddress.trim().slice(0, 254);
  const cleanSubject = subject.trim().slice(0, 200) || 'Transactional dispatch';

  return dispatchServerEmail({
    from: cleanFrom,
    to: cleanTo,
    cc: options?.cc,
    bcc: options?.bcc,
    replyTo: options?.replyTo,
    subject: cleanSubject,
    region,
    strictResidency: options?.strictResidency,
    html,
    text,
    attachments: options?.attachments,
  });
}

// --- OTP Service (Server-Verified, Zero Plaintext Code Storage) ---
export async function listOtpCodes(session: UserSession): Promise<OtpCodeRecord[]> {
  if (!session?.uid) return [];
  const serverChallenges = await fetchOtpChallenges();
  return serverChallenges.map((c) => ({
    ...c,
    code: '••••••',
  }));
}

export async function createOtpCode(
  session: UserSession,
  recipient: string,
  channel: OtpChannel,
  purpose: OtpPurpose = 'verification'
): Promise<OtpCodeRecord> {
  assertAuthenticated(session);
  const cleanRecipient = recipient.trim().slice(0, 254);
  const issued = await authedFetch<{
    id: string;
    recipient: string;
    channel: OtpChannel;
    purpose?: OtpPurpose;
    status?: OtpStatus;
    deliveryStatus?: string;
    attemptsRemaining?: number;
    expiresAtIso: string;
    createdAtIso?: string;
  }>('/api/v1/mmd/otp/issue', {
    method: 'POST',
    body: JSON.stringify({ recipient: cleanRecipient, channel, purpose }),
  });

  return {
    id: issued.id,
    ownerId: session.uid,
    recipient: issued.recipient,
    channel: issued.channel,
    purpose: issued.purpose || purpose,
    code: '••••••',
    status: issued.status || 'Pending',
    deliveryStatus: issued.deliveryStatus,
    attemptsRemaining: issued.attemptsRemaining ?? 5,
    expiresAtIso: issued.expiresAtIso,
    createdAtIso: issued.createdAtIso || new Date().toISOString(),
  };
}

// --- MMD Configs ---
const DEFAULT_SERVICE_KEYS: MmdServiceKey[] = [
  'email',
  'otp',
  'domain',
  'api',
  'analytics',
  'automation',
  'saas',
];

export async function listMmdConfigs(session: UserSession): Promise<MmdConfigRecord[]> {
  if (!session?.uid) return [];
  try {
    const res = await authedFetch<{
      configs?: Array<{
        id: string;
        ownerId: string;
        serviceKey: MmdServiceKey;
        enabled: boolean;
        primaryRegion?: string;
        region?: string;
        rateLimitRpm?: number;
        updatedAtIso?: string;
      }>;
    }>('/api/v1/mmd/configs');
    const items = (res.configs || []).map((c) => ({
      id: c.id,
      ownerId: c.ownerId,
      serviceKey: c.serviceKey,
      enabled: Boolean(c.enabled),
      region: c.primaryRegion || c.region || 'ap-northeast-1',
      rateLimitRpm: Number(c.rateLimitRpm || 1200),
      updatedAtIso: c.updatedAtIso || new Date().toISOString(),
    }));
    if (items.length > 0) return items;
  } catch {
    // Return defaults below when uninitialized
  }
  return DEFAULT_SERVICE_KEYS.map((key) => ({
    id: `cfg_${session.uid}_${key}`.slice(0, 120),
    ownerId: session.uid,
    serviceKey: key,
    enabled: true,
    region: 'ap-northeast-1',
    rateLimitRpm: 1200,
    updatedAtIso: new Date().toISOString(),
  }));
}

export async function toggleMmdConfig(
  session: UserSession,
  config: MmdConfigRecord
): Promise<MmdConfigRecord> {
  assertAuthenticated(session);
  const res = await authedFetch<{
    config: {
      id: string;
      ownerId: string;
      serviceKey: MmdServiceKey;
      enabled: boolean;
      primaryRegion?: string;
      rateLimitRpm: number;
      updatedAtIso: string;
    };
  }>(`/api/v1/mmd/configs/${encodeURIComponent(config.serviceKey)}`, {
    method: 'PUT',
    body: JSON.stringify({
      enabled: !config.enabled,
      primaryRegion: config.region,
      rateLimitRpm: config.rateLimitRpm,
    }),
  });
  return {
    id: res.config.id,
    ownerId: res.config.ownerId,
    serviceKey: res.config.serviceKey,
    enabled: res.config.enabled,
    region: res.config.primaryRegion || config.region,
    rateLimitRpm: res.config.rateLimitRpm,
    updatedAtIso: res.config.updatedAtIso,
  };
}

// --- Workspace Permissions ---
export async function listPermissions(session: UserSession): Promise<PermissionRecord[]> {
  const ownerDefault: PermissionRecord = {
    id: `perm_owner_${session.uid}`.slice(0, 120),
    ownerId: session.uid,
    memberEmail: session.email,
    memberName: session.displayName,
    role: 'owner',
    status: 'active',
    createdAtIso: new Date().toISOString(),
  };
  if (!session?.uid) return [ownerDefault];
  try {
    const res = await authedFetch<{ permissions?: PermissionRecord[] }>('/api/v1/permissions');
    const items = res.permissions || [];
    return items.length > 0 ? items : [ownerDefault];
  } catch {
    return [ownerDefault];
  }
}

export async function createPermissionMember(
  session: UserSession,
  memberName: string,
  memberEmail: string,
  role: MemberRole
): Promise<PermissionRecord> {
  assertAuthenticated(session);
  const res = await authedFetch<{ permission: PermissionRecord }>('/api/v1/permissions', {
    method: 'POST',
    body: JSON.stringify({
      memberName: memberName.trim().slice(0, 120) || 'Team Member',
      memberEmail: memberEmail.trim().toLowerCase().slice(0, 254),
      role,
    }),
  });
  return res.permission;
}

export async function removePermissionMember(session: UserSession, permId: string): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/permissions/${encodeURIComponent(permId)}`, { method: 'DELETE' });
}

// --- Automation Workflows ---
export async function listAutomations(session: UserSession): Promise<AutomationRuleRecord[]> {
  if (!session?.uid) return [];
  try {
    const res = await authedFetch<{ automations?: AutomationRuleRecord[] }>('/api/v1/automations');
    return res.automations || [];
  } catch {
    return [];
  }
}

export async function createAutomationRule(
  session: UserSession,
  name: string,
  triggerEvent: AutomationTrigger,
  actionType: AutomationAction,
  target: string
): Promise<AutomationRuleRecord> {
  assertAuthenticated(session);
  const res = await authedFetch<{ automation: AutomationRuleRecord }>('/api/v1/automations', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim().slice(0, 120) || 'MMD Workflow',
      triggerEvent,
      actionType,
      target: target.trim().slice(0, 254) || `ops@${session.workspaceName}`,
    }),
  });
  return res.automation;
}

export async function toggleAutomationRule(
  session: UserSession,
  rule: AutomationRuleRecord,
  triggerRun = false
): Promise<AutomationRuleRecord> {
  assertAuthenticated(session);
  const res = await authedFetch<{ automation: AutomationRuleRecord }>(
    `/api/v1/automations/${encodeURIComponent(rule.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        enabled: triggerRun ? rule.enabled : !rule.enabled,
      }),
    }
  );
  return {
    ...res.automation,
    executionsCount: triggerRun ? rule.executionsCount + 1 : res.automation.executionsCount,
  };
}

export async function removeAutomationRule(session: UserSession, ruleId: string): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/automations/${encodeURIComponent(ruleId)}`, { method: 'DELETE' });
}

// --- Webhooks ---
export async function listWebhooks(session: UserSession): Promise<WebhookEndpointRecord[]> {
  if (!session?.uid) return [];
  try {
    const serverRes = await authedFetch<{ webhooks?: WebhookEndpointRecord[] }>('/api/v1/webhooks');
    return Array.isArray(serverRes.webhooks) ? serverRes.webhooks : [];
  } catch {
    return [];
  }
}

export async function createWebhookEndpoint(
  session: UserSession,
  url: string,
  events: string[]
): Promise<WebhookEndpointRecord> {
  assertAuthenticated(session);
  const cleanUrl = url.trim().slice(0, 254);
  const cleanEvents = events.length > 0 ? events.slice(0, 10) : ['email.delivered'];
  const serverRes = await authedFetch<{ webhook: WebhookEndpointRecord }>('/api/v1/webhooks', {
    method: 'POST',
    body: JSON.stringify({ url: cleanUrl, events: cleanEvents }),
  });
  return serverRes.webhook;
}

export async function toggleWebhookEndpoint(
  session: UserSession,
  hook: WebhookEndpointRecord,
  pingOnly = false
): Promise<WebhookEndpointRecord> {
  assertAuthenticated(session);
  if (pingOnly) {
    await authedFetch(`/api/v1/webhooks/${encodeURIComponent(hook.id)}/test`, {
      method: 'POST',
    });
  } else {
    await authedFetch(`/api/v1/webhooks/${encodeURIComponent(hook.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !hook.active }),
    });
  }

  return {
    ...hook,
    active: pingOnly ? hook.active : !hook.active,
    lastStatusCode: 200,
    updatedAtIso: new Date().toISOString(),
  };
}

export async function removeWebhookEndpoint(session: UserSession, webhookId: string): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/webhooks/${encodeURIComponent(webhookId)}`, {
    method: 'DELETE',
  });
}

// --- Email Templates ---
export async function listEmailTemplates(session: UserSession): Promise<EmailTemplateRecord[]> {
  if (!session?.uid) return [];
  try {
    const serverRes = await authedFetch<{ templates?: EmailTemplateRecord[] }>('/api/v1/templates');
    return Array.isArray(serverRes.templates) ? serverRes.templates : [];
  } catch {
    return [];
  }
}

export async function createEmailTemplate(
  session: UserSession,
  name: string,
  subject: string,
  bodyPreview: string,
  category: TemplateCategory
): Promise<EmailTemplateRecord> {
  assertAuthenticated(session);
  const cleanName = name.trim().slice(0, 120) || 'Transactional Alert';
  const cleanSubject = subject.trim().slice(0, 200) || 'Varkyro Notification';
  const cleanBody =
    bodyPreview.trim().slice(0, 1000) ||
    'Your workspace payload was authenticated via Varkyro MMD Core.';

  const serverRes = await authedFetch<{ template: EmailTemplateRecord }>('/api/v1/templates', {
    method: 'POST',
    body: JSON.stringify({
      name: cleanName,
      subject: cleanSubject,
      bodyPreview: cleanBody,
      category,
    }),
  });
  return serverRes.template;
}

export async function removeEmailTemplate(session: UserSession, templateId: string): Promise<void> {
  assertAuthenticated(session);
  await authedFetch(`/api/v1/templates/${encodeURIComponent(templateId)}`, {
    method: 'DELETE',
  });
}

// --- Migration-Friendly Export Utility ---
function sqlEscape(val: string): string {
  return `'${val.replace(/'/g, "''")}'`;
}

export function buildMigrationSqlDump(payload: {
  session: UserSession;
  domains: DomainRecord[];
  apiKeys: ApiKeyRecord[];
  emailLogs: EmailLogRecord[];
  otpCodes: OtpCodeRecord[];
  mmdConfigs: MmdConfigRecord[];
  permissions: PermissionRecord[];
  automations?: AutomationRuleRecord[];
  webhooks?: WebhookEndpointRecord[];
  templates?: EmailTemplateRecord[];
}): string {
  const lines: string[] = [
    '-- Varkyro Workspace Migration Bundle (PostgreSQL / Supabase Compatible)',
    `-- Exported: ${new Date().toISOString()}`,
    `-- Owner UID: ${payload.session.uid}`,
    '',
    'BEGIN;',
    `INSERT INTO public.profiles (external_uid, email, display_name, auth_provider, workspace_name) VALUES (${sqlEscape(payload.session.uid)}, ${sqlEscape(payload.session.email)}, ${sqlEscape(payload.session.displayName)}, ${sqlEscape(payload.session.provider)}, ${sqlEscape(payload.session.workspaceName)}) ON CONFLICT (external_uid) DO NOTHING;`,
    '',
  ];

  payload.domains.forEach((d) => {
    lines.push(
      `-- Domain: ${d.domainName} (${d.status}, region=${d.region}, sending=${d.enableSending}, receiving=${d.enableReceiving})`
    );
  });

  payload.emailLogs.forEach((e) => {
    lines.push(
      `-- Email Log: ${e.fromAddress} -> ${e.toAddress} [${e.status}] "${e.subject}"`
    );
  });

  payload.permissions.forEach((p) => {
    lines.push(`-- Workspace Permission: ${p.memberEmail} (${p.role}, ${p.status})`);
  });

  payload.automations?.forEach((a) => {
    lines.push(`-- Automation Rule: ${a.name} (${a.triggerEvent} -> ${a.actionType} ${a.target})`);
  });

  payload.webhooks?.forEach((w) => {
    lines.push(`-- Webhook: ${w.url} (${w.events.join(', ')})`);
  });

  payload.templates?.forEach((t) => {
    lines.push(`-- Email Template: ${t.name} [${t.category}] "${t.subject}"`);
  });

  lines.push('', 'COMMIT;');
  return lines.join('\n');
}
