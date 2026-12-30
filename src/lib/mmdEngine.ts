import { authenticatedFetch } from './apiClient';
import { getAuthHeaders, getStoredSessionToken } from './authClient';
import type {
  ApiKeyRecord,
  AutomationRuleRecord,
  DashboardSection,
  DomainRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  MmdActivityEvent,
  MmdConfigRecord,
  MmdControlPlaneSnapshot,
  MmdOrchestratedServiceKey,
  MmdServiceReport,
  OtpCodeRecord,
  PermissionRecord,
  UserSession,
  WebhookEndpointRecord,
} from './types';

export interface MmdWorkspaceStateInput {
  session: UserSession;
  domains: DomainRecord[];
  apiKeys: ApiKeyRecord[];
  emailLogs: EmailLogRecord[];
  otpCodes: OtpCodeRecord[];
  mmdConfigs: MmdConfigRecord[];
  permissions: PermissionRecord[];
  automations: AutomationRuleRecord[];
  webhooks: WebhookEndpointRecord[];
  templates: EmailTemplateRecord[];
}

export interface MmdTransportAdapter {
  syncControlPlane: (uid: string) => Promise<MmdControlPlaneSnapshot | null>;
  emitEvent: (
    uid: string,
    event: Omit<MmdActivityEvent, 'id' | 'timestampIso'>
  ) => Promise<void>;
}

const httpMmdTransport: MmdTransportAdapter = {
  async syncControlPlane(_uid: string): Promise<MmdControlPlaneSnapshot | null> {
    try {
      const res = await authenticatedFetch('/api/v1/mmd/control-plane', {
        headers: getAuthHeaders(),
      });
      if (!res.ok) return null;
      return (await res.json()) as MmdControlPlaneSnapshot;
    } catch {
      return null;
    }
  },
  async emitEvent(_uid, event): Promise<void> {
    try {
      if (!getStoredSessionToken() && typeof document === 'undefined') return;
      await authenticatedFetch('/api/v1/mmd/events', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(event),
      });
    } catch {
      // Non-fatal telemetry dispatch failure; do not crash caller UI
    }
  },
};

export interface MmdServiceDefinition {
  key: MmdOrchestratedServiceKey;
  name: string;
  category: MmdServiceReport['category'];
  targetSection: DashboardSection;
  configKey?: MmdConfigRecord['serviceKey'];
}

export const MMD_SERVICE_REGISTRY: MmdServiceDefinition[] = [
  { key: 'authentication', name: 'Authentication', category: 'Security', targetSection: 'account' },
  { key: 'users', name: 'Users & RBAC', category: 'Core', targetSection: 'settings', configKey: 'saas' },
  { key: 'email', name: 'Email Engine', category: 'Delivery', targetSection: 'emails', configKey: 'email' },
  { key: 'otp', name: 'OTP Engine', category: 'Security', targetSection: 'otp', configKey: 'otp' },
  { key: 'domain', name: 'Domain Management', category: 'Core', targetSection: 'domains', configKey: 'domain' },
  { key: 'domain-health', name: 'Domain Health', category: 'Delivery', targetSection: 'domain-health', configKey: 'domain' },
  { key: 'dns', name: 'DNS Verification', category: 'Core', targetSection: 'domains', configKey: 'domain' },
  { key: 'api', name: 'API Platform', category: 'Core', targetSection: 'api-keys', configKey: 'api' },
  { key: 'analytics', name: 'Analytics', category: 'Operations', targetSection: 'metrics', configKey: 'analytics' },
  { key: 'automation', name: 'Automation', category: 'Delivery', targetSection: 'automations', configKey: 'automation' },
  { key: 'notifications', name: 'Notifications', category: 'Delivery', targetSection: 'broadcasts' },
  { key: 'webhooks', name: 'Webhooks', category: 'Delivery', targetSection: 'webhooks', configKey: 'automation' },
  { key: 'security', name: 'Security Center', category: 'Security', targetSection: 'account' },
  { key: 'devtools', name: 'Developer Tools', category: 'Core', targetSection: 'api-keys', configKey: 'api' },
  { key: 'admin', name: 'Admin Console', category: 'Operations', targetSection: 'admin' },
  { key: 'monitoring', name: 'Monitoring', category: 'Operations', targetSection: 'monitoring' },
  { key: 'audit', name: 'Audit Logs', category: 'Security', targetSection: 'logs' },
  { key: 'backup', name: 'Backup & Restore', category: 'Operations', targetSection: 'admin' },
];

type TimelineListener = (events: MmdActivityEvent[]) => void;

/**
 * MMD (Master Management & Distribution) — Central Varkyro Control Plane Engine.
 * All 18 platform subsystems route actions, telemetry, and health reports through this hub.
 * Transport-agnostic adapter design supports self-hosted migration with zero domain rewrites.
 */
class MmdControlPlaneOrchestrator {
  private transport: MmdTransportAdapter = httpMmdTransport;
  private localTimeline: MmdActivityEvent[] = [];
  private listeners = new Set<TimelineListener>();
  private serviceCounters = new Map<MmdOrchestratedServiceKey, number>();

  setTransport(adapter: MmdTransportAdapter) {
    this.transport = adapter;
  }

