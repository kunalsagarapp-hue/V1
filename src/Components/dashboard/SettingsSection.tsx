import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Mail,
  MessageSquare,
  Plug,
  Server,
  Shield,
  Smartphone,
  Terminal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  fetchIntegrationsStatus,
  fetchSystemNotifications,
  fetchWhatsappConsents,
  fetchWhatsappMessages,
  fetchWhatsappStatus,
  fetchWorkspaceSettings,
  retryWhatsappMessage,
  sendWhatsappTestMessage,
  triggerPasswordResetNotice,
  triggerVerificationEmailNotice,
  updateWorkspaceSettings,
  upsertWhatsappConsent,
} from '../../lib/apiClient';
import { buildMigrationSqlDump } from '../../lib/dataService';
import { getBuildVersionInfo } from '../../lib/authClient';
import { VarkyroMark } from '../../Logo';
import { PricingPage } from '../../Pages/PricingPage';
import { UserFestivalPreferencesPanel } from '../festival/UserFestivalPreferencesPanel';
import type {
  ApiKeyRecord,
  AutomationRuleRecord,
  DomainRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  IntegrationStatusRecord,
  MemberRole,
  MmdConfigRecord,
  OtpCodeRecord,
  PermissionRecord,
  SystemNotificationRecord,
  UserSession,
  WebhookEndpointRecord,
  WhatsappConsentRecord,
  WhatsappMessageRecord,
  WhatsappStatusSnapshot,
  WorkspaceSettingsRecord,
} from '../../lib/types';

type SettingsTab = 'usage' | 'billing' | 'team' | 'integrations' | 'unsubscribe' | 'festivals' | 'documents';

