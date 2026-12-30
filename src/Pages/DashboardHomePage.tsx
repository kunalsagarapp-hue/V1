import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Code2,
  Cpu,
  Database,
  FileText,
  Globe,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Server,
  Shield,
  ShieldCheck,
  Terminal,
  Users,
  Webhook,
  Workflow,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { mmdOrchestrator } from '../lib/mmdEngine';
import { VARKYRO_EASE } from '../Animations/motionVariants';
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
  OtpCodeRecord,
  PermissionRecord,
  UserSession,
  WebhookEndpointRecord,
} from '../lib/types';

interface DashboardHomePageProps {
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
  onNavigateSection: (section: DashboardSection) => void;
  onStartAddDomain: () => void;
  onToggleMmdService: (config: MmdConfigRecord) => Promise<void>;
}

const SERVICE_ICONS: Record<MmdOrchestratedServiceKey, React.ReactNode> = {
  authentication: <ShieldCheck className="w-4 h-4" />,
  users: <Users className="w-4 h-4" />,
  email: <Mail className="w-4 h-4" />,
  otp: <Lock className="w-4 h-4" />,
  domain: <Globe className="w-4 h-4" />,
  dns: <FileText className="w-4 h-4" />,
  api: <KeyRound className="w-4 h-4" />,
  analytics: <BarChart3 className="w-4 h-4" />,
  automation: <Workflow className="w-4 h-4" />,
  notifications: <Bell className="w-4 h-4" />,
  webhooks: <Webhook className="w-4 h-4" />,
  security: <Shield className="w-4 h-4" />,
  devtools: <Terminal className="w-4 h-4" />,
  admin: <Layers className="w-4 h-4" />,
  monitoring: <Server className="w-4 h-4" />,
  audit: <ScrollText className="w-4 h-4" />,
  backup: <Database className="w-4 h-4" />,
  'domain-health': <Activity className="w-4 h-4" />,
};