  subscribe(listener: TimelineListener): () => void {
    this.listeners.add(listener);
    listener([...this.localTimeline]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const snapshot = [...this.localTimeline];
    this.listeners.forEach((fn) => fn(snapshot));
  }

  async reportEvent(
    uid: string,
    payload: Omit<MmdActivityEvent, 'id' | 'timestampIso'>
  ): Promise<MmdActivityEvent> {
    const event: MmdActivityEvent = {
      ...payload,
      id: `mmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestampIso: new Date().toISOString(),
    };
    this.localTimeline.unshift(event);
    if (this.localTimeline.length > 60) {
      this.localTimeline.length = 60;
    }
    this.serviceCounters.set(
      payload.service,
      (this.serviceCounters.get(payload.service) || 0) + 1
    );
    this.notify();
    void this.transport.emitEvent(uid, payload);
    return event;
  }

  getLocalTimeline(): MmdActivityEvent[] {
    return [...this.localTimeline];
  }

  async fetchMergedControlPlane(
    input: MmdWorkspaceStateInput
  ): Promise<MmdControlPlaneSnapshot> {
    const remote = await this.transport.syncControlPlane(input.session.uid);
    const nowIso = new Date().toISOString();

    const verifiedDomains = input.domains.filter((d) => d.status === 'verified').length;
    const verifiedOtps = input.otpCodes.filter((o) => o.status === 'Verified').length;
    const deliveredEmails = input.emailLogs.filter(
      (e) => e.status === 'Delivered' || e.status === 'Opened'
    ).length;

    const remoteMap = new Map(
      (remote?.services || []).map((svc) => [svc.key, svc] as const)
    );

    const services: MmdServiceReport[] = MMD_SERVICE_REGISTRY.map((def) => {
      const cfg = def.configKey
        ? input.mmdConfigs.find((c) => c.serviceKey === def.configKey)
        : undefined;
      const remoteSvc = remoteMap.get(def.key);
      const localCount = this.serviceCounters.get(def.key) || 0;

      let summaryMetric = remoteSvc?.summaryMetric || 'Operational';
      if (def.key === 'authentication') summaryMetric = `${input.session.provider} SSO`;
      if (def.key === 'users') summaryMetric = `${Math.max(1, input.permissions.length)} members`;
      if (def.key === 'email')
        summaryMetric =
          input.emailLogs.length === 0
            ? 'No sends yet'
            : `${deliveredEmails}/${input.emailLogs.length} logged`;
      if (def.key === 'otp') summaryMetric = `${verifiedOtps}/${input.otpCodes.length} verified`;
      if (def.key === 'domain') summaryMetric = `${verifiedDomains}/${input.domains.length} active`;
      if (def.key === 'domain-health') summaryMetric = verifiedDomains > 0 ? 'DNS Audit Ready' : 'Scan Domain';
      if (def.key === 'dns') summaryMetric = `${input.domains.reduce((a, d) => a + d.records.length, 0)} records`;
      if (def.key === 'api') summaryMetric = `${input.apiKeys.length} keys`;
      if (def.key === 'analytics')
        summaryMetric = input.emailLogs.length === 0 ? 'No Data Yet' : `${input.emailLogs.length} tracked`;
      if (def.key === 'automation') summaryMetric = `${input.automations.filter((a) => a.enabled).length} active rules`;
      if (def.key === 'notifications') summaryMetric = `${input.templates.length} templates`;
      if (def.key === 'webhooks') summaryMetric = `${input.webhooks.filter((w) => w.active).length} signed hooks`;
      if (def.key === 'security') summaryMetric = 'Strict UID RLS';
      if (def.key === 'devtools') summaryMetric = 'REST + SDKs';
      if (def.key === 'admin') summaryMetric = remote ? `${remote.queueStatus.completed} jobs done` : '0 jobs';
      if (def.key === 'monitoring') summaryMetric = remote ? `${remote.serverHealth.p50LatencyMs}ms p50` : 'No telemetry';
      if (def.key === 'audit') summaryMetric = `${(remote?.timeline.length || 0) + this.localTimeline.length} events`;
      if (def.key === 'backup') summaryMetric = 'SQL + JSON';

      const status: MmdServiceReport['status'] =
        cfg && !cfg.enabled
          ? 'paused'
          : remoteSvc?.status === 'degraded'
          ? 'degraded'
          : 'operational';

      return {
        key: def.key,
        name: def.name,
        category: def.category,
        status,
        latencyMs: remoteSvc?.latencyMs ?? 0,
        uptimePercent: remoteSvc?.uptimePercent ?? 100,
        eventsHandled: (remoteSvc?.eventsHandled || 0) + localCount,
        summaryMetric,
        targetSection: def.targetSection,
        configKey: def.configKey,
        lastHeartbeatIso: nowIso,
      };
    });

    const combinedTimeline = [...this.localTimeline, ...(remote?.timeline || [])]
      .reduce<MmdActivityEvent[]>((acc, item) => {
        if (!acc.some((x) => x.id === item.id)) acc.push(item);
        return acc;
      }, [])
      .sort((a, b) => Date.parse(b.timestampIso) - Date.parse(a.timestampIso))
      .slice(0, 40);

    if (combinedTimeline.length === 0) {
      combinedTimeline.push({
        id: 'mmd_init_session',
        service: 'authentication',
        action: 'session.orchestrated',
        detail: `Workspace ${input.session.workspaceName} synchronized with MMD Control Plane`,
        severity: 'success',
        actor: input.session.email,
        timestampIso: nowIso,
      });
    }

    return {
      engine: 'MMD Core Orchestrator v1',
      architecture: 'central-control-plane',
      platformStatus: remote?.platformStatus || 'degraded',
      serverHealth: remote?.serverHealth || {
        uptimeSeconds: 0,
        memoryMb: 0,
        p50LatencyMs: 0,
        p95LatencyMs: 0,
        errorRatePercent: 0,
        requestsLastWindow: 0,
      },
      queueStatus: remote?.queueStatus || {
        queued: 0,
        retrying: 0,
        failed: 0,
        completed: 0,
      },
      services,
      recentErrors: remote?.recentErrors || [],
      timeline: combinedTimeline,
      timestampIso: nowIso,
    };
  }
}

export const mmdOrchestrator = new MmdControlPlaneOrchestrator();
