import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Boxes,
  CheckCircle2,
  Code2,
  Copy,
  KeyRound,
  Play,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import { authenticatedFetch, resolveApiUrl } from '../../lib/apiClient';
import type { DashboardSection } from '../../lib/types';

type EcosystemSectionKey =
  | 'database-api'
  | 'connectors'
  | 'developer-portal'
  | 'mcp-server'
  | 'backup-restore'
  | 'data-management';

interface Props {
  section: EcosystemSectionKey;
  onNavigateSection: (section: DashboardSection) => void;
}

async function ecoFetch<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await authenticatedFetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

const SDK_SNIPPETS: Record<'email' | 'database', Record<string, string>> = {
  email: {
    'JS / TS': `import fetch from 'node-fetch';\nawait fetch('https://varkyro.com/api/v1/emails', {\n  method: 'POST',\n  headers: { Authorization: 'Bearer vk_live_YOUR_EMAIL_KEY', 'Content-Type': 'application/json' },\n  body: JSON.stringify({ from: 'noreply@yourdomain.com', to: ['user@example.com'], subject: 'Welcome', html: '<p>Hello</p>' })\n});`,
    Python: `import requests\nrequests.post("https://varkyro.com/api/v1/emails",\n  headers={"Authorization": "Bearer vk_live_YOUR_EMAIL_KEY"},\n  json={"from": "noreply@yourdomain.com", "to": ["user@example.com"], "subject": "Welcome", "html": "<p>Hello</p>"})`,
    Go: `// Use EMAIL API key (vk_live_*)\nreq, _ := http.NewRequest("POST", "https://varkyro.com/api/v1/emails", bytes.NewBuffer(body))\nreq.Header.Set("Authorization", "Bearer vk_live_YOUR_EMAIL_KEY")`,
    Java: `// Use EMAIL API key (vk_live_*)\nHttpRequest.newBuilder(URI.create("https://varkyro.com/api/v1/emails"))\n  .header("Authorization", "Bearer vk_live_YOUR_EMAIL_KEY").POST(BodyPublishers.ofString(json)).build();`,
    'REST / cURL': `curl -X POST https://varkyro.com/api/v1/emails \\\n  -H "Authorization: Bearer vk_live_YOUR_EMAIL_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"from":"noreply@yourdomain.com","to":["user@example.com"],"subject":"Hi","html":"<p>Hi</p>"}'`,
    'Next.js': `export async function POST() {\n  const r = await fetch('https://varkyro.com/api/v1/emails', {\n    method: 'POST',\n    headers: { Authorization: \`Bearer \${process.env.VARKYRO_EMAIL_API_KEY}\`, 'Content-Type': 'application/json' },\n    body: JSON.stringify({ from: 'noreply@yourdomain.com', to: ['a@b.com'], subject: 'OTP', html: '<b>123456</b>' }),\n  });\n  return Response.json(await r.json());\n}`,
    Express: `app.post('/notify', async (req, res) => {\n  const r = await fetch('https://varkyro.com/api/v1/emails', {\n    method: 'POST',\n    headers: { Authorization: \`Bearer \${process.env.VARKYRO_EMAIL_API_KEY}\`, 'Content-Type': 'application/json' },\n    body: JSON.stringify(req.body),\n  });\n  res.status(r.status).json(await r.json());\n});`,
  },
  database: {
    'JS / TS': `// Strictly use DATABASE API key (vk_db_live_*)\nawait fetch('https://varkyro.com/api/v1/db/projects', {\n  headers: { Authorization: 'Bearer vk_db_live_YOUR_DB_KEY' }\n});`,
    Python: `import requests\n# Strictly use DATABASE API key (vk_db_live_*)\nr = requests.get("https://varkyro.com/api/v1/db/projects",\n  headers={"Authorization": "Bearer vk_db_live_YOUR_DB_KEY"})`,
    Go: `// Strictly use DATABASE API key (vk_db_live_*)\nreq, _ := http.NewRequest("GET", "https://varkyro.com/api/v1/db/projects", nil)\nreq.Header.Set("Authorization", "Bearer vk_db_live_YOUR_DB_KEY")`,
    Java: `// Strictly use DATABASE API key (vk_db_live_*)\nHttpRequest.newBuilder(URI.create("https://varkyro.com/api/v1/db/projects"))\n  .header("Authorization", "Bearer vk_db_live_YOUR_DB_KEY").GET().build();`,
    'REST / cURL': `curl https://varkyro.com/api/v1/db/projects \\\n  -H "Authorization: Bearer vk_db_live_YOUR_DB_KEY"`,
    'Next.js': `export async function GET() {\n  const r = await fetch('https://varkyro.com/api/v1/db/projects', {\n    headers: { Authorization: \`Bearer \${process.env.VARKYRO_DB_API_KEY}\` }\n  });\n  return Response.json(await r.json());\n}`,
    Express: `app.get('/projects', async (_req, res) => {\n  const r = await fetch('https://varkyro.com/api/v1/db/projects', {\n    headers: { Authorization: \`Bearer \${process.env.VARKYRO_DB_API_KEY}\` }\n  });\n  res.status(r.status).json(await r.json());\n});`,
  },
};

