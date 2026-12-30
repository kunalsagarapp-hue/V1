import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Ban,
  BookOpen,
  CheckCircle2,
  Code2,
  Copy,
  Check,
  Inbox,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  Search,
  Send,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import {
  createSuppression,
  deleteSuppression,
  fetchAudienceSnapshot,
} from '../../lib/apiClient';
import { REGION_OPTIONS } from '../../Assets/brandConfig';
import { VarkyroMark } from '../../Logo';
import type {
  DomainRecord,
  EmailAttachmentInput,
  EmailLogRecord,
  SuppressionRecord,
  UserSession,
} from '../../lib/types';

interface EmailsSectionProps {
  session: UserSession;
  emailLogs: EmailLogRecord[];
  domains: DomainRecord[];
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
  onGoToDomains: () => void;
  onOpenDocs: () => void;
}

export const EmailsSection: React.FC<EmailsSectionProps> = ({
  session,
  emailLogs,
  domains,
  onSendEmail,
  onGoToDomains,
  onOpenDocs,
}) => {
  const [subTab, setSubTab] = useState<'sending' | 'receiving'>('sending');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showSnippet, setShowSnippet] = useState(false);
  const [snippetLang, setSnippetLang] = useState<'node' | 'curl'>('node');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedEmail, setSelectedEmail] = useState<EmailLogRecord | null>(null);

  // Send test email modal
  const [showSendModal, setShowSendModal] = useState(false);
  const verifiedDomain = domains.find((d) => d.status === 'verified');
  const defaultFrom = verifiedDomain
    ? `notifications@${verifiedDomain.domainName}`
    : 'onboarding@varkyro.app';
  const [fromAddr, setFromAddr] = useState(defaultFrom);
  const [toAddr, setToAddr] = useState(session.email || '');
  const [subject, setSubject] = useState('Welcome to Varkyro Infrastructure');
  const [bodyText, setBodyText] = useState(
    'This transactional message was dispatched via Varkyro MMD Core REST API.'
  );
  const [region, setRegion] = useState(REGION_OPTIONS[0].id);
  const [showAdvancedSend, setShowAdvancedSend] = useState(false);
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [replyToInput, setReplyToInput] = useState('');
  const [strictResidency, setStrictResidency] = useState(false);
  const [attachments, setAttachments] = useState<EmailAttachmentInput[]>([]);
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<{
    tone: 'ok' | 'sandbox' | 'error';
    message: string;
  } | null>(null);

  // Suppressions modal
  const [showSuppressionsModal, setShowSuppressionsModal] = useState(false);
  const [suppressions, setSuppressions] = useState<SuppressionRecord[]>([]);
  const [supLoading, setSupLoading] = useState(false);
  const [supEmail, setSupEmail] = useState('');
  const [supReason, setSupReason] = useState<'hard_bounce' | 'spam_complaint' | 'manual_unsubscribe'>(
    'manual_unsubscribe'
  );
  const [supBusy, setSupBusy] = useState(false);

  const loadSuppressions = useCallback(async () => {
    setSupLoading(true);
    try {
      const snap = await fetchAudienceSnapshot();
      setSuppressions(snap.suppressions || []);
    } finally {
      setSupLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showSuppressionsModal) {
      void loadSuppressions();
    }
  }, [showSuppressionsModal, loadSuppressions]);

  useEffect(() => {
    setFromAddr(
      verifiedDomain ? `notifications@${verifiedDomain.domainName}` : 'onboarding@varkyro.app'
    );
  }, [verifiedDomain]);

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAttachmentFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const loaded: EmailAttachmentInput[] = [];
    for (const file of files.slice(0, 5)) {
      if (file.size > 2 * 1024 * 1024) continue;
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const idx = result.indexOf(',');
          resolve(idx >= 0 ? result.slice(idx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to read attachment'));
        reader.readAsDataURL(file);
      });
      loaded.push({
        filename: file.name,
        contentBase64: base64,
        contentType: file.type || 'application/octet-stream',
      });
    }
    setAttachments((prev) => [...prev, ...loaded].slice(0, 5));
    e.target.value = '';
  };

  const handleSubmitSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    setSending(true);
    try {
      const parseAddrList = (raw: string) =>
        raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      const ccList = parseAddrList(ccInput);
      const bccList = parseAddrList(bccInput);
      const created = await onSendEmail(
        fromAddr.trim(),
        toAddr.trim(),
        subject.trim(),
        region,
        bodyText.trim(),
        {
          cc: ccList.length > 0 ? ccList : undefined,
          bcc: bccList.length > 0 ? bccList : undefined,
          replyTo: replyToInput.trim() || undefined,
          strictResidency: strictResidency || undefined,
          attachments: attachments.length > 0 ? attachments : undefined,
        }
      );
      if (created.status === 'Queued (Sandbox)') {
        setSendFeedback({
          tone: 'sandbox',
          message:
            'Queued (Sandbox): Configure RESEND_API_KEY, BREVO_API_KEY, or SMTP_* env vars on the server for live external delivery.',
        });
      } else if (created.status === 'Failed' || created.status === 'Rejected') {
        setSendFeedback({
          tone: 'error',
          message: `Delivery ended with status ${created.status}. Check Logs or provider settings for details.`,
        });
      } else {
        setSendFeedback({
          tone: 'ok',
          message: `Dispatched with status: ${created.status}.`,
        });
      }
    } catch (err) {
      setSendFeedback({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Unable to send email.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supEmail.includes('@')) return;
    setSupBusy(true);
    try {
      await createSuppression({ email: supEmail.trim().toLowerCase(), reason: supReason });
      setSupEmail('');
      await loadSuppressions();
    } finally {
      setSupBusy(false);
    }
  };

  const handleRemoveSuppression = async (id: string) => {
    setSupBusy(true);
    try {
      await deleteSuppression(id);
      await loadSuppressions();
    } finally {
      setSupBusy(false);
    }
  };

  const workspaceSlug =
    session.workspaceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'workspace';
  const inboundAddress = `inbound@${workspaceSlug}.varkyro.app`;

  const outboundLogs = emailLogs.filter((item) => item.status !== 'Received');
  const inboundLogs = emailLogs.filter((item) => item.status === 'Received');
  const activeSource = subTab === 'sending' ? outboundLogs : inboundLogs;

  const filteredLogs = activeSource.filter((log) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      log.toAddress.toLowerCase().includes(q) ||
      log.fromAddress.toLowerCase().includes(q) ||
      log.subject.toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === 'all' || log.status.toLowerCase() === statusFilter.toLowerCase();
    return matchesSearch && matchesStatus;
  });

  const renderStatusBadge = (status: EmailLogRecord['status']) => {
    if (status === 'Delivered' || status === 'Received' || status === 'Opened' || status === 'Clicked') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
          <CheckCircle2 className="w-3 h-3" />
          <span>{status}</span>
        </span>
      );
    }
    if (status === 'Sent' || status === 'Accepted') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/25">
          <span>{status}</span>
        </span>
      );
    }
    if (status === 'Failed' || status === 'Bounced' || status === 'Rejected' || status === 'Complained') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-red-500/15 text-red-300 border border-red-500/25">
          <AlertCircle className="w-3 h-3" />
          <span>{status}</span>
        </span>
      );
    }
    if (status === 'Queued (Sandbox)' || status === 'Deferred') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25">
          {status}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-white/10 text-zinc-300 border border-white/15">
        {status}
      </span>
    );
  };

  const nodeSnippet = `const res = await fetch('https://varkyro.com/api/v1/emails', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer vk_live_your_api_key',
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    from: '${fromAddr}',
    to: 'recipient@example.com',
    subject: 'Welcome to Varkyro',
    html: '<p>Transactional delivery via MMD Core.</p>',
  }),
});`;

  const curlSnippet = `curl -X POST https://varkyro.com/api/v1/emails \\
  -H "Authorization: Bearer vk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{"from":"${fromAddr}","to":"recipient@example.com","subject":"Welcome","text":"Hello from Varkyro"}'`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Emails</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Transactional outbound delivery logs, sandbox inspection, and inbound domain routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSuppressionsModal(true)}
            className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Ban className="w-3.5 h-3.5" />
            <span>Suppressions</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSnippet((p) => !p)}
            className="h-9 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center cursor-pointer"
            title="REST API & SDK code"
          >
            <Code2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSendFeedback(null);
              setShowSendModal(true);
            }}
            className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send test email</span>
          </button>
        </div>
      </div>

      {/* Sending / Receiving Tabs */}
      <div className="flex items-center justify-between border-b border-white/10">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSubTab('sending')}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              subTab === 'sending'
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Sending ({outboundLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('receiving')}
            className={`px-3.5 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
              subTab === 'receiving'
                ? 'border-white text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Receiving ({inboundLogs.length})
          </button>
        </div>
        <span className="text-[11px] font-mono text-zinc-500 pb-2 hidden sm:inline">
          MMD Core Email Engine
        </span>
      </div>

      {/* Optional SDK Snippet Drawer */}
      {showSnippet && (
        <div className="rounded-xl border border-white/12 bg-black text-zinc-100 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSnippetLang('node')}
                className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                  snippetLang === 'node' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                Node.js / Fetch
              </button>
              <button
                type="button"
                onClick={() => setSnippetLang('curl')}
                className={`px-2.5 py-1 rounded text-[11px] font-mono cursor-pointer ${
                  snippetLang === 'curl' ? 'bg-white text-zinc-950' : 'text-zinc-400 hover:text-white'
                }`}
              >
                cURL
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleCopy('sdk-snippet', snippetLang === 'node' ? nodeSnippet : curlSnippet)
              }
              className="text-xs text-zinc-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
            >
              {copiedId === 'sdk-snippet' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <pre className="text-xs font-mono overflow-x-auto leading-relaxed text-zinc-200">
            {snippetLang === 'node' ? nodeSnippet : curlSnippet}
          </pre>
        </div>
      )}

      {outboundLogs.length >= 10 && !verifiedDomain && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            Workspace is dispatching in Sandbox / default sender mode ({outboundLogs.length} outbound messages). Verify a custom domain for dedicated DKIM/SPF signing and higher throughput.
          </span>
          <button
            type="button"
            onClick={onGoToDomains}
            className="font-medium underline hover:text-white cursor-pointer"
          >
            Configure domain
          </button>
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by recipient, sender, or subject..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
          aria-label="Filter by delivery status"
        >
          <option className="bg-[#0D0D10] text-white" value="all">All statuses</option>
          <option className="bg-[#0D0D10] text-white" value="Delivered">Delivered</option>
          <option className="bg-[#0D0D10] text-white" value="Sent">Sent</option>
          <option className="bg-[#0D0D10] text-white" value="Accepted">Accepted</option>
          <option className="bg-[#0D0D10] text-white" value="Processing">Processing</option>
          <option className="bg-[#0D0D10] text-white" value="Queued (Sandbox)">Queued (Sandbox)</option>
          <option className="bg-[#0D0D10] text-white" value="Queued">Queued</option>
          <option className="bg-[#0D0D10] text-white" value="Deferred">Deferred</option>
          <option className="bg-[#0D0D10] text-white" value="Bounced">Bounced</option>
          <option className="bg-[#0D0D10] text-white" value="Rejected">Rejected</option>
          <option className="bg-[#0D0D10] text-white" value="Failed">Failed</option>
        </select>
      </div>

      {/* Receiving Route Banner */}
      {subTab === 'receiving' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-white">Workspace Inbound Address</p>
            <p className="text-xs text-zinc-400 mt-0.5">
              Enable MX receiving on your verified domain in Domains or route events via your inbound endpoint:
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy('inbound-addr', inboundAddress)}
            className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-xs text-zinc-200 hover:bg-white/10 inline-flex items-center gap-2 cursor-pointer"
          >
            <span>{inboundAddress}</span>
            {copiedId === 'inbound-addr' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
            )}
          </button>
        </div>
      )}

      {/* Email Logs Table or Honest Empty State */}
      {filteredLogs.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#08080A] py-16 px-6 flex flex-col items-center text-center">
          <div className="mb-4">
            {subTab === 'sending' ? (
              <VarkyroMark size={40} variant="dark" withTile />
            ) : (
              <div className="w-10 h-10 rounded-xl border border-white/15 bg-[#0D0D10] flex items-center justify-center">
                <Inbox className="w-5 h-5 text-zinc-300" />
              </div>
            )}
          </div>
          <h2 className="text-base font-semibold text-white">
            {subTab === 'sending' ? 'No sent emails yet' : 'No inbound emails received yet'}
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400 max-w-md">
            {subTab === 'sending'
              ? 'Dispatch your first transactional email using the REST API or send a test payload directly from your workspace.'
              : 'Toggle Enable receiving on any custom domain under Domains to parse inbound MIME messages and trigger webhooks.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {subTab === 'sending' ? (
              <button
                type="button"
                onClick={() => {
                  setSendFeedback(null);
                  setShowSendModal(true);
                }}
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send test email</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToDomains}
                className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Configure Inbound MX</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDocs}
              className="px-4 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Go to docs</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0C0C0F] border-b border-white/10 text-zinc-400">
              <tr>
                <th className="py-3 px-4 font-medium">To</th>
                <th className="py-3 px-4 font-medium">Subject</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">From</th>
                <th className="py-3 px-4 font-medium text-right">Latency</th>
                <th className="py-3 px-4 font-medium text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filteredLogs.map((log) => (
                <tr
                  key={log.id}
                  onClick={() => setSelectedEmail(log)}
                  className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                >
                  <td className="py-3 px-4 font-mono text-white whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-zinc-500" />
                      <span>{log.toAddress}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-zinc-200 max-w-[260px] truncate">{log.subject}</td>
                  <td className="py-3 px-4 whitespace-nowrap">{renderStatusBadge(log.status)}</td>
                  <td className="py-3 px-4 font-mono text-zinc-400 whitespace-nowrap">
                    {log.fromAddress}
                  </td>
                  <td className="py-3 px-4 font-mono text-zinc-300 text-right tabular-nums whitespace-nowrap">
                    {log.latencyMs}ms
                  </td>
                  <td className="py-3 px-4 text-zinc-500 text-right tabular-nums whitespace-nowrap">
                    {new Date(log.createdAtIso).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Email Detail Drawer Modal */}
      {selectedEmail && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                  Message Telemetry
                </p>
                <h3 className="text-sm font-semibold text-white mt-0.5">
                  {selectedEmail.subject}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmail(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close message details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-[#08080A] border border-white/10">
                  <p className="text-[11px] text-zinc-500">STATUS</p>
                  <div className="mt-1">{renderStatusBadge(selectedEmail.status)}</div>
                </div>
                <div className="p-3 rounded-lg bg-[#08080A] border border-white/10">
                  <p className="text-[11px] text-zinc-500">REGION &amp; LATENCY</p>
                  <p className="mt-1 font-mono text-zinc-200 tabular-nums">
                    {selectedEmail.region} · {selectedEmail.latencyMs}ms
                  </p>
                </div>
              </div>
              <div className="p-3.5 rounded-lg border border-white/10 bg-[#08080A] space-y-1.5 font-mono">
                <p>
                  <span className="text-zinc-500">From:</span>{' '}
                  <span className="text-white">{selectedEmail.fromAddress}</span>
                </p>
                <p>
                  <span className="text-zinc-500">To:</span>{' '}
                  <span className="text-white">{selectedEmail.toAddress}</span>
                </p>
                {selectedEmail.cc && selectedEmail.cc.length > 0 && (
                  <p>
                    <span className="text-zinc-500">CC:</span>{' '}
                    <span className="text-zinc-300">{selectedEmail.cc.join(', ')}</span>
                  </p>
                )}
                {selectedEmail.bcc && selectedEmail.bcc.length > 0 && (
                  <p>
                    <span className="text-zinc-500">BCC:</span>{' '}
                    <span className="text-zinc-300">{selectedEmail.bcc.join(', ')}</span>
                  </p>
                )}
                {selectedEmail.replyTo && (
                  <p>
                    <span className="text-zinc-500">Reply-To:</span>{' '}
                    <span className="text-zinc-300">{selectedEmail.replyTo}</span>
                  </p>
                )}
                {selectedEmail.provider && (
                  <p>
                    <span className="text-zinc-500">Adapter:</span>{' '}
                    <span className="text-zinc-300">{selectedEmail.provider}</span>
                  </p>
                )}
                {selectedEmail.strictResidency && (
                  <p>
                    <span className="text-zinc-500">Residency:</span>{' '}
                    <span className="text-emerald-300">Strict region pinned ({selectedEmail.region})</span>
                  </p>
                )}
                {typeof selectedEmail.attachmentCount === 'number' && selectedEmail.attachmentCount > 0 && (
                  <p>
                    <span className="text-zinc-500">Attachments:</span>{' '}
                    <span className="text-zinc-300">{selectedEmail.attachmentCount} file(s)</span>
                  </p>
                )}
                <p>
                  <span className="text-zinc-500">Message ID:</span>{' '}
                  <span className="text-zinc-300">{selectedEmail.id}</span>
                </p>
                <p>
                  <span className="text-zinc-500">Timestamp:</span>{' '}
                  <span className="text-zinc-300">{selectedEmail.createdAtIso}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send Test Email Modal */}
      {showSendModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitSend}
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Send test email</h3>
              <button
                type="button"
                onClick={() => setShowSendModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-zinc-300 mb-1">From</label>
                <input
                  type="email"
                  value={fromAddr}
                  onChange={(e) => setFromAddr(e.target.value)}
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block font-medium text-zinc-300 mb-1">To</label>
                <input
                  type="email"
                  value={toAddr}
                  onChange={(e) => setToAddr(e.target.value)}
                  placeholder="developer@company.com"
                  required
                  className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-zinc-300 mb-1">Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    required
                    className="w-full h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                  />
                </div>
                <div>
                  <label className="block font-medium text-zinc-300 mb-1">Edge Region</label>
                  <select
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-white focus:outline-none focus:border-white/45"
                  >
                    {REGION_OPTIONS.map((r) => (
                      <option className="bg-[#0D0D10] text-white" key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-zinc-300 mb-1">Message body</label>
                <textarea
                  rows={3}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>

              <div className="pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setShowAdvancedSend((p) => !p)}
                  className="text-[11px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                >
                  {showAdvancedSend ? '− Hide CC, BCC, Reply-To & Attachments' : '+ CC, BCC, Reply-To, Residency & Attachments'}
                </button>
                {showAdvancedSend && (
                  <div className="mt-3 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">CC (comma-separated)</label>
                        <input
                          type="text"
                          value={ccInput}
                          onChange={(e) => setCcInput(e.target.value)}
                          placeholder="audit@company.com"
                          className="w-full h-8 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">BCC (comma-separated)</label>
                        <input
                          type="text"
                          value={bccInput}
                          onChange={(e) => setBccInput(e.target.value)}
                          placeholder="archive@company.com"
                          className="w-full h-8 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Reply-To</label>
                      <input
                        type="email"
                        value={replyToInput}
                        onChange={(e) => setReplyToInput(e.target.value)}
                        placeholder="support@company.com"
                        className="w-full h-8 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-[11px] text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={strictResidency}
                        onChange={(e) => setStrictResidency(e.target.checked)}
                      />
                      <Shield className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Strict regional pinning ({region})</span>
                    </label>
                    <div>
                      <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer">
                        <Paperclip className="w-3.5 h-3.5" />
                        <span>Attach files (max 2MB each)</span>
                        <input
                          type="file"
                          multiple
                          onChange={(e) => void handleAttachmentFiles(e)}
                          className="hidden"
                        />
                      </label>
                      {attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {attachments.map((att, idx) => (
                            <span
                              key={`${att.filename}-${idx}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 border border-white/15 text-[11px] font-mono text-zinc-200"
                            >
                              <span>{att.filename}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  setAttachments((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="text-zinc-400 hover:text-white cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {sendFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs leading-relaxed ${
                    sendFeedback.tone === 'ok'
                      ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-300'
                      : sendFeedback.tone === 'sandbox'
                      ? 'bg-amber-500/15 border-amber-500/25 text-amber-300'
                      : 'bg-red-500/15 border-red-500/25 text-red-300'
                  }`}
                >
                  {sendFeedback.message}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSendModal(false)}
                  className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="h-9 px-4 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {sending ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{sending ? 'Dispatching...' : 'Send email'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Suppressions Modal */}
      {showSuppressionsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0C0C0F] text-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">Suppression List</h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Recipients blocked from future outbound delivery due to bounce or opt-out.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSuppressionsModal(false)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form onSubmit={handleAddSuppression} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  value={supEmail}
                  onChange={(e) => setSupEmail(e.target.value)}
                  placeholder="bounced@domain.com"
                  required
                  className="flex-1 min-w-[180px] h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
                <select
                  value={supReason}
                  onChange={(e) =>
                    setSupReason(
                      e.target.value as 'hard_bounce' | 'spam_complaint' | 'manual_unsubscribe'
                    )
                  }
                  className="h-9 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs text-white focus:outline-none focus:border-white/45"
                >
                  <option className="bg-[#0D0D10] text-white" value="manual_unsubscribe">Manual unsubscribe</option>
                  <option className="bg-[#0D0D10] text-white" value="hard_bounce">Hard bounce</option>
                  <option className="bg-[#0D0D10] text-white" value="spam_complaint">Spam complaint</option>
                </select>
                <button
                  type="submit"
                  disabled={supBusy}
                  className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>

              <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10 max-h-64 overflow-y-auto">
                {supLoading ? (
                  <p className="py-8 text-center text-xs text-zinc-500">Loading suppressions...</p>
                ) : suppressions.length === 0 ? (
                  <p className="py-8 text-center text-xs text-zinc-500">
                    No suppressed addresses recorded in this workspace.
                  </p>
                ) : (
                  suppressions.map((item) => (
                    <div
                      key={item.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-mono text-white">{item.email}</p>
                        <p className="text-[11px] text-zinc-400">{item.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveSuppression(item.id)}
                        disabled={supBusy}
                        className="p-1.5 text-zinc-400 hover:text-red-400 cursor-pointer"
                        aria-label={`Remove ${item.email} from suppressions`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
