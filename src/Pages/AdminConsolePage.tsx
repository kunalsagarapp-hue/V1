import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  Globe,
  HardDriveUpload,
  ListChecks,
  Mail,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { AdminFestivalsTab } from '../Components/festival/AdminFestivalsTab';
import {
  approveAdminRefund,
  deleteStorageAsset,
  enqueueBackgroundJob,
  fetchAdminOverview,
  listAdminRefundRequests,
  listBackgroundJobs,
  listStorageAssets,
  recoverFailedJobs,
  rejectAdminRefund,
  retryBackgroundJob,
  uploadStorageAsset,
} from '../lib/apiClient';
import { buildMigrationSqlDump } from '../lib/dataService';
import type {
  AdminOverviewSnapshot,
  ApiKeyRecord,
  AutomationRuleRecord,
  BackgroundJobRecord,
  BackgroundJobType,
  BillingRefundRecord,
  DomainRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  MemberRole,
  MmdConfigRecord,
  OtpCodeRecord,
  PermissionRecord,
  StorageAssetCategory,
  StorageAssetRecord,
  UserSession,
  WebhookEndpointRecord,
} from '../lib/types';

type AdminTab = 'users' | 'logs' | 'queue' | 'emails' | 'domains' | 'storage' | 'refunds' | 'festivals' | 'backups';

interface AdminConsolePageProps {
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
  onGoToDomains: () => void;
}

