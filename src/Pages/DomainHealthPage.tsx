import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  Globe,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { REGION_OPTIONS } from '../Assets/brandConfig';
import { fetchDomainHealthHistory, scanDomainHealth } from '../lib/apiClient';
import type { DomainHealthCheckItem, DomainHealthReport, DomainRecord } from '../lib/types';

interface DomainHealthPageProps {
  domains: DomainRecord[];
  initialDomain?: string;
  onNavigateDomains: () => void;
}

export const DomainHealthPage: React.FC<DomainHealthPageProps> = ({
  domains,
  initialDomain,
  onNavigateDomains,
}) => {
  const [domainInput, setDomainInput] = useState(
    initialDomain || domains[0]?.domainName || ''
  );
  const [region, setRegion] = useState('us-east-1');
  const [scanning, setScanning] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState('');
  const [activeReport, setActiveReport] = useState<DomainHealthReport | null>(null);
  const [history, setHistory] = useState<DomainHealthReport[]>([]);

  useEffect(() => {
    if (initialDomain) {
      setDomainInput(initialDomain);
    } else if (!domainInput && domains[0]?.domainName) {
      setDomainInput(domains[0].domainName);
    }
  }, [initialDomain, domains, domainInput]);

  const loadHistory = useCallback(async (targetDomain?: string) => {
    setLoadingHistory(true);
    try {
      const items = await fetchDomainHealthHistory(targetDomain);
      setHistory(items);
      if (items.length > 0) {
        setActiveReport((prev) => prev || items[0]);
      }
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory(initialDomain || undefined);
  }, [loadHistory, initialDomain]);

  const handleRunScan = async (overrideDomain?: string) => {
    const target = (overrideDomain ?? domainInput).trim().toLowerCase();
    if (!target) {
      setError('Enter a domain name (for example, mail.acme.io) to inspect live DNS posture.');
      return;
    }
    setDomainInput(target);
    setError('');
    setScanning(true);
    try {
      const report = await scanDomainHealth({ domain: target, region });
      setActiveReport(report);
      setHistory((prev) => [report, ...prev.filter((r) => r.id !== report.id)].slice(0, 25));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Domain Health audit failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleDownloadJson = () => {
    if (!activeReport) return;
    const blob = new Blob([JSON.stringify(activeReport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `varkyro-domain-health-${activeReport.domain}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderCheckIcon = (status: DomainHealthCheckItem['status']) => {
    if (status === 'pass') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    }
    if (status === 'warning') {
      return <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />;
    }
    if (status === 'fail') {
      return <XCircle className="w-4 h-4 text-red-400 shrink-0" />;
    }
    return <Activity className="w-4 h-4 text-zinc-400 shrink-0" />;
  };

  const renderGradeBadge = (grade: DomainHealthReport['grade']) => {
    if (grade === 'Optimal') {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }
    if (grade === 'Good') {
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    }
    if (grade === 'Needs Attention') {
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    }
    return 'bg-red-500/15 text-red-300 border-red-500/30';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Domain Health &amp; Deliverability Intelligence
            </h1>
            <span className="px-2 py-0.5 rounded-md border border-white/15 bg-[#0C0C0F] text-[11px] font-mono text-zinc-300">
              Live DNS Audit
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Inspect live SPF, DKIM, DMARC, MX, Edge routing, and STARTTLS posture for any sending domain.
          </p>
        </div>

        <button
          type="button"
          onClick={onNavigateDomains}
          className="px-3 py-2 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 text-xs font-medium hover:bg-white/10 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Manage Domains</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Audit Control Bar */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-500 mb-1.5">
              Target Domain
            </label>
            <input
              type="text"
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleRunScan();
                }
              }}
              placeholder="mail.yourcompany.com"
              className="w-full h-10 px-3.5 rounded-lg bg-[#0D0D10] border border-white/15 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-500 mb-1.5">
              Edge Region
            </label>
            <select
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-sm text-white focus:outline-none focus:border-white/40"
            >
              {REGION_OPTIONS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} ({r.id})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-end">
            <button
              type="button"
              onClick={() => void handleRunScan()}
              disabled={scanning}
              className="w-full h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              <span>{scanning ? 'Auditing DNS...' : 'Run Health Audit'}</span>
            </button>
          </div>
        </div>

        {domains.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
            <span className="text-[11px] font-mono text-zinc-500">Workspace domains:</span>
            {domains.map((dom) => (
              <button
                key={dom.id}
                type="button"
                onClick={() => void handleRunScan(dom.domainName)}
                className={`px-2.5 py-1 rounded-md border text-xs font-mono transition-colors cursor-pointer ${
                  domainInput === dom.domainName
                    ? 'bg-white text-zinc-950 border-white font-medium'
                    : 'bg-[#0D0D10] border-white/12 text-zinc-300 hover:text-white hover:border-white/30'
                }`}
              >
                {dom.domainName}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      {/* Active Report Output */}
      {activeReport ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-white/10 bg-[#08080A] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-xl border border-white/15 bg-[#0C0C0F] flex flex-col items-center justify-center shrink-0">
                  <span className="text-2xl font-semibold text-white tabular-nums leading-none">
                    {activeReport.overallScore}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500 mt-1">/ 100</span>
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-lg font-semibold text-white font-mono">
                      {activeReport.domain}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${renderGradeBadge(
                        activeReport.grade
                      )}`}
                    >
                      {activeReport.grade}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 mt-1">{activeReport.summary}</p>
                  <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] font-mono text-zinc-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      DNS latency {activeReport.dnsTimingsMs}ms
                    </span>
                    <span>·</span>
                    <span>Scanned {new Date(activeReport.scannedAtIso).toLocaleString()}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDownloadJson}
                className="px-3 py-1.5 rounded-lg border border-white/15 bg-[#0D0D10] text-zinc-200 hover:bg-white/10 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-white/10 text-[11px] text-zinc-400 flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" />
              <span>{activeReport.methodologyNote}</span>
            </div>
          </div>

          {/* 6-Check Diagnostic Table */}
          <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">DNS &amp; Transport Breakdown</h3>
              <span className="text-[11px] font-mono text-zinc-400">
                {activeReport.checks.filter((c) => c.status === 'pass').length}/
                {activeReport.checks.length} passed
              </span>
            </div>

            <div className="divide-y divide-white/10">
              {activeReport.checks.map((chk) => (
                <div key={chk.category} className="p-4 sm:px-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      {renderCheckIcon(chk.status)}
                      <span className="text-xs font-mono font-semibold text-white">
                        {chk.category}
                      </span>
                      <span className="text-xs text-zinc-300">{chk.label}</span>
                    </div>
                    <span className="text-xs font-mono text-zinc-300 tabular-nums">
                      {chk.earned}/{chk.weight} pts
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="rounded-lg border border-white/10 bg-[#0C0C0F] px-3 py-2">
                      <span className="font-mono uppercase tracking-wider text-zinc-500 block mb-0.5">
                        Observed DNS
                      </span>
                      <span className="font-mono text-zinc-200 break-all">{chk.detectedValue}</span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-[#0C0C0F] px-3 py-2">
                      <span className="font-mono uppercase tracking-wider text-zinc-500 block mb-0.5">
                        Target Posture
                      </span>
                      <span className="font-mono text-zinc-300 break-all">{chk.expectedValue}</span>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-400">{chk.recommendation}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Warnings & Recommendations */}
          {(activeReport.warnings.length > 0 || activeReport.recommendations.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <span>Detected Gaps ({activeReport.warnings.length})</span>
                </div>
                {activeReport.warnings.length === 0 ? (
                  <p className="text-xs text-zinc-400">No critical DNS authentication gaps detected.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
                    {activeReport.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Actionable Recommendations</span>
                </div>
                {activeReport.recommendations.length === 0 ? (
                  <p className="text-xs text-zinc-400">All inspected authentication records meet baseline rules.</p>
                ) : (
                  <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
                    {activeReport.recommendations.map((rec, idx) => (
                      <li key={idx}>{rec}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-10 text-center space-y-2">
          <Activity className="w-6 h-6 text-zinc-400 mx-auto" />
          <p className="text-sm font-medium text-white">
            {loadingHistory ? 'Loading scan history...' : 'Run your first Domain Health audit'}
          </p>
          <p className="text-xs text-zinc-400 max-w-md mx-auto">
            Enter a sending domain above to query real SPF, DKIM, DMARC, MX, Edge, and STARTTLS DNS posture.
          </p>
        </div>
      )}

      {/* Historical Scans */}
      {history.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 bg-[#0C0C0F] flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Recent Domain Health Audits</h3>
            <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
              {history.length} saved
            </span>
          </div>
          <div className="divide-y divide-white/10">
            {history.slice(0, 10).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveReport(item)}
                className={`w-full px-5 py-3 flex items-center justify-between gap-4 text-left hover:bg-white/5 transition-colors cursor-pointer ${
                  activeReport?.id === item.id ? 'bg-white/5' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-xs font-semibold text-white truncate">
                      {item.domain}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${renderGradeBadge(
                        item.grade
                      )}`}
                    >
                      {item.grade}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">{item.summary}</p>
                </div>
                <div className="shrink-0 text-right">
                  <span className="font-mono text-sm font-semibold text-white tabular-nums block">
                    {item.overallScore}/100
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {new Date(item.scannedAtIso).toLocaleTimeString()}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
