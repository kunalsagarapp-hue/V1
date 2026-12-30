import type { AuthProviderType, UserSession } from './types';

export const SESSION_TOKEN_KEY = 'varkyro_session_token';
const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'users.noreply.github.com',
]);

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || '').replace(/\/$/, '');

function authEndpoint(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export interface BuildVersionInfo {
  version: string;
  commit: string;
  buildTime: string;
}

export function getBuildVersionInfo(): BuildVersionInfo {
  return {
    version:
      typeof __VARKYRO_BUILD_VERSION__ !== 'undefined' ? __VARKYRO_BUILD_VERSION__ : '1.0.0',
    commit:
      typeof __VARKYRO_BUILD_COMMIT__ !== 'undefined' ? __VARKYRO_BUILD_COMMIT__ : 'local',
    buildTime: typeof __VARKYRO_BUILD_TIME__ !== 'undefined' ? __VARKYRO_BUILD_TIME__ : '',
  };
}

export function getCsrfTokenFromCookie(): string {
  if (typeof document === 'undefined' || !document.cookie) return '';
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === 'varkyro_csrf') {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return '';
}

function purgeLegacyStorageTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getStoredSessionToken(): string {
  // Browser authentication relies exclusively on HttpOnly cookies.
  // Never store or read session tokens from localStorage or sessionStorage.
  purgeLegacyStorageTokens();
  return '';
}

export function setStoredSessionToken(_token: string | null): void {
  // Intentionally a no-op for storage: tokens must never enter localStorage/sessionStorage.
  purgeLegacyStorageTokens();
}

export function clearStoredSessionToken(): void {
  purgeLegacyStorageTokens();
}

export function getAuthHeaders(explicitToken?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const csrf = getCsrfTokenFromCookie();
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }
  // Explicit tokens are only used for programmatic API-key (vk_*) requests.
  if (explicitToken && explicitToken.startsWith('vk_')) {
    headers.Authorization = `Bearer ${explicitToken}`;
  } else if (explicitToken && !explicitToken.startsWith('vk_')) {
    headers.Authorization = `Bearer ${explicitToken}`;
  }
  return headers;
}

let inFlightRefreshPromise: Promise<boolean> | null = null;