interface SettingsSectionProps {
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
  onAddPermissionMember: (name: string, email: string, role: MemberRole) => Promise<void>;
  onRemovePermissionMember: (id: string) => Promise<void>;
  initialTab?: SettingsTab;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({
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
  onAddPermissionMember,
  onRemovePermissionMember,
  initialTab = 'usage',
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [integrations, setIntegrations] = useState<IntegrationStatusRecord[]>([]);
  const [selectedIntegration, setSelectedIntegration] = useState<IntegrationStatusRecord | null>(
    null
  );
  const [wsSettings, setWsSettings] = useState<WorkspaceSettingsRecord | null>(null);
  const [loadingSettings, setLoadingSettings] = useState(false);

  // Team & Workspace state
  const [workspaceNameInput, setWorkspaceNameInput] = useState(session.workspaceName);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<MemberRole>('developer');
  const [teamMsg, setTeamMsg] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Unsubscribe page settings
  const [unsubShowTopics, setUnsubShowTopics] = useState(true);
  const [mfaEnforced, setMfaEnforced] = useState(false);
  const [unsubHeadline, setUnsubHeadline] = useState('Do you want to unsubscribe?');
  const [unsubDesc, setUnsubDesc] = useState(
    'Manage your notification preferences for this Varkyro workspace.'
  );
  const [unsubSavedMsg, setUnsubSavedMsg] = useState('');

  // WhatsApp Cloud & System Notifications state
  const [waStatus, setWaStatus] = useState<WhatsappStatusSnapshot | null>(null);
  const [waConsents, setWaConsents] = useState<WhatsappConsentRecord[]>([]);
  const [waMessages, setWaMessages] = useState<WhatsappMessageRecord[]>([]);
  const [waPhoneInput, setWaPhoneInput] = useState('');
  const [waMessageInput, setWaMessageInput] = useState('Varkyro WhatsApp OTP channel verification');
  const [waFeedback, setWaFeedback] = useState('');
  const [sysNotifications, setSysNotifications] = useState<SystemNotificationRecord[]>([]);
  const [notifFeedback, setNotifFeedback] = useState('');

  const loadWorkspaceData = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const [intList, settings, wStatus, wConsents, wMsgs, sysList] = await Promise.all([
        fetchIntegrationsStatus(),
        fetchWorkspaceSettings(),
        fetchWhatsappStatus(),
        fetchWhatsappConsents(),
        fetchWhatsappMessages(),
        fetchSystemNotifications(),
      ]);
      setIntegrations(intList);
      setWsSettings(settings);
      setWaStatus(wStatus);
      setWaConsents(wConsents);
      setWaMessages(wMsgs);
      setSysNotifications(sysList);
      if (settings) {
        setWorkspaceNameInput(settings.workspaceName || session.workspaceName);
        setUnsubShowTopics(settings.unsubscribeShowTopics);
        setMfaEnforced(settings.mfaEnforced);
        setUnsubHeadline(settings.unsubscribeTitle || 'Do you want to unsubscribe?');
        setUnsubDesc(
          settings.unsubscribeSubtitle ||
            'Manage your notification preferences for this Varkyro workspace.'
        );
      }
    } finally {
      setLoadingSettings(false);
    }
  }, [session.workspaceName]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleSaveWaConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waPhoneInput.trim()) return;
    setSavingSettings(true);
    setWaFeedback('');
    try {
      await upsertWhatsappConsent({
        phone: waPhoneInput.trim(),
        optedIn: true,
        source: 'dashboard',
      });
      const updated = await fetchWhatsappConsents();
      setWaConsents(updated);
      setWaFeedback(`Recorded WhatsApp opt-in consent for ${waPhoneInput.trim()}.`);
    } catch (err) {
      setWaFeedback(err instanceof Error ? err.message : 'Unable to save consent.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendWaTest = async () => {
    if (!waPhoneInput.trim()) {
      setWaFeedback('Enter an opted-in E.164 phone number first (e.g. +919876543210).');
      return;
    }
    setSavingSettings(true);
    setWaFeedback('');
    try {
      const res = await sendWhatsappTestMessage({
        to: waPhoneInput.trim(),
        message: waMessageInput.trim(),
        allowSandbox: waStatus?.activeProvider === 'twilio_sandbox',
      });
      setWaFeedback(
        `${res.status}${res.provider ? ` [${res.provider}${res.sandbox ? ' / test-only' : ''}]` : ''}: ${
          res.message || (res.dispatched ? 'Message accepted by provider.' : 'Configure WhatsApp provider credentials on the server.')
        }`
      );
      setWaMessages(await fetchWhatsappMessages());
    } catch (err) {
      setWaFeedback(err instanceof Error ? err.message : 'WhatsApp test failed.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRetryWaMessage = async (msg: WhatsappMessageRecord) => {
    setSavingSettings(true);
    setWaFeedback('');
    try {
      const res = await retryWhatsappMessage(msg.id, msg.provider === 'twilio_sandbox');
      setWaFeedback(`Retry ${res.status} [${msg.provider}]: ${res.message || 'Done.'}`);
      setWaMessages(await fetchWhatsappMessages());
    } catch (err) {
      setWaFeedback(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTriggerVerifyEmail = async () => {
    setSavingSettings(true);
    setNotifFeedback('');
    try {
      const res = await triggerVerificationEmailNotice();
      const updated = await fetchSystemNotifications();
      setSysNotifications(updated);
      setNotifFeedback(
        res.notification
          ? `Verification notice logged (${res.notification.status}).`
          : 'Verification notice recorded.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTriggerPasswordReset = async () => {
    setSavingSettings(true);
    setNotifFeedback('');
    try {
      const res = await triggerPasswordResetNotice(session.email);
      const updated = await fetchSystemNotifications();
      setSysNotifications(updated);
      setNotifFeedback(
        res.notification
          ? `Password reset audit notice logged (${res.notification.status}).`
          : 'Password reset notice recorded.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveWorkspaceName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceNameInput.trim()) return;
    setSavingSettings(true);
    setTeamMsg('');
    try {
      const updated = await updateWorkspaceSettings({
        workspaceName: workspaceNameInput.trim(),
      });
      setWsSettings(updated);
      setTeamMsg('Workspace configuration updated.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim() || !memberEmail.includes('@')) return;
    setSavingSettings(true);
    setTeamMsg('');
    try {
      await onAddPermissionMember(memberName.trim(), memberEmail.trim(), memberRole);
      setMemberName('');
      setMemberEmail('');
      setTeamMsg('Workspace member added.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveUnsubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setUnsubSavedMsg('');
    try {
      const updated = await updateWorkspaceSettings({
        mfaEnforced,
        unsubscribeShowTopics: unsubShowTopics,
        unsubscribeTitle: unsubHeadline.trim(),
        unsubscribeSubtitle: unsubDesc.trim(),
      });
      setWsSettings(updated);
      setUnsubSavedMsg('Preference center settings saved.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleDownloadSql = () => {
    const sql = buildMigrationSqlDump({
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
    const blob = new Blob([sql], { type: 'application/sql' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `varkyro-workspace-${Date.now()}.sql`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderIntegrationIcon = (id: string) => {
    switch (id) {
      case 'smtp':
      case 'email-adapter':
        return <Mail className="w-4 h-4 text-zinc-200" />;
      case 'whatsapp':
        return <MessageSquare className="w-4 h-4 text-zinc-200" />;
      case 'sms-otp':
        return <Smartphone className="w-4 h-4 text-zinc-200" />;
      case 'supabase':
        return <Database className="w-4 h-4 text-zinc-200" />;
      case 'mcp':
        return <Terminal className="w-4 h-4 text-zinc-200" />;
      default:
        return <Server className="w-4 h-4 text-zinc-200" />;
    }
  };

  const renderIntegrationStatusBadge = (status: IntegrationStatusRecord['status']) => {
    if (status === 'Configured') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
          <CheckCircle2 className="w-3 h-3" />
          Configured
        </span>
      );
    }
    if (status === 'Setup Required') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25">
          <AlertCircle className="w-3 h-3" />
          Setup Required
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-white/10 text-zinc-300 border border-white/15">
        Not Connected
      </span>
    );
  };

  const emailLimit = 1000;
  const emailPct = Math.min(100, Math.round((emailLogs.length / emailLimit) * 100));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="text-xs text-zinc-400 mt-0.5">
          Workspace quotas, INR billing plans, RBAC access, server integrations, and legal readiness.
        </p>
      </div>

      {/* 6 Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10">
        {(
          [
            { id: 'usage', label: 'Usage' },
            { id: 'billing', label: 'Billing' },
            { id: 'team', label: 'Team' },
            { id: 'integrations', label: 'Integrations' },
            { id: 'unsubscribe', label: 'Unsubscribe page' },
            { id: 'festivals', label: 'Festivals' },
            { id: 'documents', label: 'Documents' },
          ] as Array<{ id: SettingsTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* USAGE TAB */}
      {tab === 'usage' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                SANDBOX / MONTHLY SENDS
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-white font-mono tabular-nums">
                {emailLogs.length}
              </p>
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-white" style={{ width: `${emailPct}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                Free tier baseline: {emailLogs.length} / 1,000 test emails
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                CUSTOM DOMAINS
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-white font-mono tabular-nums">
                {domains.length}
              </p>
              <p className="mt-2 text-[11px] text-zinc-400">
                {domains.filter((d) => d.status === 'verified').length} DNS verified
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                SCOPED API KEYS
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-white font-mono tabular-nums">
                {apiKeys.length}
              </p>
              <p className="mt-2 text-[11px] text-zinc-400">SHA-256 hashed at rest</p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                OTP &amp; WEBHOOKS
              </p>
              <p className="mt-1.5 text-2xl font-semibold text-white font-mono tabular-nums">
                {otpCodes.length} / {webhooks.length}
              </p>
              <p className="mt-2 text-[11px] text-zinc-400">
                SMS/OTP billed separately from provider cost + margin
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0C0C0F] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-white">Need higher monthly volume?</p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Starter (₹299/mo), Basic (₹599/mo), Professional (₹999/mo), Business (₹4,999/mo), or Enterprise (₹11,999/mo).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTab('billing')}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Manage Plan &amp; Billing
            </button>
          </div>
        </div>
      )}

      {/* BILLING TAB */}
      {tab === 'billing' && (
        <PricingPage mode="workspace" session={session} />
      )}

      {/* TEAM TAB */}
      {tab === 'team' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form
              onSubmit={handleSaveWorkspaceName}
              className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-zinc-300" />
                <h2 className="text-sm font-semibold text-white">Workspace Identity</h2>
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Workspace Name</label>
                <input
                  type="text"
                  value={workspaceNameInput}
                  onChange={(e) => setWorkspaceNameInput(e.target.value)}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Save Workspace Name
              </button>
            </form>

            <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-zinc-300" />
                <h2 className="text-sm font-semibold text-white">PostgreSQL Migration Export</h2>
              </div>
              <p className="text-xs text-zinc-400">
                Download a complete SQL dump of domains, API keys, templates, and delivery logs for self-hosted infrastructure migration.
              </p>
              <button
                type="button"
                onClick={handleDownloadSql}
                className="h-9 px-4 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .SQL Backup</span>
              </button>
            </div>
          </div>

          {teamMsg && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/15 px-4 py-2.5 text-xs text-emerald-300">
              {teamMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form
              onSubmit={handleInviteMember}
              className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
            >
              <h2 className="text-sm font-semibold text-white">Add Team Member</h2>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Full Name</label>
                <input
                  type="text"
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="Rohan Mehta"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Email</label>
                <input
                  type="email"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="rohan@company.in"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Role</label>
                <select
                  value={memberRole}
                  onChange={(e) => setMemberRole(e.target.value as MemberRole)}
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
                >
                  <option className="bg-[#0D0D10] text-white" value="admin">Admin</option>
                  <option className="bg-[#0D0D10] text-white" value="developer">Developer</option>
                  <option className="bg-[#0D0D10] text-white" value="viewer">Viewer</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Invite Member
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F]">
                <h2 className="text-sm font-semibold text-white">Workspace Access Control</h2>
              </div>
              <div className="divide-y divide-white/10">
                {permissions.map((p) => (
                  <div key={p.id} className="px-5 py-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-white">{p.memberName}</p>
                      <p className="font-mono text-zinc-400">{p.memberEmail}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 text-zinc-200 font-mono uppercase text-[11px]">
                        {p.role}
                      </span>
                      {p.role !== 'owner' && (
                        <button
                          type="button"
                          onClick={() => void onRemovePermissionMember(p.id)}
                          className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* INTEGRATIONS TAB */}
      {tab === 'integrations' && (
        <div className="space-y-3">
          {loadingSettings ? (
            <div className="rounded-xl border border-white/10 bg-[#08080A] py-12 text-center text-xs text-zinc-400">
              Checking live server environment adapters...
            </div>
          ) : (
            integrations.map((item) => {
              const requiredVars = Array.isArray(item.envRequired) ? item.envRequired : [];
              return (
                <div
                  key={item.key}
                  className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3 hover:border-white/25 transition-colors"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {renderIntegrationIcon(item.key)}
                        <h3 className="text-sm font-semibold text-white">{item.name}</h3>
                        {renderIntegrationStatusBadge(item.status)}
                      </div>
                      <p className="text-xs text-zinc-400">{item.description || item.detail}</p>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {(item.category || 'developer').toUpperCase()}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedIntegration(item)}
                      className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plug className="w-3.5 h-3.5" />
                      <span>{item.configured ? 'Inspect Adapter' : 'Configure Adapter'}</span>
                    </button>
                    <p className="text-[11px] font-mono text-zinc-500">
                      Required vars: {requiredVars.join(', ') || 'Built-in'}
                    </p>
                  </div>
                </div>
              );
            })
          )}

          {/* Modular WhatsApp Providers (Meta Cloud API, AiSensy, Twilio Sandbox) & Opt-In Ledger */}
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-zinc-200" />
                <h3 className="text-sm font-semibold text-white">
                  WhatsApp Providers &amp; Opt-In Ledger
                  {waStatus?.activeProvider ? ` (${waStatus.activeProvider})` : ''}
                </h3>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                  waStatus?.configured
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                }`}
              >
                {waStatus?.statusLabel || 'Not Configured'}
              </span>
            </div>

            {waStatus?.providers && waStatus.providers.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                {waStatus.providers.map((prov) => (
                  <div
                    key={prov.id}
                    className={`rounded-lg border p-3 space-y-1.5 ${
                      prov.active
                        ? 'border-white/30 bg-[#101014]'
                        : 'border-white/10 bg-[#0C0C0F]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-white truncate">{prov.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 border ${
                          prov.configured
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                            : 'bg-zinc-800/80 text-zinc-400 border-white/10'
                        }`}
                      >
                        {prov.statusLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">{prov.freeTierNote}</p>
                    {prov.planWarning && (
                      <p className="text-[11px] text-amber-300/90 leading-relaxed">
                        {prov.planWarning}
                      </p>
                    )}
                    <p className="text-[10px] font-mono text-zinc-500">
                      Env: {(Array.isArray(prov.envRequired) ? prov.envRequired : []).join(', ') || 'Built-in'}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {waStatus?.metaChecklist && waStatus.metaChecklist.length > 0 && (
              <div className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 space-y-1.5 text-[11px]">
                <p className="font-medium text-zinc-200">Meta Business Onboarding Checklist</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {waStatus.metaChecklist.map((item) => (
                    <div key={item.id} className="flex items-start gap-2 text-zinc-400">
                      <span
                        className={`mt-0.5 font-mono text-[10px] ${
                          item.configured ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {item.configured ? '[OK]' : '[MISSING]'}
                      </span>
                      <div>
                        <span className="text-zinc-200">{item.label}</span>
                        <span className="text-zinc-500"> — {item.description}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveWaConsent} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 text-xs">
              <input
                type="text"
                value={waPhoneInput}
                onChange={(e) => setWaPhoneInput(e.target.value)}
                placeholder="+919876543210"
                className="md:col-span-4 h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <input
                type="text"
                value={waMessageInput}
                onChange={(e) => setWaMessageInput(e.target.value)}
                placeholder="Template/session message"
                className="md:col-span-4 h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <div className="md:col-span-4 flex gap-2">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="flex-1 h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  Save Opt-In
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSendWaTest()}
                  className="flex-1 h-9 px-3 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer"
                >
                  Test Send
                </button>
              </div>
            </form>

            {waFeedback && (
              <p className="text-xs text-zinc-300 bg-[#0C0C0F] border border-white/10 rounded-lg px-3 py-2">
                {waFeedback}
              </p>
            )}

            {waConsents.length > 0 && (
              <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#0C0C0F] text-xs">
                {waConsents.slice(0, 5).map((c) => (
                  <div key={c.id} className="px-3.5 py-2 flex items-center justify-between">
                    <span className="font-mono text-white">{c.phone}</span>
                    <span className="text-emerald-300 font-mono text-[11px]">
                      {c.optedIn ? `Opted in (${c.source})` : 'Opted out'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {waMessages.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-zinc-300">
                  Recent WhatsApp Dispatches &amp; Delivery Status
                </p>
                <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#0C0C0F] text-xs">
                  {waMessages.slice(0, 8).map((msg) => {
                    const canRetry =
                      msg.status === 'failed' ||
                      msg.status === 'not_configured' ||
                      msg.status === 'blocked';
                    return (
                      <div
                        key={msg.id}
                        className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-zinc-200 truncate">
                            {msg.toPhone} · {msg.provider}
                            {msg.sandbox ? ' (sandbox)' : ''} · attempts:{msg.attempts}
                          </p>
                          {msg.errorMessage && (
                            <p className="text-[11px] text-amber-300/80 truncate max-w-md">
                              {msg.errorMessage}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                              msg.status === 'delivered' || msg.status === 'read' || msg.status === 'sent'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                                : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                            }`}
                          >
                            {msg.status}
                          </span>
                          {canRetry && msg.attempts < 5 && (
                            <button
                              type="button"
                              disabled={savingSettings}
                              onClick={() => void handleRetryWaMessage(msg)}
                              className="px-2 py-0.5 rounded border border-white/15 bg-[#121216] text-[10px] text-zinc-200 hover:bg-white/10 cursor-pointer disabled:opacity-50"
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* System Auto-Email Notifications */}
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Automated System Email Audit</h3>
                <p className="text-xs text-zinc-400">
                  Real signup, verification, domain, API key, billing, and quota alerts triggered by backend events.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleTriggerVerifyEmail()}
                  className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Send Verification Notice
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleTriggerPasswordReset()}
                  className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Send Password Reset Notice
                </button>
              </div>
            </div>
            {notifFeedback && (
              <p className="text-xs text-emerald-300">{notifFeedback}</p>
            )}
            <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-[#0C0C0F] text-xs max-h-52 overflow-y-auto">
              {sysNotifications.length === 0 ? (
                <p className="py-5 text-center text-zinc-500">
                  No automated system notifications recorded yet.
                </p>
              ) : (
                sysNotifications.slice(0, 10).map((n) => (
                  <div key={n.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-white font-medium truncate">{n.subject}</p>
                      <p className="text-[11px] font-mono text-zinc-400 truncate">
                        {n.eventType} · {n.recipient} · {n.provider}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-300 shrink-0">{n.status}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* UNSUBSCRIBE PAGE TAB */}
      {tab === 'unsubscribe' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={handleSaveUnsubscribe}
            className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4 text-xs"
          >
            <h2 className="text-sm font-semibold text-white">Preference Center Settings</h2>

            <label className="flex items-center justify-between p-3 rounded-lg border border-white/10 bg-[#0C0C0F] cursor-pointer">
              <div>
                <p className="font-medium text-white">Show subscription topics selector</p>
                <p className="text-zinc-400 mt-0.5">
                  Allow recipients to manage individual preference topics on the hosted page.
                </p>
              </div>
              <input
                type="checkbox"
                checked={unsubShowTopics}
                onChange={(e) => setUnsubShowTopics(e.target.checked)}
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-lg border border-white/10 bg-[#0C0C0F] cursor-pointer">
              <div>
                <p className="font-medium text-white">Enforce MFA on workspace team</p>
                <p className="text-zinc-400 mt-0.5">
                  Require secondary verification before modifying preference endpoints.
                </p>
              </div>
              <input
                type="checkbox"
                checked={mfaEnforced}
                onChange={(e) => setMfaEnforced(e.target.checked)}
              />
            </label>

            <div>
              <label className="block font-medium text-zinc-300 mb-1">Page Headline</label>
              <input
                type="text"
                value={unsubHeadline}
                onChange={(e) => setUnsubHeadline(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>

            <div>
              <label className="block font-medium text-zinc-300 mb-1">Subtitle</label>
              <textarea
                rows={2}
                value={unsubDesc}
                onChange={(e) => setUnsubDesc(e.target.value)}
                className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>

            {unsubSavedMsg && (
              <p className="text-emerald-400 font-medium">{unsubSavedMsg}</p>
            )}

            <button
              type="submit"
              disabled={savingSettings}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {savingSettings && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Unsubscribe Settings</span>
            </button>
          </form>

          <div className="rounded-xl border border-white/10 bg-black p-8 flex items-center justify-center">
            <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0A0A0D] p-7 text-center space-y-5">
              <div className="flex justify-center">
                <VarkyroMark size={30} variant="dark" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white">
                  {unsubHeadline || 'Do you want to unsubscribe?'}
                </h3>
                <p className="text-xs text-zinc-400 mt-1.5">{unsubDesc}</p>
              </div>
              <button
                type="button"
                className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-default"
              >
                Unsubscribe from all broadcasts
              </button>
              <p className="text-[11px] text-zinc-500">
                Powered by Varkyro · {wsSettings ? 'Synced' : 'Preview'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* DOCUMENTS TAB */}
      {tab === 'documents' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
          {[
            {
              title: 'Terms of Service & Acceptable Use Policy',
              status: 'Published',
              detail:
                'Covers transactional email infrastructure, rate limits, anti-spam policy, and exclusion of unsolicited bulk marketing campaigns.',
            },
            {
              title: 'Data Processing Addendum (DPDP Act / GDPR Ready)',
              status: 'Standard Template',
              detail:
                'Supports regional routing across India (Mumbai ap-south-1), US, and EU edge nodes with workspace SQL/JSON export.',
            },
            {
              title: 'GST & Indian Tax Invoicing Policy',
              status: 'Active',
              detail:
                'GST extra where applicable on Starter (₹299/mo), Basic (₹599/mo), Professional (₹999/mo), Business (₹4,999/mo), and Enterprise (₹11,999/mo) invoices. Manage GSTIN under Billing.',
            },
            {
              title: 'Security Architecture & Key Hashing Controls',
              status: 'Verified in Code',
              detail:
                'SHA-256 hashed API keys, HMAC-SHA256 webhook signatures, constant-time OTP verification, and SSRF protection.',
            },
          ].map((doc) => (
            <div key={doc.title} className="p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg border border-white/15 bg-[#0D0D10] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-zinc-300" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{doc.title}</h3>
                  <p className="text-xs text-zinc-400 mt-1 max-w-2xl">{doc.detail}</p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-md border border-white/15 bg-[#0D0D10] text-[11px] font-mono text-zinc-300 shrink-0">
                {doc.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {tab === 'festivals' && <UserFestivalPreferencesPanel ownerUid={session.uid} />}

      {/* Integration Environment Configuration Modal */}
      {selectedIntegration && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {renderIntegrationIcon(selectedIntegration.key)}
                <h3 className="text-sm font-semibold text-white">
                  {selectedIntegration.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIntegration(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Current Server State</span>
                {renderIntegrationStatusBadge(selectedIntegration.status)}
              </div>
              <p className="text-zinc-300 leading-relaxed">
                {selectedIntegration.detail || selectedIntegration.description || 'Server adapter configuration details.'}
              </p>
              <div className="rounded-lg border border-white/12 bg-black text-zinc-100 p-3.5 font-mono space-y-1">
                <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Server Environment Variables</span>
                </p>
                {(Array.isArray(selectedIntegration.envRequired) ? selectedIntegration.envRequired : []).length === 0 ? (
                  <p className="text-emerald-400">Built-in endpoint ready with API key auth.</p>
                ) : (
                  (Array.isArray(selectedIntegration.envRequired) ? selectedIntegration.envRequired : []).map((envKey: string) => (
                    <p key={envKey} className="text-zinc-200">
                      {envKey}=your_secret_value
                    </p>
                  ))
                )}
              </div>
              <div className="p-3 rounded-lg bg-[#08080A] border border-white/10 flex items-start gap-2 text-zinc-400">
                <Shield className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
                <span>
                  Adapter secrets remain strictly server-side in your Node/Render environment and are never stored in browser storage.
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Safe Owner Build & Auth Diagnostics (Zero Secrets) */}
      <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-500">
        <span>
          Build: v{getBuildVersionInfo().version} · commit:{getBuildVersionInfo().commit}
        </span>
        <span>
          Auth: Varkyro Native Auth (scrypt + PKCE OAuth + TOTP 2FA)
        </span>
      </div>
    </div>
  );
};