export const AdminConsolePage: React.FC<AdminConsolePageProps> = ({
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
  onGoToDomains,
}) => {
  const [tab, setTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<AdminOverviewSnapshot | null>(null);
  const [jobs, setJobs] = useState<BackgroundJobRecord[]>([]);
  const [assets, setAssets] = useState<StorageAssetRecord[]>([]);
  const [refunds, setRefunds] = useState<BillingRefundRecord[]>([]);
  const [refundFeedback, setRefundFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  // User RBAC form
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<MemberRole>('developer');

  // Queue enqueue form
  const [jobType, setJobType] = useState<BackgroundJobType>('email_send');
  const [jobSummary, setJobSummary] = useState('Dispatch transactional onboarding batch');

  // Storage upload form
  const [assetFileName, setAssetFileName] = useState('brand-mark-monochrome.svg');
  const [assetCategory, setAssetCategory] = useState<StorageAssetCategory>('logo');
  const [assetMime, setAssetMime] = useState('image/svg+xml');
  const [storageFeedback, setStorageFeedback] = useState('');

  const refreshAdminState = useCallback(async () => {
    const [ov, jb, st, rf] = await Promise.all([
      fetchAdminOverview(session.uid),
      listBackgroundJobs(session.uid),
      listStorageAssets(session.uid),
      listAdminRefundRequests().catch(() => [] as BillingRefundRecord[]),
    ]);
    setOverview(ov);
    setJobs(jb);
    setAssets(st);
    setRefunds(rf);
  }, [session.uid]);

  useEffect(() => {
    void refreshAdminState();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void refreshAdminState();
      }
    }, 8000);
    const onVisibility = () => {
      if (!document.hidden) void refreshAdminState();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshAdminState]);

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim() || !memberEmail.includes('@')) return;
    setBusy(true);
    try {
      await onAddPermissionMember(memberName.trim(), memberEmail.trim(), memberRole);
      setMemberName('');
      setMemberEmail('');
    } finally {
      setBusy(false);
    }
  };

  const handleEnqueueJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await enqueueBackgroundJob(session.uid, jobType, jobSummary.trim() || 'MMD Core async task');
      await refreshAdminState();
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateFailureJob = async () => {
    setBusy(true);
    try {
      await enqueueBackgroundJob(
        session.uid,
        'email_send',
        '[simulate-hard-fail] Retry test dispatch to undeliverable mailbox'
      );
      await refreshAdminState();
    } finally {
      setBusy(false);
    }
  };

  const handleRecoverFailed = async () => {
    setBusy(true);
    try {
      await recoverFailedJobs(session.uid);
      await refreshAdminState();
    } finally {
      setBusy(false);
    }
  };

  const [assetFileBase64, setAssetFileBase64] = useState<string>('');

  const handleSelectAssetFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAssetFileName(file.name);
    if (file.type) setAssetMime(file.type);
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      setAssetFileBase64(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setStorageFeedback('');
    setBusy(true);
    try {
      let contentBase64 = assetFileBase64.trim();
      if (!contentBase64) {
        if (assetMime === 'image/svg+xml') {
          contentBase64 = btoa(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 32" aria-label="${assetFileName}"><rect width="120" height="32" rx="4" fill="#09090B"/></svg>`
          );
        } else if (assetMime === 'application/json') {
          contentBase64 = btoa(JSON.stringify({ fileName: assetFileName, uploadedAt: new Date().toISOString() }));
        } else {
          throw new Error('Select a local file matching the chosen MIME type to upload.');
        }
      }
      await uploadStorageAsset(session.uid, {
        fileName: assetFileName.trim(),
        category: assetCategory,
        mimeType: assetMime,
        contentBase64,
      });
      setAssetFileBase64('');
      setStorageFeedback('Object stored and SHA-256 checksum recorded.');
      await refreshAdminState();
    } catch (err) {
      setStorageFeedback(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const triggerDownload = (fileName: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadSqlBackup = () => {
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
    triggerDownload(`varkyro-backup-${Date.now()}.sql`, sql, 'application/sql');
  };

  const handleDownloadJsonBackup = () => {
    const snapshot = {
      exportedAtIso: new Date().toISOString(),
      workspace: session.workspaceName,
      domains,
      apiKeys,
      emailLogs,
      otpCodes,
      mmdConfigs,
      permissions,
      automations,
      webhooks,
      templates,
      storageAssets: assets,
      backgroundJobs: jobs,
    };
    triggerDownload(
      `varkyro-backup-${Date.now()}.json`,
      JSON.stringify(snapshot, null, 2),
      'application/json'
    );
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'users', label: 'User Management', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'logs', label: 'Audit Logs', icon: <ScrollText className="w-3.5 h-3.5" /> },
    { id: 'queue', label: 'Queue Manager', icon: <ListChecks className="w-3.5 h-3.5" /> },
    { id: 'emails', label: 'Email Monitor', icon: <Mail className="w-3.5 h-3.5" /> },
    { id: 'domains', label: 'Domain Monitor', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'storage', label: 'Object Storage', icon: <HardDriveUpload className="w-3.5 h-3.5" /> },
    { id: 'refunds', label: 'Refunds', icon: <RotateCcw className="w-3.5 h-3.5" /> },
    { id: 'festivals', label: 'Festivals', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'backups', label: 'Backup & Restore', icon: <Database className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-zinc-400">
            <Shield className="w-3.5 h-3.5" />
            <span>Admin Console</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            Internal Platform Operations
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void refreshAdminState()}
          className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Sync Telemetry</span>
        </button>
      </div>

      {/* Top Overview Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <p className="text-xs text-zinc-400">Workspace Members</p>
          <p className="mt-1.5 text-xl font-semibold text-white font-mono">
            {permissions.length || 1}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <p className="text-xs text-zinc-400">Queue Completed / Failed</p>
          <p className="mt-1.5 text-xl font-semibold text-white font-mono">
            {overview?.queueCompletedCount ?? 0} / {overview?.queueFailedCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <p className="text-xs text-zinc-400">Stored Objects</p>
          <p className="mt-1.5 text-xl font-semibold text-white font-mono">
            {assets.length} ({Math.round((overview?.totalStorageBytes || 0) / 1024)} KB)
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <p className="text-xs text-zinc-400">Active Workers</p>
          <p className="mt-1.5 text-xl font-semibold text-white font-mono">
            {overview?.totalWorkersOnline ?? 0} online
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-white text-zinc-950'
                : 'bg-[#0D0D10] border border-white/10 text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleInviteMember}
            className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
          >
            <h2 className="text-sm font-semibold text-white">Add Operator / Member</h2>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Full Name</label>
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Ada Lovelace"
                required
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Email</label>
              <input
                type="email"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                placeholder="ada@varkyro.com"
                required
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">RBAC Role</label>
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as MemberRole)}
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white focus:outline-none focus:border-white/40"
              >
                <option value="admin" className="bg-[#0D0D10] text-white">Admin</option>
                <option value="developer" className="bg-[#0D0D10] text-white">Developer</option>
                <option value="viewer" className="bg-[#0D0D10] text-white">Viewer</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
            >
              Grant Workspace Access
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F]">
              <h2 className="text-sm font-semibold text-white">Access Directory</h2>
            </div>
            <div className="divide-y divide-white/10">
              {permissions.map((p) => (
                <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{p.memberName}</p>
                    <p className="text-xs font-mono text-zinc-400">{p.memberEmail}</p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-200 text-[11px] font-mono uppercase">
                      {p.role}
                    </span>
                    {p.role !== 'owner' && (
                      <button
                        type="button"
                        onClick={() => void onRemovePermissionMember(p.id)}
                        className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                        aria-label="Remove member"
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
      )}

      {tab === 'logs' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Immutable Audit Trail</h2>
            <span className="text-xs font-mono text-zinc-400">
              {overview?.auditLogs.length ?? 0} entries
            </span>
          </div>
          <div className="divide-y divide-white/10 max-h-[420px] overflow-y-auto">
            {(overview?.auditLogs || []).map((log) => (
              <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono font-semibold text-white">{log.action}</span>
                  <span className="text-zinc-400 ml-2">
                    ({log.resourceType}: {log.resourceId})
                  </span>
                </div>
                <div className="font-mono text-zinc-400">
                  {log.actorEmail} · {new Date(log.timestampIso).toLocaleTimeString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'queue' && (
        <div className="space-y-4">
          <form
            onSubmit={handleEnqueueJob}
            className="rounded-xl border border-white/10 bg-[#08080A] p-4 flex flex-wrap items-end gap-3"
          >
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Job Type</label>
              <select
                value={jobType}
                onChange={(e) => setJobType(e.target.value as BackgroundJobType)}
                className="h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white focus:outline-none focus:border-white/40"
              >
                <option value="email_send" className="bg-[#0D0D10] text-white">email_send</option>
                <option value="otp_generate" className="bg-[#0D0D10] text-white">otp_generate</option>
                <option value="dns_verify" className="bg-[#0D0D10] text-white">dns_verify</option>
                <option value="webhook_dispatch" className="bg-[#0D0D10] text-white">webhook_dispatch</option>
                <option value="scheduled_digest" className="bg-[#0D0D10] text-white">scheduled_digest</option>
              </select>
            </div>
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs text-zinc-400 mb-1">Payload Summary</label>
              <input
                type="text"
                value={jobSummary}
                onChange={(e) => setJobSummary(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white focus:outline-none focus:border-white/40"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Enqueue Job
            </button>
            <button
              type="button"
              onClick={() => void handleSimulateFailureJob()}
              disabled={busy}
              className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              Simulate Retry/Fail
            </button>
            <button
              type="button"
              onClick={() => void handleRecoverFailed()}
              disabled={busy}
              className="h-9 px-3.5 rounded-lg border border-white/20 bg-white/10 text-xs font-medium text-white hover:bg-white/15 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Recover Failed</span>
            </button>
          </form>

          <div className="rounded-xl border border-white/10 bg-[#08080A] divide-y divide-white/10">
            {jobs.map((job) => (
              <div key={job.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-white">
                      {job.jobType}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-200 text-[11px] font-mono">
                      {job.status} · attempts {job.attempts}/{job.maxAttempts}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1 truncate">{job.payloadSummary}</p>
                  {job.lastError && <p className="text-xs text-red-400 mt-0.5">{job.lastError}</p>}
                </div>
                {(job.status === 'failed' || job.status === 'retrying') && (
                  <button
                    type="button"
                    onClick={() => void retryBackgroundJob(session.uid, job.id).then(refreshAdminState)}
                    className="h-8 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-white hover:bg-white/10 cursor-pointer"
                  >
                    Retry now
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'emails' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Outbound Email Pipeline Monitor</h2>
            <span className="text-xs font-mono text-zinc-400">{emailLogs.length} messages</span>
          </div>
          <div className="divide-y divide-white/10">
            {emailLogs.map((log) => (
              <div key={log.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-medium text-white">{log.subject}</p>
                  <p className="text-zinc-400 font-mono">
                    {log.fromAddress} → {log.toAddress}
                  </p>
                </div>
                <div className="font-mono text-zinc-300">
                  {log.status} · {log.latencyMs}ms · {log.region}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'domains' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Registered Sender Domains</h2>
            <button
              type="button"
              onClick={onGoToDomains}
              className="text-xs font-medium text-zinc-200 hover:text-white underline underline-offset-2 cursor-pointer"
            >
              Open DNS Console
            </button>
          </div>
          <div className="divide-y divide-white/10">
            {domains.length === 0 ? (
              <p className="px-5 py-6 text-xs text-zinc-400">
                No domains verified yet. Add a domain in the Domains console.
              </p>
            ) : (
              domains.map((dom) => (
                <div key={dom.id} className="px-5 py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-white">{dom.domainName}</p>
                    <p className="text-zinc-400 font-mono">
                      Region: {dom.region} · Records: {dom.records.length}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-white/10 font-mono text-zinc-200 capitalize">
                    {dom.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'storage' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={handleUploadAsset}
            className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3.5"
          >
            <h2 className="text-sm font-semibold text-white">Store Brand / App Asset</h2>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">File Name</label>
              <input
                type="text"
                value={assetFileName}
                onChange={(e) => setAssetFileName(e.target.value)}
                required
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs font-mono text-white focus:outline-none focus:border-white/40"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Category</label>
              <select
                value={assetCategory}
                onChange={(e) => setAssetCategory(e.target.value as StorageAssetCategory)}
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white focus:outline-none focus:border-white/40"
              >
                <option value="logo" className="bg-[#0D0D10] text-white">Logo</option>
                <option value="screenshot" className="bg-[#0D0D10] text-white">Screenshot</option>
                <option value="attachment" className="bg-[#0D0D10] text-white">Email Attachment</option>
                <option value="user_upload" className="bg-[#0D0D10] text-white">User Upload</option>
                <option value="static_asset" className="bg-[#0D0D10] text-white">Static Asset</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">MIME Type</label>
              <select
                value={assetMime}
                onChange={(e) => setAssetMime(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white font-mono focus:outline-none focus:border-white/40"
              >
                <option value="image/svg+xml" className="bg-[#0D0D10] text-white">image/svg+xml</option>
                <option value="image/png" className="bg-[#0D0D10] text-white">image/png</option>
                <option value="application/pdf" className="bg-[#0D0D10] text-white">application/pdf</option>
                <option value="application/json" className="bg-[#0D0D10] text-white">application/json</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Upload File (Optional for SVG/JSON, Required for PNG/PDF)</label>
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.svg,.pdf,.json,.txt"
                onChange={handleSelectAssetFile}
                className="w-full text-xs text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-white/10 file:text-xs file:font-medium file:text-white hover:file:bg-white/20"
              />
            </div>
            {storageFeedback && (
              <p className="text-xs text-emerald-400 font-mono">{storageFeedback}</p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Upload to Object Storage
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F]">
              <h2 className="text-sm font-semibold text-white">Stored Objects Catalog</h2>
            </div>
            <div className="divide-y divide-white/10">
              {assets.map((asset) => (
                <div key={asset.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-medium text-white truncate">
                      {asset.fileName}
                    </p>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
                      {asset.category} · {asset.mimeType} · {asset.sizeBytes} B · sha256:{asset.checksumSha256.slice(0, 12)}
                    </p>
                  </div>
                  {asset.ownerId !== 'system' ? (
                    <button
                      type="button"
                      onClick={() => void deleteStorageAsset(session.uid, asset.id).then(refreshAdminState)}
                      className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                      aria-label="Delete asset"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-mono text-zinc-300">
                      system
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'refunds' && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Pending &amp; Recent Refund Requests</h2>
            <span className="text-[11px] font-mono text-zinc-400">
              {refunds.filter((r) => r.status === 'pending_approval').length} awaiting approval
            </span>
          </div>
          {refundFeedback && (
            <div className="px-5 py-2.5 border-b border-white/10 bg-white/5 text-xs text-zinc-200">
              {refundFeedback}
            </div>
          )}
          {refunds.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No refund requests recorded.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {refunds.map((ref) => (
                <div key={ref.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-white">
                      {ref.amountFormatted} · <span className="font-mono text-zinc-300">{ref.status}</span>
                      {ref.planName ? ` · ${ref.planName}` : ''}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {ref.ownerEmail || ref.ownerId} · {ref.reason}
                    </p>
                    <p className="text-[11px] font-mono text-zinc-500 truncate">
                      Payment: {ref.razorpayPaymentId || ref.paymentId}
                      {ref.canceledRazorpaySubscriptionId ? ` · Canceled sub: ${ref.canceledRazorpaySubscriptionId}` : ''}
                    </p>
                  </div>
                  {ref.status === 'pending_approval' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setRefundFeedback('');
                          try {
                            await approveAdminRefund(ref.id);
                            setRefundFeedback(`Approved refund ${ref.id}.`);
                            await refreshAdminState();
                          } catch (err) {
                            setRefundFeedback(err instanceof Error ? err.message : 'Approval failed.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setRefundFeedback('');
                          try {
                            await rejectAdminRefund(ref.id);
                            setRefundFeedback(`Rejected refund ${ref.id}.`);
                            await refreshAdminState();
                          } catch (err) {
                            setRefundFeedback(err instanceof Error ? err.message : 'Rejection failed.');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 cursor-pointer disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'festivals' && <AdminFestivalsTab ownerUid={session.uid} />}

      {tab === 'backups' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-semibold text-white">PostgreSQL / Supabase Export</h2>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Generate a deterministic SQL seed dump of all workspace tables for direct import into self-hosted PostgreSQL or Supabase.
            </p>
            <button
              type="button"
              onClick={handleDownloadSqlBackup}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .SQL Snapshot</span>
            </button>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">Full JSON Archive</h2>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Download portable JSON containing domains, keys, logs, OTPs, storage metadata, and queue history.
            </p>
            <button
              type="button"
              onClick={handleDownloadJsonBackup}
              className="h-9 px-4 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .JSON Archive</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
