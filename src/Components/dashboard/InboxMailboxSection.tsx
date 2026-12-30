import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  AtSign,
  Calendar,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileText,
  Forward,
  Inbox,
  Link2,
  Loader2,
  Mail,
  MailOpen,
  Paperclip,
  Plus,
  RefreshCw,
  Reply,
  ReplyAll,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  bulkMailboxAction,
  createServerInbox,
  deleteMailboxMessage,
  deleteServerInbox,
  downloadMailboxAttachment,
  fetchMailboxMessageDetail,
  fetchMailboxMessages,
  fetchMailboxStatus,
  fetchServerInboxes,
  getMailboxAttachmentSignedUrl,
  recoverMailboxMessage,
  saveMailboxDraft,
  sendMailboxMessage,
  updateMailboxMessage,
  updateServerInbox,
  uploadMailboxAttachment,
  type MailboxAttachmentMeta,
  type MailboxFolderType,
  type MailboxMessageItem,
  type MailboxStatusSnapshot,
} from '../../lib/apiClient';
import type { InboxRecord } from '../../lib/types';

interface InboxMailboxSectionProps {
  defaultFromEmail?: string;
}

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const FOLDERS: Array<{
  id: MailboxFolderType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'sent', label: 'Sent', icon: Send },
  { id: 'drafts', label: 'Drafts', icon: FileText },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'spam', label: 'Spam', icon: ShieldAlert },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read attachment file.'));
    reader.readAsDataURL(file);
  });
}

function toLocalDatetimeInputValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export const InboxMailboxSection: React.FC<InboxMailboxSectionProps> = ({
  defaultFromEmail = 'noreply@varkyro.com',
}) => {
  const [activeTab, setActiveTab] = useState<'mailbox' | 'hosted'>('mailbox');
  const [folder, setFolder] = useState<MailboxFolderType>('inbox');
  const [status, setStatus] = useState<MailboxStatusSnapshot | null>(null);
  const [messages, setMessages] = useState<MailboxMessageItem[]>([]);
  const [selected, setSelected] = useState<MailboxMessageItem | null>(null);
  const [threadMessages, setThreadMessages] = useState<MailboxMessageItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [labelFilter, setLabelFilter] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [renderMode, setRenderMode] = useState<'html' | 'text'>('html');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Bulk selection & labels state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkLabelInput, setBulkLabelInput] = useState('');
  const [messageLabelInput, setMessageLabelInput] = useState('');

  // Signed link preview state
  const [signedLinkInfo, setSignedLinkInfo] = useState<
    Record<string, { url: string; expiresAtIso: string }>
  >({});

  // Compose modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<'compose' | 'reply' | 'reply_all' | 'forward'>(
    'compose'
  );
  const [composeDraftId, setComposeDraftId] = useState<string | undefined>(undefined);
  const [composeThreadId, setComposeThreadId] = useState<string | undefined>(undefined);
  const [composeInReplyTo, setComposeInReplyTo] = useState<string | undefined>(undefined);
  const [composeFrom, setComposeFrom] = useState(defaultFromEmail);
  const [composeTo, setComposeTo] = useState('');
  const [composeCc, setComposeCc] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeText, setComposeText] = useState('');
  const [composeScheduledLocal, setComposeScheduledLocal] = useState('');
  const [composeAttachments, setComposeAttachments] = useState<MailboxAttachmentMeta[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [sending, setSending] = useState(false);

  // Hosted Custom Domain Mailboxes state
  const [hostedInboxes, setHostedInboxes] = useState<InboxRecord[]>([]);
  const [newMailboxDisplay, setNewMailboxDisplay] = useState('');
  const [newMailboxLocal, setNewMailboxLocal] = useState('');
  const [newMailboxDomain, setNewMailboxDomain] = useState('');
  const [newMailboxAliases, setNewMailboxAliases] = useState('');
  const [newMailboxForwardTo, setNewMailboxForwardTo] = useState('');
  const [creatingMailbox, setCreatingMailbox] = useState(false);
  const [editingInboxId, setEditingInboxId] = useState<string | null>(null);
  const [editAliases, setEditAliases] = useState('');
  const [editForwardTo, setEditForwardTo] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [st, list, serverInboxes] = await Promise.all([
        fetchMailboxStatus(),
        fetchMailboxMessages({
          folder,
          q: searchQuery.trim() || undefined,
          label: labelFilter.trim() || undefined,
          unread: unreadOnly || undefined,
        }),
        fetchServerInboxes(),
      ]);
      setStatus(st);
      setMessages(list.messages);
      setHostedInboxes(serverInboxes);
      setSelectedIds((prev) =>
        prev.filter((id) => list.messages.some((m) => m.id === id))
      );
      setNewMailboxDomain((prev) => {
        if (prev) return prev;
        return st.receivingDomains[0]?.domainName || '';
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load mailbox data.',
      });
    } finally {
      setLoading(false);
    }
  }, [folder, searchQuery, labelFilter, unreadOnly]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openMessage = async (msg: MailboxMessageItem) => {
    try {
      const detail = await fetchMailboxMessageDetail(msg.id);
      setSelected(detail.message);
      setThreadMessages(detail.threadMessages);
      if (!msg.read && msg.folder !== 'drafts') {
        await updateMailboxMessage(msg.id, { read: true });
        setMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? { ...m, read: true } : m))
        );
        setStatus((prev) =>
          prev && msg.folder === 'inbox'
            ? { ...prev, unreadInbox: Math.max(0, prev.unreadInbox - 1) }
            : prev
        );
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to open message.',
      });
    }
  };

  const openComposer = (
    mode: 'compose' | 'reply' | 'reply_all' | 'forward',
    base?: MailboxMessageItem
  ) => {
    setComposeMode(mode);
    setComposeDraftId(base && base.folder === 'drafts' ? base.id : undefined);
    setComposeFrom(
      base?.folder === 'drafts' && base.fromAddress
        ? base.fromAddress
        : hostedInboxes.find((i) => !i.suspended)?.address || defaultFromEmail
    );
    setComposeAttachments(base?.folder === 'drafts' ? base.attachments || [] : []);
    setComposeScheduledLocal(
      base?.folder === 'drafts' ? toLocalDatetimeInputValue(base.scheduledForIso) : ''
    );
    if (!base || mode === 'compose') {
      setComposeThreadId(undefined);
      setComposeInReplyTo(undefined);
      setComposeTo(base?.toAddresses.join(', ') || '');
      setComposeCc(base?.ccAddresses.join(', ') || '');
      setComposeSubject(base?.subject || '');
      setComposeText(base?.textBody || '');
    } else if (mode === 'reply') {
      setComposeThreadId(base.threadId);
      setComposeInReplyTo(base.messageIdHeader);
      setComposeTo(base.replyTo || base.fromAddress);
      setComposeCc('');
      setComposeSubject(base.subject.startsWith('Re:') ? base.subject : `Re: ${base.subject}`);
      setComposeText(
        `\n\n--- On ${new Date(base.createdAtIso).toLocaleString()}, ${base.fromAddress} wrote:\n${base.textBody}`
      );
    } else if (mode === 'reply_all') {
      setComposeThreadId(base.threadId);
      setComposeInReplyTo(base.messageIdHeader);
      setComposeTo(base.replyTo || base.fromAddress);
      setComposeCc(
        Array.from(new Set([...base.toAddresses, ...base.ccAddresses]))
          .filter((a) => a !== defaultFromEmail)
          .join(', ')
      );
      setComposeSubject(base.subject.startsWith('Re:') ? base.subject : `Re: ${base.subject}`);
      setComposeText(
        `\n\n--- On ${new Date(base.createdAtIso).toLocaleString()}, ${base.fromAddress} wrote:\n${base.textBody}`
      );
    } else {
      setComposeThreadId(base.threadId);
      setComposeInReplyTo(undefined);
      setComposeTo('');
      setComposeCc('');
      setComposeSubject(base.subject.startsWith('Fwd:') ? base.subject : `Fwd: ${base.subject}`);
      setComposeText(
        `\n\n---------- Forwarded message ----------\nFrom: ${base.fromAddress}\nSubject: ${base.subject}\n\n${base.textBody}`
      );
    }
    setComposeOpen(true);
  };

  const handleAttachmentFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setNotice({
        kind: 'error',
        text: `Attachment "${file.name}" exceeds the 10 MB limit.`,
      });
      return;
    }
    setUploadingAttachment(true);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const uploaded = await uploadMailboxAttachment({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
        contentBase64,
        messageId: composeDraftId,
      });
      setComposeAttachments((prev) => [...prev, uploaded]);
      if (uploaded.scanStatus === 'quarantined') {
        setNotice({
          kind: 'error',
          text: `Attachment quarantined: ${uploaded.quarantineReason || 'Blocked content.'}`,
        });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Attachment upload failed.',
      });
    } finally {
      setUploadingAttachment(false);
    }
  };

  const getScheduledIsoOrUndefined = () => {
    if (!composeScheduledLocal.trim()) return undefined;
    const parsed = new Date(composeScheduledLocal);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  };

  const handleSaveDraft = async () => {
    try {
      await saveMailboxDraft({
        id: composeDraftId,
        from: composeFrom,
        to: composeTo,
        cc: composeCc,
        subject: composeSubject || '(No subject)',
        text: composeText,
        scheduledForIso: getScheduledIsoOrUndefined(),
        attachmentIds: composeAttachments.map((a) => a.id),
        threadId: composeThreadId,
        inReplyTo: composeInReplyTo,
      });
      setComposeOpen(false);
      setNotice({ kind: 'success', text: 'Draft saved.' });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to save draft.',
      });
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    try {
      const scheduledForIso = getScheduledIsoOrUndefined();
      const result = await sendMailboxMessage({
        mode: composeMode,
        draftId: composeDraftId,
        from: composeFrom,
        to: composeTo,
        cc: composeCc,
        subject: composeSubject,
        text: composeText,
        scheduledForIso,
        attachmentIds: composeAttachments.map((a) => a.id),
        threadId: composeThreadId,
        inReplyTo: composeInReplyTo,
      });
      setComposeOpen(false);
      if (result.scheduled) {
        setNotice({
          kind: 'success',
          text: `Email scheduled for ${new Date(
            result.scheduledForIso || scheduledForIso || Date.now()
          ).toLocaleString()}.`,
        });
      } else {
        setNotice({
          kind: result.sent ? 'success' : 'error',
          text: result.sent
            ? `Message sent via ${result.provider || 'configured route'}.`
            : `Saved locally, but live send failed: ${result.error || 'No outbound mail transport configured.'}`,
        });
      }
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to send email.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleMove = async (msg: MailboxMessageItem, target: MailboxFolderType) => {
    try {
      await updateMailboxMessage(msg.id, { folder: target });
      setSelected(null);
      setNotice({ kind: 'success', text: `Moved message to ${target}.` });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Move failed.',
      });
    }
  };

  const handleRecover = async (msg: MailboxMessageItem) => {
    try {
      const res = await recoverMailboxMessage(msg.id);
      setSelected(null);
      setNotice({
        kind: 'success',
        text: `Recovered message back to ${res.folder}.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Recover failed.',
      });
    }
  };

  const handleDelete = async (msg: MailboxMessageItem) => {
    try {
      const res = await deleteMailboxMessage(msg.id, msg.folder === 'trash');
      setSelected(null);
      setNotice({
        kind: 'success',
        text: res.deleted ? 'Message permanently deleted.' : 'Message moved to Trash.',
      });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Delete failed.',
      });
    }
  };

  const handleToggleStar = async (msg: MailboxMessageItem) => {
    try {
      const updated = await updateMailboxMessage(msg.id, { starred: !msg.starred });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
      if (selected?.id === msg.id) setSelected(updated);
    } catch {
      // ignore
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAll = () => {
    if (selectedIds.length === messages.length && messages.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(messages.map((m) => m.id));
    }
  };

  const handleBulkAction = async (
    action:
      | 'markRead'
      | 'markUnread'
      | 'archive'
      | 'spam'
      | 'trash'
      | 'restore'
      | 'deletePermanent'
      | 'addLabel',
    label?: string
  ) => {
    if (selectedIds.length === 0) return;
    if (action === 'addLabel' && !label?.trim()) return;
    try {
      const res = await bulkMailboxAction({
        messageIds: selectedIds,
        action,
        label: label?.trim() || undefined,
      });
      setSelectedIds([]);
      if (action === 'addLabel') setBulkLabelInput('');
      if (selected && selectedIds.includes(selected.id)) {
        setSelected(null);
      }
      setNotice({
        kind: 'success',
        text: `Applied "${action}" to ${res.updatedCount} message(s).`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Bulk action failed.',
      });
    }
  };

  const handleAddSingleLabel = async (msg: MailboxMessageItem) => {
    const clean = messageLabelInput.trim();
    if (!clean) return;
    const nextLabels = Array.from(new Set([...(msg.labels || []), clean]));
    try {
      const updated = await updateMailboxMessage(msg.id, { labels: nextLabels });
      setSelected(updated);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
      setMessageLabelInput('');
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to add label.',
      });
    }
  };

  const handleRemoveSingleLabel = async (msg: MailboxMessageItem, labelToRemove: string) => {
    const nextLabels = (msg.labels || []).filter((l) => l !== labelToRemove);
    try {
      const updated = await updateMailboxMessage(msg.id, { labels: nextLabels });
      setSelected(updated);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove label.',
      });
    }
  };

  const handleGenerateSignedLink = async (attId: string) => {
    try {
      const res = await getMailboxAttachmentSignedUrl(attId);
      setSignedLinkInfo((prev) => ({
        ...prev,
        [attId]: { url: res.url, expiresAtIso: res.expiresAtIso },
      }));
      await navigator.clipboard?.writeText(res.url).catch(() => {});
      setNotice({
        kind: 'success',
        text: `Signed attachment URL generated (expires ${new Date(
          res.expiresAtIso
        ).toLocaleTimeString()}) and copied to clipboard.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to generate signed link.',
      });
    }
  };

  const handleCreateHostedMailbox = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMailboxLocal.trim() || !newMailboxDomain.trim()) return;
    setCreatingMailbox(true);
    try {
      await createServerInbox({
        displayName:
          newMailboxDisplay.trim() || `${newMailboxLocal.trim()}@${newMailboxDomain.trim()}`,
        localPart: newMailboxLocal.trim().toLowerCase(),
        domainName: newMailboxDomain.trim().toLowerCase(),
        aliases: newMailboxAliases
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        forwardTo: newMailboxForwardTo
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setNewMailboxDisplay('');
      setNewMailboxLocal('');
      setNewMailboxAliases('');
      setNewMailboxForwardTo('');
      setNotice({ kind: 'success', text: 'Hosted custom domain mailbox provisioned.' });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create mailbox.',
      });
    } finally {
      setCreatingMailbox(false);
    }
  };

  const handleSaveMailboxRouting = async (inbox: InboxRecord) => {
    try {
      await updateServerInbox(inbox.id, {
        aliases: editAliases
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        forwardTo: editForwardTo
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setEditingInboxId(null);
      setNotice({ kind: 'success', text: `Updated aliases and forwarding for ${inbox.address}.` });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to update mailbox.',
      });
    }
  };

  const handleToggleSuspendMailbox = async (inbox: InboxRecord) => {
    try {
      await updateServerInbox(inbox.id, { suspended: !inbox.suspended });
      setNotice({
        kind: 'success',
        text: `${inbox.address} is now ${!inbox.suspended ? 'suspended' : 'active'}.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to toggle mailbox status.',
      });
    }
  };

  const handleDeleteHostedMailbox = async (inbox: InboxRecord) => {
    try {
      await deleteServerInbox(inbox.id);
      setNotice({ kind: 'success', text: `Deleted mailbox ${inbox.address}.` });
      await loadAll();
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete mailbox.',
      });
    }
  };

  const knownLabels = Array.from(
    new Set(messages.flatMap((m) => m.labels || []).filter(Boolean))
  ).sort();

  const authBadge = (label: string, val: string) => {
    const ok = val === 'pass';
    const bad = val === 'fail';
    return (
      <span
        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
          ok
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : bad
            ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            : 'border-white/10 bg-white/5 text-zinc-400'
        }`}
      >
        {label}: {val}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-white">Mailbox &amp; Hosted Domain Addresses</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Real incoming MIME messages, threaded conversations, quarantined 10MB attachments,
            scheduled dispatches, and custom domain mailboxes with aliases &amp; forwarding.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#0d1016] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('mailbox')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                activeTab === 'mailbox'
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Mailbox
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('hosted')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                activeTab === 'hosted'
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Hosted Addresses ({hostedInboxes.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.07]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => openComposer('compose')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200"
          >
            <Send className="h-3.5 w-3.5" />
            Compose
          </button>
        </div>
      </div>

      {/* Honest Inbound SMTP MTA Status Strip */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-[#0d1016] p-3 text-xs sm:grid-cols-4">
        <div>
          <span className="text-zinc-500">Inbound SMTP Server</span>
          <div className="mt-0.5 flex items-center gap-1.5 font-medium text-white">
            <span
              className={`h-2 w-2 rounded-full ${
                status?.smtpServer.running ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
            />
            {status?.smtpServer.running
              ? `Listening :${status.smtpServer.port}`
              : 'Stopped (Set INBOUND_SMTP_ENABLED=true)'}
          </div>
        </div>
        <div>
          <span className="text-zinc-500">STARTTLS</span>
          <div className="mt-0.5 font-medium text-zinc-200">
            {status?.smtpServer.tlsEnabled ? 'TLS Cert Loaded' : 'Not Configured'}
          </div>
        </div>
        <div>
          <span className="text-zinc-500">Receiving Domains</span>
          <div className="mt-0.5 font-medium text-zinc-200">
            {status?.receivingDomains.length || 0} configured
          </div>
        </div>
        <div>
          <span className="text-zinc-500">MTA Counters</span>
          <div className="mt-0.5 font-medium text-zinc-200">
            {status?.smtpServer.receivedCount || 0} recv · {status?.smtpServer.spamCount || 0} spam
            · {status?.smtpServer.bounceCount || 0} bounce
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
            notice.kind === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'hosted' ? (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateHostedMailbox}
            className="rounded-xl border border-white/10 bg-[#0d1016] p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Provision Custom Domain Mailbox
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Create real workspace mailboxes (`user@yourdomain.com`) with catch-all aliases and
                  forwarding destinations.
                </p>
              </div>
              <AtSign className="h-4 w-4 text-zinc-500" />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
              <input
                type="text"
                value={newMailboxDisplay}
                onChange={(e) => setNewMailboxDisplay(e.target.value)}
                placeholder="Display Name (e.g. Support Team)"
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
              />
              <div className="flex items-center rounded-lg border border-white/10 bg-black/40 px-2 md:col-span-2">
                <input
                  type="text"
                  value={newMailboxLocal}
                  onChange={(e) => setNewMailboxLocal(e.target.value)}
                  placeholder="local-part (e.g. support)"
                  required
                  className="w-full bg-transparent py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <span className="px-1.5 text-xs text-zinc-500">@</span>
                <input
                  type="text"
                  list="varkyro-receiving-domains"
                  value={newMailboxDomain}
                  onChange={(e) => setNewMailboxDomain(e.target.value)}
                  placeholder="yourdomain.com"
                  required
                  className="w-full bg-transparent py-2 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <datalist id="varkyro-receiving-domains">
                  {(status?.receivingDomains || []).map((d) => (
                    <option key={d.id} value={d.domainName} />
                  ))}
                </datalist>
              </div>
              <input
                type="text"
                value={newMailboxAliases}
                onChange={(e) => setNewMailboxAliases(e.target.value)}
                placeholder="Aliases (help@, info@)"
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
              />
              <input
                type="text"
                value={newMailboxForwardTo}
                onChange={(e) => setNewMailboxForwardTo(e.target.value)}
                placeholder="Forward to (comma emails)"
                className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-zinc-500"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingMailbox}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50"
              >
                {creatingMailbox ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                Provision Mailbox
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-white/10 bg-[#0a0d12] divide-y divide-white/10">
            {hostedInboxes.length === 0 ? (
              <div className="p-10 text-center">
                <AtSign className="mx-auto mb-2 h-7 w-7 text-zinc-600" />
                <p className="text-xs font-medium text-zinc-300">
                  No custom domain mailboxes provisioned yet
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Verify a custom domain in Domains first, then provision mailboxes like{' '}
                  <code>support@yourdomain.com</code>.
                </p>
              </div>
            ) : (
              hostedInboxes.map((inb) => {
                const isEditing = editingInboxId === inb.id;
                const usedMb = ((inb.storageUsedBytes || 0) / (1024 * 1024)).toFixed(2);
                const quotaMb = inb.quotaBytes
                  ? Math.round(inb.quotaBytes / (1024 * 1024))
                  : 5120;
                return (
                  <div key={inb.id} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">
                            {inb.address}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                              inb.suspended
                                ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            }`}
                          >
                            {inb.suspended ? 'Suspended' : 'Active'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {inb.displayName} · Storage: {usedMb} MB / {quotaMb} MB
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setComposeFrom(inb.address);
                            setComposeOpen(true);
                          }}
                          className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                        >
                          Send As
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setEditingInboxId(null);
                            } else {
                              setEditingInboxId(inb.id);
                              setEditAliases((inb.aliases || []).join(', '));
                              setEditForwardTo((inb.forwardTo || []).join(', '));
                            }
                          }}
                          className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                        >
                          {isEditing ? 'Cancel Edit' : 'Aliases / Forwarding'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleSuspendMailbox(inb)}
                          className="rounded border border-white/10 px-2.5 py-1 text-[11px] text-amber-300 hover:bg-amber-500/15"
                        >
                          {inb.suspended ? 'Activate' : 'Suspend'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHostedMailbox(inb)}
                          className="rounded border border-white/10 p-1 text-rose-300 hover:bg-rose-500/15"
                          title="Delete mailbox"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {!isEditing &&
                      ((inb.aliases && inb.aliases.length > 0) ||
                        (inb.forwardTo && inb.forwardTo.length > 0)) && (
                        <div className="flex flex-wrap gap-3 text-[11px] text-zinc-400">
                          {inb.aliases && inb.aliases.length > 0 && (
                            <span>Aliases: {inb.aliases.join(', ')}</span>
                          )}
                          {inb.forwardTo && inb.forwardTo.length > 0 && (
                            <span>Forwarding: {inb.forwardTo.join(', ')}</span>
                          )}
                        </div>
                      )}

                    {isEditing && (
                      <div className="mt-2 grid grid-cols-1 gap-2 rounded-lg border border-white/10 bg-black/40 p-3 md:grid-cols-3">
                        <input
                          type="text"
                          value={editAliases}
                          onChange={(e) => setEditAliases(e.target.value)}
                          placeholder="Aliases (comma-separated)"
                          className="rounded border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                        />
                        <input
                          type="text"
                          value={editForwardTo}
                          onChange={(e) => setEditForwardTo(e.target.value)}
                          placeholder="Forwarding addresses (comma-separated)"
                          className="rounded border border-white/10 bg-black/50 px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveMailboxRouting(inb)}
                          className="inline-flex items-center justify-center gap-1.5 rounded bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save Routing
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        /* 3-Pane Mailbox Layout */
        <div className="grid min-h-[540px] grid-cols-1 overflow-hidden rounded-xl border border-white/10 bg-[#0a0d12] lg:grid-cols-12">
          {/* Folders & Labels */}
          <aside className="border-b border-white/10 bg-[#0d1016] p-2.5 lg:col-span-2 lg:border-b-0 lg:border-r space-y-4">
            <div className="space-y-1">
              {FOLDERS.map((item) => {
                const Icon = item.icon;
                const active = folder === item.id;
                const count =
                  item.id === 'inbox'
                    ? status?.unreadInbox || 0
                    : status?.folderCounts[item.id] || 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setFolder(item.id);
                      setSelected(null);
                      setSelectedIds([]);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                      active
                        ? 'bg-white/10 text-white'
                        : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </span>
                    {count > 0 && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-zinc-200">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {knownLabels.length > 0 && (
              <div className="border-t border-white/10 pt-3">
                <p className="mb-1.5 px-2 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                  Labels
                </p>
                <div className="space-y-1">
                  {labelFilter && (
                    <button
                      type="button"
                      onClick={() => setLabelFilter('')}
                      className="flex w-full items-center gap-1.5 rounded px-2 py-1 text-[11px] text-sky-300 hover:bg-white/5"
                    >
                      <X className="h-3 w-3" />
                      Clear "{labelFilter}"
                    </button>
                  )}
                  {knownLabels.map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setLabelFilter((cur) => (cur === lbl ? '' : lbl))}
                      className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-[11px] ${
                        labelFilter === lbl
                          ? 'bg-sky-500/20 text-sky-200'
                          : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                      }`}
                    >
                      <Tag className="h-3 w-3" />
                      <span className="truncate">{lbl}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Message List */}
          <div className="flex flex-col border-b border-white/10 lg:col-span-4 lg:border-b-0 lg:border-r">
            <div className="flex items-center gap-2 border-b border-white/10 p-2.5">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="text-zinc-400 hover:text-white"
                title="Select all"
              >
                {selectedIds.length > 0 && selectedIds.length === messages.length ? (
                  <CheckSquare className="h-4 w-4 text-sky-300" />
                ) : (
                  <Square className="h-4 w-4" />
                )}
              </button>
              <div className="relative flex-1">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search sender, subject..."
                  className="w-full rounded-lg border border-white/10 bg-black/40 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-white/30 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => setUnreadOnly((v) => !v)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                  unreadOnly
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 text-zinc-400 hover:text-white'
                }`}
                title="Toggle unread only"
              >
                {unreadOnly ? <Mail className="h-3.5 w-3.5" /> : <MailOpen className="h-3.5 w-3.5" />}
              </button>
            </div>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-white/[0.04] px-2.5 py-2 text-[11px]">
                <span className="font-medium text-white mr-1">
                  {selectedIds.length} selected
                </span>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('markRead')}
                  className="rounded border border-white/10 px-1.5 py-0.5 text-zinc-200 hover:bg-white/10"
                >
                  Read
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('markUnread')}
                  className="rounded border border-white/10 px-1.5 py-0.5 text-zinc-200 hover:bg-white/10"
                >
                  Unread
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('archive')}
                  className="rounded border border-white/10 px-1.5 py-0.5 text-zinc-200 hover:bg-white/10"
                >
                  Archive
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('spam')}
                  className="rounded border border-white/10 px-1.5 py-0.5 text-amber-200 hover:bg-amber-500/20"
                >
                  Spam
                </button>
                {folder === 'trash' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleBulkAction('restore')}
                      className="rounded border border-emerald-500/30 px-1.5 py-0.5 text-emerald-200 hover:bg-emerald-500/20"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkAction('deletePermanent')}
                      className="rounded border border-rose-500/30 px-1.5 py-0.5 text-rose-200 hover:bg-rose-500/20"
                    >
                      Delete Forever
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleBulkAction('trash')}
                    className="rounded border border-rose-500/30 px-1.5 py-0.5 text-rose-200 hover:bg-rose-500/20"
                  >
                    Trash
                  </button>
                )}
                <div className="flex items-center gap-1 ml-auto">
                  <input
                    type="text"
                    value={bulkLabelInput}
                    onChange={(e) => setBulkLabelInput(e.target.value)}
                    placeholder="Label..."
                    className="w-20 rounded border border-white/10 bg-black/50 px-1.5 py-0.5 text-[10px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBulkAction('addLabel', bulkLabelInput)}
                    className="rounded border border-white/10 px-1.5 py-0.5 text-zinc-200 hover:bg-white/10"
                  >
                    +Tag
                  </button>
                </div>
              </div>
            )}

            <div className="flex-1 divide-y divide-white/[0.06] overflow-y-auto">
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center p-10 text-center">
                  <Inbox className="mb-2 h-7 w-7 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-300">No messages in {folder}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Route MX records or POST signed payloads to <code>/api/v1/inbound/webhook</code>.
                  </p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isSelected = selected?.id === msg.id;
                  const isChecked = selectedIds.includes(msg.id);
                  return (
                    <div
                      key={msg.id}
                      onClick={() => void openMessage(msg)}
                      className={`cursor-pointer p-3 transition ${
                        isSelected
                          ? 'bg-white/[0.08]'
                          : msg.read
                          ? 'hover:bg-white/[0.03]'
                          : 'bg-sky-500/[0.04] hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleSelect(msg.id);
                            }}
                            className="shrink-0 text-zinc-500 hover:text-white"
                            aria-label="Select message"
                          >
                            {isChecked ? (
                              <CheckSquare className="h-3.5 w-3.5 text-sky-300" />
                            ) : (
                              <Square className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span
                            className={`truncate text-xs ${
                              msg.read ? 'font-normal text-zinc-300' : 'font-semibold text-white'
                            }`}
                          >
                            {folder === 'sent'
                              ? `To: ${msg.toAddresses.join(', ')}`
                              : msg.fromAddress}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleStar(msg);
                            }}
                            className="text-zinc-500 hover:text-amber-300"
                            aria-label="Star"
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${
                                msg.starred ? 'fill-amber-400 text-amber-400' : ''
                              }`}
                            />
                          </button>
                          <span className="text-[10px] text-zinc-500">
                            {new Date(msg.createdAtIso).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <p
                        className={`mt-1 truncate text-xs ${
                          msg.read ? 'text-zinc-300' : 'font-medium text-white'
                        }`}
                      >
                        {msg.subject}
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">{msg.snippet}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {msg.attachments.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-zinc-400">
                            <Paperclip className="h-3 w-3" /> {msg.attachments.length}
                          </span>
                        )}
                        {msg.scheduledForIso && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                            <Calendar className="h-2.5 w-2.5" />
                            Scheduled
                          </span>
                        )}
                        {(msg.labels || []).map((lbl) => (
                          <span
                            key={lbl}
                            className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-zinc-300"
                          >
                            {lbl}
                          </span>
                        ))}
                        {msg.isBounce && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
                            Bounce
                          </span>
                        )}
                        {msg.spamScore >= 5 && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            Spam ({msg.spamScore})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Reading Pane */}
          <div className="flex flex-col lg:col-span-6">
            {!selected ? (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <MailOpen className="mb-2 h-8 w-8 text-zinc-700" />
                <p className="text-sm font-medium text-zinc-300">Select a conversation</p>
                <p className="mt-1 text-xs text-zinc-500">
                  HTML messages render strictly inside a sandboxed iframe with scripts stripped.
                </p>
              </div>
            ) : (
              <div className="flex flex-1 flex-col overflow-hidden">
                <div className="border-b border-white/10 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-white">{selected.subject}</h2>
                      <p className="mt-1 text-xs text-zinc-400">
                        From <span className="text-zinc-200">{selected.fromAddress}</span> →{' '}
                        <span className="text-zinc-200">{selected.toAddresses.join(', ')}</span>
                      </p>
                      {selected.scheduledForIso && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-sky-300">
                          <Calendar className="h-3 w-3" />
                          Scheduled send: {new Date(selected.scheduledForIso).toLocaleString()}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {selected.folder === 'trash' && (
                        <button
                          type="button"
                          onClick={() => void handleRecover(selected)}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-200 hover:bg-emerald-500/20"
                          title="Recover from Trash"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Recover
                        </button>
                      )}
                      {selected.folder === 'drafts' ? (
                        <button
                          type="button"
                          onClick={() => openComposer('compose', selected)}
                          className="rounded border border-white/15 px-2.5 py-1 text-xs text-white hover:bg-white/10"
                        >
                          Edit Draft
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openComposer('reply', selected)}
                            className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10"
                            title="Reply"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openComposer('reply_all', selected)}
                            className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10"
                            title="Reply All"
                          >
                            <ReplyAll className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openComposer('forward', selected)}
                            className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10"
                            title="Forward"
                          >
                            <Forward className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleMove(selected, 'archive')}
                        className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-white/10"
                        title="Archive"
                      >
                        <Archive className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMove(selected, 'spam')}
                        className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-amber-500/20"
                        title="Mark as Spam"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(selected)}
                        className="rounded border border-white/10 p-1.5 text-zinc-300 hover:bg-rose-500/20"
                        title={selected.folder === 'trash' ? 'Delete permanently' : 'Move to Trash'}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {authBadge('SPF', selected.authResults.spf)}
                    {authBadge('DKIM', selected.authResults.dkim)}
                    {authBadge('DMARC', selected.authResults.dmarc)}
                    {selected.htmlBodySanitized && (
                      <button
                        type="button"
                        onClick={() => setRenderMode((m) => (m === 'html' ? 'text' : 'html'))}
                        className="ml-auto rounded border border-white/10 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-white/5"
                      >
                        View: {renderMode === 'html' ? 'Sandboxed HTML' : 'Plain Text'}
                      </button>
                    )}
                  </div>

                  {/* Labels bar */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {(selected.labels || []).map((lbl) => (
                      <span
                        key={lbl}
                        className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-200"
                      >
                        <Tag className="h-2.5 w-2.5 text-zinc-400" />
                        {lbl}
                        <button
                          type="button"
                          onClick={() => void handleRemoveSingleLabel(selected, lbl)}
                          className="text-zinc-500 hover:text-white"
                          aria-label={`Remove label ${lbl}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="text"
                        value={messageLabelInput}
                        onChange={(e) => setMessageLabelInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddSingleLabel(selected);
                          }
                        }}
                        placeholder="Add label..."
                        className="w-24 rounded border border-white/10 bg-black/40 px-2 py-0.5 text-[11px] text-white placeholder:text-zinc-500"
                      />
                      <button
                        type="button"
                        onClick={() => void handleAddSingleLabel(selected)}
                        className="rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-white/10"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {selected.isBounce && (
                    <div className="mt-2 flex items-center gap-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Bounce DSN detected: {selected.bounceReason || 'Delivery failed'}
                    </div>
                  )}

                  {selected.spamReasons.length > 0 && (
                    <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                      Spam score {selected.spamScore}: {selected.spamReasons.join(' · ')}
                    </div>
                  )}
                </div>

                {/* Message Content */}
                <div className="flex-1 overflow-y-auto p-4">
                  {renderMode === 'html' && selected.htmlBodySanitized ? (
                    <iframe
                      title="Email HTML Body"
                      sandbox=""
                      referrerPolicy="no-referrer"
                      srcDoc={`<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none';" /></head><body style="font-family:system-ui,sans-serif;font-size:13px;line-height:1.5;color:#111;padding:12px;">${selected.htmlBodySanitized}</body></html>`}
                      className="h-80 w-full rounded-lg border border-white/10 bg-white"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-200">
                      {selected.textBody || '(Empty body)'}
                    </pre>
                  )}

                  {/* Attachments */}
                  {selected.attachments.length > 0 && (
                    <div className="mt-4 border-t border-white/10 pt-3">
                      <h3 className="mb-2 text-xs font-medium text-zinc-300">
                        Attachments ({selected.attachments.length})
                      </h3>
                      <div className="space-y-2">
                        {selected.attachments.map((att) => {
                          const signedInfo = signedLinkInfo[att.id];
                          return (
                            <div
                              key={att.id}
                              className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate font-medium text-white">{att.filename}</p>
                                  <p className="text-[10px] text-zinc-500">
                                    {att.contentType} · {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                                    {att.scanStatus === 'quarantined' && (
                                      <span className="ml-2 text-rose-300">
                                        · {att.quarantineReason || 'Quarantined'}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                {att.scanStatus === 'clean' ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleGenerateSignedLink(att.id)}
                                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                                      title="Generate expiring signed download URL"
                                    >
                                      <Link2 className="h-3 w-3" />
                                      Signed Link
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void downloadMailboxAttachment(att.id, att.filename).catch(
                                          (e) =>
                                            setNotice({
                                              kind: 'error',
                                              text:
                                                e instanceof Error ? e.message : 'Download failed',
                                            })
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
                                    >
                                      <ShieldCheck className="h-3 w-3" />
                                      <Download className="h-3 w-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <span className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-medium text-rose-300">
                                    Blocked
                                  </span>
                                )}
                              </div>
                              {signedInfo && (
                                <div className="flex items-center justify-between gap-2 rounded border border-white/10 bg-black/40 px-2 py-1 text-[10px] font-mono text-zinc-300">
                                  <span className="truncate">{signedInfo.url}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void navigator.clipboard?.writeText(signedInfo.url)
                                    }
                                    className="shrink-0 text-sky-300 hover:text-sky-200"
                                    title="Copy signed URL"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Thread History */}
                  {threadMessages.length > 1 && (
                    <div className="mt-5 border-t border-white/10 pt-3">
                      <h3 className="mb-2 text-xs font-medium text-zinc-400">
                        Conversation Thread ({threadMessages.length} messages)
                      </h3>
                      <div className="space-y-2">
                        {threadMessages
                          .filter((t) => t.id !== selected.id)
                          .map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setSelected(t)}
                              className="block w-full rounded-lg border border-white/10 bg-white/[0.02] p-2.5 text-left hover:bg-white/[0.05]"
                            >
                              <div className="flex justify-between text-[11px] text-zinc-300">
                                <span className="font-medium">{t.fromAddress}</span>
                                <span className="text-zinc-500">
                                  {new Date(t.createdAtIso).toLocaleString()}
                                </span>
                              </div>
                              <p className="mt-0.5 line-clamp-1 text-[11px] text-zinc-500">
                                {t.snippet}
                              </p>
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compose / Reply / Forward Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSend}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto space-y-3 rounded-xl border border-white/15 bg-[#0f131a] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold capitalize text-white">
                {composeMode.replace('_', ' ')} Email
              </h2>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              list="varkyro-hosted-from-addresses"
              value={composeFrom}
              onChange={(e) => setComposeFrom(e.target.value)}
              placeholder="From address"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
              required
            />
            <datalist id="varkyro-hosted-from-addresses">
              {hostedInboxes
                .filter((i) => !i.suspended)
                .map((i) => (
                  <option key={i.id} value={i.address} />
                ))}
            </datalist>
            <input
              type="text"
              value={composeTo}
              onChange={(e) => setComposeTo(e.target.value)}
              placeholder="To (comma-separated emails)"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
              required
            />
            <input
              type="text"
              value={composeCc}
              onChange={(e) => setComposeCc(e.target.value)}
              placeholder="Cc (optional)"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              value={composeSubject}
              onChange={(e) => setComposeSubject(e.target.value)}
              placeholder="Subject"
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
              required
            />
            <textarea
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              rows={6}
              placeholder="Write your message..."
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white"
            />

            {/* Scheduled Send & 10MB Attachment Picker */}
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-white/10 bg-black/30 p-3 sm:grid-cols-2">
              <label className="space-y-1 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  Schedule send (optional)
                </span>
                <input
                  type="datetime-local"
                  value={composeScheduledLocal}
                  onChange={(e) => setComposeScheduledLocal(e.target.value)}
                  className="w-full rounded border border-white/10 bg-black/50 px-2 py-1 text-xs text-white"
                />
              </label>

              <div className="space-y-1 text-[11px] text-zinc-400">
                <span className="flex items-center gap-1">
                  <Paperclip className="h-3 w-3" />
                  Attachments (max 10 MB each)
                </span>
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded border border-dashed border-white/20 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.07]">
                  {uploadingAttachment ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{uploadingAttachment ? 'Uploading...' : 'Attach File'}</span>
                  <input
                    type="file"
                    onChange={(e) => void handleAttachmentFileSelect(e)}
                    disabled={uploadingAttachment}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            {composeAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {composeAttachments.map((att) => (
                  <span
                    key={att.id}
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] ${
                      att.scanStatus === 'quarantined'
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                        : 'border-white/15 bg-white/5 text-zinc-200'
                    }`}
                  >
                    <Paperclip className="h-3 w-3" />
                    <span className="max-w-[160px] truncate">{att.filename}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setComposeAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                      className="text-zinc-400 hover:text-white"
                      aria-label={`Remove ${att.filename}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleSaveDraft()}
                className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
              >
                Save Draft
              </button>
              <button
                type="submit"
                disabled={sending || uploadingAttachment}
                className="rounded-lg bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-zinc-200 disabled:opacity-50"
              >
                {sending
                  ? 'Submitting...'
                  : composeScheduledLocal
                  ? 'Schedule Send'
                  : 'Send Email'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
