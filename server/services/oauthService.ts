import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import {
  clearCookieHeader,
  completeOrChallengeLogin,
  findOrLinkOAuthUser,
  getAppEnvironment,
  isHttpsRequest,
  parseCookies,
  sendWelcomeEmailOnce,
  setAuthCookies,
  setCookieHeader,
  timingSafeEqualStr,
} from './authService.ts';
import { upsertUserProfile } from '../db/supabaseClient.ts';
import { syncAuthUserToSupabase } from '../db/durableStateRepository.ts';

const OAUTH_NONCE_COOKIE = 'varkyro_oauth_nonce';
const OAUTH_TX_COOKIE = 'varkyro_oauth_tx';
const MAX_PENDING_OAUTH_TRANSACTIONS = 1000;

interface PendingOAuthTransaction {
  provider: 'google' | 'github';
  nonceHash: string;
  codeVerifier: string;
  redirectAfter: string;
  redirectUri: string;
  createdAtMs: number;
  expiresAtMs: number;
}

interface EncryptedOAuthTxPayload {
  state: string;
  provider: 'google' | 'github';
  nonceHash: string;
  codeVerifier: string;
  redirectAfter: string;
  redirectUri: string;
  expiry: number;
}

const oauthGlobals = globalThis as typeof globalThis & {
  __varkyroOAuthPendingTx?: Map<string, PendingOAuthTransaction>;
  __varkyroOAuthConsumedStates?: Map<string, number>;
  __varkyroOAuthEphemeralTxKey?: Buffer;
};
const pendingTransactions = (oauthGlobals.__varkyroOAuthPendingTx ??= new Map());
const consumedStates = (oauthGlobals.__varkyroOAuthConsumedStates ??= new Map());

function hashNonce(nonce: string): string {
  return crypto.createHash('sha256').update(nonce, 'utf8').digest('hex');
}

function getOAuthTxEncryptionKey(): Buffer {
  const configured =
    process.env.AUTH_ENCRYPTION_KEY?.trim() ||
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.API_SIGNING_SECRET?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  if (!oauthGlobals.__varkyroOAuthEphemeralTxKey) {
    oauthGlobals.__varkyroOAuthEphemeralTxKey = crypto.randomBytes(32);
  }
  return oauthGlobals.__varkyroOAuthEphemeralTxKey;
}

function encryptOAuthTxCookie(payload: EncryptedOAuthTxPayload): string {
  const key = getOAuthTxEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptOAuthTxCookie(raw: string): EncryptedOAuthTxPayload | null {
  try {
    const parts = raw.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', getOAuthTxEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(json) as Partial<EncryptedOAuthTxPayload>;
    if (
      typeof parsed.state !== 'string' ||
      (parsed.provider !== 'google' && parsed.provider !== 'github') ||
      typeof parsed.nonceHash !== 'string' ||
      typeof parsed.codeVerifier !== 'string' ||
      typeof parsed.redirectAfter !== 'string' ||
      typeof parsed.redirectUri !== 'string' ||
      typeof parsed.expiry !== 'number'
    ) {
      return null;
    }
    return parsed as EncryptedOAuthTxPayload;
  } catch {
    return null;
  }
}

export function clearPendingOAuthTransactionsForTest(): void {
  pendingTransactions.clear();
}

function prunePendingTransactions(): void {
  const now = Date.now();
  for (const [k, tx] of pendingTransactions.entries()) {
    if (tx.expiresAtMs <= now) {
      pendingTransactions.delete(k);
    }
  }
  for (const [k, exp] of consumedStates.entries()) {
    if (exp <= now) {
      consumedStates.delete(k);
    }
  }
  while (pendingTransactions.size >= MAX_PENDING_OAUTH_TRANSACTIONS) {
    const oldestKey = pendingTransactions.keys().next().value;
    if (!oldestKey) break;
    pendingTransactions.delete(oldestKey);
  }
}

export const GOOGLE_OAUTH_NOT_CONFIGURED_MESSAGE =
  'Google OAuth is not configured. Add your own Google Client ID, Client Secret and callback URL to enable Google sign-in.';
export const GITHUB_OAUTH_NOT_CONFIGURED_MESSAGE =
  'GitHub OAuth is not configured. Add your own GitHub Client ID, Client Secret and callback URL to enable GitHub sign-in.';

const FORBIDDEN_OAUTH_HOST_PATTERNS = [
  '.run.app',
  'run.app',
  'aistudio',
  'ai-studio',
  'firebaseapp.com',
  'web.app',
];

function isForbiddenOAuthHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return FORBIDDEN_OAUTH_HOST_PATTERNS.some((pattern) => {
    if (pattern.startsWith('.')) return lower.endsWith(pattern);
    return lower === pattern || lower.includes(pattern);
  });
}