export const DashboardHomePage: React.FC<DashboardHomePageProps> = ({
  session,
  domains,
  apiKeys,
  emailLogs,
  otpCodes,
  mmdConfigs,
  permissions,
  automations,
  webhooks,
  templates,
  onNavigateSection,
  onStartAddDomain,
  onToggleMmdService,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    'All' | 'Core' | 'Security' | 'Delivery' | 'Operations'
  >('All');
  const [showSdkSnippet, setShowSdkSnippet] = useState(false);
  const [controlPlane, setControlPlane] = useState<MmdControlPlaneSnapshot | null>(null);
  const [liveTimeline, setLiveTimeline] = useState<MmdActivityEvent[]>([]);
  const [syncing, setSyncing] = useState(false);

  const syncControlPlane = useCallback(async () => {
    setSyncing(true);
    try {
      const snapshot = await mmdOrchestrator.fetchMergedControlPlane({
        session,
        domains,
        apiKeys,
        emailLogs,
        otpCodes,
        mmdConfigs,
        permissions,
        automations,
        webhooks,
        templates,
      });
      setControlPlane(snapshot);
      setLiveTimeline(snapshot.timeline);
    } finally {
      setSyncing(false);
    }
  }, [
    session,
    domains,
    apiKeys,
    emailLogs,
    otpCodes,
    mmdConfigs,
    permissions,
    automations,
    webhooks,
    templates,
  ]);

  useEffect(() => {
    void syncControlPlane();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void syncControlPlane();
      }
    }, 10000);
    const onVisibility = () => {
      if (!document.hidden) void syncControlPlane();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncControlPlane]);

  useEffect(() => {
    const unsub = mmdOrchestrator.subscribe((localEvents) => {
      if (localEvents.length === 0) return;
      setLiveTimeline((prev) => {
        const merged = [...localEvents, ...prev];
        return merged.filter(
          (item, index, arr) => arr.findIndex((x) => x.id === item.id) === index
        );
      });
    });
    return unsub;
  }, []);

  const verifiedDomainsCount = domains.filter((d) => d.status === 'verified').length;
  const checkingDomainsCount = domains.filter((d) => d.status === 'checking').length;
  const domainProgressPct =
    domains.length > 0 ? Math.round((verifiedDomainsCount / domains.length) * 100) : 0;

  const verifiedOtpsCount = otpCodes.filter((o) => o.status === 'Verified').length;
  const deliveredEmailsCount = emailLogs.filter(
    (e) => e.status === 'Delivered' || e.status === 'Opened'
  ).length;

  const filteredServices = useMemo(() => {
    const services = controlPlane?.services || [];
    return services.filter((svc) => {
      const matchesCategory = categoryFilter === 'All' || svc.category === categoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchesQuery =
        !q ||
        svc.name.toLowerCase().includes(q) ||
        svc.summaryMetric.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [controlPlane, categoryFilter, searchQuery]);

  const formatUptime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${seconds % 60}s`;
    return `${seconds}s`;
  };

  return (
    <div className="space-y-6">
      {/* Control Plane Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <VarkyroMark size={30} variant="dark" withTile />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                MMD Control Plane
              </h1>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {controlPlane?.platformStatus === 'degraded' ? 'Degraded' : 'Operational'}
                </span>
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-0.5">
              Master Management &amp; Distribution · Central orchestration hub across 18 services
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void syncControlPlane()}
            disabled={syncing}
            className="px-3 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 hover:text-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>Sync MMD</span>
          </button>
          <button
            type="button"
            onClick={onStartAddDomain}
            className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Domain</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSdkSnippet((p) => !p)}
            title="Toggle MMD SDK integration"
            className={`p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
              showSdkSnippet
                ? 'bg-white text-zinc-950 border-white'
                : 'bg-[#0D0D10] text-zinc-300 border-white/15 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Code2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showSdkSnippet && (
        <div className="rounded-xl border border-white/12 bg-black text-zinc-100 p-4 font-mono text-xs overflow-x-auto">
          <pre>{`import { Varkyro } from '@varkyro/mmd';
const mmd = new Varkyro(process.env.VARKYRO_KEY);
const state = await mmd.controlPlane.inspect(); // ${domains.length} domains · ${emailLogs.length} emails · ${otpCodes.length} OTPs`}</pre>
        </div>
      )}

      {/* Primary Control Plane Telemetry Matrix (8 Single-Elevation Cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigateSection('settings')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Active Users</span>
            <Users className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums">
            {Math.max(1, permissions.length)}
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5 truncate">
            {session.provider} SSO · {session.workspaceName}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('emails')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Email Delivery</span>
            <Mail className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums">
            {deliveredEmailsCount}
            <span className="text-sm font-normal text-zinc-500">/{emailLogs.length}</span>
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            {emailLogs.length === 0
              ? 'No sends yet'
              : `${Math.round((deliveredEmailsCount / emailLogs.length) * 100)}% delivery ratio`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('otp')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>OTP Engine Traffic</span>
            <Lock className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums">
            {verifiedOtpsCount}
            <span className="text-sm font-normal text-zinc-500">/{otpCodes.length}</span>
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            HMAC SHA-256 · 300s TTL
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('domains')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Domain Verification</span>
            <Globe className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums">
            {domainProgressPct}%
          </p>
          <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-white transition-all duration-300"
              style={{ width: `${domainProgressPct}%` }}
            />
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('api-keys')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>API Usage</span>
            <KeyRound className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums font-mono">
            {controlPlane?.serverHealth.requestsLastWindow ?? 0}
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            {apiKeys.length} active keys · {controlPlane?.serverHealth.p50LatencyMs ?? 0}ms p50
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('admin')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Queue Status</span>
            <ListChecks className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums font-mono">
            {controlPlane?.queueStatus.completed ?? 0} done
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            Q:{controlPlane?.queueStatus.queued ?? 0} · Retry:{controlPlane?.queueStatus.retrying ?? 0} · Fail:{controlPlane?.queueStatus.failed ?? 0}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('monitoring')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Server Health</span>
            <Cpu className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums font-mono">
            {controlPlane?.serverHealth.memoryMb ?? 0} MB
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            Uptime {formatUptime(controlPlane?.serverHealth.uptimeSeconds ?? 0)} · p95 {controlPlane?.serverHealth.p95LatencyMs ?? 0}ms
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('monitoring')}
          className="text-left p-4 rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Error Monitoring</span>
            <AlertTriangle className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <p className="text-2xl font-semibold text-white mt-1.5 tabular-nums font-mono">
            {controlPlane?.serverHealth.errorRatePercent ?? 0}%
          </p>
          <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
            {controlPlane?.recentErrors.length ?? 0} faults · {checkingDomainsCount} DNS active
          </p>
        </button>
      </div>

      {/* Unified 17-Service Control Matrix */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Orchestrated Platform Services (18)
            </h2>
            <p className="text-xs text-zinc-400">
              Every service reports status, latency, and events directly to MMD.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0D10] border border-white/10 rounded-lg">
            {(['All', 'Core', 'Security', 'Delivery', 'Operations'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-white text-zinc-950'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter all 18 MMD-orchestrated services..."
            className="w-full h-10 pl-10 pr-4 rounded-lg bg-[#0D0D10] border border-white/12 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 transition-colors"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredServices.map((svc, idx) => {
            const cfg = svc.configKey
              ? mmdConfigs.find((c) => c.serviceKey === svc.configKey)
              : undefined;
            const isPaused = svc.status === 'paused' || (cfg && !cfg.enabled);

            return (
              <motion.div
                key={svc.key}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.24, delay: Math.min(idx * 0.02, 0.2), ease: VARKYRO_EASE }}
                className="rounded-xl border border-white/10 bg-[#08080A] hover:border-white/25 p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 text-white flex items-center justify-center shrink-0">
                      {SERVICE_ICONS[svc.key]}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white truncate">{svc.name}</h3>
                      <p className="text-[11px] text-zinc-400">
                        {svc.category} · {svc.latencyMs}ms · {svc.uptimePercent}%
                      </p>
                    </div>
                  </div>

                  {cfg && svc.configKey !== 'domain' && svc.configKey !== 'automation' ? (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={cfg.enabled}
                      onClick={() => void onToggleMmdService(cfg)}
                      title={cfg.enabled ? 'Pause module' : 'Resume module'}
                      className={`w-8 h-4.5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        cfg.enabled ? 'bg-white' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-3.5 h-3.5 rounded-full transition-transform ${
                          cfg.enabled ? 'translate-x-3.5 bg-zinc-950' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </button>
                  ) : (
                    <span className="text-[11px] font-mono text-zinc-400 shrink-0 capitalize">
                      {isPaused ? 'paused' : svc.status}
                    </span>
                  )}
                </div>

                <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-zinc-400 truncate tabular-nums">
                    {svc.summaryMetric}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigateSection(svc.targetSection)}
                    className="inline-flex items-center gap-1 font-medium text-white hover:underline shrink-0 cursor-pointer"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Live MMD Activity Timeline + Analytics / Error Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-white">Live Activity Timeline</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {liveTimeline.length} events
            </span>
          </div>

          <div className="divide-y divide-white/10 max-h-80 overflow-y-auto">
            {liveTimeline.map((evt) => (
              <div key={evt.id} className="px-5 py-3 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-white uppercase">
                      {evt.service}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span className="font-mono text-zinc-300">{evt.action}</span>
                  </div>
                  <p className="text-zinc-400 mt-0.5 truncate">{evt.detail}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500 tabular-nums">
                  {new Date(evt.timestampIso).toLocaleTimeString()}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden flex flex-col justify-between">
          <div>
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-zinc-300" />
                <h2 className="text-sm font-semibold text-white">Analytics &amp; Faults</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateSection('metrics')}
                className="text-xs font-medium text-zinc-200 hover:text-white hover:underline cursor-pointer"
              >
                Full view
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Automations active</span>
                <span className="font-mono font-medium text-white tabular-nums">
                  {automations.filter((a) => a.enabled).length} / {automations.length}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Signed webhooks</span>
                <span className="font-mono font-medium text-white tabular-nums">
                  {webhooks.filter((w) => w.active).length} active
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Email templates synced</span>
                <span className="font-mono font-medium text-white tabular-nums">
                  {templates.length}
                </span>
              </div>
              <div className="pt-3 border-t border-white/10">
                <p className="text-zinc-400 mb-1.5">Recent server errors (5xx)</p>
                {(controlPlane?.recentErrors || []).length === 0 ? (
                  <p className="font-mono text-zinc-200">0 faults recorded in window</p>
                ) : (
                  controlPlane?.recentErrors.slice(0, 3).map((err) => (
                    <p key={err.id} className="font-mono text-red-400 truncate">
                      {err.statusCode} {err.route}
                    </p>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="px-5 py-3 border-t border-white/10 bg-[#0C0C0F]/70 flex items-center justify-between text-xs">
            <span className="text-zinc-500">Orchestrator · MMD Core v1</span>
            <button
              type="button"
              onClick={() => onNavigateSection('billing')}
              className="font-medium text-zinc-200 hover:text-white hover:underline cursor-pointer"
            >
              Billing &amp; Plan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