export const DatabaseApiAndPortalSection: React.FC<Props> = ({ section, onNavigateSection }) => {
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Database API Keys
  const [dbKeys, setDbKeys] = useState<any[]>([]);
  const [dbLogs, setDbLogs] = useState<any[]>([]);
  const [usage, setUsage] = useState<any>(null);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyEnv, setNewKeyEnv] = useState<'live' | 'test'>('live');
  const [newKeyScope, setNewKeyScope] = useState<'read' | 'write' | 'admin'>('write');
  const [onceRawKey, setOnceRawKey] = useState('');

  // Connectors
  const [catalog, setCatalog] = useState<any[]>([]);
  const [installations, setInstallations] = useState<any[]>([]);
  const [customConnectors, setCustomConnectors] = useState<any[]>([]);
  const [connectorLogs, setConnectorLogs] = useState<any[]>([]);
  const [connectorSearch, setConnectorSearch] = useState('');
  const [connectorCategory, setConnectorCategory] = useState<'all' | 'ai' | 'developer' | 'productivity'>('all');
  const [connectSecrets, setConnectSecrets] = useState<Record<string, string>>({});
  const [ccName, setCcName] = useState('');
  const [ccUrl, setCcUrl] = useState('');
  const [ccAuthType, setCcAuthType] = useState<'none' | 'api_key' | 'bearer'>('bearer');
  const [ccSecret, setCcSecret] = useState('');

  // Developer Portal
  const [portalSystem, setPortalSystem] = useState<'email' | 'database'>('email');
  const [portalLang, setPortalLang] = useState('JS / TS');

  // MCP Server
  const [mcpTools, setMcpTools] = useState<any[]>([]);
  const [mcpLogs, setMcpLogs] = useState<any[]>([]);
  const [mcpGrants, setMcpGrants] = useState<any[]>([]);
  const [mcpPayload, setMcpPayload] = useState('{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}');
  const [mcpResponse, setMcpResponse] = useState('');

  // Backup & Migration
  const [projects, setProjects] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);
  const [migrations, setMigrations] = useState<any[]>([]);
  const [bkpProjectId, setBkpProjectId] = useState('');
  const [bkpFormat, setBkpFormat] = useState<'json' | 'sql' | 'csv'>('json');
  const [migProvider, setMigProvider] = useState('postgresql');
  const [migHost, setMigHost] = useState('');
  const [migCreds, setMigCreds] = useState('');

  // Data Management / Scheduled Account Deletion
  const [delJob, setDelJob] = useState<any>(null);
  const [delPassword, setDelPassword] = useState('');
  const [delConfirm, setDelConfirm] = useState('');
  const [delGraceHours, setDelGraceHours] = useState(48);

  const ok = (text: string) => setMsg({ kind: 'ok', text });
  const err = (e: unknown) => setMsg({ kind: 'err', text: e instanceof Error ? e.message : String(e) });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (section === 'database-api') {
        const [k, l, u] = await Promise.all([
          ecoFetch<{ keys: any[] }>('/api/v1/db/api-keys'),
          ecoFetch<{ logs: any[] }>('/api/v1/db/api-logs'),
          ecoFetch('/api/v1/db/usage'),
        ]);
        setDbKeys(k.keys || []);
        setDbLogs(l.logs || []);
        setUsage(u);
      } else if (section === 'connectors') {
        const [cat, inst, cLogs] = await Promise.all([
          ecoFetch<{ catalog: any[] }>('/api/v1/db/connectors/catalog'),
          ecoFetch<{ installations: any[]; customConnectors: any[] }>('/api/v1/db/connectors'),
          ecoFetch<{ logs: any[] }>('/api/v1/db/connectors/logs').catch(() => ({ logs: [] })),
        ]);
        setCatalog(cat.catalog || []);
        setInstallations(inst.installations || []);
        setCustomConnectors(inst.customConnectors || []);
        setConnectorLogs(cLogs.logs || []);
      } else if (section === 'mcp-server') {
        const [t, l, g] = await Promise.all([
          ecoFetch<{ tools: any[] }>('/api/v1/mcp/tools'),
          ecoFetch<{ logs: any[] }>('/api/v1/mcp/audit-logs'),
          ecoFetch<{ grants: any[] }>('/api/v1/mcp/oauth/grants'),
        ]);
        setMcpTools(t.tools || []);
        setMcpLogs(l.logs || []);
        setMcpGrants(g.grants || []);
      } else if (section === 'backup-restore') {
        const [p, b, m] = await Promise.all([
          ecoFetch<{ projects: any[] }>('/api/v1/db/projects'),
          ecoFetch<{ backups: any[] }>('/api/v1/db/backups'),
          ecoFetch<{ migrations: any[] }>('/api/v1/db/migrations'),
        ]);
        setProjects(p.projects || []);
        setBackups(b.backups || []);
        setMigrations(m.migrations || []);
        if (p.projects?.length > 0 && !bkpProjectId) setBkpProjectId(p.projects[0].id);
      } else if (section === 'data-management') {
        const d = await ecoFetch<{ job: any }>('/api/v1/account/deletion');
        setDelJob(d.job || null);
      }
    } catch (e) {
      err(e);
    } finally {
      setLoading(false);
    }
  }, [section, bkpProjectId]);

  useEffect(() => {
    setMsg(null);
    void load();
  }, [section]); // eslint-disable-line react-hooks/exhaustive-deps

  const meta: Record<EcosystemSectionKey, { title: string; subtitle: string; icon: React.ReactNode }> = {
    'database-api': {
      title: 'Database API Keys',
      subtitle: 'Strictly separated from Email API keys (prefix vk_db_*). Email keys return 403 here; Database keys return 403 on Email APIs.',
      icon: <KeyRound className="w-5 h-5" />,
    },
    connectors: {
      title: 'VARKYRO Connectors',
      subtitle: 'Bring-your-own encrypted credentials for AI, developer, and productivity integrations, plus SSRF-guarded Custom REST Builder.',
      icon: <Boxes className="w-5 h-5" />,
    },
    'developer-portal': {
      title: 'API Developer Portal',
      subtitle: 'Separated documentation and SDK examples for Email API (vk_live_*) vs Database API (vk_db_live_*).',
      icon: <Code2 className="w-5 h-5" />,
    },
    'mcp-server': {
      title: 'MCP Server (JSON-RPC 2.0)',
      subtitle: 'Authenticated tool server at POST /api/v1/mcp with scoped read/write enforcement and full audit logging.',
      icon: <Terminal className="w-5 h-5" />,
    },
    'backup-restore': {
      title: 'Backup, Restore & Migration',
      subtitle: 'Verified SHA-256 backups, separate tested-restore checks, exports, and validated server-to-server migration bundles.',
      icon: <Archive className="w-5 h-5" />,
    },
    'data-management': {
      title: 'Data & Deletion Control',
      subtitle: 'User-controlled deletion for Email, API keys, Databases, Connectors, and scheduled 24–48h Account Deletion.',
      icon: <Trash2 className="w-5 h-5" />,
    },
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <div className="flex items-center gap-2.5 text-white">
            <span className="p-2 rounded-lg bg-white/8 border border-white/10">{meta[section].icon}</span>
            <h1 className="text-2xl font-semibold tracking-tight">{meta[section].title}</h1>
          </div>
          <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl">{meta[section].subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="p-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs ${
            msg.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* ---------------- DATABASE API ---------------- */}
      {section === 'database-api' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-white">Create Database API Key</h2>
              <button
                type="button"
                onClick={() => onNavigateSection('api-keys')}
                className="text-xs text-zinc-400 hover:text-white underline cursor-pointer"
              >
                Open Email API keys instead
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Key name (e.g. prod-db-worker)"
                className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
              />
              <select
                value={newKeyEnv}
                onChange={(e) => setNewKeyEnv(e.target.value as 'live' | 'test')}
                className="h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
              >
                <option value="live">vk_db_live_</option>
                <option value="test">vk_db_test_</option>
              </select>
              <select
                value={newKeyScope}
                onChange={(e) => setNewKeyScope(e.target.value as 'read' | 'write' | 'admin')}
                className="h-9 px-3 rounded-lg bg-black border border-white/15 text-sm text-white"
              >
                <option value="read">read</option>
                <option value="write">read + write</option>
                <option value="admin">admin</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const scopes = newKeyScope === 'read' ? ['read'] : newKeyScope === 'write' ? ['read', 'write'] : ['read', 'write', 'admin'];
                    const res = await ecoFetch<{ apiKey: string }>('/api/v1/db/api-keys', {
                      method: 'POST',
                      body: JSON.stringify({ name: newKeyName || 'Database Key', environment: newKeyEnv, scopes }),
                    });
                    setOnceRawKey(res.apiKey);
                    setNewKeyName('');
                    ok('Database API key created. Copy it now — it will never be shown again.');
                    await load();
                  } catch (e) {
                    err(e);
                  }
                }}
                className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Create key
              </button>
            </div>
            {onceRawKey && (
              <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-2">
                <code className="text-xs font-mono text-emerald-200 break-all">{onceRawKey}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(onceRawKey);
                    ok('Copied Database API key.');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 text-xs text-white cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
            <p className="text-xs font-mono uppercase text-zinc-500">Active & Revoked Keys ({dbKeys.length})</p>
            {dbKeys.map((k) => (
              <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-black/50 border border-white/8">
                <div>
                  <p className="text-sm text-white font-medium">
                    {k.name}{' '}
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/10 text-zinc-300">
                      {k.status}
                    </span>
                  </p>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {k.prefix}… · scopes: {(k.scopes || []).join(', ')}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  {k.status === 'active' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await ecoFetch(`/api/v1/db/api-keys/${k.id}/revoke`, { method: 'POST' });
                        ok(`Revoked "${k.name}".`);
                        await load();
                      }}
                      className="px-2.5 py-1 rounded border border-amber-500/30 text-[11px] text-amber-200 cursor-pointer"
                    >
                      Revoke
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await ecoFetch(`/api/v1/db/api-keys/${k.id}`, { method: 'DELETE' });
                      ok(`Deleted "${k.name}".`);
                      await load();
                    }}
                    className="px-2.5 py-1 rounded border border-red-500/30 text-[11px] text-red-300 cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
            {dbKeys.length === 0 && <p className="text-xs text-zinc-500 py-2">No Database API keys yet.</p>}
          </div>

          {usage && (
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
              <p className="text-xs font-mono uppercase text-zinc-500">Independent Usage ({usage.periodKey})</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-black/50 border border-white/8">
                  <p className="text-zinc-500">Email Records</p>
                  <p className="text-base font-mono text-white mt-0.5">{usage.liveGauges?.emailRecordsTotal ?? 0}</p>
                </div>
                <div className="p-3 rounded-lg bg-black/50 border border-white/8">
                  <p className="text-zinc-500">Database API Calls</p>
                  <p className="text-base font-mono text-white mt-0.5">{usage.services?.database_api?.total ?? 0}</p>
                </div>
                <div className="p-3 rounded-lg bg-black/50 border border-white/8">
                  <p className="text-zinc-500">Edge Executions</p>
                  <p className="text-base font-mono text-white mt-0.5">{usage.services?.edge_executions?.total ?? 0}</p>
                </div>
                <div className="p-3 rounded-lg bg-black/50 border border-white/8">
                  <p className="text-zinc-500">Vectors Stored</p>
                  <p className="text-base font-mono text-white mt-0.5">{usage.liveGauges?.vectorEmbeddingsCount ?? 0}</p>
                </div>
              </div>
            </div>
          )}

          {dbLogs.length > 0 && (
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
              <p className="text-xs font-mono uppercase text-zinc-500">Recent Database API Logs</p>
              <pre className="p-3 rounded bg-black border border-white/10 text-[11px] font-mono text-zinc-300 max-h-48 overflow-auto">
                {JSON.stringify(dbLogs.slice(0, 10), null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* ---------------- CONNECTORS ---------------- */}
      {section === 'connectors' && (
        <div className="space-y-6">
          {/* Free-First Transparency & Filters */}
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-white">Free-First Centralized Connector Hub</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Connector software is free inside VARKYRO. Third-party API usage, provider free tiers, hosting, and optional paid add-ons are billed separately by each provider.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={connectorSearch}
                  onChange={(e) => setConnectorSearch(e.target.value)}
                  placeholder="Search connectors..."
                  className="h-8 px-2.5 rounded bg-black border border-white/15 text-xs text-white w-44"
                />
                <select
                  value={connectorCategory}
                  onChange={(e) => setConnectorCategory(e.target.value as any)}
                  className="h-8 px-2.5 rounded bg-black border border-white/15 text-xs text-white"
                >
                  <option value="all">All categories</option>
                  <option value="ai">AI</option>
                  <option value="developer">Developer</option>
                  <option value="productivity">Productivity</option>
                </select>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {catalog
              .filter((item) => {
                if (connectorCategory !== 'all' && item.category !== connectorCategory) return false;
                const q = connectorSearch.trim().toLowerCase();
                if (!q) return true;
                return (
                  String(item.name || '').toLowerCase().includes(q) ||
                  String(item.description || '').toLowerCase().includes(q) ||
                  String(item.provider || '').toLowerCase().includes(q)
                );
              })
              .map((item) => {
              const inst = installations.find((x) => x.provider === item.provider);
              const isConnected = inst?.status === 'connected';
              const isError = inst?.status === 'error';
              const isEnabled = inst ? inst.enabled !== false : true;
              const statusLabel = !isEnabled
                ? 'disabled'
                : isConnected
                ? 'connected'
                : isError
                ? 'error'
                : 'awaiting config';
              const costBadge =
                item.costTier === 'byo_paid_api'
                  ? 'BYO Paid API'
                  : item.costTier === 'free_open_standard'
                  ? 'Free Open Standard'
                  : 'Free Tier Available';
              return (
                <div
                  key={item.provider}
                  className={`rounded-xl bg-[#0C0C0F] border p-4 space-y-3 transition-opacity ${
                    isEnabled ? 'border-white/10' : 'border-white/5 opacity-75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-white">{item.name}</p>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/10 text-zinc-400">
                          {costBadge}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5">{item.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                          !isEnabled
                            ? 'border-amber-500/30 text-amber-300'
                            : isConnected
                            ? 'border-emerald-500/30 text-emerald-300'
                            : isError
                            ? 'border-red-500/30 text-red-300'
                            : 'border-white/15 text-zinc-400'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await ecoFetch(`/api/v1/db/connectors/${item.provider}/toggle`, {
                              method: 'POST',
                              body: JSON.stringify({ enabled: !isEnabled }),
                            });
                            ok(`${item.name} plugin ${!isEnabled ? 'enabled' : 'disabled'}.`);
                            await load();
                          } catch (e) {
                            err(e);
                          }
                        }}
                        className="h-6 px-2 rounded border border-white/15 text-[10px] font-medium text-zinc-200 hover:bg-white/10 cursor-pointer"
                      >
                        {isEnabled ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1 text-[10px] text-zinc-500">
                    <p>{item.setupDocsNote}</p>
                    {item.costNote && <p className="text-zinc-400">{item.costNote}</p>}
                    {item.requiredScopes && <p className="font-mono text-zinc-500">Scopes: {item.requiredScopes}</p>}
                    {inst?.lastTestedAtIso && (
                      <p className="font-mono text-zinc-400">
                        Last tested: {new Date(inst.lastTestedAtIso).toLocaleString()} ({inst.lastTestStatus || 'unknown'})
                      </p>
                    )}
                    {inst?.lastError && (
                      <p className="text-red-300 font-mono break-words">Last error: {inst.lastError}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="password"
                      disabled={!isEnabled}
                      value={connectSecrets[item.provider] || ''}
                      onChange={(e) => setConnectSecrets((p) => ({ ...p, [item.provider]: e.target.value }))}
                      placeholder={
                        !isEnabled
                          ? 'Enable plugin to configure'
                          : inst?.credentialHint
                          ? `Saved (${inst.credentialHint})`
                          : 'API key / token (encrypted)'
                      }
                      className="flex-1 min-w-0 h-8 px-2.5 rounded bg-black border border-white/15 text-xs text-white disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={!isEnabled}
                      onClick={async () => {
                        try {
                          await ecoFetch(`/api/v1/db/connectors/${item.provider}/connect`, {
                            method: 'POST',
                            body: JSON.stringify({ secretToken: connectSecrets[item.provider] || '' }),
                          });
                          setConnectSecrets((p) => ({ ...p, [item.provider]: '' }));
                          ok(`Verified and saved encrypted configuration for ${item.name}.`);
                          await load();
                        } catch (e) {
                          err(e);
                          await load();
                        }
                      }}
                      className="h-8 px-3 rounded bg-white text-zinc-950 text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={!isEnabled}
                      onClick={async () => {
                        try {
                          const r = await ecoFetch<{ ok: boolean; message: string }>(
                            `/api/v1/db/connectors/${item.provider}/test`,
                            { method: 'POST', body: JSON.stringify({}) }
                          );
                          r.ok ? ok(`${item.name}: ${r.message}`) : err(`${item.name}: ${r.message}`);
                          await load();
                        } catch (e) {
                          err(e);
                          await load();
                        }
                      }}
                      className="h-8 px-2.5 rounded border border-white/15 text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer disabled:opacity-50"
                    >
                      Test
                    </button>
                    {isConnected && (
                      <button
                        type="button"
                        onClick={async () => {
                          await ecoFetch(`/api/v1/db/connectors/${item.provider}/disconnect`, {
                            method: 'POST',
                            body: JSON.stringify({}),
                          });
                          ok(`Disconnected ${item.name} and wiped stored credentials.`);
                          await load();
                        }}
                        className="h-8 px-2.5 rounded border border-red-500/30 text-[11px] text-red-300 cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
            <h2 className="text-sm font-medium text-white">Custom REST Connector Builder (SSRF-Protected)</h2>
            <p className="text-[11px] text-zinc-400">
              Validates HTTPS endpoints at save time and execution time against DNS rebinding, private networks, loopback addresses, and cloud metadata endpoints.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input value={ccName} onChange={(e) => setCcName(e.target.value)} placeholder="Name" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
              <input value={ccUrl} onChange={(e) => setCcUrl(e.target.value)} placeholder="https://api.example.com" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white sm:col-span-2" />
              <select value={ccAuthType} onChange={(e) => setCcAuthType(e.target.value as any)} className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white">
                <option value="bearer">Bearer</option>
                <option value="api_key">API Key</option>
                <option value="none">None</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <input value={ccSecret} onChange={(e) => setCcSecret(e.target.value)} type="password" placeholder="Secret token (stored AES-256-GCM encrypted)" className="flex-1 h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await ecoFetch('/api/v1/db/custom-connectors', {
                      method: 'POST',
                      body: JSON.stringify({ name: ccName, baseUrl: ccUrl, authType: ccAuthType, secret: ccSecret }),
                    });
                    setCcName('');
                    setCcUrl('');
                    setCcSecret('');
                    ok('Custom connector saved.');
                    await load();
                  } catch (e) {
                    err(e);
                  }
                }}
                className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
              >
                Add connector
              </button>
            </div>
            {customConnectors.length > 0 && (
              <div className="space-y-2 pt-2">
                {customConnectors.map((c) => (
                  <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded bg-black/50 border border-white/8 text-xs">
                    <div className="min-w-0">
                      <span className="text-zinc-200 font-mono break-all">{c.name} → {c.baseUrl}</span>
                      <span className={`ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded border ${c.enabled ? 'border-emerald-500/30 text-emerald-300' : 'border-amber-500/30 text-amber-300'}`}>
                        {c.enabled ? 'enabled' : 'disabled'}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await ecoFetch(`/api/v1/db/custom-connectors/${c.id}/toggle`, {
                              method: 'POST',
                              body: JSON.stringify({ enabled: !c.enabled }),
                            });
                            ok(`${c.name} ${!c.enabled ? 'enabled' : 'disabled'}.`);
                            await load();
                          } catch (e) {
                            err(e);
                          }
                        }}
                        className="px-2 py-1 rounded border border-white/15 text-zinc-200 cursor-pointer"
                      >
                        {c.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        disabled={!c.enabled}
                        onClick={async () => {
                          try {
                            const r = await ecoFetch<{ ok: boolean; message: string }>(`/api/v1/db/custom-connectors/${c.id}/test`, { method: 'POST' });
                            r.ok ? ok(r.message) : err(r.message);
                            await load();
                          } catch (e) {
                            err(e);
                          }
                        }}
                        className="px-2 py-1 rounded border border-white/15 text-zinc-300 cursor-pointer disabled:opacity-50"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await ecoFetch(`/api/v1/db/custom-connectors/${c.id}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="px-2 py-1 rounded border border-red-500/30 text-red-300 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
            <h2 className="text-sm font-medium text-white">Recent Connector Execution Logs (Redacted)</h2>
            {connectorLogs.length === 0 ? (
              <p className="text-xs text-zinc-500">No connector executions recorded yet.</p>
            ) : (
              <pre className="p-3 rounded bg-black border border-white/10 text-[11px] font-mono text-zinc-300 max-h-48 overflow-auto">
                {JSON.stringify(connectorLogs.slice(0, 15), null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* ---------------- DEVELOPER PORTAL ---------------- */}
      {section === 'developer-portal' && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {(['email', 'database'] as const).map((sys) => (
              <button
                key={sys}
                type="button"
                onClick={() => setPortalSystem(sys)}
                className={`px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                  portalSystem === sys
                    ? 'bg-white text-zinc-950 border-white'
                    : 'bg-white/5 text-zinc-300 border-white/15'
                }`}
              >
                {sys === 'email' ? 'Email API (vk_live_*)' : 'Database API (vk_db_live_*)'}
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(SDK_SNIPPETS[portalSystem]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setPortalLang(lang)}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer border ${
                    portalLang === lang ? 'bg-white/15 border-white/30 text-white' : 'border-white/10 text-zinc-400'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
            <pre className="p-4 rounded-lg bg-black border border-white/10 text-xs font-mono text-zinc-200 overflow-x-auto">
              {SDK_SNIPPETS[portalSystem][portalLang]}
            </pre>
            <div className="text-xs text-zinc-400 space-y-1 pt-2 border-t border-white/10">
              <p><strong className="text-white">Strict Auth Separation:</strong> Sending a <code>vk_db_*</code> key to <code>/api/v1/emails</code> or a <code>vk_live_*</code> key to <code>/api/v1/db/*</code> returns HTTP <code>403</code> (<code>wrong_api_system</code>).</p>
              <p><strong className="text-white">Error Codes:</strong> <code>401</code> invalid/revoked key · <code>403</code> insufficient scope or wrong API system · <code>429</code> rate limit exceeded.</p>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- MCP SERVER ---------------- */}
      {section === 'mcp-server' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
            <div className="space-y-1 text-xs font-mono text-zinc-400">
              <p>Primary Remote MCP Endpoint: <code className="text-emerald-300">POST /mcp</code> (official <code>@modelcontextprotocol/sdk</code> Streamable HTTP)</p>
              <p>OAuth 2.1 Discovery: <code>/.well-known/oauth-protected-resource</code> · <code>/.well-known/oauth-authorization-server</code></p>
              <p>Legacy JSON-RPC Endpoint: <code>POST /api/v1/mcp</code> · Architecture Health: <a href={resolveApiUrl('/api/v1/architecture/health')} target="_blank" rel="noreferrer" className="underline text-zinc-200">/api/v1/architecture/health</a></p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {mcpTools.map((t) => (
                <div key={t.name} className="p-2.5 rounded-lg bg-black/50 border border-white/8">
                  <p className="text-xs font-mono text-white">{t.name}</p>
                  <p className="text-[10px] text-zinc-500 mt-0.5">scope: {t.scopeRequired}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
            <p className="text-xs font-mono uppercase text-zinc-500">Connected OAuth 2.1 Grants ({mcpGrants.length})</p>
            {mcpGrants.length === 0 ? (
              <p className="text-xs text-zinc-500">No external AI clients authorized yet. Clients connect via OAuth 2.1 PKCE (S256) with explicit consent.</p>
            ) : (
              mcpGrants.map((g) => (
                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-black/50 border border-white/8 text-xs">
                  <div>
                    <p className="text-white font-medium">{g.clientName}</p>
                    <p className="text-[10px] font-mono text-zinc-500">scopes: {(g.scopes || []).join(', ')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await ecoFetch(`/api/v1/mcp/oauth/grants/${g.id}`, { method: 'DELETE' });
                      ok(`Revoked OAuth grant for ${g.clientName}.`);
                      await load();
                    }}
                    className="px-2.5 py-1 rounded border border-red-500/30 text-[11px] text-red-300 cursor-pointer"
                  >
                    Revoke
                  </button>
                </div>
              ))
            )}
          </div>
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
            <textarea
              rows={4}
              value={mcpPayload}
              onChange={(e) => setMcpPayload(e.target.value)}
              className="w-full p-3 rounded bg-black border border-white/15 font-mono text-xs text-white"
            />
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await ecoFetch('/api/v1/mcp', { method: 'POST', body: mcpPayload });
                  setMcpResponse(JSON.stringify(res, null, 2));
                  ok('Executed MCP JSON-RPC request.');
                  const l = await ecoFetch<{ logs: any[] }>('/api/v1/mcp/audit-logs');
                  setMcpLogs(l.logs || []);
                } catch (e) {
                  err(e);
                }
              }}
              className="inline-flex items-center gap-1.5 h-8 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" /> Execute JSON-RPC
            </button>
            {mcpResponse && (
              <pre className="p-3 rounded bg-black border border-white/10 text-[11px] font-mono text-emerald-200 max-h-60 overflow-auto">
                {mcpResponse}
              </pre>
            )}
          </div>
          {mcpLogs.length > 0 && (
            <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-4">
              <p className="text-xs font-mono uppercase text-zinc-500 mb-2">Audit Log</p>
              <pre className="text-[11px] font-mono text-zinc-300 max-h-48 overflow-auto">
                {JSON.stringify(mcpLogs.slice(0, 12), null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* ---------------- BACKUP & MIGRATE ---------------- */}
      {section === 'backup-restore' && (
        <div className="space-y-5">
          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 flex flex-wrap gap-2">
            <select value={bkpProjectId} onChange={(e) => setBkpProjectId(e.target.value)} className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white flex-1 min-w-[180px]">
              <option value="">Select database project...</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <select value={bkpFormat} onChange={(e) => setBkpFormat(e.target.value as any)} className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white">
              <option value="json">JSON (restorable)</option>
              <option value="sql">SQL</option>
              <option value="csv">CSV</option>
            </select>
            <button
              type="button"
              onClick={async () => {
                try {
                  await ecoFetch('/api/v1/db/backups', {
                    method: 'POST',
                    body: JSON.stringify({ resourceType: 'database_project', resourceId: bkpProjectId, format: bkpFormat }),
                  });
                  ok('Backup created with SHA-256 checksum.');
                  await load();
                } catch (e) {
                  err(e);
                }
              }}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
            >
              Create backup
            </button>
          </div>

          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-2">
            <p className="text-xs font-mono uppercase text-zinc-500">Backups ({backups.length})</p>
            {backups.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-black/50 border border-white/8 text-xs">
                <div>
                  <p className="text-white font-medium">{b.resourceName} ({b.format})</p>
                  <p className="text-[10px] font-mono text-zinc-500">
                    SHA-256: {String(b.checksumSha256).slice(0, 14)}… · restore test:{' '}
                    {b.restoreTestStatus ? (
                      <span className="text-emerald-300 inline-flex items-center gap-0.5"><CheckCircle2 className="w-3 h-3" /> {b.restoreTestStatus}</span>
                    ) : 'untested'}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await ecoFetch(`/api/v1/db/backups/${b.id}/test-restore`, { method: 'POST' });
                        ok('Restore verification passed.');
                        await load();
                      } catch (e) {
                        err(e);
                      }
                    }}
                    className="px-2.5 py-1 rounded border border-emerald-500/30 text-emerald-200 cursor-pointer"
                  >
                    Test restore
                  </button>
                  <a href={resolveApiUrl(`/api/v1/db/backups/${b.id}/download`)} className="px-2.5 py-1 rounded border border-white/15 text-zinc-300">
                    Download
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-[#0C0C0F] border border-white/10 p-5 space-y-3">
            <h2 className="text-sm font-medium text-white">Server-to-Server Migration Bundle</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input value={migProvider} onChange={(e) => setMigProvider(e.target.value)} placeholder="Destination provider" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
              <input value={migHost} onChange={(e) => setMigHost(e.target.value)} placeholder="db.target-host.com" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
              <input value={migCreds} onChange={(e) => setMigCreds(e.target.value)} type="password" placeholder="Optional encrypted destination creds" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  const created = await ecoFetch<{ migration: any }>('/api/v1/db/migrations', {
                    method: 'POST',
                    body: JSON.stringify({
                      sourceProjectId: bkpProjectId,
                      destinationProvider: migProvider,
                      destinationHost: migHost,
                      destinationCredentials: migCreds || undefined,
                    }),
                  });
                  await ecoFetch(`/api/v1/db/migrations/${created.migration.id}/run`, { method: 'POST' });
                  setMigHost('');
                  setMigCreds('');
                  ok('Migration bundle generated and checksum verified.');
                  await load();
                } catch (e) {
                  err(e);
                }
              }}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
            >
              Generate & verify migration
            </button>
            {migrations.length > 0 && (
              <pre className="p-3 rounded bg-black border border-white/10 text-[11px] font-mono text-zinc-300 max-h-48 overflow-auto">
                {JSON.stringify(migrations.slice(0, 5), null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* ---------------- DATA MANAGEMENT ---------------- */}
      {section === 'data-management' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Email & Trash', desc: 'Delete individual/bulk emails or restore from Trash.', target: 'emails' as DashboardSection },
              { label: 'Email API Keys', desc: 'Revoke or delete vk_live_* email keys.', target: 'api-keys' as DashboardSection },
              { label: 'Database API Keys', desc: 'Revoke or delete vk_db_* database keys.', target: 'database-api' as DashboardSection },
              { label: 'Connectors', desc: 'Disconnect and wipe stored third-party tokens.', target: 'connectors' as DashboardSection },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => onNavigateSection(card.target)}
                className="text-left p-4 rounded-xl bg-[#0C0C0F] border border-white/10 hover:border-white/25 transition-colors cursor-pointer"
              >
                <p className="text-sm font-medium text-white">{card.label}</p>
                <p className="text-xs text-zinc-400 mt-1">{card.desc}</p>
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-red-950/15 border border-red-500/30 p-5 space-y-4">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-medium text-white">Scheduled Account Deletion (24–48h Grace Window)</h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Deleting your account schedules a 24–48 hour safety window. You can cancel any time before completion. Once executed, all sessions, API keys, connectors, emails, and Database Cloud resources are permanently removed or anonymized. Legally required billing invoices are retained.
                </p>
              </div>
            </div>

            {delJob?.status === 'scheduled' ? (
              <div className="p-4 rounded-lg bg-black/60 border border-amber-500/30 space-y-2">
                <p className="text-sm text-amber-200 font-medium">
                  Deletion scheduled for {new Date(delJob.scheduledForIso).toLocaleString()}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await ecoFetch('/api/v1/account/deletion/cancel', { method: 'POST' });
                      ok('Scheduled account deletion cancelled.');
                      await load();
                    } catch (e) {
                      err(e);
                    }
                  }}
                  className="h-8 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium cursor-pointer"
                >
                  Cancel scheduled deletion
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select value={delGraceHours} onChange={(e) => setDelGraceHours(Number(e.target.value))} className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white">
                  <option value={24}>24 hour grace window</option>
                  <option value={48}>48 hour grace window</option>
                </select>
                <input value={delPassword} onChange={(e) => setDelPassword(e.target.value)} type="password" placeholder="Re-enter password" className="h-9 px-3 rounded bg-black border border-white/15 text-xs text-white" />
                <input value={delConfirm} onChange={(e) => setDelConfirm(e.target.value)} placeholder="Type DELETE MY ACCOUNT" className="h-9 px-3 rounded bg-black border border-red-500/35 text-xs text-white" />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await ecoFetch('/api/v1/account/deletion/schedule', {
                        method: 'POST',
                        body: JSON.stringify({
                          graceHours: delGraceHours,
                          password: delPassword,
                          confirmation: delConfirm,
                        }),
                      });
                      setDelPassword('');
                      setDelConfirm('');
                      ok('Account deletion scheduled. You may cancel during the grace window.');
                      await load();
                    } catch (e) {
                      err(e);
                    }
                  }}
                  className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium sm:col-span-3 w-fit cursor-pointer"
                >
                  Schedule account deletion
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
