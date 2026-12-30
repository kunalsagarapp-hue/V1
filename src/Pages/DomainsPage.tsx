import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Globe,
  Loader2,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { REGION_OPTIONS } from '../Assets/brandConfig';
import { VarkyroMark } from '../Logo';
import { verifyDomainDns } from '../lib/apiClient';
import type { DnsRecordItem, DnsRecordStatus, DomainRecord, DomainStatus } from '../lib/types';

interface DomainsPageProps {
  domains: DomainRecord[];
  initialAddFlow?: boolean;
  onConsumeInitialAddFlow?: () => void;
  onCreateDomain: (domainName: string, region: string) => Promise<DomainRecord>;
  onUpdateVerification: (
    domainId: string,
    status: DomainStatus,
    records: DnsRecordItem[]
  ) => Promise<void>;
  onUpdateRouting: (
    domainId: string,
    enableSending: boolean,
    enableReceiving: boolean,
    records: DnsRecordItem[]
  ) => Promise<void>;
  onDeleteDomain: (domainId: string) => Promise<void>;
  onOpenDomainHealth?: (domainName: string) => void;
}

type DomainViewMode = 'list' | 'add' | 'detail';

export const DomainsPage: React.FC<DomainsPageProps> = ({
  domains,
  initialAddFlow = false,
  onConsumeInitialAddFlow,
  onCreateDomain,
  onUpdateVerification,
  onUpdateRouting,
  onDeleteDomain,
  onOpenDomainHealth,
}) => {
  const [viewMode, setViewMode] = useState<DomainViewMode>(initialAddFlow ? 'add' : 'list');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState<string | null>(null);

  // Add Domain form state
  const [domainInput, setDomainInput] = useState('');
  const [regionInput, setRegionInput] = useState(REGION_OPTIONS[0].id);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdDraftDomain, setCreatedDraftDomain] = useState<DomainRecord | null>(null);

  // Detail & Verification state
  const [detailTab, setDetailTab] = useState<'records' | 'configuration'>('records');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [dnsCheckMessage, setDnsCheckMessage] = useState<string | null>(null);
  const [dnsLookupError, setDnsLookupError] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deletingDomain, setDeletingDomain] = useState(false);

  useEffect(() => {
    if (initialAddFlow) {
      setViewMode('add');
      setCreatedDraftDomain(null);
      setDomainInput('');
      setFormError('');
      onConsumeInitialAddFlow?.();
    }
  }, [initialAddFlow, onConsumeInitialAddFlow]);

  const activeDomain: DomainRecord | null =
    (createdDraftDomain && domains.find((d) => d.id === createdDraftDomain.id)) ||
    (selectedDomainId ? domains.find((d) => d.id === selectedDomainId) || null : null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleCreateDomainSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!cleaned || !cleaned.includes('.') || cleaned.length < 3) {
      setFormError('Enter a valid domain name (e.g. workeron.com).');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      const created = await onCreateDomain(cleaned, regionInput);
      setCreatedDraftDomain(created);
      setSelectedDomainId(created.id);
    } finally {
      setSubmitting(false);
    }
  };

  const performRealDnsLookup = async (domainObj: DomainRecord) => {
    setDnsCheckMessage(null);
    setDnsLookupError(null);
    const checkingRecords = domainObj.records.map((r) => ({
      ...r,
      status: (r.status === 'Not Started' ? 'Not Started' : 'Checking') as DnsRecordStatus,
    }));
    await onUpdateVerification(domainObj.id, 'checking', checkingRecords);

    try {
      const res = await verifyDomainDns(domainObj.domainName);
      const nextRecords = domainObj.records.map((r) => {
        if (r.status === 'Not Started') return r;
        let resolvedStatus: DnsRecordStatus = 'Pending';
        if (r.category === 'DKIM') {
          resolvedStatus = res.checks.dkim ? 'Verified' : 'Failed';
        } else if (r.category === 'SPF') {
          resolvedStatus = res.checks.spf ? 'Verified' : 'Failed';
        } else if (r.category === 'DMARC') {
          resolvedStatus = res.checks.dmarc ? 'Verified' : 'Pending';
        } else if (r.category === 'MX') {
          resolvedStatus = res.checks.mx ? 'Verified' : 'Pending';
        } else if (r.category === 'A_RECORD') {
          resolvedStatus = res.checks.aRecord ? 'Verified' : 'Pending';
        }
        return { ...r, status: resolvedStatus };
      });
      const nextStatus: DomainStatus = res.verified ? 'verified' : 'pending';
      await onUpdateVerification(domainObj.id, nextStatus, nextRecords);
      setDnsCheckMessage(
        res.verified
          ? `Live DNS verification succeeded (${res.records.txtCount} TXT records detected).`
          : `Live DNS lookup checked (${res.records.txtCount} TXT records found): DKIM/SPF records are not yet active.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'DNS lookup request failed.';
      setDnsLookupError(msg);
      const failedRecords = domainObj.records.map((r) => ({
        ...r,
        status: (r.status === 'Not Started' ? 'Not Started' : 'Pending') as DnsRecordStatus,
      }));
      await onUpdateVerification(domainObj.id, 'pending', failedRecords);
    }
  };

  const handleRecordsAdded = async () => {
    if (!activeDomain) return;
    setViewMode('detail');
    setCreatedDraftDomain(null);
    await performRealDnsLookup(activeDomain);
  };

  const handleRunVerification = async () => {
    if (!activeDomain) return;
    await performRealDnsLookup(activeDomain);
  };

  const handleToggleSending = async (dom: DomainRecord) => {
    const nextSending = !dom.enableSending;
    const nextRecords = dom.records.map((r) => {
      if (r.category === 'SPF' || r.category === 'A_RECORD') {
        return {
          ...r,
          status: (nextSending ? 'Pending' : 'Not Started') as DnsRecordStatus,
        };
      }
      return r;
    });
    await onUpdateRouting(dom.id, nextSending, dom.enableReceiving, nextRecords);
  };

  const handleToggleReceiving = async (dom: DomainRecord) => {
    const nextReceiving = !dom.enableReceiving;
    let nextRecords = dom.records.filter((r) => r.category !== 'MX');
    if (nextReceiving) {
      nextRecords = [
        ...nextRecords,
        {
          id: 'mx-1',
          category: 'MX',
          type: 'MX',
          name: '@',
          content: 'inbound-smtp.varkyro.net',
          ttl: 'Auto',
          priority: '10',
          status: 'Pending',
        },
      ];
    }
    await onUpdateRouting(dom.id, dom.enableSending, nextReceiving, nextRecords);
  };

  const renderStatusLabel = (status: DomainStatus | DnsRecordStatus) => {
    const normalized = status.toLowerCase();
    if (normalized === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
          <CheckCircle2 className="w-3 h-3" />
          Verified
        </span>
      );
    }
    if (normalized === 'checking') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25">
          <Loader2 className="w-3 h-3 animate-spin" />
          Checking DNS
        </span>
      );
    }
    if (normalized === 'failed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-red-500/15 text-red-300 border border-red-500/25">
          <AlertCircle className="w-3 h-3" />
          Failed
        </span>
      );
    }
    if (normalized === 'not started') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-white/10 text-zinc-400 border border-white/15">
          Not Started
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/25">
        Pending
      </span>
    );
  };

  const renderDnsTable = (records: DnsRecordItem[], categoryFilter: DnsRecordItem['category'][], showStatus: boolean) => {
    const subset = records.filter((r) => categoryFilter.includes(r.category));
    if (subset.length === 0) return null;

    return (
      <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0C0C0F] text-zinc-400 border-b border-white/10">
            <tr>
              <th className="py-2.5 px-3 font-medium">Type</th>
              <th className="py-2.5 px-3 font-medium">Name</th>
              <th className="py-2.5 px-3 font-medium">Content</th>
              <th className="py-2.5 px-3 font-medium">TTL</th>
              {subset.some((r) => r.priority) && (
                <th className="py-2.5 px-3 font-medium">Priority</th>
              )}
              {showStatus && <th className="py-2.5 px-3 font-medium">Status</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10 bg-[#08080A]">
            {subset.map((rec) => (
              <tr key={rec.id} className="hover:bg-white/5">
                <td className="py-2.5 px-3 font-mono font-medium text-white whitespace-nowrap">
                  {rec.type}
                </td>
                <td className="py-2.5 px-3 font-mono text-zinc-300">
                  <button
                    type="button"
                    onClick={() => handleCopy(`${rec.id}-name`, rec.name)}
                    className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                    title="Copy Name"
                  >
                    <span className="max-w-[140px] truncate">{rec.name}</span>
                    {copiedId === `${rec.id}-name` ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 text-zinc-500 shrink-0" />
                    )}
                  </button>
                </td>
                <td className="py-2.5 px-3 font-mono text-zinc-300">
                  <button
                    type="button"
                    onClick={() => handleCopy(`${rec.id}-content`, rec.content)}
                    className="inline-flex items-center gap-1.5 hover:text-white cursor-pointer"
                    title="Copy Content"
                  >
                    <span className="max-w-[200px] truncate">{rec.content}</span>
                    {copiedId === `${rec.id}-content` ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <Copy className="w-3 h-3 text-zinc-500 shrink-0" />
                    )}
                  </button>
                </td>
                <td className="py-2.5 px-3 text-zinc-400 tabular-nums">{rec.ttl}</td>
                {subset.some((r) => r.priority) && (
                  <td className="py-2.5 px-3 text-zinc-400 tabular-nums">
                    {rec.priority || '—'}
                  </td>
                )}
                {showStatus && (
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {renderStatusLabel(rec.status)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  // VIEW 1: ADD DOMAIN + DNS RECORD FILL SCREEN
  if (viewMode === 'add') {
    const stepOneDone = Boolean(activeDomain);

    return (
      <div className="max-w-3xl space-y-6">
        <button
          type="button"
          onClick={() => {
            setCreatedDraftDomain(null);
            setViewMode('list');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Domains</span>
        </button>

        {/* Header */}
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl border border-white/15 bg-[#0C0C0F] flex items-center justify-center shrink-0">
            <Globe className="w-5 h-5 text-zinc-200" />
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">Add domain</h1>
            <p className="text-sm text-zinc-400 mt-0.5">
              Use a domain you own to send and receive emails and orchestrate MMD services.
            </p>
          </div>
        </div>

        {/* Stepper Timeline */}
        <div className="relative pl-7 space-y-6 before:content-[''] before:absolute before:left-[11px] before:top-4 before:bottom-4 before:w-px before:bg-white/15">
          {/* Step 1: Domain Name + Region */}
          <div className="relative">
            <span
              className={`absolute -left-7 top-4 w-[10px] h-[10px] rounded-full border-2 ${
                stepOneDone
                  ? 'bg-emerald-400 border-emerald-400'
                  : 'bg-black border-white'
              }`}
            />

            {stepOneDone && activeDomain ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">Domain</span>
                  <Check className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="text-xs text-zinc-300">
                  Domain name and region for your sending and receiving.
                </p>
                <div className="px-3.5 py-2 rounded-lg bg-[#0D0D10] border border-white/10 text-xs font-medium text-zinc-200 flex items-center gap-2">
                  <span>
                    {REGION_OPTIONS.find((r) => r.id === activeDomain.region)?.code || 'GL'}
                  </span>
                  <span className="font-mono">{activeDomain.domainName}</span>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleCreateDomainSubmit}
                className="rounded-xl border border-white/10 bg-[#08080A] p-6 space-y-4"
              >
                <div>
                  <h2 className="text-sm font-semibold text-white">Domain</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Enter your domain name and select your edge sending region.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="domain-name-input"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Domain name
                    </label>
                    <input
                      id="domain-name-input"
                      type="text"
                      value={domainInput}
                      onChange={(e) => setDomainInput(e.target.value)}
                      placeholder="workeron.com"
                      className="w-full h-10 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                      required
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="domain-region-select"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Region
                    </label>
                    <select
                      id="domain-region-select"
                      value={regionInput}
                      onChange={(e) => setRegionInput(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-sm text-white focus:outline-none focus:border-white/45"
                    >
                      {REGION_OPTIONS.map((r) => (
                        <option key={r.id} value={r.id} className="bg-[#0D0D10] text-white">
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {formError && (
                  <p className="text-xs text-red-400" role="alert">
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Creating...' : 'Create'}
                </button>
              </form>
            )}
          </div>

          {/* Step 2: Fill in your DNS Records */}
          {stepOneDone && activeDomain && (
            <div className="relative">
              <span className="absolute -left-7 top-4 w-[10px] h-[10px] rounded-full border-2 bg-black border-white" />
              <div className="rounded-xl border border-white/10 bg-[#08080A] p-6 space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">
                      Fill in your DNS Records
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Add the following DNS records in your domain provider.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowTutorial((p) => !p)}
                    className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Tutorial</span>
                  </button>
                </div>

                {showTutorial && (
                  <div className="p-4 rounded-lg bg-[#0C0C0F] border border-white/10 text-xs text-zinc-300 space-y-1.5">
                    <p className="font-semibold text-white">How to add DNS records</p>
                    <p>
                      1. Sign in to your DNS provider (Cloudflare, Route 53, Namecheap, or GoDaddy).
                    </p>
                    <p>
                      2. Copy each TXT, CNAME, and A record below into your DNS zone.
                    </p>
                    <p>
                      3. Click &ldquo;I&apos;ve added the records&rdquo; to trigger live MMD propagation checks.
                    </p>
                  </div>
                )}

                {/* Domain Verification: DKIM */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-white">Domain Verification</p>
                  <p className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1">
                    DKIM <ArrowUpRight className="w-3 h-3 text-zinc-500" />
                  </p>
                  {renderDnsTable(activeDomain.records, ['DKIM'], false)}
                </div>

                {/* Enable Sending + SPF + A Record */}
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Enable Sending</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeDomain.enableSending}
                      onClick={() => handleToggleSending(activeDomain)}
                      className={`w-10 h-5.5 rounded-full transition-colors p-0.5 cursor-pointer ${
                        activeDomain.enableSending ? 'bg-emerald-500' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                          activeDomain.enableSending ? 'translate-x-4.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <p className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1">
                    SPF <ArrowUpRight className="w-3 h-3 text-zinc-500" />
                  </p>
                  {renderDnsTable(activeDomain.records, ['SPF'], false)}

                  <p className="text-xs font-medium text-zinc-300 pt-2">
                    A Record (Edge Routing)
                  </p>
                  {renderDnsTable(activeDomain.records, ['A_RECORD'], false)}

                  <p className="text-xs font-medium text-zinc-300 pt-2 inline-flex items-center gap-1">
                    DMARC (Recommended) <ArrowUpRight className="w-3 h-3 text-zinc-500" />
                  </p>
                  {renderDnsTable(activeDomain.records, ['DMARC'], false)}
                </div>

                {/* Enable Receiving */}
                <div className="space-y-3 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Enable receiving</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeDomain.enableReceiving}
                      onClick={() => handleToggleReceiving(activeDomain)}
                      className={`w-10 h-5.5 rounded-full transition-colors p-0.5 cursor-pointer ${
                        activeDomain.enableReceiving ? 'bg-emerald-500' : 'bg-white/15'
                      }`}
                    >
                      <span
                        className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                          activeDomain.enableReceiving ? 'translate-x-4.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  {activeDomain.enableReceiving &&
                    renderDnsTable(activeDomain.records, ['MX'], false)}
                </div>

                <button
                  type="button"
                  onClick={handleRecordsAdded}
                  className="px-5 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>I&apos;ve added the records</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // VIEW 2: DOMAIN VERIFICATION STATUS SCREEN
  if (viewMode === 'detail' && activeDomain) {
    const regionLabel =
      REGION_OPTIONS.find((r) => r.id === activeDomain.region)?.label || activeDomain.region;
    const isChecking = activeDomain.status === 'checking';
    const isVerified = activeDomain.status === 'verified';
    const isFailed = activeDomain.status === 'failed';

    return (
      <div className="max-w-4xl space-y-6">
        <button
          type="button"
          onClick={() => setViewMode('list')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>All Domains</span>
        </button>

        {/* Top Domain Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center justify-center shrink-0">
              <Globe
                className={`w-5 h-5 ${
                  isVerified
                    ? 'text-emerald-400'
                    : isFailed
                    ? 'text-red-400'
                    : 'text-amber-400'
                }`}
              />
            </div>
            <div>
              <p className="text-xs text-zinc-400">Domain</p>
              <h1 className="text-xl font-semibold tracking-tight text-white">
                {activeDomain.domainName}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              onClick={() => void handleRunVerification()}
              disabled={isChecking}
              className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{isChecking ? 'Checking DNS...' : 'Verify DNS'}</span>
            </button>
            {onOpenDomainHealth && (
              <button
                type="button"
                onClick={() => onOpenDomainHealth(activeDomain.domainName)}
                className="px-3 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                title="Run Domain Health audit"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Domain Health</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCodeModal((p) => !p)}
              className="p-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              title="Domain SDK snippet"
            >
              <Code2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowMoreMenu((p) => !p)}
              className="p-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
              title="Domain actions"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {showMoreMenu && (
              <div className="absolute right-0 top-11 z-30 w-52 rounded-xl border border-white/15 bg-[#0C0C0F] shadow-[0_20px_50px_rgba(0,0,0,0.85)] py-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    void handleRunVerification();
                  }}
                  className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/8 hover:text-white cursor-pointer flex items-center gap-2"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Re-check live DNS records</span>
                </button>
                {onOpenDomainHealth && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMoreMenu(false);
                      onOpenDomainHealth(activeDomain.domainName);
                    }}
                    className="w-full px-3.5 py-2 text-left text-zinc-200 hover:bg-white/8 hover:text-white cursor-pointer flex items-center gap-2"
                  >
                    <Activity className="w-3.5 h-3.5 text-zinc-400" />
                    <span>View Domain Health</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setDeleteConfirmInput('');
                    setShowDeleteModal(true);
                  }}
                  className="w-full px-3.5 py-2 text-left text-red-400 hover:bg-red-500/15 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete domain</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {showCodeModal && (
          <div className="rounded-xl border border-white/12 bg-black text-zinc-100 p-4 font-mono text-xs overflow-x-auto">
            <pre>{`await varkyro.mmd.domains.verify({ domain: '${activeDomain.domainName}', region: '${activeDomain.region}' });`}</pre>
          </div>
        )}

        {/* Metadata Row */}
        <div className="grid grid-cols-3 gap-4 py-2 border-b border-white/10">
          <div>
            <p className="text-[11px] font-medium text-zinc-500">CREATED</p>
            <p className="text-xs text-white mt-1 tabular-nums">
              {new Date(activeDomain.createdAtIso).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-zinc-500">STATUS</p>
            <div className="mt-1">{renderStatusLabel(activeDomain.status)}</div>
          </div>
          <div>
            <p className="text-[11px] font-medium text-zinc-500">REGION</p>
            <p className="text-xs text-white mt-1">{regionLabel}</p>
          </div>
        </div>

        {/* DOMAIN EVENTS */}
        <div className="space-y-3">
          <p className="text-[11px] font-medium text-zinc-500">DOMAIN EVENTS</p>

          {/* Status Banner */}
          {isChecking && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
              <span>Querying authoritative DNS resolvers for TXT/MX/A records...</span>
            </div>
          )}

          {dnsLookupError && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{dnsLookupError}</span>
            </div>
          )}

          {isVerified && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {dnsCheckMessage ||
                    'Domain verified: DKIM and SPF DNS records resolved cleanly.'}
                </span>
              </div>
              <span className="font-mono text-emerald-300">100%</span>
            </div>
          )}

          {isFailed && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-4 py-3 text-xs text-red-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>
                  {dnsCheckMessage ||
                    'DNS verification incomplete: Required DKIM or SPF record did not resolve yet.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleRunVerification()}
                className="px-3 py-1 rounded-md bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                Retry lookup
              </button>
            </div>
          )}

          {activeDomain.status === 'pending' && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
              <span>
                {dnsCheckMessage ||
                  'Waiting for DNS propagation. Publish these records at your DNS host and run verification.'}
              </span>
              <button
                type="button"
                onClick={() => void handleRunVerification()}
                className="px-3 py-1 rounded-md bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer shrink-0"
              >
                Check DNS
              </button>
            </div>
          )}

          {/* Dotted Grid Progress Pipeline */}
          <div className="rounded-xl border border-white/10 bg-[#070709] bg-dot-matrix p-6">
            <div className="grid grid-cols-3 gap-4 items-center text-center relative">
              <div className="flex flex-col items-center gap-2">
                <div className="w-9 h-9 rounded-lg bg-[#0C0C0F] border border-white/15 flex items-center justify-center">
                  <Globe className="w-4 h-4 text-zinc-200" />
                </div>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[11px] font-medium text-zinc-200">
                  Domain added
                </span>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {new Date(activeDomain.createdAtIso).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <div className="w-9 h-9 rounded-lg bg-[#0C0C0F] border border-white/15 flex items-center justify-center">
                  {isChecking ? (
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                  ) : isVerified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : isFailed ? (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  ) : (
                    <RefreshCw className="w-4 h-4 text-zinc-400" />
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    isChecking
                      ? 'bg-amber-500/20 text-amber-300'
                      : isVerified
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isFailed
                      ? 'bg-red-500/20 text-red-300'
                      : 'bg-white/10 text-zinc-300'
                  }`}
                >
                  Checking DNS
                </span>
                <span className="text-[11px] text-zinc-500 tabular-nums">
                  {isChecking ? 'Querying DNS...' : isVerified ? 'Propagated' : 'Ready'}
                </span>
              </div>

              <div className="flex flex-col items-center gap-2">
                <div className="w-9 h-9 rounded-lg bg-[#0C0C0F] border border-white/15 flex items-center justify-center">
                  {isVerified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : isFailed ? (
                    <AlertCircle className="w-4 h-4 text-red-400" />
                  ) : (
                    <Check className="w-4 h-4 text-zinc-400" />
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    isVerified
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isFailed
                      ? 'bg-red-500/20 text-red-300'
                      : 'bg-white/10 text-zinc-400'
                  }`}
                >
                  {isVerified ? 'Verified' : isFailed ? 'Failed' : 'Verifying domain'}
                </span>
                <span className="text-[11px] text-zinc-500">
                  {isVerified ? 'Active' : isFailed ? 'Action required' : 'Pending'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Tabs: Records | Configuration */}
        <div className="flex items-center gap-2 border-b border-white/10 pb-2">
          <button
            type="button"
            onClick={() => setDetailTab('records')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              detailTab === 'records'
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:bg-white/8 hover:text-white'
            }`}
          >
            Records
          </button>
          <button
            type="button"
            onClick={() => setDetailTab('configuration')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              detailTab === 'configuration'
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:bg-white/8 hover:text-white'
            }`}
          >
            Configuration
          </button>
        </div>

        {detailTab === 'records' ? (
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-6 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">DNS Records</h2>
              <button
                type="button"
                onClick={() => setShowTutorial((p) => !p)}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Tutorial</span>
              </button>
            </div>

            {showTutorial && (
              <div className="p-4 rounded-lg bg-[#0C0C0F] border border-white/10 text-xs text-zinc-300">
                Click any Name or Content value to copy it directly to your clipboard.
              </div>
            )}

            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-white">Domain Verification</p>
              <p className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1">
                DKIM <ArrowUpRight className="w-3 h-3 text-zinc-500" />
              </p>
              {renderDnsTable(activeDomain.records, ['DKIM'], true)}
            </div>

            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Enable Sending</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeDomain.enableSending}
                  onClick={() => handleToggleSending(activeDomain)}
                  className={`w-10 h-5.5 rounded-full transition-colors p-0.5 cursor-pointer ${
                    activeDomain.enableSending ? 'bg-emerald-500' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                      activeDomain.enableSending ? 'translate-x-4.5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <p className="text-xs font-medium text-zinc-300 inline-flex items-center gap-1">
                SPF <ArrowUpRight className="w-3 h-3 text-zinc-500" />
              </p>
              {renderDnsTable(activeDomain.records, ['SPF'], true)}

              <p className="text-xs font-medium text-zinc-300 pt-2">A Record (Edge Routing)</p>
              {renderDnsTable(activeDomain.records, ['A_RECORD'], true)}

              <p className="text-xs font-medium text-zinc-300 pt-2 inline-flex items-center gap-1">
                DMARC (Recommended) <ArrowUpRight className="w-3 h-3 text-zinc-500" />
              </p>
              {renderDnsTable(activeDomain.records, ['DMARC'], true)}
            </div>

            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Enable receiving</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={activeDomain.enableReceiving}
                  onClick={() => handleToggleReceiving(activeDomain)}
                  className={`w-10 h-5.5 rounded-full transition-colors p-0.5 cursor-pointer ${
                    activeDomain.enableReceiving ? 'bg-emerald-500' : 'bg-white/15'
                  }`}
                >
                  <span
                    className={`block w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                      activeDomain.enableReceiving ? 'translate-x-4.5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
              {activeDomain.enableReceiving &&
                renderDnsTable(activeDomain.records, ['MX'], true)}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-6 space-y-4">
            <h2 className="text-sm font-semibold text-white">MMD Core Routing Configuration</h2>
            <p className="text-xs text-zinc-400">
              TLS enforcement, click/open telemetry, and automated DMARC alignment are active for {activeDomain.domainName}.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-lg border border-white/10 bg-[#0C0C0F]">
                <p className="text-xs font-medium text-white">TLS Mode</p>
                <p className="text-xs text-zinc-400 mt-1">Opportunistic + Strict MTA-STS</p>
              </div>
              <div className="p-4 rounded-lg border border-white/10 bg-[#0C0C0F]">
                <p className="text-xs font-medium text-white">Edge Region</p>
                <p className="text-xs text-zinc-400 mt-1">{regionLabel}</p>
              </div>
            </div>
          </div>
        )}

        {/* Delete Domain Confirmation Modal */}
        {showDeleteModal && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0C0C0F] shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Delete domain</h3>
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <p className="text-zinc-300 leading-relaxed">
                  Deleting <span className="font-mono font-semibold text-white">{activeDomain.domainName}</span> removes its DKIM/SPF verification and halts scoped routing. Type the domain name below to confirm:
                </p>
                <input
                  type="text"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder={activeDomain.domainName}
                  className="w-full h-9 px-3 rounded-lg bg-black border border-white/15 font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-red-500"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowDeleteModal(false)}
                    className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      deletingDomain ||
                      deleteConfirmInput.trim().toLowerCase() !== activeDomain.domainName.toLowerCase()
                    }
                    onClick={async () => {
                      setDeletingDomain(true);
                      try {
                        await onDeleteDomain(activeDomain.id);
                        setShowDeleteModal(false);
                        setViewMode('list');
                      } finally {
                        setDeletingDomain(false);
                      }
                    }}
                    className="h-9 px-4 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 disabled:opacity-40 cursor-pointer"
                  >
                    {deletingDomain ? 'Deleting...' : 'Delete permanently'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // VIEW 3: DOMAINS LIST
  const filteredDomains = domains.filter((d) =>
    d.domainName.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-white">Domains</h1>
        <button
          type="button"
          onClick={() => {
            setCreatedDraftDomain(null);
            setDomainInput('');
            setFormError('');
            setViewMode('add');
          }}
          className="px-3.5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Domain</span>
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search domains..."
          className="w-full h-10 pl-10 pr-4 rounded-lg bg-[#0D0D10] border border-white/12 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
        />
      </div>

      {filteredDomains.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#08080A] py-16 px-6 flex flex-col items-center text-center">
          <div className="mb-4">
            <VarkyroMark size={40} variant="dark" withTile />
          </div>
          <h2 className="text-base font-semibold text-white">No domains yet</h2>
          <p className="mt-1.5 text-sm text-zinc-400 max-w-xs">
            Add a domain you own to generate DKIM, SPF, A, and DMARC DNS verification records.
          </p>
          <button
            type="button"
            onClick={() => {
              setCreatedDraftDomain(null);
              setDomainInput('');
              setViewMode('add');
            }}
            className="mt-5 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Domain</span>
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#0C0C0F] border-b border-white/10 text-xs text-zinc-400">
              <tr>
                <th className="py-3 px-4 font-medium">Domain</th>
                <th className="py-3 px-4 font-medium">Region</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filteredDomains.map((dom) => (
                <tr
                  key={dom.id}
                  onClick={() => {
                    setSelectedDomainId(dom.id);
                    setViewMode('detail');
                  }}
                  className="hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <td className="py-3.5 px-4 font-medium text-white flex items-center gap-2.5">
                    <Globe className="w-4 h-4 text-zinc-400" />
                    <span>{dom.domainName}</span>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-zinc-400">{dom.region}</td>
                  <td className="py-3.5 px-4">{renderStatusLabel(dom.status)}</td>
                  <td className="py-3.5 px-4 text-xs text-zinc-400 text-right tabular-nums">
                    {new Date(dom.createdAtIso).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
