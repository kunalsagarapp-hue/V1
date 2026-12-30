import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  LayoutGrid,
  List,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Webhook,
  Workflow,
  Zap,
} from 'lucide-react';
import { REGION_OPTIONS, SDK_SNIPPETS } from '../Assets/brandConfig';
import { EmailsSection } from '../Components/dashboard/EmailsSection';
import { AudienceSection } from '../Components/dashboard/AudienceSection';
import { SettingsSection } from '../Components/dashboard/SettingsSection';
import {
  cancelBroadcastCampaign,
  createBroadcast,
  fetchAudienceSnapshot,
  fetchServerAnalytics,
  fetchWebhookEvents,
  pauseBroadcastCampaign,
  previewEmailTemplate,
  sendBroadcastCampaign,
  testSendEmailTemplate,
} from '../lib/apiClient';
import { VarkyroMark } from '../Logo';
import type {
  AnalyticsSummarySnapshot,
  ApiKeyRecord,
  AutomationAction,
  AutomationRuleRecord,
  AutomationTrigger,
  BroadcastRecord,
  DashboardSection,
  DomainRecord,
  EmailAttachmentInput,
  EmailLogRecord,
  EmailTemplateRecord,
  InboxRecord,
  MemberRole,
  MmdConfigRecord,
  OtpChannel,
  OtpCodeRecord,
  OtpPurpose,
  PermissionRecord,
  TemplateCategory,
  UserSession,
  WebhookEndpointRecord,
  WebhookEventRecord,
} from '../lib/types';

interface InternalSectionViewsProps {
  section: DashboardSection;
  session: UserSession;
  domains: DomainRecord[];
  apiKeys: ApiKeyRecord[];
  inboxes: InboxRecord[];
  emailLogs: EmailLogRecord[];
  otpCodes: OtpCodeRecord[];
  mmdConfigs: MmdConfigRecord[];
  permissions: PermissionRecord[];
  automations: AutomationRuleRecord[];
  webhooks: WebhookEndpointRecord[];
  templates: EmailTemplateRecord[];
  onCreateApiKey: (
    name: string,
    permission: 'full_access' | 'sending_access',
    domainScope: string
  ) => Promise<string>;
  onDeleteApiKey: (id: string) => Promise<void>;
  onCreateInbox: (displayName: string, localPart: string, domainName: string) => Promise<void>;
  onSendEmail: (
    fromAddress: string,
    toAddress: string,
    subject: string,
    region: string,
    bodyText?: string,
    options?: {
      cc?: string[];
      bcc?: string[];
      replyTo?: string;
      strictResidency?: boolean;
      attachments?: EmailAttachmentInput[];
    }
  ) => Promise<EmailLogRecord>;
  onIssueOtp: (
    recipient: string,
    channel: OtpChannel,
    purpose?: OtpPurpose
  ) => Promise<OtpCodeRecord>;
  onVerifyOtp: (
    otpId: string,
    codeInput: string
  ) => Promise<{
    verified: boolean;
    error?: string;
    status?: string;
    attemptsRemaining?: number;
  }>;
  onToggleMmdConfig: (cfg: MmdConfigRecord) => Promise<void>;
  onAddPermissionMember: (name: string, email: string, role: MemberRole) => Promise<void>;
  onRemovePermissionMember: (id: string) => Promise<void>;
  onCreateAutomation: (
    name: string,
    triggerEvent: AutomationTrigger,
    actionType: AutomationAction,
    target: string
  ) => Promise<void>;
  onToggleAutomation: (rule: AutomationRuleRecord, triggerRun?: boolean) => Promise<void>;
  onDeleteAutomation: (id: string) => Promise<void>;
  onCreateWebhook: (url: string, events: string[]) => Promise<void>;
  onToggleWebhook: (hook: WebhookEndpointRecord, pingOnly?: boolean) => Promise<void>;
  onDeleteWebhook: (id: string) => Promise<void>;
  onCreateTemplate: (
    name: string,
    subject: string,
    bodyPreview: string,
    category: TemplateCategory
  ) => Promise<void>;
  onUpdateTemplate?: (
    id: string,
    payload: {
      name?: string;
      subject?: string;
      bodyPreview?: string;
      html?: string;
      category?: TemplateCategory;
    }
  ) => Promise<EmailTemplateRecord>;
  onDeleteTemplate: (id: string) => Promise<void>;
  onUpdateWorkspace: (name: string) => Promise<void>;
  onGoToDomains: () => void;
  onNavigateSection?: (section: DashboardSection) => void;
}

