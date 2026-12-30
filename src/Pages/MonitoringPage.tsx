import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  HardDrive,
  RefreshCw,
  Server,
  Timer,
} from 'lucide-react';
import { fetchMonitoringDiagnostics, listBackgroundJobs } from '../lib/apiClient';
import type { BackgroundJobRecord, MonitoringSnapshot, UserSession } from '../lib/types';

interface MonitoringPageProps {
  session: UserSession;
  onOpenAdminQueue: () => void;
}

export const MonitoringPage: React.FC<MonitoringPageProps> = ({
  session,
  onOpenAdminQueue,
}) => {
  const [snapshot, setSnapshot] = useState<MonitoringSnapshot | null>(null);
  const [jobs, setJobs] = useState<BackgroundJobRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadDiagnostics = useCallback(async () => {
    setRefreshing(true);
    try {
      const [diag, queueItems] = await Promise.all([
        fetchMonitoringDiagnostics(),
        listBackgroundJobs(session.uid),
      ]);
      setSnapshot(diag);
      setJobs(queueItems);
    } finally {
      setRefreshing(false);
    }
  }, [session.uid]);

  useEffect(() => {
    void loadDiagnostics();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadDiagnostics();
      }
    }, 10000);
    const onVisibility = () => {
      if (!document.hidden) void loadDiagnostics();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadDiagnostics]);

  const formatUptime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) return `${hrs}h ${mins}m`;
    if (mins > 0) return `${mins}m ${secs}s`;
    return `${secs}s`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Monitoring &amp; Diagnostics
          </h1>
          <p className="mt-1 text-sm text-zinc-400">
            Live API latency percentiles, error rate telemetry, background queue depth, and service health.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenAdminQueue}
            className="h-9 px-3.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            Manage Queue
          </button>
          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            disabled={refreshing}
            className="h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Cluster Health</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white capitalize">
            {snapshot?.status || 'checking...'}
          </p>
          <p className="mt-1 text-[11px] font-mono text-zinc-500">
            Uptime: {formatUptime(snapshot?.uptimeSeconds ?? 0)}
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>API Latency (p50 / p95)</span>
            <Timer className="w-4 h-4 text-zinc-300" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white font-mono">
            {snapshot?.p50LatencyMs ?? 0}ms{' '}
            <span className="text-sm font-normal text-zinc-500">
              / {snapshot?.p95LatencyMs ?? 0}ms
            </span>
          </p>
          <p className="mt-1 text-[11px] font-mono text-zinc-500">
            Window: {snapshot?.requestsLastWindow ?? 0} requests
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Error Rate (5xx)</span>
            <AlertTriangle className="w-4 h-4 text-zinc-300" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white font-mono">
            {snapshot?.errorRatePercent ?? 0}%
          </p>
          <p className="mt-1 text-[11px] font-mono text-zinc-500">
            {snapshot?.recentErrors.length ?? 0} logged errors
          </p>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Worker Memory &amp; Queue</span>
            <Cpu className="w-4 h-4 text-zinc-300" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-white font-mono">
            {snapshot?.memoryMb ?? 0} MB
          </p>
          <p className="mt-1 text-[11px] font-mono text-zinc-500">
            Queued {snapshot?.queueDepth.queued ?? 0} · Retrying {snapshot?.queueDepth.retrying ?? 0} · Failed {snapshot?.queueDepth.failed ?? 0}
          </p>
        </div>
      </div>

      {/* Service Health Grid */}
      <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between bg-[#0C0C0F]">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-zinc-300" />
            <h2 className="text-sm font-medium text-white">Subsystem Health Matrix</h2>
          </div>
          <span className="text-[11px] font-mono text-zinc-400">
            Last sample: {snapshot ? new Date(snapshot.timestampIso).toLocaleTimeString() : '—'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-white/10">
          {(snapshot?.services || []).map((svc) => (
            <div key={svc.name} className="bg-[#08080A] p-4 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-white">{svc.name}</p>
                <p className="text-xs font-mono text-zinc-400 mt-0.5">
                  {svc.region} · {svc.uptimePercent}% SLA
                </p>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/10 border border-white/10 text-zinc-200 text-[11px] font-mono">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {svc.status}
                </span>
                <p className="text-[11px] font-mono text-zinc-500 mt-1">{svc.latencyMs}ms</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Queue Pipeline & Error Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between bg-[#0C0C0F]">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-medium text-white">Recent Background Jobs</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-400">{jobs.length} tracked</span>
          </div>
          <div className="divide-y divide-white/10 max-h-72 overflow-y-auto">
            {jobs.slice(0, 8).map((job) => (
              <div key={job.id} className="px-5 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-mono font-medium text-white truncate">
                    {job.jobType}
                  </p>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">{job.payloadSummary}</p>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded bg-white/10 text-zinc-200 text-[11px] font-mono">
                  {job.status} ({job.attempts}/{job.maxAttempts})
                </span>
              </div>
            ))}
            {jobs.length === 0 && (
              <p className="px-5 py-6 text-xs text-zinc-400">No active jobs in current worker window.</p>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between bg-[#0C0C0F]">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-zinc-300" />
              <h2 className="text-sm font-medium text-white">System Error Diagnostics</h2>
            </div>
            <span className="text-[11px] font-mono text-zinc-400">HTTP 5xx monitor</span>
          </div>
          <div className="divide-y divide-white/10 max-h-72 overflow-y-auto">
            {(snapshot?.recentErrors || []).length === 0 ? (
              <div className="px-5 py-8 text-center">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
                <p className="mt-2 text-xs font-medium text-white">Zero unhandled API faults</p>
                <p className="mt-1 text-xs text-zinc-400">
                  All MMD Core endpoints are responding cleanly within threshold.
                </p>
              </div>
            ) : (
              snapshot?.recentErrors.map((err) => (
                <div key={err.id} className="px-5 py-3">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-white font-medium">{err.route}</span>
                    <span className="text-red-400">{err.statusCode}</span>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">{err.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
