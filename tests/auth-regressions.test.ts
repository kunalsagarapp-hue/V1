import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const { createAuthenticatedFetch } = await import('../src/lib/apiClient.ts');
const { SESSION_TOKEN_KEY } = await import('../src/lib/authClient.ts');

describe('authenticatedFetch non-recursive 401 retry regressions', () => {
  it('uses native fetchFn for the first request and preserves method, body, custom headers, and Authorization', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const authFetch = createAuthenticatedFetch({
      fetchFn,
      resolveUrl: (p) => `https://api.varkyro.test${p}`,
      getCurrentUser: () => ({
        getIdToken: async () => 'initial-token-1',
      }),
    });

    const res = await authFetch('/api/v1/emails', {
      method: 'POST',
      headers: { 'X-Custom-Header': 'keep-me' },
      body: JSON.stringify({ to: 'user@example.com' }),
    });

    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.varkyro.test/api/v1/emails');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.body, JSON.stringify({ to: 'user@example.com' }));
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer initial-token-1');
    assert.equal(headers['X-Custom-Header'], 'keep-me');
    assert.equal(headers['Content-Type'], 'application/json');
  });

  it('triggers exactly one forced token refresh on 401 and retries once via native fetchFn', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const refreshCalls: boolean[] = [];

    const fetchFn: typeof fetch = async (input, init) => {
      calls.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      if (calls.length === 1) {
        return new Response(JSON.stringify({ error: 'Token expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const authFetch = createAuthenticatedFetch({
      fetchFn,
      resolveUrl: (p) => `https://api.varkyro.test${p}`,
      getCurrentUser: () => ({
        getIdToken: async (forceRefresh = false) => {
          refreshCalls.push(forceRefresh);
          return forceRefresh ? 'fresh-token-2' : 'stale-token-1';
        },
      }),
    });

    const res = await authFetch('/api/v1/domains', {
      method: 'GET',
      headers: { 'X-Trace': 'abc' },
    });

    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
    assert.deepEqual(refreshCalls, [false, true]);
    assert.equal(calls[0].headers.Authorization, 'Bearer stale-token-1');
    assert.equal(calls[1].headers.Authorization, 'Bearer fresh-token-2');
    assert.equal(calls[1].headers['X-Trace'], 'abc');
  });

  it('returns the second 401 without retrying again or recursing', async () => {
    let fetchCalls = 0;
    let forceRefreshCalls = 0;

    const fetchFn: typeof fetch = async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    };

    const authFetch = createAuthenticatedFetch({
      fetchFn,
      resolveUrl: (p) => p,
      getCurrentUser: () => ({
        getIdToken: async (forceRefresh = false) => {
          if (forceRefresh) forceRefreshCalls += 1;
          return forceRefresh ? 'refreshed-still-bad' : 'initial-bad';
        },
      }),
    });

    const res = await authFetch('/api/v1/auth/session', { method: 'GET' });
    assert.equal(res.status, 401);
    assert.equal(fetchCalls, 2);
    assert.equal(forceRefreshCalls, 1);
  });

  it('allows explicit-token requests (verifyBackendSession pattern) to refresh safely once on 401', async () => {
    const sentAuthHeaders: string[] = [];
    let forceRefreshCalls = 0;

    const fetchFn: typeof fetch = async (_input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      sentAuthHeaders.push(headers.Authorization);
      assert.equal(headers.authorization, undefined);
      if (sentAuthHeaders.length === 1) {
        return new Response(JSON.stringify({ error: 'Expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ authenticated: true }), { status: 200 });
    };

    const authFetch = createAuthenticatedFetch({
      fetchFn,
      resolveUrl: (p) => p,
      getCurrentUser: () => ({
        getIdToken: async (forceRefresh = false) => {
          if (forceRefresh) forceRefreshCalls += 1;
          return 'explicit-refreshed-token';
        },
      }),
    });

    const res = await authFetch(
      '/api/v1/auth/session',
      { method: 'GET', headers: { authorization: 'Bearer lowercase-stale' } },
      'explicit-initial-token'
    );

    assert.equal(res.status, 200);
    assert.equal(forceRefreshCalls, 1);
    assert.deepEqual(sentAuthHeaders, [
      'Bearer explicit-initial-token',
      'Bearer explicit-refreshed-token',
    ]);
  });

  it('does not trigger Firebase token refresh when an API key (vk_) bearer token returns 401', async () => {
    let fetchCalls = 0;
    let refreshCalls = 0;

    const authFetch = createAuthenticatedFetch({
      fetchFn: async () => {
        fetchCalls += 1;
        return new Response(JSON.stringify({ error: 'Invalid key' }), { status: 401 });
      },
      resolveUrl: (p) => p,
      getCurrentUser: () => ({
        getIdToken: async () => {
          refreshCalls += 1;
          return 'should-not-be-used';
        },
      }),
    });

    const res = await authFetch(
      '/api/v1/emails',
      { method: 'GET' },
      'vk_live_test_secret_key'
    );

    assert.equal(res.status, 401);
    assert.equal(fetchCalls, 1);
    assert.equal(refreshCalls, 0);
  });

  it('contains no recursive authenticatedFetch() calls inside createAuthenticatedFetch', () => {
    const source = fs.readFileSync(path.resolve('src/lib/apiClient.ts'), 'utf8');
    const fnStart = source.indexOf('export function createAuthenticatedFetch');
    const fnEnd = source.indexOf('const authenticatedFetch = createAuthenticatedFetch');
    assert.ok(fnStart >= 0 && fnEnd > fnStart);
    const body = source.slice(fnStart, fnEnd);
    assert.equal(body.includes('authenticatedFetch('), false);
    assert.equal((body.match(/deps\.fetchFn\(/g) || []).length, 2);
  });
});

describe('Varkyro native auth hygiene and fetch preservation', () => {
  it('enforces native session token hygiene and zero Firebase dependencies in client auth modules', () => {
    assert.equal(SESSION_TOKEN_KEY, 'varkyro_session_token');
    assert.equal(fs.existsSync(path.resolve('src/lib/firebase.ts')), false);
    assert.equal(fs.existsSync(path.resolve('firebase-applet-config.json')), false);
    const pkg = fs.readFileSync(path.resolve('package.json'), 'utf8');
    assert.equal(pkg.includes('"firebase"'), false);
    assert.equal(pkg.includes('"firebase-admin"'), false);
  });

  it('preserves credentials and AbortSignal on initial and retried native fetch calls', async () => {
    const controller = new AbortController();
    const seen: Array<{ credentials?: RequestCredentials; signal?: AbortSignal | null }> = [];
    const authFetch = createAuthenticatedFetch({
      fetchFn: async (_input, init) => {
        seen.push({ credentials: init?.credentials, signal: init?.signal });
        return seen.length === 1
          ? new Response('expired', { status: 401 })
          : new Response('ok', { status: 200 });
      },
      resolveUrl: (p) => p,
      getCurrentUser: () => ({
        getIdToken: async (force = false) => (force ? 'tok-2' : 'tok-1'),
      }),
    });

    const res = await authFetch('/api/v1/workspace/settings', {
      method: 'PUT',
      credentials: 'include',
      signal: controller.signal,
      body: JSON.stringify({ workspaceName: 'Test' }),
    });
    assert.equal(res.status, 200);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].credentials, 'include');
    assert.equal(seen[1].credentials, 'include');
    assert.equal(seen[0].signal, controller.signal);
    assert.equal(seen[1].signal, controller.signal);
  });
});

describe('Server CORS policy and WhatsApp status monotonicity', async () => {
  process.env.VARKYRO_SKIP_AUTOSTART = 'true';
  const { isOriginAllowed } = await import('../server.ts');
  const { shouldApplyWhatsappStatusUpdate } = await import(
    '../server/providers/whatsappAdapter.ts'
  );

  it('blocks wildcard *.run.app origins in all environments while allowing explicit origins', () => {
    const prodAllowlist = new Set(['https://varkyro.com', 'https://www.varkyro.com']);
    assert.equal(
      isOriginAllowed('https://varkyro.com', { allowlist: prodAllowlist, isProduction: true }),
      true
    );
    assert.equal(
      isOriginAllowed('https://evil-attacker.run.app', {
        allowlist: prodAllowlist,
        isProduction: true,
      }),
      false
    );
    assert.equal(
      isOriginAllowed('http://localhost:3000', { allowlist: prodAllowlist, isProduction: true }),
      false
    );
    assert.equal(
      isOriginAllowed('https://preview-app.run.app', {
        allowlist: prodAllowlist,
        isProduction: false,
      }),
      false
    );
  });

  it('prevents duplicate and out-of-order WhatsApp webhook events from downgrading delivery status', () => {
    assert.equal(shouldApplyWhatsappStatusUpdate('sent', 'delivered'), true);
    assert.equal(shouldApplyWhatsappStatusUpdate('delivered', 'read'), true);
    assert.equal(shouldApplyWhatsappStatusUpdate('delivered', 'sent'), false);
    assert.equal(shouldApplyWhatsappStatusUpdate('delivered', 'failed'), false);
    assert.equal(shouldApplyWhatsappStatusUpdate('read', 'delivered'), false);
    assert.equal(shouldApplyWhatsappStatusUpdate('read', 'failed'), false);
    assert.equal(shouldApplyWhatsappStatusUpdate('sent', 'sent'), false);
    assert.equal(shouldApplyWhatsappStatusUpdate('failed', 'delivered'), true);
  });
});