export const InternalSectionViews: React.FC<InternalSectionViewsProps> = ({
  section,
  session,
  domains,
  apiKeys,
  inboxes,
  emailLogs,
  otpCodes,
  mmdConfigs,
  permissions,
  automations,
  webhooks,
  templates,
  onCreateApiKey,
  onDeleteApiKey,
  onCreateInbox,
  onSendEmail,
  onIssueOtp,
  onVerifyOtp,
  onAddPermissionMember,
  onRemovePermissionMember,
  onCreateAutomation,
  onToggleAutomation,
  onDeleteAutomation,
  onCreateWebhook,
  onToggleWebhook,
  onDeleteWebhook,
  onCreateTemplate,
  onUpdateTemplate,
  onDeleteTemplate,
  onGoToDomains,
  onNavigateSection,
}) => {
  const [search, setSearch] = useState('');
  const [showCreateInbox, setShowCreateInbox] = useState(false);
  const [inboxName, setInboxName] = useState('');
  const [inboxLocal, setInboxLocal] = useState('');
  const [inboxDomain, setInboxDomain] = useState(domains[0]?.domainName || 'varkyro.app');

  // OTP Service state
  const [otpRecipient, setOtpRecipient] = useState('');
  const [otpChannel, setOtpChannel] = useState<OtpChannel>('email');
  const [otpPurpose, setOtpPurpose] = useState<OtpPurpose>('verification');
  const [latestIssuedOtp, setLatestIssuedOtp] = useState<OtpCodeRecord | null>(null);
  const [otpIssueError, setOtpIssueError] = useState('');
  const [verifyOtpId, setVerifyOtpId] = useState('');
  const [verifyCodeInput, setVerifyCodeInput] = useState('');
  const [verifyFeedback, setVerifyFeedback] = useState<{
    state: 'idle' | 'ok' | 'fail';
    message?: string;
  }>({ state: 'idle' });

  // API Platform state
  const [showCreateKey, setShowCreateKey] = useState(false);
  const [showDocsPanel, setShowDocsPanel] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyPerm, setKeyPerm] = useState<'full_access' | 'sending_access'>('full_access');
  const [keyScope, setKeyScope] = useState('All domains');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Automations tabs & form
  const [autoTab, setAutoTab] = useState<'automations' | 'events'>('automations');
  const [autoName, setAutoName] = useState('');
  const [autoTrigger, setAutoTrigger] = useState<AutomationTrigger>('domain.verified');
  const [autoAction, setAutoAction] = useState<AutomationAction>('send_email');
  const [autoTarget, setAutoTarget] = useState('');

  // Webhooks & Logs state
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvent, setWebhookEvent] = useState('email.delivered');
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventRecord[]>([]);
  const [logStatusFilter, setLogStatusFilter] = useState('all');

  // Email Templates state
  const [tplShowCreate, setTplShowCreate] = useState(false);
  const [tplShowSnippet, setTplShowSnippet] = useState(false);
  const [tplViewMode, setTplViewMode] = useState<'grid' | 'table'>('grid');
  const [tplName, setTplName] = useState('');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplCategory, setTplCategory] = useState<TemplateCategory>('transactional');
  const [selectedTplId, setSelectedTplId] = useState<string | null>(null);
  const [tplDispatchedId, setTplDispatchedId] = useState<string | null>(null);
  const [tplEditMode, setTplEditMode] = useState(false);
  const [tplEditSubject, setTplEditSubject] = useState('');
  const [tplEditBody, setTplEditBody] = useState('');
  const [tplVarsJson, setTplVarsJson] = useState('{"name":"Alex","code":"482910"}');
  const [tplRendered, setTplRendered] = useState<{ subject: string; text: string } | null>(null);
  const [tplTestRecipient, setTplTestRecipient] = useState(session.email || '');
  const [tplActionMsg, setTplActionMsg] = useState('');

  // Broadcasts state
  const [broadcasts, setBroadcasts] = useState<BroadcastRecord[]>([]);
  const [broadcastName, setBroadcastName] = useState('');
  const [broadcastSubject, setBroadcastSubject] = useState('');
  const [broadcastFrom, setBroadcastFrom] = useState(
    domains[0]?.domainName ? `updates@${domains[0].domainName}` : 'updates@varkyro.app'
  );
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastAudience, setBroadcastAudience] = useState('All Contacts');
  const [broadcastStatusMsg, setBroadcastStatusMsg] = useState<string | null>(null);

  // Metrics state
  const [metricsDomainFilter, setMetricsDomainFilter] = useState('all');
  const [metricsWindow, setMetricsWindow] = useState<'24h' | '7d' | '15d' | '30d'>('15d');
  const [analyticsSnap, setAnalyticsSnap] = useState<AnalyticsSummarySnapshot | null>(null);

  const loadAnalytics = useCallback(async () => {
    try {
      const snap = await fetchServerAnalytics();
      setAnalyticsSnap(snap);
    } catch {
      // ignore fetch issue and fall back cleanly
    }
  }, []);

  useEffect(() => {
    if (section === 'metrics') {
      void loadAnalytics();
    }
  }, [section, loadAnalytics]);

  useEffect(() => {
    if (section === 'broadcasts') {
      void fetchAudienceSnapshot()
        .then((snap) => setBroadcasts(snap.broadcasts || []))
        .catch(() => undefined);
    }
    if (section === 'webhooks') {
      void fetchWebhookEvents(20)
        .then((evts) => setWebhookEvents(evts))
        .catch(() => undefined);
    }
  }, [section]);

  const handleCopy = async (val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedSecret(true);
      window.setTimeout(() => setCopiedSecret(false), 1800);
    } catch {
      // ignore
    }
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleInboxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inboxLocal.trim()) return;
    await onCreateInbox(inboxName || inboxLocal, inboxLocal, inboxDomain);
    setInboxName('');
    setInboxLocal('');
    setShowCreateInbox(false);
  };

  const handleKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const secret = await onCreateApiKey(keyName || 'Production Key', keyPerm, keyScope);
    setRevealedSecret(secret);
    setKeyName('');
    setShowCreateKey(false);
  };

  const handleIssueOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpRecipient.trim()) return;
    setOtpIssueError('');
    try {
      const issued = await onIssueOtp(otpRecipient.trim(), otpChannel, otpPurpose);
      setLatestIssuedOtp(issued);
      setVerifyOtpId(issued.id);
      setVerifyCodeInput('');
      setVerifyFeedback({ state: 'idle' });
      setOtpRecipient('');
    } catch (err) {
      setOtpIssueError(err instanceof Error ? err.message : 'Unable to issue OTP challenge.');
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = verifyOtpId || otpCodes.find((o) => o.status === 'Pending')?.id;
    if (!targetId || !verifyCodeInput.trim()) return;
    const res = await onVerifyOtp(targetId, verifyCodeInput.trim());
    if (res.verified) {
      setVerifyFeedback({ state: 'ok', message: 'Challenge verified cleanly.' });
    } else {
      const rem =
        typeof res.attemptsRemaining === 'number'
          ? ` (${res.attemptsRemaining} attempt(s) left)`
          : '';
      setVerifyFeedback({
        state: 'fail',
        message: `${res.error || 'Invalid or expired OTP code'}${rem}`,
      });
    }
  };

  // --- 1. EMAILS ---
  if (section === 'emails') {
    return (
      <EmailsSection
        session={session}
        emailLogs={emailLogs}
        domains={domains}
        onSendEmail={onSendEmail}
        onGoToDomains={onGoToDomains}
        onOpenDocs={() => onNavigateSection?.('api-keys')}
      />
    );
  }

  // --- 2. AUDIENCE ---
  if (section === 'audience') {
    return <AudienceSection session={session} />;
  }

  // --- 3. SETTINGS (Usage, Billing, Team, Integrations, Unsubscribe, Documents) ---
  if (section === 'settings') {
    return (
      <SettingsSection
        session={session}
        domains={domains}
        apiKeys={apiKeys}
        emailLogs={emailLogs}
        otpCodes={otpCodes}
        mmdConfigs={mmdConfigs}
        permissions={permissions}
        automations={automations}
        webhooks={webhooks}
        templates={templates}
        onAddPermissionMember={onAddPermissionMember}
        onRemovePermissionMember={onRemovePermissionMember}
      />
    );
  }

  // --- 4. OTP SERVICE ---
  if (section === 'otp') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">OTP Service</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Issue hashed HMAC-SHA256 verification challenges with attempt lockouts and replay protection. Plaintext OTP codes are never returned in API responses or logs.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={handleIssueOtpSubmit}
            className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-zinc-200" />
              <h2 className="text-sm font-semibold text-white">Issue Authentication Challenge</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={otpRecipient}
                onChange={(e) => setOtpRecipient(e.target.value)}
                placeholder="user@company.com or +919876543210"
                required
                className="sm:col-span-2 h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <select
                value={otpChannel}
                onChange={(e) => setOtpChannel(e.target.value as OtpChannel)}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="email">Email OTP</option>
                <option className="bg-[#0D0D10] text-white" value="whatsapp">WhatsApp Cloud</option>
                <option className="bg-[#0D0D10] text-white" value="sms">SMS OTP</option>
                <option className="bg-[#0D0D10] text-white" value="totp">TOTP</option>
              </select>
              <select
                value={otpPurpose}
                onChange={(e) => setOtpPurpose(e.target.value as OtpPurpose)}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="verification">Email / Account Verification</option>
                <option className="bg-[#0D0D10] text-white" value="login">Passwordless Login</option>
                <option className="bg-[#0D0D10] text-white" value="password_reset">Password Reset</option>
                <option className="bg-[#0D0D10] text-white" value="action">Sensitive Action</option>
              </select>
            </div>

            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Dispatch OTP challenge
            </button>

            {otpIssueError && (
              <p className="text-xs text-red-400">{otpIssueError}</p>
            )}

            {latestIssuedOtp && (
              <div className="p-3.5 rounded-lg bg-black border border-white/15 text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] text-zinc-400 truncate">
                    Challenge issued to {latestIssuedOtp.recipient} ({latestIssuedOtp.channel} · {latestIssuedOtp.purpose || 'verification'})
                  </p>
                  <p className="text-xs font-mono text-zinc-200 mt-1 truncate">
                    ID: {latestIssuedOtp.id} · {latestIssuedOtp.deliveryStatus || 'Delivery status unavailable — check provider configuration'}
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500 mt-0.5">
                    Code masked (••••••) · Expires {new Date(latestIssuedOtp.expiresAtIso).toLocaleTimeString()} · {latestIssuedOtp.attemptsRemaining ?? 5} attempts allowed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy(latestIssuedOtp.id)}
                  className="px-2.5 py-1.5 rounded-md bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy ID</span>
                </button>
              </div>
            )}
          </form>

          <form
            onSubmit={handleVerifyOtpSubmit}
            className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-zinc-200" />
              <h2 className="text-sm font-semibold text-white">Server-Verified Challenge Check</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={verifyOtpId}
                onChange={(e) => {
                  setVerifyOtpId(e.target.value);
                  setVerifyFeedback({ state: 'idle' });
                }}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="">Select pending challenge...</option>
                {otpCodes.map((o) => (
                  <option className="bg-[#0D0D10] text-white" key={o.id} value={o.id}>
                    {o.recipient} ({o.status})
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={verifyCodeInput}
                onChange={(e) => {
                  setVerifyCodeInput(e.target.value);
                  setVerifyFeedback({ state: 'idle' });
                }}
                placeholder="Enter 6-digit code from inbox"
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Verify OTP
              </button>
              {verifyFeedback.state === 'ok' && (
                <span className="text-xs font-medium text-emerald-400">
                  {verifyFeedback.message || 'Code verified'}
                </span>
              )}
              {verifyFeedback.state === 'fail' && (
                <span className="text-xs font-medium text-red-400">
                  {verifyFeedback.message || 'Invalid or mismatched code'}
                </span>
              )}
            </div>
          </form>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0C0C0F] border-b border-white/10 text-xs text-zinc-400">
              <tr>
                <th className="py-3 px-4 font-medium">Recipient</th>
                <th className="py-3 px-4 font-medium">Channel &amp; Purpose</th>
                <th className="py-3 px-4 font-medium">Secret</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {otpCodes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-xs text-zinc-500">
                    No authentication challenges issued yet.
                  </td>
                </tr>
              ) : (
                otpCodes.map((otp) => (
                  <tr key={otp.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4 font-mono text-xs text-white">{otp.recipient}</td>
                    <td className="py-3 px-4 text-xs uppercase text-zinc-400">
                      {otp.channel} · {otp.purpose || 'verification'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-400 tabular-nums">
                      ••••••
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                          otp.status === 'Verified'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                            : otp.status === 'Locked' || otp.status === 'Expired'
                            ? 'bg-red-500/15 text-red-300 border-red-500/25'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                        }`}
                      >
                        {otp.status}
                        {typeof otp.attemptsRemaining === 'number' && otp.status === 'Pending'
                          ? ` (${otp.attemptsRemaining} left)`
                          : ''}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-500 text-right tabular-nums">
                      {new Date(otp.createdAtIso).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // --- 5. INBOXES ---
  if (section === 'inboxes') {
    const filteredInboxes = inboxes.filter(
      (i) =>
        i.address.toLowerCase().includes(search.toLowerCase()) ||
        i.displayName.toLowerCase().includes(search.toLowerCase())
    );

    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Inboxes</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Developer test mailboxes &amp; automated inbound parsing aliases. (Hosted team mailboxes are excluded on transactional plans.)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreateInbox(true)}
              className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create inbox</span>
            </button>
            <button
              type="button"
              onClick={onGoToDomains}
              className="p-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
              title="Domain configuration"
            >
              <Code2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search..."
            className="w-full h-10 pl-10 pr-4 rounded-lg bg-[#0D0D10] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
          />
        </div>

        {showCreateInbox && (
          <form
            onSubmit={handleInboxSubmit}
            className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">Create inbox</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={inboxName}
                onChange={(e) => setInboxName(e.target.value)}
                placeholder="Display name (e.g. Support)"
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <input
                type="text"
                value={inboxLocal}
                onChange={(e) => setInboxLocal(e.target.value)}
                placeholder="Address prefix (e.g. support)"
                required
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <select
                value={inboxDomain}
                onChange={(e) => setInboxDomain(e.target.value)}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="varkyro.app">varkyro.app</option>
                {domains.map((d) => (
                  <option className="bg-[#0D0D10] text-white" key={d.id} value={d.domainName}>
                    {d.domainName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setShowCreateInbox(false)}
                className="px-4 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {filteredInboxes.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] py-16 px-6 flex flex-col items-center text-center">
            <div className="mb-4">
              <VarkyroMark size={40} variant="dark" withTile />
            </div>
            <h2 className="text-base font-semibold text-white">No inboxes yet</h2>
            <p className="mt-1.5 text-sm text-zinc-400 max-w-xs">
              Create an inbound route alias to inspect parsed webhook payloads and test mail traffic.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateInbox(true)}
              className="mt-5 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create inbox</span>
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
            {filteredInboxes.map((inb) => (
              <div key={inb.id} className="px-5 py-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-white">{inb.displayName}</p>
                  <p className="text-xs font-mono text-zinc-400 mt-0.5">{inb.address}</p>
                </div>
                <span className="text-xs text-zinc-500 tabular-nums">
                  {new Date(inb.createdAtIso).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- 6. API KEYS ---
  if (section === 'api-keys') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">API keys</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Scoped server-hashed Bearer tokens (SHA-256 at rest) for REST &amp; SDK authentication.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDocsPanel((p) => !p)}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{showDocsPanel ? 'Hide docs' : 'API Docs'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateKey(true)}
              className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create API key</span>
            </button>
          </div>
        </div>

        {revealedSecret && (
          <div className="p-4 rounded-xl border border-white/20 bg-black text-white flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs text-zinc-400">
                Copy your new API key now — only its SHA-256 digest is stored on the server.
              </p>
              <p className="text-sm font-mono mt-1 truncate">{revealedSecret}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(revealedSecret)}
              className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}

        {showCreateKey && (
          <form
            onSubmit={handleKeySubmit}
            className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">Create API key</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="Key name (e.g. Production Backend)"
                required
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <select
                value={keyPerm}
                onChange={(e) => setKeyPerm(e.target.value as 'full_access' | 'sending_access')}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="full_access">Full access</option>
                <option className="bg-[#0D0D10] text-white" value="sending_access">Sending access</option>
              </select>
              <select
                value={keyScope}
                onChange={(e) => setKeyScope(e.target.value)}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="All domains">All domains</option>
                {domains.map((d) => (
                  <option className="bg-[#0D0D10] text-white" key={d.id} value={d.domainName}>
                    {d.domainName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Create Key
              </button>
              <button
                type="button"
                onClick={() => setShowCreateKey(false)}
                className="px-4 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {showDocsPanel && (
          <div className="rounded-xl border border-white/12 bg-black text-zinc-100 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">
                MMD Gateway REST &amp; SDK Reference
              </span>
              <span className="text-[11px] font-mono text-zinc-400">https://varkyro.com/api/v1</span>
            </div>
            <pre className="text-xs font-mono text-zinc-300 overflow-x-auto leading-relaxed">
              {SDK_SNIPPETS[0].code}
            </pre>
          </div>
        )}

        {apiKeys.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] py-16 px-6 flex flex-col items-center text-center">
            <div className="mb-4">
              <VarkyroMark size={40} variant="dark" withTile />
            </div>
            <h2 className="text-base font-semibold text-white">No API keys yet</h2>
            <p className="mt-1 text-sm text-zinc-400 max-w-xs">
              Generate an API key to authenticate SDK and REST calls with Varkyro MMD Core.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0C0C0F] border-b border-white/10 text-xs text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Token</th>
                  <th className="py-3 px-4 font-medium">Permission</th>
                  <th className="py-3 px-4 font-medium">Domain</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {apiKeys.map((k) => (
                  <tr key={k.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-4 font-medium text-white">{k.name}</td>
                    <td className="py-3 px-4 font-mono text-xs text-zinc-300">{k.prefix}</td>
                    <td className="py-3 px-4 text-xs text-zinc-300">
                      {k.permission === 'full_access' ? 'Full access' : 'Sending access'}
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-300">{k.domainScope}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void onDeleteApiKey(k.id)}
                        className="p-1.5 text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                        title="Revoke key"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // --- 7. METRICS & LOGS ---
  if (section === 'metrics' || section === 'logs') {
    const hasData = (analyticsSnap?.totalSent ?? emailLogs.length) > 0;
    const avgLatency =
      analyticsSnap?.medianLatencyMs ??
      (emailLogs.length > 0
        ? Math.round(emailLogs.reduce((acc, item) => acc + item.latencyMs, 0) / emailLogs.length)
        : 0);

    const exportAnalyticsReport = () => {
      const report = {
        generatedAt: new Date().toISOString(),
        workspace: session.workspaceName,
        analytics: analyticsSnap,
        emailLogs,
        otpCodes,
      };
      downloadFile(
        `varkyro-analytics-${session.uid}.json`,
        JSON.stringify(report, null, 2),
        'application/json'
      );
    };

    if (section === 'logs') {
      const logRows = [
        ...emailLogs.map((em) => ({
          id: em.id,
          service: 'Email Engine',
          target: em.toAddress,
          outcome: em.status,
          timestamp: em.createdAtIso,
        })),
        ...otpCodes.map((otp) => ({
          id: otp.id,
          service: `OTP (${otp.channel})`,
          target: otp.recipient,
          outcome: otp.status,
          timestamp: otp.createdAtIso,
        })),
      ]
        .filter((row) =>
          logStatusFilter === 'all'
            ? true
            : row.outcome.toLowerCase() === logStatusFilter.toLowerCase()
        )
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

      return (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-white">Logs</h1>
              <p className="text-xs text-zinc-400 mt-0.5">
                Live event audit stream across transactional email dispatches and OTP verifications.
              </p>
            </div>
            <button
              type="button"
              onClick={exportAnalyticsReport}
              className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['all', 'Delivered', 'Sent', 'Queued (Sandbox)', 'Failed', 'Verified', 'Pending', 'Locked'].map(
              (chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setLogStatusFilter(chip)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-mono cursor-pointer ${
                    logStatusFilter === chip
                      ? 'bg-white text-zinc-950 border-white font-medium'
                      : 'bg-[#0D0D10] border-white/12 text-zinc-400 hover:text-white'
                  }`}
                >
                  {chip === 'all' ? 'All outcomes' : chip}
                </button>
              )
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0C0C0F] border-b border-white/10 text-xs text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Service</th>
                  <th className="py-3 px-4 font-medium">Target</th>
                  <th className="py-3 px-4 font-medium">Outcome</th>
                  <th className="py-3 px-4 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {logRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-12 text-center text-xs text-zinc-500">
                      No logs matching filter. Dispatch an email or issue an OTP challenge to populate logs.
                    </td>
                  </tr>
                ) : (
                  logRows.map((row) => (
                    <tr key={row.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 px-4 text-xs font-medium text-white">{row.service}</td>
                      <td className="py-3 px-4 font-mono text-xs text-zinc-300">{row.target}</td>
                      <td className="py-3 px-4 text-xs font-mono text-zinc-300">{row.outcome}</td>
                      <td className="py-3 px-4 text-xs text-zinc-500 text-right tabular-nums">
                        {new Date(row.timestamp).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Metrics</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Real-time server telemetry computed strictly from stored workspace events.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={metricsDomainFilter}
              onChange={(e) => setMetricsDomainFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
            >
              <option className="bg-[#0D0D10] text-white" value="all">All domains</option>
              {domains.map((d) => (
                <option className="bg-[#0D0D10] text-white" key={d.id} value={d.domainName}>
                  {d.domainName}
                </option>
              ))}
            </select>
            <select
              value={metricsWindow}
              onChange={(e) => setMetricsWindow(e.target.value as '24h' | '7d' | '15d' | '30d')}
              className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
            >
              <option className="bg-[#0D0D10] text-white" value="24h">Last 24 hours</option>
              <option className="bg-[#0D0D10] text-white" value="7d">Last 7 days</option>
              <option className="bg-[#0D0D10] text-white" value="15d">Last 15 days</option>
              <option className="bg-[#0D0D10] text-white" value="30d">Last 30 days</option>
            </select>
            <button
              type="button"
              onClick={exportAnalyticsReport}
              className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>

        {/* Primary Cards: EMAILS & DELIVERABILITY RATE */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">EMAILS</p>
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                Mean latency: {avgLatency}ms
              </span>
            </div>
            {!hasData ? (
              <div className="py-10 text-center space-y-1">
                <p className="text-sm font-medium text-white">No Data Yet</p>
                <p className="text-xs text-zinc-400">
                  Send your first email to populate volume charts.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-3xl font-semibold text-white font-mono tabular-nums">
                  {analyticsSnap?.totalSent ?? emailLogs.length}
                </p>
                <div className="mt-4 flex items-center gap-4 text-xs text-zinc-300 tabular-nums">
                  <span>
                    Delivered: {emailLogs.filter((e) => e.status === 'Delivered').length}
                  </span>
                  <span>
                    Sandbox: {emailLogs.filter((e) => e.status === 'Queued (Sandbox)').length}
                  </span>
                  <span>Bounced: {emailLogs.filter((e) => e.status === 'Bounced').length}</span>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                DELIVERABILITY RATE
              </p>
              <Activity className="w-4 h-4 text-zinc-500" />
            </div>
            {!hasData || analyticsSnap?.deliverabilityRate === null ? (
              <div className="py-10 text-center space-y-1">
                <p className="text-sm font-medium text-white">No Data Yet</p>
                <p className="text-xs text-zinc-400">
                  Percentage computes strictly from real delivered vs total dispatches.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-3xl font-semibold text-white font-mono tabular-nums">
                  {analyticsSnap?.deliverabilityRate}%
                </p>
                <p className="mt-4 text-xs text-zinc-400">
                  Computed across {analyticsSnap?.totalSent ?? 0} logged messages in window.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 2x2 Secondary Rates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              label: 'BOUNCE RATE',
              val: analyticsSnap?.bounceRate,
            },
            {
              label: 'COMPLAINT RATE',
              val: analyticsSnap?.complaintRate,
            },
            {
              label: 'OPEN RATE',
              val: analyticsSnap?.openRate,
            },
            {
              label: 'CLICK RATE',
              val: analyticsSnap?.clickRate,
            },
          ].map((metric) => (
            <div key={metric.label} className="rounded-xl border border-white/10 bg-[#08080A] p-5">
              <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                {metric.label}
              </p>
              {metric.val === null || metric.val === undefined ? (
                <p className="mt-4 text-sm font-medium text-zinc-500">No Data Yet</p>
              ) : (
                <p className="mt-2 text-2xl font-semibold text-white font-mono tabular-nums">
                  {metric.val}%
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // --- 8. AUTOMATIONS (Automations | Events) ---
  if (section === 'automations') {
    const handleAutomationSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!autoName.trim()) return;
      await onCreateAutomation(
        autoName,
        autoTrigger,
        autoAction,
        autoTarget || `ops@${session.workspaceName}`
      );
      setAutoName('');
      setAutoTarget('');
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Automations</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Event-driven workflows triggered by DNS verification, bounces, and OTP challenges.
            </p>
          </div>
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            {automations.filter((a) => a.enabled).length} active
          </span>
        </div>

        <div className="flex items-center gap-1 border-b border-white/10">
          {(['automations', 'events'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setAutoTab(t)}
              className={`px-3.5 py-2 text-xs font-medium border-b-2 capitalize cursor-pointer ${
                autoTab === t
                  ? 'border-white text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {autoTab === 'events' ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
            {automations.filter((a) => a.executionsCount > 0).length === 0 ? (
              <div className="py-14 px-6 text-center text-xs text-zinc-500">
                No automation executions logged yet. Create or run a workflow under the Automations tab.
              </div>
            ) : (
              automations
                .filter((a) => a.executionsCount > 0)
                .map((a) => (
                  <div key={a.id} className="px-5 py-3.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-medium text-white">{a.name}</p>
                      <p className="font-mono text-zinc-400">
                        {a.triggerEvent} → {a.actionType} ({a.target})
                      </p>
                    </div>
                    <span className="font-mono text-zinc-300 tabular-nums">
                      {a.executionsCount} runs
                    </span>
                  </div>
                ))
            )}
          </div>
        ) : (
          <>
            <form
              onSubmit={handleAutomationSubmit}
              className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
            >
              <div className="flex items-center gap-2">
                <Workflow className="w-4 h-4 text-zinc-200" />
                <h2 className="text-sm font-semibold text-white">Create Automation Workflow</h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={autoName}
                  onChange={(e) => setAutoName(e.target.value)}
                  placeholder="Rule name"
                  required
                  className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
                <select
                  value={autoTrigger}
                  onChange={(e) => setAutoTrigger(e.target.value as AutomationTrigger)}
                  className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
                >
                  <option className="bg-[#0D0D10] text-white" value="domain.verified">When: domain.verified</option>
                  <option className="bg-[#0D0D10] text-white" value="email.bounced">When: email.bounced</option>
                  <option className="bg-[#0D0D10] text-white" value="otp.expired">When: otp.expired</option>
                  <option className="bg-[#0D0D10] text-white" value="api.threshold">When: api.threshold</option>
                </select>
                <select
                  value={autoAction}
                  onChange={(e) => setAutoAction(e.target.value as AutomationAction)}
                  className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
                >
                  <option className="bg-[#0D0D10] text-white" value="send_email">Then: Send Email</option>
                  <option className="bg-[#0D0D10] text-white" value="dispatch_webhook">Then: Dispatch Webhook</option>
                  <option className="bg-[#0D0D10] text-white" value="issue_otp">Then: Issue OTP</option>
                </select>
                <input
                  type="text"
                  value={autoTarget}
                  onChange={(e) => setAutoTarget(e.target.value)}
                  placeholder={`Target (ops@${session.workspaceName})`}
                  className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>

              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Workflow</span>
              </button>
            </form>

            {automations.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#08080A] py-14 px-6 text-center">
                <Workflow className="w-7 h-7 text-zinc-500 mx-auto mb-3" />
                <h2 className="text-base font-semibold text-white">No workflows configured</h2>
                <p className="mt-1 text-sm text-zinc-400 max-w-sm mx-auto">
                  Create your first MMD automation rule above to connect domain, OTP, email, and webhook events.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
                {automations.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <p className="text-sm font-semibold text-white">{rule.name}</p>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/10 border border-white/15 text-zinc-200">
                          {rule.triggerEvent}
                        </span>
                        <span className="text-[11px] text-zinc-500">→</span>
                        <span className="text-[11px] font-mono text-zinc-300">
                          {rule.actionType} ({rule.target})
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 tabular-nums">
                        Executions: {rule.executionsCount}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => void onToggleAutomation(rule, true)}
                        className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Run test</span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        onClick={() => void onToggleAutomation(rule, false)}
                        className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer ${
                          rule.enabled ? 'bg-white' : 'bg-white/15'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full transition-transform ${
                            rule.enabled ? 'translate-x-4 bg-zinc-950' : 'translate-x-0 bg-zinc-400'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteAutomation(rule.id)}
                        className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                        title="Delete workflow"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // --- 9. WEBHOOKS ---
  if (section === 'webhooks') {
    const handleWebhookSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!webhookUrl.trim()) return;
      const normalized =
        webhookUrl.startsWith('http://') || webhookUrl.startsWith('https://')
          ? webhookUrl.trim()
          : `https://${webhookUrl.trim()}`;
      await onCreateWebhook(normalized, [webhookEvent]);
      setWebhookUrl('');
    };

    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Webhooks</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Subscribe external HTTPS endpoints to signed HMAC-SHA256 MMD Core events.
          </p>
        </div>

        <form
          onSubmit={handleWebhookSubmit}
          className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
        >
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-zinc-200" />
            <h2 className="text-sm font-semibold text-white">Add Signed Endpoint</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://api.yourapp.com/webhooks/varkyro"
              required
              className="sm:col-span-2 h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
            <select
              value={webhookEvent}
              onChange={(e) => setWebhookEvent(e.target.value)}
              className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
            >
              <option className="bg-[#0D0D10] text-white" value="email.delivered">email.delivered</option>
              <option className="bg-[#0D0D10] text-white" value="email.bounced">email.bounced</option>
              <option className="bg-[#0D0D10] text-white" value="otp.verified">otp.verified</option>
              <option className="bg-[#0D0D10] text-white" value="domain.verified">domain.verified</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Register endpoint</span>
          </button>
        </form>

        {webhooks.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] py-14 px-6 flex flex-col items-center text-center">
            <div className="mb-4">
              <VarkyroMark size={40} variant="dark" withTile />
            </div>
            <h2 className="text-base font-semibold text-white">No webhook endpoints yet</h2>
            <p className="mt-1 text-sm text-zinc-400 max-w-sm mx-auto">
              Add an HTTPS endpoint above to receive HMAC-signed JSON payloads from MMD Core.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
            {webhooks.map((hook) => (
              <div
                key={hook.id}
                className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-sm font-mono font-medium text-white truncate">{hook.url}</p>
                  <p className="text-xs text-zinc-400 mt-1 font-mono">
                    Events: {hook.events.join(', ')} · Secret: {hook.signingPrefix}... · HTTP{' '}
                    {hook.lastStatusCode}
                  </p>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void onToggleWebhook(hook, true)}
                    className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    Ping 200
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hook.active}
                    onClick={() => void onToggleWebhook(hook, false)}
                    className={`w-9 h-5 rounded-full transition-colors p-0.5 cursor-pointer ${
                      hook.active ? 'bg-white' : 'bg-white/15'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full transition-transform ${
                        hook.active ? 'translate-x-4 bg-zinc-950' : 'translate-x-0 bg-zinc-400'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteWebhook(hook.id)}
                    className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                    title="Delete endpoint"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Recent Webhook Delivery Events */}
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Signed Webhook Events</h2>
            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {webhookEvents.length} recorded
            </span>
          </div>
          {webhookEvents.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              No webhook events emitted yet. Send an email, verify a domain, or ping an endpoint above.
            </p>
          ) : (
            <div className="divide-y divide-white/10">
              {webhookEvents.map((evt) => (
                <div
                  key={evt.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-white">{evt.eventType}</span>
                      <span className="text-zinc-500">·</span>
                      <span className="font-mono text-zinc-300 truncate">{evt.maskedRecipient}</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
                      Provider: {evt.provider}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono">
                    <span className="text-emerald-300">HTTP {evt.statusCode}</span>
                    <p className="text-[10px] text-zinc-500">
                      {new Date(evt.timestampIso).toLocaleTimeString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- 10. TEMPLATES ---
  if (section === 'templates') {
    const handleTemplateSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!tplName.trim() || !tplSubject.trim()) return;
      await onCreateTemplate(tplName, tplSubject, tplBody, tplCategory);
      setTplName('');
      setTplSubject('');
      setTplBody('');
      setTplShowCreate(false);
    };

    const previewTemplate = templates.find((t) => t.id === selectedTplId) || templates[0] || null;

    const handleStartEditTemplate = (tpl: EmailTemplateRecord) => {
      setSelectedTplId(tpl.id);
      setTplEditSubject(tpl.subject);
      setTplEditBody(tpl.bodyPreview);
      setTplEditMode(true);
      setTplActionMsg('');
    };

    const handleSaveEditTemplate = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!previewTemplate || !onUpdateTemplate) return;
      const updated = await onUpdateTemplate(previewTemplate.id, {
        subject: tplEditSubject.trim(),
        bodyPreview: tplEditBody,
        html: `<p>${tplEditBody}</p>`,
      });
      setTplEditMode(false);
      setTplActionMsg(`Saved v${updated.version ?? 1}.`);
    };

    const handleRenderPreview = async () => {
      if (!previewTemplate) return;
      try {
        const parsed = JSON.parse(tplVarsJson || '{}') as Record<string, string>;
        const res = await previewEmailTemplate(previewTemplate.id, parsed);
        setTplRendered({ subject: res.renderedSubject, text: res.renderedText });
        setTplActionMsg('');
      } catch (err) {
        setTplActionMsg(err instanceof Error ? err.message : 'Invalid JSON variables.');
      }
    };

    const handleTestSendTemplate = async (tpl: EmailTemplateRecord) => {
      try {
        const parsed = JSON.parse(tplVarsJson || '{}') as Record<string, string>;
        const targetTo = (tplTestRecipient || session.email).trim();
        const dispatched = await testSendEmailTemplate(tpl.id, {
          to: targetTo,
          from: `core@${domains[0]?.domainName || 'varkyro.app'}`,
          variables: parsed,
          region: REGION_OPTIONS[0].id,
        });
        setTplDispatchedId(tpl.id);
        setTplActionMsg(`Test email dispatched to ${targetTo} (${dispatched.status}).`);
        window.setTimeout(() => setTplDispatchedId(null), 1800);
      } catch (err) {
        setTplActionMsg(err instanceof Error ? err.message : 'Test send failed.');
      }
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">Templates</h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Versioned transactional, OTP, and notification layouts with live variable interpolation and test send.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-white/15 bg-[#0D0D10] p-0.5">
              <button
                type="button"
                onClick={() => setTplViewMode('grid')}
                className={`p-1.5 rounded cursor-pointer ${
                  tplViewMode === 'grid' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
                title="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTplViewMode('table')}
                className={`p-1.5 rounded cursor-pointer ${
                  tplViewMode === 'table' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
                title="Table view"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setTplShowSnippet((p) => !p)}
              className="h-9 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              title="Template API snippet"
            >
              <Code2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTplShowCreate((p) => !p)}
              className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>
        </div>

        {tplShowSnippet && (
          <div className="rounded-xl border border-white/12 bg-black text-zinc-200 p-4 font-mono text-xs overflow-x-auto">
            <pre>{`await varkyro.emails.send({ templateId: '${
              previewTemplate?.id || 'security-otp'
            }', to: 'user@example.com', variables: ${tplVarsJson} });`}</pre>
          </div>
        )}

        {tplShowCreate && (
          <form
            onSubmit={handleTemplateSubmit}
            className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4"
          >
            <h2 className="text-sm font-semibold text-white">New Template</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="Template name (e.g. Security OTP)"
                required
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <input
                type="text"
                value={tplSubject}
                onChange={(e) => setTplSubject(e.target.value)}
                placeholder="Subject (supports {{name}})"
                required
                className="h-10 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
              <select
                value={tplCategory}
                onChange={(e) => setTplCategory(e.target.value as TemplateCategory)}
                className="h-10 px-3 rounded-lg border border-white/15 text-sm bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
              >
                <option className="bg-[#0D0D10] text-white" value="transactional">Transactional</option>
                <option className="bg-[#0D0D10] text-white" value="otp">OTP Auth</option>
                <option className="bg-[#0D0D10] text-white" value="digest">Weekly Digest</option>
              </select>
            </div>
            <textarea
              value={tplBody}
              onChange={(e) => setTplBody(e.target.value)}
              rows={3}
              placeholder="Body message preview (supports {{variable}} placeholders)..."
              className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Template</span>
            </button>
          </form>
        )}

        {templates.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] py-16 px-6 flex flex-col items-center text-center">
            <div className="mb-4">
              <VarkyroMark size={40} variant="dark" withTile />
            </div>
            <h2 className="text-base font-semibold text-white">No templates yet</h2>
            <p className="mt-1.5 text-sm text-zinc-400 max-w-xs">
              Create your first HTML/React email template to preview and send from Email Engine.
            </p>
            <button
              type="button"
              onClick={() => setTplShowCreate(true)}
              className="mt-5 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create template</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  onClick={() => {
                    setSelectedTplId(tpl.id);
                    setTplRendered(null);
                    setTplEditMode(false);
                  }}
                  className={`p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    previewTemplate?.id === tpl.id ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-white truncate">{tpl.name}</p>
                      <span className="text-[11px] font-mono uppercase text-zinc-400">
                        {tpl.category} · v{tpl.version ?? 1}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{tpl.subject}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onUpdateTemplate && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStartEditTemplate(tpl);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleTestSendTemplate(tpl);
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      {tplDispatchedId === tpl.id ? 'Sent' : 'Test send'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteTemplate(tpl.id);
                      }}
                      className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                      title="Delete template"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-6 rounded-xl border border-white/10 bg-[#08080A] text-white p-5 space-y-4 text-xs">
              {previewTemplate ? (
                <>
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-mono text-zinc-400 uppercase">
                      {tplEditMode ? 'Edit Template' : `Live Preview · v${previewTemplate.version ?? 1}`}
                    </p>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {previewTemplate.slug}.tsx
                    </span>
                  </div>

                  {tplEditMode ? (
                    <form onSubmit={handleSaveEditTemplate} className="space-y-3">
                      <input
                        type="text"
                        value={tplEditSubject}
                        onChange={(e) => setTplEditSubject(e.target.value)}
                        required
                        className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white"
                      />
                      <textarea
                        rows={4}
                        value={tplEditBody}
                        onChange={(e) => setTplEditBody(e.target.value)}
                        className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setTplEditMode(false)}
                          className="px-3 py-1.5 rounded-lg border border-white/15 text-zinc-300 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer"
                        >
                          Save new version
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="rounded-xl border border-white/12 bg-black p-4 space-y-2">
                        <p className="font-mono text-zinc-400">
                          Subject: {tplRendered?.subject || previewTemplate.subject}
                        </p>
                        <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">
                          {tplRendered?.text || previewTemplate.bodyPreview}
                        </p>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <label className="block font-mono text-[11px] text-zinc-400">
                          Variables JSON &amp; Test Recipient
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={tplVarsJson}
                            onChange={(e) => setTplVarsJson(e.target.value)}
                            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white"
                          />
                          <input
                            type="email"
                            value={tplTestRecipient}
                            onChange={(e) => setTplTestRecipient(e.target.value)}
                            placeholder="recipient@domain.com"
                            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleRenderPreview()}
                            className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 cursor-pointer"
                          >
                            Render Variables
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTestSendTemplate(previewTemplate)}
                            className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer"
                          >
                            Send Test Email
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                  {tplActionMsg && (
                    <p className="text-emerald-300 font-mono text-[11px]">{tplActionMsg}</p>
                  )}
                </>
              ) : (
                <p className="text-xs text-zinc-400">Select a template to preview.</p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- 11. BROADCASTS ---
  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastSubject.trim()) return;
    setBroadcastStatusMsg(null);
    const created = await createBroadcast({
      name: broadcastName.trim() || broadcastSubject.trim(),
      subject: broadcastSubject.trim(),
      fromAddress: broadcastFrom.trim(),
      audienceLabel: broadcastAudience,
      text: broadcastBody.trim() || undefined,
      html: broadcastBody.trim() ? `<p>${broadcastBody.trim()}</p>` : undefined,
    });
    setBroadcasts((prev) => [created, ...prev]);
    setBroadcastName('');
    setBroadcastSubject('');
    setBroadcastBody('');
    setBroadcastStatusMsg(`Broadcast "${created.name}" created (${created.status}). Use Send Now to queue eligible subscribed recipients.`);
  };

  const handleBroadcastAction = async (id: string, action: 'send' | 'pause' | 'cancel') => {
    setBroadcastStatusMsg(null);
    try {
      if (action === 'send') {
        const res = await sendBroadcastCampaign(id);
        setBroadcasts((prev) => prev.map((b) => (b.id === id ? res.broadcast : b)));
        setBroadcastStatusMsg(`Queued ${res.queuedCount} opted-in non-suppressed recipient(s).`);
      } else if (action === 'pause') {
        const updated = await pauseBroadcastCampaign(id);
        setBroadcasts((prev) => prev.map((b) => (b.id === id ? updated : b)));
        setBroadcastStatusMsg(`Broadcast "${updated.name}" paused.`);
      } else {
        const updated = await cancelBroadcastCampaign(id);
        setBroadcasts((prev) => prev.map((b) => (b.id === id ? updated : b)));
        setBroadcastStatusMsg(`Broadcast "${updated.name}" canceled.`);
      }
    } catch (err) {
      setBroadcastStatusMsg(err instanceof Error ? err.message : 'Broadcast action failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Broadcasts</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Opted-in product changelog and subscriber updates routed via MMD Core with suppression &amp; unsubscribe enforcement.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToDomains}
          className="px-3.5 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          Manage domains
        </button>
      </div>

      <form
        onSubmit={handleBroadcastSubmit}
        className="p-5 rounded-xl border border-white/10 bg-[#08080A] space-y-4 text-xs"
      >
        <h2 className="text-sm font-semibold text-white">New Broadcast</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={broadcastName}
            onChange={(e) => setBroadcastName(e.target.value)}
            placeholder="Campaign label"
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
          />
          <input
            type="email"
            value={broadcastFrom}
            onChange={(e) => setBroadcastFrom(e.target.value)}
            placeholder="updates@domain.com"
            required
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
          />
          <select
            value={broadcastAudience}
            onChange={(e) => setBroadcastAudience(e.target.value)}
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
          >
            <option className="bg-[#0D0D10] text-white" value="All Contacts">All opted-in contacts</option>
            <option className="bg-[#0D0D10] text-white" value="Changelog Subscribers">Changelog topic subscribers</option>
          </select>
        </div>
        <input
          type="text"
          value={broadcastSubject}
          onChange={(e) => setBroadcastSubject(e.target.value)}
          placeholder="Email subject (e.g. Varkyro SDK v2 Release Notes)"
          required
          className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
        />
        <textarea
          rows={3}
          value={broadcastBody}
          onChange={(e) => setBroadcastBody(e.target.value)}
          placeholder="Broadcast content..."
          className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
        />
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className="text-zinc-400">Excludes suppressed &amp; unsubscribed contacts automatically</span>
          <button
            type="submit"
            className="h-9 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Create Broadcast</span>
          </button>
        </div>
        {broadcastStatusMsg && (
          <p className="text-emerald-400 font-medium">{broadcastStatusMsg}</p>
        )}
      </form>

      <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F]">
          <h2 className="text-sm font-semibold text-white">Broadcast History</h2>
        </div>
        <div className="divide-y divide-white/10">
          {broadcasts.length === 0 ? (
            <p className="py-12 px-5 text-center text-xs text-zinc-500">
              No broadcasts created yet.
            </p>
          ) : (
            broadcasts.map((b) => (
              <div
                key={b.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-white">{b.name}</p>
                  <p className="text-zinc-400 mt-0.5">
                    {b.subject} · Audience: {b.audienceLabel} ({b.recipientCount} recipients · Sent:{' '}
                    {b.sentCount ?? 0} · Skipped: {b.skippedCount ?? 0})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(b.status === 'Draft' || b.status === 'Paused') && (
                    <button
                      type="button"
                      onClick={() => void handleBroadcastAction(b.id, 'send')}
                      className="px-2.5 py-1 rounded-md bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer"
                    >
                      Send Now
                    </button>
                  )}
                  {(b.status === 'Sending' || b.status === 'Queued') && (
                    <button
                      type="button"
                      onClick={() => void handleBroadcastAction(b.id, 'pause')}
                      className="px-2.5 py-1 rounded-md border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 cursor-pointer"
                    >
                      Pause
                    </button>
                  )}
                  {b.status !== 'Cancelled' && b.status !== 'Sent' && (
                    <button
                      type="button"
                      onClick={() => void handleBroadcastAction(b.id, 'cancel')}
                      className="px-2.5 py-1 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <span className="px-2 py-0.5 rounded bg-white/10 border border-white/15 font-mono text-zinc-300">
                    {b.status}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