export async function refreshAuthSession(): Promise<boolean> {
  if (inFlightRefreshPromise) return inFlightRefreshPromise;
  inFlightRefreshPromise = (async () => {
    try {
      const res = await fetch(authEndpoint('/api/v1/auth/refresh'), {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      inFlightRefreshPromise = null;
    }
  })();
  return inFlightRefreshPromise;
}

function deriveWorkspaceName(email: string, explicitWorkspace?: string): string {
  if (explicitWorkspace && explicitWorkspace.trim()) return explicitWorkspace.trim();
  const domainPart = email.includes('@') ? email.split('@')[1].toLowerCase() : '';
  const handle =
    (email.split('@')[0] || 'workspace').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'workspace';
  return domainPart && !PERSONAL_EMAIL_DOMAINS.has(domainPart) ? domainPart : `${handle}.app`;
}

export function normalizeProvider(raw?: string): AuthProviderType {
  if (raw === 'google' || raw === 'google.com') return 'google';
  if (raw === 'github' || raw === 'github.com') return 'github';
  return 'email';
}

export interface RawServerAuthUser {
  uid: string;
  email: string;
  displayName?: string;
  name?: string;
  workspaceName?: string;
  authProvider?: string;
  provider?: string;
  picture?: string;
  emailVerified?: boolean;
  totpEnabled?: boolean;
  hasPassword?: boolean;
  isAdmin?: boolean;
  role?: 'admin' | 'member';
  createdAtIso?: string;
}

export function buildUserSessionFromServerUser(
  raw: RawServerAuthUser,
  existingWorkspaceName?: string
): UserSession {
  const email = String(raw.email || '').trim().toLowerCase();
  const provider = normalizeProvider(raw.authProvider || raw.provider);
  const displayName = String(
    raw.displayName || raw.name || email.split('@')[0] || 'Developer'
  ).trim();

  return {
    uid: String(raw.uid),
    email,
    displayName,
    photoURL: raw.picture || null,
    emailVerified: Boolean(raw.emailVerified),
    workspaceName: deriveWorkspaceName(email, raw.workspaceName || existingWorkspaceName),
    provider,
    mode: 'varkyro',
    createdAtIso: raw.createdAtIso || new Date().toISOString(),
    isAdmin: Boolean(raw.isAdmin),
    totpEnabled: Boolean(raw.totpEnabled),
    hasPassword: Boolean(raw.hasPassword),
  };
}

export interface OAuthProviderStatusItem {
  configured: boolean;
  redirectUri: string | null;
  message?: string;
  reason?: string;
}

export interface OAuthProvidersStatus {
  environment?: 'development' | 'staging' | 'production';
  appUrlConfigured?: boolean;
  appOrigin?: string | null;
  google: OAuthProviderStatusItem;
  github: OAuthProviderStatusItem;
}

export async function fetchOAuthProviders(): Promise<OAuthProvidersStatus | null> {
  try {
    const res = await fetch(authEndpoint('/api/v1/auth/oauth/providers'));
    if (!res.ok) return null;
    return (await res.json()) as OAuthProvidersStatus;
  } catch {
    return null;
  }
}

export async function startOAuthLogin(
  provider: 'google' | 'github',
  redirectAfter = '/dashboard'
): Promise<{ session?: UserSession; redirected?: boolean }> {
  const res = await fetch(
    authEndpoint(
      `/api/v1/auth/oauth/${provider}/url?redirect=${encodeURIComponent(redirectAfter)}`
    ),
    { credentials: 'include' }
  );
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    redirectUri?: string;
    error?: string;
  };
  if (!res.ok || !data.url) {
    throw new Error(
      data.error || `${provider === 'google' ? 'Google' : 'GitHub'} OAuth is not configured.`
    );
  }

  const width = 520;
  const height = 640;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
  const popup = window.open(
    data.url,
    `varkyro_oauth_${provider}`,
    `width=${width},height=${height},left=${left},top=${top},popup=yes`
  );

  if (!popup) {
    // Popup blocked: direct top-frame navigation when not inside an iframe
    if (window.self === window.top) {
      window.location.assign(data.url);
      return { redirected: true };
    }
    throw new Error(
      'Popup blocked by browser. Allow popups for Varkyro or open the app in a dedicated tab to sign in.'
    );
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.removeEventListener('message', handleMessage);
      window.clearInterval(closePoll);
      window.clearTimeout(timeoutId);
    };

    const handleMessage = (evt: MessageEvent) => {
      if (evt.origin !== window.location.origin) return;
      if (popup && evt.source && evt.source !== popup) return;
      const msg = evt.data as {
        type?: string;
        provider?: string;
        requires2fa?: boolean;
        pending2faToken?: string;
        sessionToken?: string;
        user?: RawServerAuthUser;
        error?: string;
      } | null;
      if (
        !msg ||
        (msg.type !== 'OAUTH_AUTH_SUCCESS' &&
          msg.type !== 'OAUTH_AUTH_ERROR' &&
          msg.type !== 'OAUTH_2FA_REQUIRED')
      ) {
        return;
      }
      settled = true;
      cleanup();
      if (msg.type === 'OAUTH_2FA_REQUIRED' && msg.pending2faToken) {
        const err = new Error('Two-factor authentication code required to complete OAuth sign-in.') as Error & {
          requires2fa?: boolean;
          pending2faToken?: string;
        };
        err.requires2fa = true;
        err.pending2faToken = msg.pending2faToken;
        reject(err);
        return;
      }
      if (msg.type === 'OAUTH_AUTH_ERROR') {
        reject(new Error(msg.error || 'OAuth authentication failed.'));
        return;
      }
      clearStoredSessionToken();
      try {
        localStorage.setItem('varkyro_last_provider', provider);
      } catch {
        // ignore
      }
      if (msg.user) {
        resolve({ session: buildUserSessionFromServerUser(msg.user) });
      } else {
        void fetchCurrentSession()
          .then((sess) => {
            if (sess) resolve({ session: sess });
            else reject(new Error('OAuth succeeded but session could not be loaded.'));
          })
          .catch(reject);
      }
    };

    const closePoll = window.setInterval(() => {
      if (!settled && popup.closed) {
        settled = true;
        cleanup();
        // Verify in case cookie session succeeded right as popup closed
        void fetchCurrentSession().then((sess) => {
          if (sess) resolve({ session: sess });
          else reject(new Error(`${provider === 'google' ? 'Google' : 'GitHub'} sign-in window closed before completion.`));
        });
      }
    }, 500);

    const timeoutId = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('OAuth sign-in timed out. Please try again.'));
      }
    }, 180_000);

    window.addEventListener('message', handleMessage);
  });
}