function getExplicitAppOrigin(): { origin: string; error?: string } {
  const env = getAppEnvironment();
  const envSpecific =
    env === 'production'
      ? process.env.PRODUCTION_APP_URL?.trim()
      : env === 'staging'
      ? process.env.STAGING_APP_URL?.trim()
      : process.env.DEV_APP_URL?.trim();
  const raw = (process.env.APP_URL?.trim() || envSpecific || '').trim();
  if (!raw) {
    return { origin: '', error: 'missing_app_url' };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { origin: '', error: 'invalid_app_url_protocol' };
    }
    if (parsed.hash) {
      return { origin: '', error: 'invalid_app_url_fragment' };
    }
    if (isForbiddenOAuthHost(parsed.hostname)) {
      return { origin: '', error: 'forbidden_app_url_host' };
    }
    return { origin: parsed.origin };
  } catch {
    return { origin: '', error: 'invalid_app_url' };
  }
}

function validateExplicitRedirectUri(
  explicitOverride: string | undefined,
  appOrigin: string
): { redirectUri: string; error?: string } {
  const trimmed = (explicitOverride || '').trim();
  if (!trimmed) {
    return { redirectUri: '', error: 'missing_redirect_uri' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { redirectUri: '', error: 'invalid_redirect_uri_protocol' };
    }
    if (parsed.hash) {
      return { redirectUri: '', error: 'invalid_redirect_uri_fragment' };
    }
    if (isForbiddenOAuthHost(parsed.hostname)) {
      return { redirectUri: '', error: 'forbidden_redirect_uri_host' };
    }
    if (appOrigin && parsed.origin !== appOrigin) {
      return { redirectUri: '', error: 'redirect_uri_origin_mismatch' };
    }
    const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    return { redirectUri: normalized };
  } catch {
    return { redirectUri: '', error: 'invalid_redirect_uri' };
  }
}

function resolveProviderOAuthConfig(provider: 'google' | 'github') {
  const clientId =
    (provider === 'google'
      ? process.env.GOOGLE_CLIENT_ID
      : process.env.GITHUB_CLIENT_ID
    )?.trim() || '';
  const clientSecret =
    (provider === 'google'
      ? process.env.GOOGLE_CLIENT_SECRET
      : process.env.GITHUB_CLIENT_SECRET
    )?.trim() || '';
  const rawRedirect =
    provider === 'google'
      ? process.env.GOOGLE_REDIRECT_URI
      : process.env.GITHUB_REDIRECT_URI;
  const disabledMessage =
    provider === 'google'
      ? GOOGLE_OAUTH_NOT_CONFIGURED_MESSAGE
      : GITHUB_OAUTH_NOT_CONFIGURED_MESSAGE;

  const appCheck = getExplicitAppOrigin();
  const redirectCheck = validateExplicitRedirectUri(rawRedirect, appCheck.origin);

  let reason: string | undefined;
  if (!clientId || !clientSecret) {
    reason = 'missing_credentials';
  } else if (appCheck.error) {
    reason = appCheck.error;
  } else if (redirectCheck.error) {
    reason = redirectCheck.error;
  }

  const configured = Boolean(clientId && clientSecret && appCheck.origin && redirectCheck.redirectUri);
  return {
    configured,
    clientId,
    clientSecret,
    appOrigin: appCheck.origin,
    redirectUri: redirectCheck.redirectUri,
    disabledMessage,
    reason,
  };
}

export function getGoogleOAuthConfig() {
  return resolveProviderOAuthConfig('google');
}

export function getGithubOAuthConfig() {
  return resolveProviderOAuthConfig('github');
}

