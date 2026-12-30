import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Mail,
  MessageSquare,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {
  fetchMailInfrastructure,
  fetchSmsProviders,
  fetchWhatsappStatus,
  sendSmsTestMessage,
  updateEmailRoutingPolicy,
  updateSmsRoutingPolicy,
  updateWhatsappRoutingPolicy,
  upsertSmsConsent,
  verifySmtpHandshake,
  type EmailRouteId,
  type EmailRoutingMode,
  type MailInfrastructureSnapshot,
  type SmtpProbeResponse,
  type SmsProvidersSnapshot,
} from '../../lib/apiClient';
import type { WhatsappStatusSnapshot } from '../../lib/types';

type InfraTab = 'mta' | 'email-router' | 'whatsapp' | 'sms';

const EMAIL_ROUTE_OPTIONS: Array<{ id: EmailRouteId; label: string }> = [
  { id: 'smtp', label: 'Varkyro SMTP MTA' },
  { id: 'ses', label: 'Amazon SES' },
  { id: 'brevo', label: 'Brevo' },
  { id: 'resend', label: 'Resend' },
  { id: 'sendgrid', label: 'SendGrid' },
  { id: 'mailgun', label: 'Mailgun' },
  { id: 'postmark', label: 'Postmark' },
  { id: 'sparkpost', label: 'SparkPost' },
];

const ROUTING_MODES: Array<{ id: EmailRoutingMode; label: string; desc: string }> = [
  {
    id: 'auto',
    label: 'Auto Failover',
    desc: 'Uses preferred, secondary, then fallback order across configured routes.',
  },
  {
    id: 'health_aware',
    label: 'Health-Aware',
    desc: 'Prioritizes highest recent success rate and lowest average latency.',
  },
  {
    id: 'cost_aware',
    label: 'Cost-Aware',
    desc: 'Selects the lowest estimated cost per 1,000 emails among healthy routes.',
  },
  {
    id: 'manual',
    label: 'Manual Fixed',
    desc: 'Pins sending strictly to the preferred provider without automatic failover.',
  },
];

