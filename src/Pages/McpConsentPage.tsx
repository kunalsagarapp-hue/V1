import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { authenticatedFetch, resolveApiUrl } from '../lib/apiClient';
import type { UserSession } from '../lib/types';

interface ScopeDetail {
  scope: string;
  accessClass: 'public' | 'private_read' | 'private_write';
  label: string;
  description: string;
}

interface McpConsentPageProps {
  session: UserSession | null;
  onRequireLogin: () => void;
  onBackDashboard: () => void;
}

export const McpConsentPage: React.FC<McpConsentPageProps> = ({
  session,
  onRequireLogin,
  onBackDashboard,
}) => {
  const [params, setParams] = useState<URLSearchParams>(() => new URLSearchParams(window.location.search));
  const [clientName, setClientName] = useState('');
  const [scopeDetails, setScopeDetails] = useState<ScopeDetail[]>([]);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setParams(qs);
    if (!qs.get('client_id')) {
      setError('Missing client_id in OAuth 2.1 authorization request.');
      setLoading(false);
      return;
    }
    fetch(resolveApiUrl(`/oauth/authorize?${qs.toString()}`), {
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data?.error_description || data?.error || 'Invalid authorization request.');
        setClientName(data.client?.clientName || data.client?.clientId || 'MCP Client');
        setScopeDetails(Array.isArray(data.scopeDetails) ? data.scopeDetails : []);
        setSelectedScopes(Array.isArray(data.scopes) ? data.scopes : []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to validate OAuth request.'))
      .finally(() => setLoading(false));
  }, []);

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleApprove = async () => {
    if (!session) {
      onRequireLogin();
      return;
    }
    if (selectedScopes.length === 0) {
      setError('Select at least one permission scope to approve.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const res = await authenticatedFetch('/oauth/authorize/approve', {
        method: 'POST',
        body: JSON.stringify({
          client_id: params.get('client_id'),
          redirect_uri: params.get('redirect_uri'),
          state: params.get('state') || '',
          resource: params.get('resource') || undefined,
          code_challenge: params.get('code_challenge'),
          code_challenge_method: params.get('code_challenge_method'),
          scopes: selectedScopes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error_description || data?.error || 'Approval failed.');
      window.location.assign(data.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant consent.');
      setSubmitting(false);
    }
  };

  const handleDeny = () => {
    const redirectUri = params.get('redirect_uri');
    if (redirectUri) {
      try {
        const u = new URL(redirectUri);
        u.searchParams.set('error', 'access_denied');
        const st = params.get('state');
        if (st) u.searchParams.set('state', st);
        window.location.assign(u.toString());
        return;
      } catch {
        // fallback below
      }
    }
    onBackDashboard();
  };

  return (
    <div className="min-h-screen bg-[#040405] text-white flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl bg-[#0C0C0F] border border-white/15 p-7 space-y-6">
        <div className="flex items-center gap-3">
          <VarkyroMark size={30} variant="dark" withTile />
          <div>
            <h1 className="text-lg font-semibold">Authorize MCP Client</h1>
            <p className="text-xs text-zinc-400">VARKYRO EMAIL · OAuth 2.1 with PKCE (S256)</p>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-zinc-400">Validating authorization request…</p>
        ) : error ? (
          <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
            {error}
          </div>
        ) : (
          <>
            <div className="p-4 rounded-xl bg-black/50 border border-white/10 space-y-1">
              <p className="text-sm text-white font-medium">{clientName}</p>
              <p className="text-xs text-zinc-400">
                requests access to your VARKYRO workspace via <code className="text-zinc-200">/mcp</code>.
              </p>
              {session ? (
                <p className="text-[11px] font-mono text-emerald-300 pt-1">
                  Signed in as {session.email}
                </p>
              ) : (
                <p className="text-[11px] text-amber-300 pt-1">
                  Sign in with your VARKYRO account before granting permissions.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-mono uppercase tracking-wider text-zinc-500">
                Requested Permissions
              </p>
              {scopeDetails.map((s) => (
                <label
                  key={s.scope}
                  className="flex items-start gap-3 p-3 rounded-lg bg-black/40 border border-white/10 cursor-pointer hover:border-white/25"
                >
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(s.scope)}
                    onChange={() => toggleScope(s.scope)}
                    className="mt-1"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white flex items-center gap-2">
                      <span>{s.label}</span>
                      <span className="text-[10px] font-mono text-zinc-400">{s.accessClass}</span>
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">{s.description}</p>
                  </div>
                </label>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px] text-zinc-500">
              <ShieldCheck className="w-4 h-4 shrink-0 text-zinc-400" />
              <span>You can revoke this grant at any time from Dashboard → MCP Server.</span>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {session ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleApprove()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {submitting ? 'Authorizing…' : 'Allow Access'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireLogin}
                  className="flex-1 h-10 px-4 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 cursor-pointer"
                >
                  Sign in to Continue
                </button>
              )}
              <button
                type="button"
                onClick={handleDeny}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-white/15 text-zinc-300 hover:bg-white/10 text-sm cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                Deny
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