export function getOAuthProvidersStatus() {
  const google = getGoogleOAuthConfig();
  const github = getGithubOAuthConfig();
  const appCheck = getExplicitAppOrigin();
  return {
    environment: getAppEnvironment(),
    appUrlConfigured: Boolean(appCheck.origin),
    appOrigin: appCheck.origin || null,
    google: {
      configured: google.configured,
      redirectUri: google.configured ? google.redirectUri : null,
      ...(google.configured ? {} : { message: google.disabledMessage, reason: google.reason }),
    },
    github: {
      configured: github.configured,
      redirectUri: github.configured ? github.redirectUri : null,
      ...(github.configured ? {} : { message: github.disabledMessage, reason: github.reason }),
    },
  };
}

function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge };
}

function sanitizeRedirectPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/dashboard';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return '/dashboard';
  }
  return trimmed;
}

export function buildOAuthAuthorizeUrl(
  provider: 'google' | 'github',
  req: Request,
  res: Response,
  options?: { redirectAfter?: string }
): { ok: boolean; url?: string; redirectUri?: string; error?: string; reason?: string } {
  const cfg = provider === 'google' ? getGoogleOAuthConfig() : getGithubOAuthConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      error: cfg.disabledMessage,
      reason: cfg.reason,
    };
  }

  prunePendingTransactions();
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const pkce = generatePkcePair();
  const redirectAfter = sanitizeRedirectPath(options?.redirectAfter);
  const https = isHttpsRequest(req);

  const nonceHash = hashNonce(nonce);
  const createdAtMs = Date.now();
  const expiresAtMs = createdAtMs + 10 * 60 * 1000;

  pendingTransactions.set(state, {
    provider,
    nonceHash,
    codeVerifier: pkce.verifier,
    redirectAfter,
    redirectUri: cfg.redirectUri,
    createdAtMs,
    expiresAtMs,
  });

  const encryptedTxCookie = encryptOAuthTxCookie({
    state,
    provider,
    nonceHash,
    codeVerifier: pkce.verifier,
    redirectAfter,
    redirectUri: cfg.redirectUri,
    expiry: expiresAtMs,
  });

  setCookieHeader(res, OAUTH_NONCE_COOKIE, nonce, {
    maxAgeSec: 600,
    httpOnly: true,
    https,
  });
  setCookieHeader(res, OAUTH_TX_COOKIE, encryptedTxCookie, {
    maxAgeSec: 600,
    httpOnly: true,
    https,
  });

  if (provider === 'google') {
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      redirect_uri: cfg.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
      access_type: 'online',
    });
    return {
      ok: true,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      redirectUri: cfg.redirectUri,
    };
  }

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    scope: 'read:user user:email',
    state,
  });
  return {
    ok: true,
    url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    redirectUri: cfg.redirectUri,
  };
}