export async function fetchCurrentSession(explicitToken?: string): Promise<UserSession | null> {
  purgeLegacyStorageTokens();
  const headers: Record<string, string> = {};
  if (explicitToken) headers.Authorization = `Bearer ${explicitToken}`;

  let res = await fetch(authEndpoint('/api/v1/auth/session'), {
    method: 'GET',
    credentials: 'include',
    headers,
  });

  if (res.status === 401 && !explicitToken) {
    const refreshed = await refreshAuthSession();
    if (refreshed) {
      res = await fetch(authEndpoint('/api/v1/auth/session'), {
        method: 'GET',
        credentials: 'include',
        headers,
      });
    }
  }

  if (res.status === 401 || res.status === 403) {
    if (!explicitToken) clearStoredSessionToken();
    return null;
  }
  if (!res.ok) {
    return null;
  }
  const data = (await res.json()) as {
    authenticated: boolean;
    workspaceUid: string;
    email?: string;
    name?: string;
    workspaceName?: string;
    picture?: string;
    provider?: string;
    emailVerified?: boolean;
    totpEnabled?: boolean;
    hasPassword?: boolean;
    isAdmin?: boolean;
  };
  if (!data.authenticated || !data.workspaceUid) {
    return null;
  }
  return buildUserSessionFromServerUser({
    uid: data.workspaceUid,
    email: data.email || '',
    displayName: data.name,
    workspaceName: data.workspaceName,
    provider: data.provider,
    picture: data.picture,
    emailVerified: data.emailVerified,
    totpEnabled: data.totpEnabled,
    hasPassword: data.hasPassword,
    isAdmin: data.isAdmin,
  });
}