function StatusChip({ statusLabel, sandboxOnly }: { statusLabel: string; sandboxOnly?: boolean }) {
  if (sandboxOnly) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/25">
        <AlertTriangle className="w-3 h-3" />
        Sandbox Only
      </span>
    );
  }
  const isConfigured = statusLabel === 'Configured';
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono border ${
        isConfigured
          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
          : statusLabel === 'Setup Required'
          ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
          : 'bg-zinc-800/80 text-zinc-400 border-white/10'
      }`}
    >
      {isConfigured ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : (
        <ShieldAlert className="w-3 h-3" />
      )}
      {statusLabel}
    </span>
  );
}

export const MailInfrastructureSection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<InfraTab>('mta');
  const [loading, setLoading] = useState(true);
  const [mailInfra, setMailInfra] = useState<MailInfrastructureSnapshot | null>(null);
  const [waStatus, setWaStatus] = useState<WhatsappStatusSnapshot | null>(null);
  const [smsStatus, setSmsStatus] = useState<SmsProvidersSnapshot | null>(null);

  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<SmtpProbeResponse | null>(null);

  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyNotice, setPolicyNotice] = useState<string | null>(null);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [draftMode, setDraftMode] = useState<EmailRoutingMode>('auto');
  const [draftPreferred, setDraftPreferred] = useState<EmailRouteId>('smtp');
  const [draftSecondary, setDraftSecondary] = useState<EmailRouteId | ''>('resend');
  const [draftAllowMta, setDraftAllowMta] = useState(true);
  const [draftLimits, setDraftLimits] = useState<Record<string, string>>({});

  const [waPreferred, setWaPreferred] = useState('meta');
  const [waAllowFallback, setWaAllowFallback] = useState(false);

  const [smsPreferred, setSmsPreferred] = useState('twilio_sms');
  const [smsAllowFallback, setSmsAllowFallback] = useState(true);
  const [smsConsentPhone, setSmsConsentPhone] = useState('');
  const [smsTestPhone, setSmsTestPhone] = useState('');
  const [smsTestBody, setSmsTestBody] = useState('Varkyro test verification message');
  const [smsNotice, setSmsNotice] = useState<string | null>(null);
  const [smsBusy, setSmsBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [infra, wa, sms] = await Promise.all([
        fetchMailInfrastructure(),
        fetchWhatsappStatus(),
        fetchSmsProviders(),
      ]);
      if (infra) {
        setMailInfra(infra);
        setDraftMode(infra.routingConfig.mode);
        setDraftPreferred(infra.routingConfig.preferredProvider);
        setDraftSecondary(infra.routingConfig.secondaryProvider || '');
        setDraftAllowMta(infra.routingConfig.allowVarkyroMta);
        const limMap: Record<string, string> = {};
        for (const p of infra.providers) {
          limMap[p.id] = p.dailyLimit !== null ? String(p.dailyLimit) : '';
        }
        setDraftLimits(limMap);
      }
      if (wa) {
        setWaStatus(wa);
        if (wa.activeProvider && wa.activeProvider !== 'twilio_sandbox') {
          setWaPreferred(wa.activeProvider);
        }
      }
      if (sms) {
        setSmsStatus(sms);
        setSmsPreferred(sms.routingConfig.preferredProvider);
        setSmsAllowFallback(sms.routingConfig.allowFallback);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleVerifySmtp = async () => {
    setProbeBusy(true);
    setProbeResult(null);
    try {
      const res = await verifySmtpHandshake();
      setProbeResult(res);
    } catch (err) {
      setProbeResult({
        ok: false,
        configured: false,
        host: '',
        port: 587,
        implicitTls: false,
        startTlsSupported: false,
        tlsEstablished: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'SMTP verification failed.',
        checkedAtIso: new Date().toISOString(),
      });
    } finally {
      setProbeBusy(false);
    }
  };

  const handleSaveEmailRouting = async () => {
    setSavingPolicy(true);
    setPolicyNotice(null);
    setPolicyError(null);
    try {
      const parsedLimits: Partial<Record<EmailRouteId, number>> = {};
      for (const [k, v] of Object.entries(draftLimits)) {
        const trimmed = v.trim();
        if (!trimmed) continue;
        const n = Number(trimmed);
        if (Number.isFinite(n) && n >= 0) {
          parsedLimits[k as EmailRouteId] = Math.floor(n);
        }
      }
      await updateEmailRoutingPolicy({
        mode: draftMode,
        preferredProvider: draftPreferred,
        secondaryProvider: draftSecondary || undefined,
        allowVarkyroMta: draftAllowMta,
        providerDailyLimits: parsedLimits,
      });
      setPolicyNotice('Email routing policy saved. Failover strictly guards against ambiguous_timeout duplicates.');
      await loadAll();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Failed to save routing policy.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveWaRouting = async () => {
    setPolicyNotice(null);
    setPolicyError(null);
    try {
      await updateWhatsappRoutingPolicy({
        preferredProvider: waPreferred,
        allowFallback: waAllowFallback,
      });
      setPolicyNotice('WhatsApp BSP routing saved (Twilio Sandbox remains blocked from automatic production routing).');
      await loadAll();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Failed to save WhatsApp routing.');
    }
  };

  const handleSaveSmsRouting = async () => {
    setSmsNotice(null);
    setPolicyError(null);
    try {
      await updateSmsRoutingPolicy({
        preferredProvider: smsPreferred,
        allowFallback: smsAllowFallback,
      });
      setSmsNotice('SMS gateway routing policy saved.');
      await loadAll();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Failed to save SMS routing.');
    }
  };

  const handleRecordSmsConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmsBusy(true);
    setSmsNotice(null);
    setPolicyError(null);
    try {
      await upsertSmsConsent({ phone: smsConsentPhone.trim(), optedIn: true, source: 'mail-infrastructure' });
      setSmsConsentPhone('');
      setSmsNotice('SMS opt-in consent recorded.');
      await loadAll();
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Unable to save SMS consent.');
    } finally {
      setSmsBusy(false);
    }
  };

  const handleSendSmsTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmsBusy(true);
    setSmsNotice(null);
    setPolicyError(null);
    try {
      const res = await sendSmsTestMessage({
        to: smsTestPhone.trim(),
        message: smsTestBody.trim(),
        provider: smsPreferred,
      });
      setSmsNotice(
        `${res.status}${res.provider ? ` (${res.provider})` : ''}: ${res.message || ''}${
          res.regulatoryWarning ? ` — Note: ${res.regulatoryWarning}` : ''
        }`
      );
    } catch (err) {
      setPolicyError(err instanceof Error ? err.message : 'Unable to dispatch SMS.');
    } finally {
      setSmsBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="text-xl font-semibold text-white tracking-tight">
            Varkyro Mail Infrastructure
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Self-hosted SMTP MTA diagnostics, Intelligent Sending Router (8 email routes), 7 WhatsApp BSPs, and 6 SMS gateways.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0C0C0F] border border-white/15 text-xs text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh status
        </button>
      </div>

      {/* Honest readiness notice */}
      {mailInfra && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="text-xs text-zinc-300 space-y-1">
            <p className="font-medium text-amber-200">{mailInfra.overallStatus}</p>
            <p>{mailInfra.readinessNote}</p>
          </div>
        </div>
      )}

      {policyNotice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {policyNotice}
        </div>
      )}
      {policyError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {policyError}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-white/10">
        {(
          [
            { id: 'mta', label: 'Varkyro Mail / MTA', icon: <Server className="w-3.5 h-3.5" /> },
            { id: 'email-router', label: 'Email Providers & Router (8)', icon: <Mail className="w-3.5 h-3.5" /> },
            { id: 'whatsapp', label: 'WhatsApp (7 BSPs + Sandbox)', icon: <MessageSquare className="w-3.5 h-3.5" /> },
            { id: 'sms', label: 'SMS Gateways (6)', icon: <Smartphone className="w-3.5 h-3.5" /> },
          ] as Array<{ id: InfraTab; label: string; icon: React.ReactNode }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Varkyro Mail / MTA */}
      {activeTab === 'mta' && mailInfra && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">Queue Depth</p>
              <p className="text-2xl font-semibold text-white mt-1 tabular-nums">
                {mailInfra.queueStats.queueDepth}
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                DLQ: {mailInfra.queueStats.deadLetterCount}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">Ambiguous Timeouts</p>
              <p className="text-2xl font-semibold text-white mt-1 tabular-nums">
                {mailInfra.queueStats.ambiguousTimeoutCount}
              </p>
              <p className="text-xs text-zinc-400 mt-1">Blind failover blocked</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">Bounces / Deferred</p>
              <p className="text-2xl font-semibold text-white mt-1 tabular-nums">
                {mailInfra.deliverabilityStats.bouncedCount} / {mailInfra.queueStats.deferredCount}
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Sent: {mailInfra.deliverabilityStats.sentCount}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">Suppressions</p>
              <p className="text-2xl font-semibold text-white mt-1 tabular-nums">
                {mailInfra.deliverabilityStats.suppressionCount}
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                Complaints: {mailInfra.deliverabilityStats.complaintCount}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-zinc-300" />
                  Varkyro-Owned SMTP MTA Diagnostics
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Reads server env configuration only. Secret credentials are never returned to the browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleVerifySmtp()}
                disabled={probeBusy}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Activity className="w-3.5 h-3.5" />
                {probeBusy ? 'Probing TLS...' : 'Run SMTP TLS Probe'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-white/10 bg-black/40 p-3">
                <p className="text-zinc-500 font-mono">Host / Port</p>
                <p className="text-zinc-100 mt-1 font-mono">
                  {mailInfra.varkyroMta.hostDisplay
                    ? `${mailInfra.varkyroMta.hostDisplay}:${mailInfra.varkyroMta.port}`
                    : 'Not configured (SMTP_HOST unset)'}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/40 p-3">
                <p className="text-zinc-500 font-mono">Transport Security</p>
                <p className="text-zinc-100 mt-1">
                  {mailInfra.varkyroMta.implicitTls ? 'Implicit TLS (465)' : 'STARTTLS enforced (TLS 1.2+)'}
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/40 p-3">
                <p className="text-zinc-500 font-mono">DKIM Domain Verification</p>
                <p className="text-zinc-100 mt-1">
                  {mailInfra.varkyroMta.dkimRotationReady
                    ? 'Verified DKIM record detected'
                    : 'Pending verified domain DKIM record'}
                </p>
              </div>
            </div>

            {probeResult && (
              <div
                className={`rounded-lg border px-4 py-3 text-xs ${
                  probeResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}
              >
                <p className="font-medium">
                  {probeResult.ok ? 'TLS Handshake Verified' : 'Probe Not Operational'} ({probeResult.latencyMs}ms)
                </p>
                <p className="mt-1 opacity-90">{probeResult.message}</p>
              </div>
            )}

            <div className="pt-2 border-t border-white/10">
              <p className="text-xs font-medium text-zinc-200 mb-2">
                External Mail Server Prerequisites
              </p>
              <ul className="space-y-1.5 text-xs text-zinc-400">
                {mailInfra.varkyroMta.prerequisites.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Email Providers & Intelligent Sending Router */}
      {activeTab === 'email-router' && mailInfra && (
        <div className="space-y-5">
          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">Intelligent Sending Router Policy</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {ROUTING_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setDraftMode(m.id)}
                  className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                    draftMode === m.id
                      ? 'border-white bg-white/10 text-white'
                      : 'border-white/10 bg-black/30 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <p className="text-xs font-medium">{m.label}</p>
                  <p className="text-[11px] text-zinc-400 mt-1">{m.desc}</p>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
              <label className="block space-y-1 text-xs">
                <span className="text-zinc-400">Preferred Provider</span>
                <select
                  value={draftPreferred}
                  onChange={(e) => setDraftPreferred(e.target.value as EmailRouteId)}
                  className="w-full h-9 px-2.5 rounded-lg bg-black border border-white/15 text-white text-xs"
                >
                  {EMAIL_ROUTE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="text-zinc-400">Secondary Failover</span>
                <select
                  value={draftSecondary}
                  onChange={(e) => setDraftSecondary(e.target.value as EmailRouteId | '')}
                  className="w-full h-9 px-2.5 rounded-lg bg-black border border-white/15 text-white text-xs"
                >
                  <option value="">None (use fallback order)</option>
                  {EMAIL_ROUTE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2.5 pt-5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftAllowMta}
                  onChange={(e) => setDraftAllowMta(e.target.checked)}
                  className="rounded border-white/20"
                />
                Include Varkyro SMTP MTA in routing pool
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void handleSaveEmailRouting()}
                disabled={savingPolicy}
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingPolicy ? 'Saving...' : 'Save Routing Policy'}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10">
              <h3 className="text-sm font-semibold text-white">Email Provider Routes (8 Official Adapters)</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-black/40 text-zinc-500 font-mono uppercase text-[10px]">
                  <tr>
                    <th className="px-4 py-2.5">Provider</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Est. $/1k</th>
                    <th className="px-4 py-2.5">Today / Cap</th>
                    <th className="px-4 py-2.5">Health</th>
                    <th className="px-4 py-2.5">Required Env Vars</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-zinc-300">
                  {mailInfra.providers.map((p) => (
                    <tr key={p.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-medium text-white">
                        {p.displayName}
                        <p className="text-[11px] font-normal text-zinc-500 mt-0.5">{p.summary}</p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip statusLabel={p.statusLabel} />
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">${p.costPer1kUsd.toFixed(2)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono tabular-nums text-zinc-400">{p.sentToday} /</span>
                          <input
                            type="number"
                            min={0}
                            placeholder="∞"
                            value={draftLimits[p.id] ?? ''}
                            onChange={(e) =>
                              setDraftLimits((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            className="w-20 h-7 px-2 rounded bg-black border border-white/15 text-xs font-mono text-white"
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-zinc-400">
                        {p.health.attempts > 0
                          ? `${p.health.successes}/${p.health.attempts} ok (${p.health.avgLatencyMs}ms)`
                          : 'No live traffic'}
                      </td>
                      <td className="px-4 py-3 font-mono text-[10px] text-zinc-400">
                        {p.envRequired.join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Recent Routing Decisions</h3>
            {mailInfra.recentDecisions.length === 0 ? (
              <p className="text-xs text-zinc-500">No routing decisions recorded yet in this workspace.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {mailInfra.recentDecisions.slice(0, 12).map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1"
                  >
                    <div>
                      <span className="font-mono text-white">{d.selectedProvider}</span>
                      <span className="text-zinc-500 mx-1.5">•</span>
                      <span className="font-mono text-zinc-400">{d.mode}</span>
                      <p className="text-[11px] text-zinc-400 mt-0.5">{d.reason}</p>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-300 shrink-0">{d.outcome}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WhatsApp (7 Official BSPs + Sandbox) */}
      {activeTab === 'whatsapp' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">WhatsApp BSP Routing</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Twilio Sandbox is strictly dev/test only and never auto-selected for production traffic.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveWaRouting()}
                className="px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer self-start"
              >
                Save BSP Routing
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-zinc-400">Preferred Production BSP</span>
                <select
                  value={waPreferred}
                  onChange={(e) => setWaPreferred(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-black border border-white/15 text-white text-xs"
                >
                  {(waStatus?.providers || [])
                    .filter((p) => !p.sandboxOnly)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="flex items-center gap-2.5 pt-5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={waAllowFallback}
                  onChange={(e) => setWaAllowFallback(e.target.checked)}
                />
                Allow automatic fallback across configured production BSPs
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(waStatus?.providers || []).map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-4 space-y-2 ${
                  p.sandboxOnly
                    ? 'border-amber-500/25 bg-amber-500/5'
                    : 'border-white/10 bg-[#0C0C0F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-white">{p.name}</h3>
                  <StatusChip statusLabel={p.statusLabel} sandboxOnly={p.sandboxOnly} />
                </div>
                <p className="text-xs text-zinc-400">{p.freeTierNote}</p>
                {p.planWarning && <p className="text-[11px] text-amber-300/90">{p.planWarning}</p>}
                <p className="text-[10px] font-mono text-zinc-500">
                  Env: {p.envRequired.join(', ')}
                </p>
                <p className="text-[10px] font-mono text-zinc-500">
                  Webhook: {p.webhookPath}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: SMS Gateways (6 Official Adapters) */}
      {activeTab === 'sms' && (
        <div className="space-y-5">
          {smsNotice && (
            <div className="rounded-lg border border-zinc-500/30 bg-white/5 px-4 py-2.5 text-xs text-zinc-200">
              {smsNotice}
            </div>
          )}

          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">SMS Gateway Routing & Fallback</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Requires E.164 recipient format and recorded opt-in consent. India (+91) routes require DLT registration.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveSmsRouting()}
                className="px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer self-start"
              >
                Save SMS Routing
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="block space-y-1 text-xs">
                <span className="text-zinc-400">Preferred SMS Gateway</span>
                <select
                  value={smsPreferred}
                  onChange={(e) => setSmsPreferred(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-black border border-white/15 text-white text-xs"
                >
                  {(smsStatus?.providers || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2.5 pt-5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={smsAllowFallback}
                  onChange={(e) => setSmsAllowFallback(e.target.checked)}
                />
                Fallback across other configured SMS gateways
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(smsStatus?.providers || []).map((p) => (
              <div key={p.id} className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-white">{p.name}</h3>
                  <StatusChip statusLabel={p.statusLabel} />
                </div>
                <p className="text-xs text-zinc-400">{p.summary}</p>
                <p className="text-[11px] font-mono text-zinc-300">
                  Est. ${p.estimatedCostPerSmsUsd.toFixed(4)} / segment • {p.regionCoverage}
                </p>
                {p.dltRequiredForIndia && (
                  <p className="text-[11px] text-amber-300/80">TRAI DLT template required for +91</p>
                )}
                <p className="text-[10px] font-mono text-zinc-500">
                  Env: {p.envRequired.join(', ')}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <form
              onSubmit={handleRecordSmsConsent}
              className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4 space-y-3"
            >
              <h3 className="text-sm font-medium text-white">Record SMS Opt-In Consent</h3>
              <p className="text-xs text-zinc-400">
                Recorded consents: {smsStatus?.consentsCount ?? 0}
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={smsConsentPhone}
                  onChange={(e) => setSmsConsentPhone(e.target.value)}
                  placeholder="+919876543210"
                  required
                  className="flex-1 h-9 px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={smsBusy}
                  className="px-3.5 h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
                >
                  Opt In
                </button>
              </div>
            </form>

            <form
              onSubmit={handleSendSmsTest}
              className="rounded-xl border border-white/10 bg-[#0C0C0F] p-4 space-y-3"
            >
              <h3 className="text-sm font-medium text-white">Send SMS Dispatch Test</h3>
              <div className="space-y-2">
                <input
                  type="text"
                  value={smsTestPhone}
                  onChange={(e) => setSmsTestPhone(e.target.value)}
                  placeholder="+919876543210"
                  required
                  className="w-full h-9 px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={smsTestBody}
                    onChange={(e) => setSmsTestBody(e.target.value)}
                    required
                    className="flex-1 h-9 px-3 rounded-lg bg-black border border-white/15 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={smsBusy}
                    className="px-3.5 h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
                  >
                    Send Test
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