function renderOAuthCallbackHtml(payload: {
  ok: boolean;
  provider: 'google' | 'github';
  requires2fa?: boolean;
  pending2faToken?: string;
  user?: Record<string, unknown>;
  error?: string;
  redirectAfter?: string;
}): string {
  const fallbackQuery = payload.requires2fa
    ? `?oauth_status=2fa_required&pending2fa=${encodeURIComponent(payload.pending2faToken || '')}`
    : payload.ok
    ? `?oauth_status=success&provider=${encodeURIComponent(payload.provider)}`
    : `?oauth_error=${encodeURIComponent(payload.error || 'Authentication failed')}`;

  const safePayload = JSON.stringify({
    type: payload.requires2fa
      ? 'OAUTH_2FA_REQUIRED'
      : payload.ok
      ? 'OAUTH_AUTH_SUCCESS'
      : 'OAUTH_AUTH_ERROR',
    provider: payload.provider,
    requires2fa: Boolean(payload.requires2fa),
    pending2faToken: payload.pending2faToken,
    user: payload.user,
    error: payload.error,
    redirectAfter: sanitizeRedirectPath(payload.redirectAfter),
    fallbackQuery,
  }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Varkyro Authentication</title>
  <style>
    body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#040405; color:#f4f4f5; display:flex; align-items:center; justify-content:center; min-height:100vh; }
    .card { border:1px solid rgba(255,255,255,0.12); background:#0c0c0f; padding:24px 28px; border-radius:14px; max-width:380px; text-align:center; }
    h1 { font-size:16px; margin:0 0 8px; }
    p { font-size:13px; color:#a1a1aa; margin:0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${payload.ok ? 'Authentication verified' : 'Authentication failed'}</h1>
    <p>${payload.ok ? 'Completing sign-in and returning to Varkyro...' : 'You can close this window and retry.'}</p>
  </div>
  <script>
    (function () {
      var data = ${safePayload};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage({
            type: data.type,
            provider: data.provider,
            requires2fa: data.requires2fa,
            pending2faToken: data.pending2faToken,
            user: data.user,
            error: data.error,
            redirectAfter: data.redirectAfter
          }, window.location.origin);
          window.close();
          return;
        }
      } catch (e) {}
      setTimeout(function () {
        var targetPath = data.type === 'OAUTH_AUTH_SUCCESS' ? (data.redirectAfter || '/dashboard') : '/auth';
        window.location.replace(targetPath + data.fallbackQuery);
      }, 350);
    })();
  </script>
</body>
</html>`;
}

export async function handleOAuthCallback(
  provider: 'google' | 'github',
  req: Request,
  res: Response,
  options?: {
    fetchFn?: typeof fetch;
    onSuccess?: (uid: string, email: string) => void;
  }
): Promise<void> {
  const https = isHttpsRequest(req);
  const queryError = typeof req.query.error === 'string' ? req.query.error : '';
  const queryErrorDesc =
    typeof req.query.error_description === 'string' ? req.query.error_description : '';
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
  const state = typeof req.query.state === 'string' ? req.query.state.trim() : '';

  const fail = (statusCode: number, message: string) => {
    clearCookieHeader(res, OAUTH_NONCE_COOKIE, https);
    clearCookieHeader(res, OAUTH_TX_COOKIE, https);
    res
      .status(statusCode)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(renderOAuthCallbackHtml({ ok: false, provider, error: message }));
  };

  if (queryError) {
    fail(400, queryErrorDesc || `OAuth provider denied request (${queryError}).`);
    return;
  }
  if (!code || !state) {
    fail(400, 'Missing authorization code or OAuth state.');
    return;
  }

  prunePendingTransactions();
  if (consumedStates.has(state)) {
    fail(400, 'OAuth state has already been consumed. Please restart sign-in.');
    return;
  }

  const cookies = parseCookies(req);
  let tx = pendingTransactions.get(state);
  pendingTransactions.delete(state);
  if (!tx) {
    const rawTxCookie = cookies[OAUTH_TX_COOKIE] || '';
    const cookieTx = rawTxCookie ? decryptOAuthTxCookie(rawTxCookie) : null;
    if (cookieTx && cookieTx.state === state) {
      tx = {
        provider: cookieTx.provider,
        nonceHash: cookieTx.nonceHash,
        codeVerifier: cookieTx.codeVerifier,
        redirectAfter: cookieTx.redirectAfter,
        redirectUri: cookieTx.redirectUri,
        createdAtMs: cookieTx.expiry - 10 * 60 * 1000,
        expiresAtMs: cookieTx.expiry,
      };
    }
  }

  if (!tx || tx.provider !== provider || tx.expiresAtMs <= Date.now()) {
    fail(400, 'OAuth state is invalid or expired. Please restart sign-in.');
    return;
  }

  const cookieNonce = cookies[OAUTH_NONCE_COOKIE] || '';
  if (!cookieNonce || !timingSafeEqualStr(hashNonce(cookieNonce), tx.nonceHash)) {
    fail(403, 'OAuth CSRF browser nonce mismatch.');
    return;
  }

  consumedStates.set(state, tx.expiresAtMs);
  clearCookieHeader(res, OAUTH_NONCE_COOKIE, https);
  clearCookieHeader(res, OAUTH_TX_COOKIE, https);
  const fetchImpl = options?.fetchFn || globalThis.fetch;

  try {
    let profile: {
      subject: string;
      email: string;
      emailVerified: boolean;
      displayName?: string;
      picture?: string;
    };

    if (provider === 'google') {
      const cfg = getGoogleOAuthConfig();
      if (!cfg.configured) {
        fail(503, cfg.disabledMessage);
        return;
      }
      const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          code_verifier: tx.codeVerifier,
          grant_type: 'authorization_code',
          redirect_uri: tx.redirectUri || cfg.redirectUri,
        }).toString(),
      });
      if (!tokenRes.ok) {
        fail(400, `Google token exchange failed (HTTP ${tokenRes.status}).`);
        return;
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        fail(400, 'Google did not issue an access token.');
        return;
      }
      const userInfoRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!userInfoRes.ok) {
        fail(400, 'Failed to fetch verified Google profile.');
        return;
      }
      const userInfo = (await userInfoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      profile = {
        subject: String(userInfo.sub || ''),
        email: String(userInfo.email || '').toLowerCase(),
        emailVerified: Boolean(userInfo.email_verified),
        displayName: userInfo.name,
        picture: userInfo.picture,
      };
    } else {
      const cfg = getGithubOAuthConfig();
      if (!cfg.configured) {
        fail(503, cfg.disabledMessage);
        return;
      }
      const tokenRes = await fetchImpl('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: tx.redirectUri || cfg.redirectUri,
        }).toString(),
      });
      if (!tokenRes.ok) {
        fail(400, `GitHub token exchange failed (HTTP ${tokenRes.status}).`);
        return;
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string; error?: string };
      if (!tokenJson.access_token) {
        fail(400, tokenJson.error || 'GitHub did not issue an access token.');
        return;
      }
      const ghHeaders = {
        Authorization: `Bearer ${tokenJson.access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Varkyro-Email-Platform',
      };
      const [ghUserRes, ghEmailsRes] = await Promise.all([
        fetchImpl('https://api.github.com/user', { headers: ghHeaders }),
        fetchImpl('https://api.github.com/user/emails', { headers: ghHeaders }),
      ]);
      if (!ghUserRes.ok) {
        fail(400, 'Failed to fetch GitHub profile.');
        return;
      }
      const ghUser = (await ghUserRes.json()) as {
        id?: number | string;
        login?: string;
        name?: string;
        email?: string | null;
        avatar_url?: string;
      };
      let primaryEmail = '';
      let verified = false;
      if (ghEmailsRes.ok) {
        const emailList = (await ghEmailsRes.json()) as Array<{
          email: string;
          primary: boolean;
          verified: boolean;
        }>;
        const primaryVerified = emailList.find((e) => e.primary && e.verified);
        const anyVerified = emailList.find((e) => e.verified);
        const chosen = primaryVerified || anyVerified;
        if (chosen) {
          primaryEmail = chosen.email.toLowerCase();
          verified = Boolean(chosen.verified);
        }
      }
      if (!primaryEmail && ghUser.email) {
        primaryEmail = ghUser.email.toLowerCase();
      }
      profile = {
        subject: String(ghUser.id || ''),
        email: primaryEmail,
        emailVerified: verified,
        displayName: ghUser.name || ghUser.login,
        picture: ghUser.avatar_url,
      };
    }

    const linked = findOrLinkOAuthUser({
      provider,
      ...profile,
    });
    if (!linked.ok || !linked.user) {
      fail(linked.statusCode || 403, linked.error || 'OAuth authentication failed.');
      return;
    }

    const loginOutcome = completeOrChallengeLogin(linked.user, req, provider);
    if (!loginOutcome.ok) {
      fail(429, loginOutcome.error);
      return;
    }

    if (loginOutcome.requires2fa) {
      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          renderOAuthCallbackHtml({
            ok: true,
            requires2fa: true,
            provider,
            pending2faToken: loginOutcome.pending2faToken,
            redirectAfter: tx.redirectAfter,
          })
        );
      return;
    }

    const { sessionToken, refreshToken } = loginOutcome;
    setAuthCookies(res, { sessionToken, refreshToken }, req);

    void upsertUserProfile({
      uid: linked.user.uid,
      email: linked.user.email,
      displayName: linked.user.displayName,
      provider,
      workspaceName: linked.user.workspaceName,
    });
    void syncAuthUserToSupabase(linked.user);
    if (linked.isNew) {
      void sendWelcomeEmailOnce(linked.user);
    }

    options?.onSuccess?.(linked.user.uid, linked.user.email);

    res
      .status(200)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send(
        renderOAuthCallbackHtml({
          ok: true,
          provider,
          user: {
            uid: linked.user.uid,
            email: linked.user.email,
            displayName: linked.user.displayName,
            workspaceName: linked.user.workspaceName,
            authProvider: linked.user.authProvider,
            picture: linked.user.picture,
            emailVerified: linked.user.emailVerified,
            totpEnabled: linked.user.totpEnabled,
          },
          redirectAfter: tx.redirectAfter,
        })
      );
  } catch (err) {
    fail(500, err instanceof Error ? err.message : 'Unexpected OAuth exchange failure.');
  }
}
