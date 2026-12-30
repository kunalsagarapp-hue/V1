import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Copy,
  Database,
  Download,
  HardDrive,
  Network,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { authenticatedFetch, resolveApiUrl } from '../../lib/apiClient';
import type { DashboardSection } from '../../lib/types';

type CloudSectionKey = 'database' | 'storage' | 'realtime' | 'edge-functions' | 'vector-db';

interface Props {
  section: CloudSectionKey;
  onNavigateSection: (section: DashboardSection) => void;
}

async function cloudFetch<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await authenticatedFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DatabaseCloudSection: React.FC<Props> = ({ section, onNavigateSection }) => {
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Database state
  const [projects, setProjects] = useState<any[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [tables, setTables] = useState<any[]>([]);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectRegion, setNewProjectRegion] = useState('ap-south-1');
  const [newTableName, setNewTableName] = useState('users');
  const [sqlText, setSqlText] = useState('SELECT * FROM users LIMIT 20;');
  const [sqlResult, setSqlResult] = useState<any>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  // Storage state
  const [buckets, setBuckets] = useState<any[]>([]);
  const [selectedBucketId, setSelectedBucketId] = useState('');
  const [objects, setObjects] = useState<any[]>([]);
  const [newBucketName, setNewBucketName] = useState('');
  const [newBucketVis, setNewBucketVis] = useState<'private' | 'public_read'>('private');
  const [signedUrlOut, setSignedUrlOut] = useState('');

  // Realtime state
  const [channels, setChannels] = useState<any[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [newChannelName, setNewChannelName] = useState('');
  const [rtEventType, setRtEventType] = useState('notification');
  const [rtPayloadText, setRtPayloadText] = useState('{"message":"Hello from VARKYRO Realtime"}');
  const [rtEvents, setRtEvents] = useState<any[]>([]);
  const [rtConnected, setRtConnected] = useState(false);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Edge Functions state
  const [functions, setFunctions] = useState<any[]>([]);
  const [selectedFnId, setSelectedFnId] = useState('');
  const [fnName, setFnName] = useState('');
  const [fnCode, setFnCode] = useState(
    'return { ok: true, greeting: `Hello ${input.name || "VARKYRO"}`, envReady: Boolean(env.API_MODE) };'
  );
  const [fnEnvKey, setFnEnvKey] = useState('');
  const [fnEnvVal, setFnEnvVal] = useState('');
  const [fnInputJson, setFnInputJson] = useState('{"name":"Developer"}');
  const [fnLogs, setFnLogs] = useState<any[]>([]);
  const [fnOutput, setFnOutput] = useState<any>(null);

  // Vector DB state
  const [collections, setCollections] = useState<any[]>([]);
  const [selectedColId, setSelectedColId] = useState('');
  const [colName, setColName] = useState('');
  const [colDims, setColDims] = useState(3);
  const [colMetric, setColMetric] = useState<'cosine' | 'dot' | 'euclidean'>('cosine');
  const [vecText, setVecText] = useState('Transactional email delivery guide');
  const [vecValues, setVecValues] = useState('0.8, 0.2, 0.1');
  const [vecMeta, setVecMeta] = useState('{"category":"email"}');
  const [searchValues, setSearchValues] = useState('0.75, 0.25, 0.1');
  const [searchResults, setSearchResults] = useState<any[]>([]);

  const showOk = (text: string) => setStatusMsg({ kind: 'ok', text });
  const showErr = (err: unknown) =>
    setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : String(err) });

  const loadSectionData = useCallback(async () => {
    setLoading(true);
    try {
      if (section === 'database') {
        const res = await cloudFetch<{ projects: any[] }>('/api/v1/db/projects');
        setProjects(res.projects || []);
        if (res.projects?.length > 0 && !res.projects.some((p) => p.id === selectedProjectId)) {
          setSelectedProjectId(res.projects[0].id);
        }
      } else if (section === 'storage') {
        const res = await cloudFetch<{ buckets: any[] }>('/api/v1/db/storage/buckets');
        setBuckets(res.buckets || []);
        if (res.buckets?.length > 0 && !res.buckets.some((b) => b.id === selectedBucketId)) {
          setSelectedBucketId(res.buckets[0].id);
        }
      } else if (section === 'realtime') {
        const [ch, st] = await Promise.all([
          cloudFetch<{ channels: any[] }>('/api/v1/db/realtime/channels'),
          cloudFetch<{ recentEvents: any[] }>('/api/v1/db/realtime/stats'),
        ]);
        setChannels(ch.channels || []);
        setRtEvents(st.recentEvents || []);
        if (ch.channels?.length > 0 && !ch.channels.some((c) => c.id === selectedChannelId)) {
          setSelectedChannelId(ch.channels[0].id);
        }
      } else if (section === 'edge-functions') {
        const res = await cloudFetch<{ functions: any[] }>('/api/v1/db/functions');
        setFunctions(res.functions || []);
        if (res.functions?.length > 0 && !res.functions.some((f) => f.id === selectedFnId)) {
          setSelectedFnId(res.functions[0].id);
          setFnCode(res.functions[0].codeSource || '');
        }
      } else if (section === 'vector-db') {
        const res = await cloudFetch<{ collections: any[] }>('/api/v1/db/vector/collections');
        setCollections(res.collections || []);
        if (res.collections?.length > 0 && !res.collections.some((c) => c.id === selectedColId)) {
          setSelectedColId(res.collections[0].id);
        }
      }
    } catch (err) {
      showErr(err);
    } finally {
      setLoading(false);
    }
  }, [section, selectedProjectId, selectedBucketId, selectedChannelId, selectedFnId, selectedColId]);

  useEffect(() => {
    setStatusMsg(null);
    void loadSectionData();
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
        setRtConnected(false);
      }
    };
  }, [section]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (section === 'database' && selectedProjectId) {
      cloudFetch<{ tables: any[] }>(`/api/v1/db/projects/${selectedProjectId}/tables`)
        .then((r) => setTables(r.tables || []))
        .catch(() => {});
    }
  }, [section, selectedProjectId]);

  useEffect(() => {
    if (section === 'storage' && selectedBucketId) {
      cloudFetch<{ objects: any[] }>(`/api/v1/db/storage/buckets/${selectedBucketId}/objects`)
        .then((r) => setObjects(r.objects || []))
        .catch(() => {});
    }
  }, [section, selectedBucketId]);

  useEffect(() => {
    if (section === 'edge-functions' && selectedFnId) {
      const fn = functions.find((f) => f.id === selectedFnId);
      if (fn) setFnCode(fn.codeSource);
      cloudFetch<{ logs: any[] }>(`/api/v1/db/functions/${selectedFnId}/logs`)
        .then((r) => setFnLogs(r.logs || []))
        .catch(() => {});
    }
  }, [section, selectedFnId, functions]);

  const headerMeta: Record<CloudSectionKey, { title: string; subtitle: string; icon: React.ReactNode }> = {
    database: {
      title: 'Database Cloud',
      subtitle: 'Managed PostgreSQL-compatible projects, tables, safe SQL query runner, export/clone, and isolated access.',
      icon: <Database className="w-5 h-5" />,
    },
    storage: {
      title: 'Object Storage',
      subtitle: 'Buckets, uploads, SHA-256 verification, and HMAC signed expiring download URLs.',
      icon: <HardDrive className="w-5 h-5" />,
    },
    realtime: {
      title: 'Realtime Channels',
      subtitle: 'Live Server-Sent Events (SSE) delivery, channel subscriptions, and event history.',
      icon: <Radio className="w-5 h-5" />,
    },
    'edge-functions': {
      title: 'Edge Functions',
      subtitle: 'Versioned serverless code executed in an isolated sandbox with encrypted environment secrets.',
      icon: <Zap className="w-5 h-5" />,
    },
    'vector-db': {
      title: 'Vector Database',
      subtitle: 'pgvector-compatible collections with cosine, dot product, and Euclidean similarity search.',
      icon: <Network className="w-5 h-5" />,
    },
  };

  const activeMeta = headerMeta[section];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="flex items-center gap-2.5 text-white">
            <span className="p-2 rounded-lg bg-white/8 border border-white/10">{activeMeta.icon}</span>
            <h1 className="text-2xl font-semibold tracking-tight">{activeMeta.title}</h1>
          </div>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl">{activeMeta.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection('database-api')}
            className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-zinc-200 cursor-pointer"
          >
            Database API Keys
          </button>
          <button
            type="button"
            onClick={() => void loadSectionData()}
            className="p-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs ${
            statusMsg.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* ---------------- DATABASE ---------------- */}
      {section === 'database' && (
        <div className="space-y-6">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
            <h2 className="text-sm font-medium text-white">Create Database Project</h2>
            <div className="flex flex-wrap gap-2">
              <input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="Project name (e.g. prod-app)"
                className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white placeholder:text-zinc-500"
              />
              <select
                value={newProjectRegion}
                onChange={(e) => setNewProjectRegion(e.target.value)}
                className="h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
              >
                <option value="ap-south-1">ap-south-1 (Mumbai)</option>
                <option value="us-east-1">us-east-1 (Virginia)</option>
                <option value="eu-central-1">eu-central-1 (Frankfurt)</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await cloudFetch<{ project: any }>('/api/v1/db/projects', {
                      method: 'POST',
                      body: JSON.stringify({ name: newProjectName, region: newProjectRegion }),
                    });
                    setNewProjectName('');
                    showOk(`Created project "${res.project.name}".`);
                    await loadSectionData();
                    setSelectedProjectId(res.project.id);
                  } catch (err) {
                    showErr(err);
                  }
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Create project
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-2">
              <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">Projects ({projects.length})</p>
              {projects.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4">No database projects yet.</p>
              ) : (
                projects.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProjectId(p.id)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      selectedProjectId === p.id
                        ? 'bg-white/10 border-white/25 text-white'
                        : 'bg-black/40 border-white/8 text-zinc-300 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium truncate">{p.name}</span>
                      <span className="text-[10px] font-mono text-zinc-400">{p.region}</span>
                    </div>
                    <p className="text-[11px] text-zinc-500 font-mono mt-1">
                      {p.databaseName} · {formatBytes(p.storageUsedBytes)}
                    </p>
                  </button>
                ))
              )}
            </div>

            <div className="md:col-span-2 rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
              {selectedProjectId ? (
                (() => {
                  const proj = projects.find((p) => p.id === selectedProjectId);
                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-base font-medium text-white">{proj?.name}</h3>
                          <p className="text-[11px] font-mono text-zinc-500">
                            Host: {proj?.connectionHost}:{proj?.connectionPort} · Passwords never exposed via API
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <a
                            href={resolveApiUrl(`/api/v1/db/projects/${selectedProjectId}/export?format=sql`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-xs text-zinc-300 hover:bg-white/10"
                          >
                            <Download className="w-3 h-3" /> SQL
                          </a>
                          <a
                            href={resolveApiUrl(`/api/v1/db/projects/${selectedProjectId}/export?format=json`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-xs text-zinc-300 hover:bg-white/10"
                          >
                            <Download className="w-3 h-3" /> JSON
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await cloudFetch<{ project: any }>(
                                  `/api/v1/db/projects/${selectedProjectId}/clone`,
                                  { method: 'POST', body: JSON.stringify({}) }
                                );
                                showOk(`Cloned to "${res.project.name}".`);
                                await loadSectionData();
                              } catch (err) {
                                showErr(err);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-white/15 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" /> Clone
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteTarget(proj);
                              setDeleteConfirmName('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-500/30 text-xs text-red-300 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                        <input
                          value={newTableName}
                          onChange={(e) => setNewTableName(e.target.value)}
                          placeholder="table_name"
                          className="h-8 px-2.5 rounded bg-black border border-white/15 text-xs font-mono text-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await cloudFetch(`/api/v1/db/projects/${selectedProjectId}/tables`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  tableName: newTableName,
                                  columns: [
                                    { name: 'id', type: 'text', primaryKey: true, nullable: false },
                                    { name: 'name', type: 'text' },
                                    { name: 'email', type: 'text' },
                                  ],
                                }),
                              });
                              showOk(`Table "${newTableName}" created.`);
                              const r = await cloudFetch<{ tables: any[] }>(
                                `/api/v1/db/projects/${selectedProjectId}/tables`
                              );
                              setTables(r.tables || []);
                            } catch (err) {
                              showErr(err);
                            }
                          }}
                          className="h-8 px-3 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-white cursor-pointer"
                        >
                          + Create table
                        </button>
                        <span className="text-xs text-zinc-500 self-center">
                          Tables: {tables.map((t) => `${t.tableName} (${t.rowCount})`).join(', ') || 'none'}
                        </span>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <label className="text-xs font-mono text-zinc-400">Safe SQL Editor</label>
                        <textarea
                          rows={4}
                          value={sqlText}
                          onChange={(e) => setSqlText(e.target.value)}
                          className="w-full p-3 rounded-lg bg-black border border-white/15 font-mono text-xs text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await cloudFetch(`/api/v1/db/projects/${selectedProjectId}/query`, {
                                method: 'POST',
                                body: JSON.stringify({ sql: sqlText }),
                              });
                              setSqlResult(res);
                              showOk(`${res.command} completed (${res.rowCount} rows, ${res.durationMs}ms).`);
                              const r = await cloudFetch<{ tables: any[] }>(
                                `/api/v1/db/projects/${selectedProjectId}/tables`
                              );
                              setTables(r.tables || []);
                            } catch (err) {
                              showErr(err);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" /> Run query
                        </button>
                        {sqlResult && (
                          <pre className="mt-2 p-3 rounded-lg bg-black border border-white/10 text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-60">
                            {JSON.stringify(sqlResult.rows ?? sqlResult, null, 2)}
                          </pre>
                        )}
                      </div>
                    </>
                  );
                })()
              ) : (
                <p className="text-xs text-zinc-500">Select or create a database project to inspect tables and run SQL.</p>
              )}
            </div>
          </div>

          {deleteTarget && (
            <div className="rounded-xl bg-red-950/20 border border-red-500/35 p-5 space-y-3">
              <p className="text-sm font-medium text-red-200">
                Permanently delete database project &ldquo;{deleteTarget.name}&rdquo;?
              </p>
              <p className="text-xs text-zinc-400">
                All tables and rows inside this project will be deleted permanently. Export or create a backup first if needed.
                Type <span className="font-mono text-white">{deleteTarget.name}</span> to confirm.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={deleteConfirmName}
                  onChange={(e) => setDeleteConfirmName(e.target.value)}
                  placeholder={deleteTarget.name}
                  className="h-9 px-3 rounded-lg bg-black border border-red-500/35 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await cloudFetch(`/api/v1/db/projects/${deleteTarget.id}`, {
                        method: 'DELETE',
                        body: JSON.stringify({ confirmName: deleteConfirmName }),
                      });
                      showOk(`Deleted project "${deleteTarget.name}".`);
                      setDeleteTarget(null);
                      setSelectedProjectId('');
                      await loadSectionData();
                    } catch (err) {
                      showErr(err);
                    }
                  }}
                  className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="h-9 px-3 rounded-lg border border-white/15 text-xs text-zinc-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- STORAGE ---------------- */}
      {section === 'storage' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 flex flex-wrap gap-2">
            <input
              value={newBucketName}
              onChange={(e) => setNewBucketName(e.target.value)}
              placeholder="Bucket name (e.g. app-assets)"
              className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            />
            <select
              value={newBucketVis}
              onChange={(e) => setNewBucketVis(e.target.value as 'private' | 'public_read')}
              className="h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            >
              <option value="private">Private (signed URLs)</option>
              <option value="public_read">Public read</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await cloudFetch<{ bucket: any }>('/api/v1/db/storage/buckets', {
                    method: 'POST',
                    body: JSON.stringify({ name: newBucketName, visibility: newBucketVis }),
                  });
                  setNewBucketName('');
                  showOk(`Bucket "${res.bucket.name}" created.`);
                  await loadSectionData();
                  setSelectedBucketId(res.bucket.id);
                } catch (err) {
                  showErr(err);
                }
              }}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 cursor-pointer"
            >
              Create bucket
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-2">
              <p className="text-xs font-mono uppercase text-zinc-500">Buckets ({buckets.length})</p>
              {buckets.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBucketId(b.id)}
                  className={`w-full text-left p-3 rounded-lg border cursor-pointer ${
                    selectedBucketId === b.id
                      ? 'bg-white/10 border-white/25 text-white'
                      : 'bg-black/40 border-white/8 text-zinc-300'
                  }`}
                >
                  <p className="text-sm font-medium">{b.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {b.visibility} · {b.objectCount} files · {formatBytes(b.totalBytes)}
                  </p>
                </button>
              ))}
            </div>
            <div className="md:col-span-2 rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
              {selectedBucketId ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer hover:bg-zinc-200">
                      <Upload className="w-3.5 h-3.5" /> Upload file
                      <input
                        type="file"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = async () => {
                            const dataUrl = String(reader.result || '');
                            const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
                            try {
                              await cloudFetch(`/api/v1/db/storage/buckets/${selectedBucketId}/objects`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  fileName: file.name,
                                  mimeType: file.type || 'application/octet-stream',
                                  contentBase64: base64,
                                }),
                              });
                              showOk(`Uploaded "${file.name}".`);
                              const r = await cloudFetch<{ objects: any[] }>(
                                `/api/v1/db/storage/buckets/${selectedBucketId}/objects`
                              );
                              setObjects(r.objects || []);
                              await loadSectionData();
                            } catch (err) {
                              showErr(err);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                    </label>
                    <a
                      href={resolveApiUrl(`/api/v1/db/storage/buckets/${selectedBucketId}/export`)}
                      className="inline-flex items-center gap-1.5 text-xs text-zinc-300 border border-white/15 px-3 py-1.5 rounded-lg hover:bg-white/10"
                    >
                      <Download className="w-3.5 h-3.5" /> Export manifest
                    </a>
                  </div>
                  {signedUrlOut && (
                    <div className="p-2.5 rounded-lg bg-black border border-white/15 text-[11px] font-mono text-emerald-300 break-all">
                      Signed URL (5m): <a href={resolveApiUrl(signedUrlOut)} className="underline">{resolveApiUrl(signedUrlOut)}</a>
                    </div>
                  )}
                  <div className="space-y-2">
                    {objects.map((o) => (
                      <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-black/50 border border-white/8">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-white truncate">{o.fileName}</p>
                          <p className="text-[10px] font-mono text-zinc-500">
                            {formatBytes(o.sizeBytes)} · SHA-256: {String(o.checksumSha256).slice(0, 12)}…
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await cloudFetch<{ url: string }>(
                                  `/api/v1/db/storage/objects/${o.id}/signed-url`,
                                  { method: 'POST', body: JSON.stringify({ expiresInSec: 300 }) }
                                );
                                setSignedUrlOut(res.url);
                                showOk('Generated expiring signed URL.');
                              } catch (err) {
                                showErr(err);
                              }
                            }}
                            className="px-2.5 py-1 rounded border border-white/15 text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer"
                          >
                            Signed URL
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await cloudFetch(`/api/v1/db/storage/objects/${o.id}`, { method: 'DELETE' });
                                setObjects((prev) => prev.filter((x) => x.id !== o.id));
                                showOk(`Deleted "${o.fileName}".`);
                              } catch (err) {
                                showErr(err);
                              }
                            }}
                            className="px-2 py-1 rounded border border-red-500/30 text-[11px] text-red-300 hover:bg-red-500/10 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                    {objects.length === 0 && (
                      <p className="text-xs text-zinc-500 py-3">No files uploaded to this bucket yet.</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-zinc-500">Create or select a bucket to manage files.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- REALTIME ---------------- */}
      {section === 'realtime' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 flex flex-wrap gap-2">
            <input
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              placeholder="Channel name (e.g. orders-live)"
              className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await cloudFetch<{ channel: any }>('/api/v1/db/realtime/channels', {
                    method: 'POST',
                    body: JSON.stringify({ name: newChannelName }),
                  });
                  setNewChannelName('');
                  showOk(`Channel "${res.channel.name}" created.`);
                  await loadSectionData();
                  setSelectedChannelId(res.channel.id);
                } catch (err) {
                  showErr(err);
                }
              }}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
            >
              Create channel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-2">
              <p className="text-xs font-mono uppercase text-zinc-500">Channels ({channels.length})</p>
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedChannelId(c.id)}
                  className={`w-full text-left p-3 rounded-lg border cursor-pointer ${
                    selectedChannelId === c.id
                      ? 'bg-white/10 border-white/25 text-white'
                      : 'bg-black/40 border-white/8 text-zinc-300'
                  }`}
                >
                  <p className="text-sm font-medium">{c.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500">{c.eventsPublished} published</p>
                </button>
              ))}
            </div>
            <div className="md:col-span-2 rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
              {selectedChannelId ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (eventSourceRef.current) {
                          eventSourceRef.current.close();
                          eventSourceRef.current = null;
                          setRtConnected(false);
                          return;
                        }
                        const es = new EventSource(
                          resolveApiUrl(`/api/v1/db/realtime/stream?channelId=${encodeURIComponent(selectedChannelId)}`),
                          { withCredentials: true }
                        );
                        es.addEventListener('connected', () => setRtConnected(true));
                        es.addEventListener(rtEventType || 'message', (ev) => {
                          try {
                            const parsed = JSON.parse((ev as MessageEvent).data);
                            setRtEvents((prev) => [parsed, ...prev].slice(0, 30));
                          } catch {
                            // ignore
                          }
                        });
                        es.onerror = () => setRtConnected(false);
                        eventSourceRef.current = es;
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer border ${
                        rtConnected
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                          : 'border-white/15 bg-white/5 text-white'
                      }`}
                    >
                      {rtConnected ? 'Disconnect SSE Stream' : 'Subscribe Live (SSE)'}
                    </button>
                  </div>
                  <div className="space-y-2">
                    <input
                      value={rtEventType}
                      onChange={(e) => setRtEventType(e.target.value)}
                      placeholder="Event type"
                      className="w-full h-8 px-3 rounded bg-black border border-white/15 text-xs font-mono text-white"
                    />
                    <textarea
                      rows={2}
                      value={rtPayloadText}
                      onChange={(e) => setRtPayloadText(e.target.value)}
                      className="w-full p-2.5 rounded bg-black border border-white/15 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const payload = JSON.parse(rtPayloadText || '{}');
                          const out = await cloudFetch<{ event: any; deliveredCount: number }>(
                            `/api/v1/db/realtime/channels/${selectedChannelId}/publish`,
                            { method: 'POST', body: JSON.stringify({ eventType: rtEventType, payload }) }
                          );
                          showOk(`Published event (${out.deliveredCount} live subscribers notified).`);
                          setRtEvents((prev) => [out.event, ...prev].slice(0, 30));
                        } catch (err) {
                          showErr(err);
                        }
                      }}
                      className="h-8 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                    >
                      Publish event
                    </button>
                  </div>
                  <pre className="p-3 rounded-lg bg-black border border-white/10 text-[11px] font-mono text-zinc-300 max-h-56 overflow-auto">
                    {JSON.stringify(rtEvents.slice(0, 10), null, 2)}
                  </pre>
                </>
              ) : (
                <p className="text-xs text-zinc-500">Create or select a Realtime channel.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- EDGE FUNCTIONS ---------------- */}
      {section === 'edge-functions' && (
        <div className="space-y-5">
          <p className="text-xs text-zinc-400 rounded-lg border border-white/10 bg-[#0C0C0F] px-4 py-2.5">
            Local execution runs inside an isolated <code className="text-zinc-200">node:vm</code> sandbox (no{' '}
            <code className="text-zinc-200">fs</code>, <code className="text-zinc-200">require</code>, or{' '}
            <code className="text-zinc-200">process</code>). Env secrets are encrypted with AES-256-GCM and never returned.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-2">
              <div className="flex gap-1.5">
                <input
                  value={fnName}
                  onChange={(e) => setFnName(e.target.value)}
                  placeholder="Function name"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded bg-black border border-white/15 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await cloudFetch<{ function: any }>('/api/v1/db/functions', {
                        method: 'POST',
                        body: JSON.stringify({ name: fnName, codeSource: fnCode }),
                      });
                      setFnName('');
                      showOk(`Deployed "${res.function.name}" v${res.function.version}.`);
                      await loadSectionData();
                      setSelectedFnId(res.function.id);
                    } catch (err) {
                      showErr(err);
                    }
                  }}
                  className="h-8 px-3 rounded bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                >
                  Create
                </button>
              </div>
              {functions.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFnId(f.id)}
                  className={`w-full text-left p-2.5 rounded-lg border cursor-pointer ${
                    selectedFnId === f.id
                      ? 'bg-white/10 border-white/25 text-white'
                      : 'bg-black/40 border-white/8 text-zinc-300'
                  }`}
                >
                  <p className="text-xs font-medium">{f.name} (v{f.version})</p>
                  <p className="text-[10px] font-mono text-zinc-500">
                    {f.invocationsCount} runs · {f.envKeyNames?.length || 0} secrets
                  </p>
                </button>
              ))}
            </div>
            <div className="md:col-span-2 rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
              <textarea
                rows={6}
                value={fnCode}
                onChange={(e) => setFnCode(e.target.value)}
                className="w-full p-3 rounded-lg bg-black border border-white/15 font-mono text-xs text-zinc-100"
              />
              <div className="flex flex-wrap gap-2">
                <input
                  value={fnEnvKey}
                  onChange={(e) => setFnEnvKey(e.target.value)}
                  placeholder="SECRET_KEY"
                  className="h-8 px-2.5 rounded bg-black border border-white/15 text-xs font-mono text-white"
                />
                <input
                  value={fnEnvVal}
                  onChange={(e) => setFnEnvVal(e.target.value)}
                  type="password"
                  placeholder="Secret value (encrypted)"
                  className="h-8 px-2.5 rounded bg-black border border-white/15 text-xs text-white"
                />
                {selectedFnId && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const envVars = fnEnvKey ? { [fnEnvKey]: fnEnvVal } : undefined;
                        await cloudFetch(`/api/v1/db/functions/${selectedFnId}/deploy`, {
                          method: 'POST',
                          body: JSON.stringify({ codeSource: fnCode, envVars }),
                        });
                        setFnEnvKey('');
                        setFnEnvVal('');
                        showOk('Function updated and version incremented.');
                        await loadSectionData();
                      } catch (err) {
                        showErr(err);
                      }
                    }}
                    className="h-8 px-3 rounded-lg bg-white/10 border border-white/15 text-xs text-white cursor-pointer"
                  >
                    Deploy new version
                  </button>
                )}
              </div>
              {selectedFnId && (
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <div className="flex gap-2">
                    <input
                      value={fnInputJson}
                      onChange={(e) => setFnInputJson(e.target.value)}
                      className="flex-1 h-8 px-2.5 rounded bg-black border border-white/15 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const input = JSON.parse(fnInputJson || '{}');
                          const out = await cloudFetch(`/api/v1/db/functions/${selectedFnId}/invoke`, {
                            method: 'POST',
                            body: JSON.stringify({ input }),
                          });
                          setFnOutput(out);
                          showOk(`Executed (${out.log?.status}, ${out.log?.durationMs}ms).`);
                          const l = await cloudFetch<{ logs: any[] }>(`/api/v1/db/functions/${selectedFnId}/logs`);
                          setFnLogs(l.logs || []);
                        } catch (err) {
                          showErr(err);
                        }
                      }}
                      className="h-8 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                    >
                      Run
                    </button>
                  </div>
                  {fnOutput && (
                    <pre className="p-2.5 rounded bg-black border border-white/10 text-[11px] font-mono text-emerald-200 overflow-x-auto">
                      {JSON.stringify(fnOutput, null, 2)}
                    </pre>
                  )}
                  {fnLogs.length > 0 && (
                    <p className="text-[11px] font-mono text-zinc-500">
                      Last log: {fnLogs[0].status} · {fnLogs[0].durationMs}ms · v{fnLogs[0].version}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- VECTOR DB ---------------- */}
      {section === 'vector-db' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 flex flex-wrap gap-2">
            <input
              value={colName}
              onChange={(e) => setColName(e.target.value)}
              placeholder="Collection name (e.g. docs-index)"
              className="flex-1 min-w-[180px] h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            />
            <input
              type="number"
              min={1}
              max={4096}
              value={colDims}
              onChange={(e) => setColDims(Number(e.target.value))}
              className="w-24 h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            />
            <select
              value={colMetric}
              onChange={(e) => setColMetric(e.target.value as 'cosine' | 'dot' | 'euclidean')}
              className="h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
            >
              <option value="cosine">cosine</option>
              <option value="dot">dot</option>
              <option value="euclidean">euclidean</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await cloudFetch<{ collection: any }>('/api/v1/db/vector/collections', {
                    method: 'POST',
                    body: JSON.stringify({ name: colName, dimensions: colDims, metric: colMetric }),
                  });
                  setColName('');
                  showOk(`Collection "${res.collection.name}" created (${res.collection.dimensions}d).`);
                  await loadSectionData();
                  setSelectedColId(res.collection.id);
                } catch (err) {
                  showErr(err);
                }
              }}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
            >
              Create collection
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-2">
              <p className="text-xs font-mono uppercase text-zinc-500">Collections ({collections.length})</p>
              {collections.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedColId(c.id)}
                  className={`w-full text-left p-3 rounded-lg border cursor-pointer ${
                    selectedColId === c.id
                      ? 'bg-white/10 border-white/25 text-white'
                      : 'bg-black/40 border-white/8 text-zinc-300'
                  }`}
                >
                  <p className="text-sm font-medium">{c.name}</p>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {c.dimensions}d · {c.metric} · {c.embeddingCount} vectors
                  </p>
                </button>
              ))}
            </div>
            <div className="md:col-span-2 rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
              {selectedColId ? (
                <>
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-white">Insert Embedding</p>
                    <input
                      value={vecText}
                      onChange={(e) => setVecText(e.target.value)}
                      placeholder="Content text"
                      className="w-full h-8 px-3 rounded bg-black border border-white/15 text-xs text-white"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={vecValues}
                        onChange={(e) => setVecValues(e.target.value)}
                        placeholder="0.8, 0.2, 0.1"
                        className="h-8 px-3 rounded bg-black border border-white/15 text-xs font-mono text-white"
                      />
                      <input
                        value={vecMeta}
                        onChange={(e) => setVecMeta(e.target.value)}
                        placeholder='{"category":"email"}'
                        className="h-8 px-3 rounded bg-black border border-white/15 text-xs font-mono text-white"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const embedding = vecValues.split(',').map((s) => Number(s.trim()));
                          const metadata = JSON.parse(vecMeta || '{}');
                          await cloudFetch(`/api/v1/db/vector/collections/${selectedColId}/embeddings`, {
                            method: 'POST',
                            body: JSON.stringify({ contentText: vecText, embedding, metadata }),
                          });
                          showOk('Embedding stored.');
                          await loadSectionData();
                        } catch (err) {
                          showErr(err);
                        }
                      }}
                      className="h-8 px-3 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                    >
                      Upsert vector
                    </button>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-white/10">
                    <p className="text-xs font-medium text-white">Similarity Search</p>
                    <div className="flex gap-2">
                      <input
                        value={searchValues}
                        onChange={(e) => setSearchValues(e.target.value)}
                        placeholder="Query vector (comma-separated)"
                        className="flex-1 h-8 px-3 rounded bg-black border border-white/15 text-xs font-mono text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const queryEmbedding = searchValues.split(',').map((s) => Number(s.trim()));
                            const res = await cloudFetch<{ matches: any[] }>(
                              `/api/v1/db/vector/collections/${selectedColId}/search`,
                              { method: 'POST', body: JSON.stringify({ queryEmbedding, topK: 5 }) }
                            );
                            setSearchResults(res.matches || []);
                            showOk(`Found ${res.matches?.length || 0} matching vectors.`);
                          } catch (err) {
                            showErr(err);
                          }
                        }}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white/10 border border-white/15 text-xs text-white cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" /> Search
                      </button>
                    </div>
                    {searchResults.length > 0 && (
                      <pre className="p-3 rounded-lg bg-black border border-white/10 text-[11px] font-mono text-zinc-300 overflow-x-auto">
                        {JSON.stringify(searchResults, null, 2)}
                      </pre>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-zinc-500">Create or select a vector collection.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