export async function registerWithEmail(payload: {
  email: string;
  password: string;
  displayName?: string;
  workspaceName?: string;
}): Promise<{ session: UserSession; verificationSent: boolean }> {
  const res = await fetch(authEndpoint('/api/v1/auth/register'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sessionToken?: string;
    user?: RawServerAuthUser;
    verificationSent?: boolean;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Registration failed.');
  }
  clearStoredSessionToken();
  try {
    localStorage.removeItem('varkyro_last_provider');
  } catch {
    // ignore
  }
  return {
    session: buildUserSessionFromServerUser(data.user),
    verificationSent: Boolean(data.verificationSent),
  };
}

export type EmailLoginOutcome =
  | { requires2fa: true; pending2faToken: string; message: string }
  | { requires2fa: false; session: UserSession };

export async function loginWithEmail(payload: {
  email: string;
  password: string;
}): Promise<EmailLoginOutcome> {
  const res = await fetch(authEndpoint('/api/v1/auth/login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requires2fa?: boolean;
    pending2faToken?: string;
    message?: string;
    sessionToken?: string;
    user?: RawServerAuthUser;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Invalid email or password.');
  }
  if (data.requires2fa && data.pending2faToken) {
    return {
      requires2fa: true,
      pending2faToken: data.pending2faToken,
      message: data.message || 'Enter your 6-digit authenticator code or backup code.',
    };
  }
  if (!data.user) {
    throw new Error('Authentication succeeded without a valid user profile.');
  }
  clearStoredSessionToken();
  return {
    requires2fa: false,
    session: buildUserSessionFromServerUser(data.user),
  };
}

export async function verify2faLogin(payload: {
  pending2faToken: string;
  code: string;
}): Promise<{ session: UserSession; usedBackupCode?: boolean }> {
  const res = await fetch(authEndpoint('/api/v1/auth/2fa/verify-login'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sessionToken?: string;
    user?: RawServerAuthUser;
    usedBackupCode?: boolean;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Invalid 2FA verification code.');
  }
  clearStoredSessionToken();
  return {
    session: buildUserSessionFromServerUser(data.user),
    usedBackupCode: Boolean(data.usedBackupCode),
  };
}

export async function requestEmailOtpLogin(email: string): Promise<{ sent: boolean; message: string }> {
  const res = await fetch(authEndpoint('/api/v1/auth/login/otp/request'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to send login OTP.');
  }
  return {
    sent: Boolean(data.sent),
    message: data.message || 'Check your inbox for your 6-digit login code.',
  };
}

export async function verifyEmailOtpLogin(
  email: string,
  code: string
): Promise<EmailLoginOutcome> {
  const res = await fetch(authEndpoint('/api/v1/auth/login/otp/verify'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, code }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    requires2fa?: boolean;
    pending2faToken?: string;
    message?: string;
    sessionToken?: string;
    user?: RawServerAuthUser;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Invalid or expired OTP code.');
  }
  if (data.requires2fa && data.pending2faToken) {
    return {
      requires2fa: true,
      pending2faToken: data.pending2faToken,
      message: data.message || 'Enter your 6-digit authenticator code or backup code.',
    };
  }
  if (!data.user) {
    throw new Error(data.error || 'Invalid or expired OTP code.');
  }
  clearStoredSessionToken();
  return {
    requires2fa: false,
    session: buildUserSessionFromServerUser(data.user),
  };
}

export async function requestEmailVerification(): Promise<{ sent: boolean; dispatched: boolean }> {
  const res = await fetch(authEndpoint('/api/v1/auth/verify-email/request'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    dispatched?: boolean;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Unable to send verification code.');
  return { sent: Boolean(data.sent), dispatched: Boolean(data.dispatched) };
}

export async function confirmEmailVerification(payload: {
  token: string;
  email?: string;
}): Promise<{ verified: boolean; user?: UserSession }> {
  const res = await fetch(authEndpoint('/api/v1/auth/verify-email/confirm'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    verified?: boolean;
    user?: RawServerAuthUser;
    error?: string;
  };
  if (!res.ok || !data.verified) {
    throw new Error(data.error || 'Verification failed.');
  }
  return {
    verified: true,
    user: data.user ? buildUserSessionFromServerUser(data.user) : undefined,
  };
}

export async function requestForgotPassword(email: string): Promise<{ sent: boolean; message: string }> {
  const res = await fetch(authEndpoint('/api/v1/auth/forgot-password'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Unable to dispatch password reset.');
  return {
    sent: Boolean(data.sent),
    message: data.message || 'Password reset instructions dispatched.',
  };
}

export async function resetPasswordWithToken(payload: {
  token: string;
  newPassword: string;
}): Promise<{ reset: boolean; message: string }> {
  const res = await fetch(authEndpoint('/api/v1/auth/reset-password'), {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    reset?: boolean;
    message?: string;
    error?: string;
  };
  if (!res.ok || !data.reset) {
    throw new Error(data.error || 'Unable to reset password.');
  }
  clearStoredSessionToken();
  return {
    reset: true,
    message: data.message || 'Password updated cleanly.',
  };
}

export async function changePassword(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<void> {
  const res = await fetch(authEndpoint('/api/v1/auth/change-password'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { changed?: boolean; error?: string };
  if (!res.ok) throw new Error(data.error || 'Failed to change password.');
}

export async function logoutSession(): Promise<void> {
  try {
    await fetch(authEndpoint('/api/v1/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
  } catch {
    // always clear client state
  } finally {
    clearStoredSessionToken();
  }
}

export async function logoutAllSessions(): Promise<{ revokedCount: number }> {
  const res = await fetch(authEndpoint('/api/v1/auth/logout-all'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as { revokedCount?: number; error?: string };
  clearStoredSessionToken();
  if (!res.ok) throw new Error(data.error || 'Failed to revoke all sessions.');
  return { revokedCount: Number(data.revokedCount || 0) };
}

export interface ActiveSessionRecord {
  id: string;
  provider: string;
  userAgent?: string;
  ip?: string;
  createdAtIso: string;
  lastActiveAtIso: string;
  expiresAtIso: string;
  current?: boolean;
}

export async function listActiveSessions(): Promise<ActiveSessionRecord[]> {
  const res = await fetch(authEndpoint('/api/v1/auth/sessions'), {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { sessions?: ActiveSessionRecord[] };
  return data.sessions || [];
}

export async function revokeActiveSession(sessionId: string): Promise<void> {
  const res = await fetch(authEndpoint(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Unable to revoke session' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to revoke session.');
  }
}

export async function setupTotp2fa(): Promise<{ secret: string; otpauthUrl: string }> {
  const res = await fetch(authEndpoint('/api/v1/auth/2fa/totp/setup'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    secret?: string;
    otpauthUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.secret || !data.otpauthUrl) {
    throw new Error(data.error || 'Unable to initialize 2FA setup.');
  }
  return { secret: data.secret, otpauthUrl: data.otpauthUrl };
}

export async function enableTotp2fa(code: string): Promise<{ backupCodes: string[] }> {
  const res = await fetch(authEndpoint('/api/v1/auth/2fa/totp/enable'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify({ code }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    totpEnabled?: boolean;
    backupCodes?: string[];
    error?: string;
  };
  if (!res.ok || !data.totpEnabled) {
    throw new Error(data.error || 'Invalid authenticator verification code.');
  }
  return { backupCodes: data.backupCodes || [] };
}

export async function disableTotp2fa(payload: {
  password?: string;
  code: string;
}): Promise<void> {
  const res = await fetch(authEndpoint('/api/v1/auth/2fa/totp/disable'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || 'Unable to disable 2FA.');
}

export async function regenerateBackupCodes(): Promise<{ backupCodes: string[] }> {
  const res = await fetch(authEndpoint('/api/v1/auth/2fa/backup-codes/regenerate'), {
    method: 'POST',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    backupCodes?: string[];
    error?: string;
  };
  if (!res.ok) throw new Error(data.error || 'Unable to regenerate backup codes.');
  return { backupCodes: data.backupCodes || [] };
}

export async function updateProfileApi(payload: {
  displayName?: string;
  workspaceName?: string;
}): Promise<UserSession | null> {
  const res = await fetch(authEndpoint('/api/v1/profile'), {
    method: 'PATCH',
    credentials: 'include',
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: 'Unable to update profile' }))) as {
      error?: string;
    };
    throw new Error(err.error || 'Unable to update profile.');
  }
  const data = (await res.json()) as { user?: RawServerAuthUser };
  return data.user ? buildUserSessionFromServerUser(data.user) : null;
}

export async function exportAccountDataApi(): Promise<Record<string, unknown>> {
  const res = await fetch(authEndpoint('/api/v1/account/export'), {
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Account export failed.');
  return data;
}

export async function deleteAccountApi(): Promise<void> {
  const res = await fetch(authEndpoint('/api/v1/account'), {
    method: 'DELETE',
    credentials: 'include',
    headers: getAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(data.error || 'Account deletion failed.');
  clearStoredSessionToken();
}
