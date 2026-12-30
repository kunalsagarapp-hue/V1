import crypto from 'node:crypto';
import {
  type Algorithm,
  hashSync as argon2HashSync,
  verifySync as argon2VerifySync,
} from '@node-rs/argon2';
import type { Request, Response } from 'express';
import {
  persistentStore,
  persistStoreNow,
  persistStoreSoon,
  type ServerAuthActionTokenRecord,
  type ServerAuthMailRetryItem,
  type ServerAuthUser,
  type ServerUserSessionRecord,
} from '../store.ts';
import { dispatchEmailWithIntelligentRouting } from '../routing/sendingRouter.ts';
import { deleteAttachmentFileSafely } from '../inbound/attachmentStore.ts';
import {
  deleteUserIdentitiesInSupabase,
  revokeAllApiKeysDurableInSupabase,
  revokeAllUserSessionsInSupabase,
  revokeUserSessionInSupabase,
  syncAuthUserToSupabase,
  syncUserSessionToSupabase,
} from '../db/durableStateRepository.ts';

export const SESSION_COOKIE_NAME = 'varkyro_session';
export const REFRESH_COOKIE_NAME = 'varkyro_refresh';
export const CSRF_COOKIE_NAME = 'varkyro_csrf';
export const ACCESS_SESSION_TTL_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOCKOUT_MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

const authGlobals = globalThis as typeof globalThis & {
  __varkyroEphemeralAuthSecret?: string;
};

function getAuthSecret(): string {
  const configured =
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.API_SIGNING_SECRET?.trim() ||
    process.env.WEBHOOK_SIGNING_SECRET?.trim();
  if (configured) return configured;
  if (!authGlobals.__varkyroEphemeralAuthSecret) {
    authGlobals.__varkyroEphemeralAuthSecret = crypto.randomBytes(32).toString('hex');
  }
  return authGlobals.__varkyroEphemeralAuthSecret;
}

function getTotpEncryptionKey(): Buffer {
  const raw =
    process.env.AUTH_ENCRYPTION_KEY?.trim() ||
    process.env.DKIM_ENCRYPTION_KEY?.trim() ||
    process.env.AUTH_SESSION_SECRET?.trim() ||
    process.env.API_SIGNING_SECRET?.trim() ||
    getAuthSecret();
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function timingSafeEqualHex(aHex: string, bHex: string): boolean {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAppEnvironment(): 'development' | 'staging' | 'production' {
  const explicit = (process.env.APP_ENV || process.env.VARKYRO_ENV || '').trim().toLowerCase();
  if (explicit === 'staging' || explicit === 'preview') return 'staging';
  if (explicit === 'production' || explicit === 'prod') return 'production';
  if (explicit === 'development' || explicit === 'dev' || explicit === 'test') return 'development';
  if (process.env.NODE_ENV === 'production') return 'production';
  return 'development';
}

export function getCanonicalAppUrl(): string {
  const env = getAppEnvironment();
  const envSpecific =
    env === 'production'
      ? process.env.PRODUCTION_APP_URL?.trim()
      : env === 'staging'
      ? process.env.STAGING_APP_URL?.trim()
      : process.env.DEV_APP_URL?.trim();
  const explicit =
    process.env.APP_URL?.trim() ||
    envSpecific ||
    process.env.FRONTEND_URL?.trim() ||
    `http://localhost:${Number(process.env.PORT) || 3000}`;
  return explicit.replace(/\/+$/, '');
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  return getCanonicalAppUrl().startsWith('https://');
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function setCookieHeader(
  res: Response,
  name: string,
  value: string,
  options: {
    maxAgeSec: number;
    httpOnly?: boolean;
    https?: boolean;
    path?: string;
  }
): void {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path || '/'}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeSec))}`,
  ];
  if (options.httpOnly !== false) parts.push('HttpOnly');
  if (options.https) {
    parts.push('SameSite=None');
    parts.push('Secure');
    parts.push('Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  const existing = res.getHeader('Set-Cookie');
  const cookieLine = parts.join('; ');
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieLine]);
  } else if (typeof existing === 'string' && existing) {
    res.setHeader('Set-Cookie', [existing, cookieLine]);
  } else {
    res.setHeader('Set-Cookie', cookieLine);
  }
}

export function clearCookieHeader(
  res: Response,
  name: string,
  https: boolean,
  path = '/'
): void {
  setCookieHeader(res, name, '', { maxAgeSec: 0, httpOnly: true, https, path });
}

export function issueCsrfToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function setAuthCookies(
  res: Response,
  tokens: { sessionToken: string; refreshToken?: string; csrfToken?: string },
  req: Request
): string {
  const https = isHttpsRequest(req);
  const csrfToken = tokens.csrfToken || issueCsrfToken();
  setCookieHeader(res, SESSION_COOKIE_NAME, tokens.sessionToken, {
    maxAgeSec: Math.floor(ACCESS_SESSION_TTL_MS / 1000),
    httpOnly: true,
    https,
    path: '/',
  });
  if (tokens.refreshToken) {
    setCookieHeader(res, REFRESH_COOKIE_NAME, tokens.refreshToken, {
      maxAgeSec: Math.floor(SESSION_TTL_MS / 1000),
      httpOnly: true,
      https,
      path: '/api/v1/auth',
    });
  }
  setCookieHeader(res, CSRF_COOKIE_NAME, csrfToken, {
    maxAgeSec: Math.floor(SESSION_TTL_MS / 1000),
    httpOnly: false,
    https,
    path: '/',
  });
  return csrfToken;
}

export function clearAuthCookies(res: Response, req: Request): void {
  const https = isHttpsRequest(req);
  clearCookieHeader(res, SESSION_COOKIE_NAME, https, '/');
  clearCookieHeader(res, REFRESH_COOKIE_NAME, https, '/api/v1/auth');
  setCookieHeader(res, CSRF_COOKIE_NAME, '', {
    maxAgeSec: 0,
    httpOnly: false,
    https,
    path: '/',
  });
}

// --- Password Hashing (scrypt) ---
export function validatePasswordStrength(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, reason: 'Password must be 128 characters or fewer.' };
  }
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigitOrSym = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password);
  if (!hasLower || !hasUpper || !hasDigitOrSym) {
    return {
      valid: false,
      reason: 'Password must include uppercase, lowercase, and at least one number or symbol.',
    };
  }
  return { valid: true };
}

function getArgon2Options() {
  const isProd = getAppEnvironment() === 'production';
  const memoryCost = Math.max(
    19456,
    Number(process.env.ARGON2_MEMORY_COST) || (isProd ? 65536 : 19456)
  );
  const timeCost = Math.max(2, Number(process.env.ARGON2_TIME_COST) || (isProd ? 3 : 2));
  const parallelism = Math.max(1, Number(process.env.ARGON2_PARALLELISM) || 1);
  return {
    algorithm: 2 as Algorithm, // Algorithm.Argon2id (RFC 9106)
    memoryCost,
    timeCost,
    parallelism,
    outputLen: 32,
  };
}

export function hashPasswordArgon2id(password: string): string {
  return argon2HashSync(password, getArgon2Options());
}

export function hashPassword(password: string): string {
  return hashPasswordArgon2id(password);
}

export function isArgon2idHash(storedHash: string): boolean {
  return typeof storedHash === 'string' && storedHash.startsWith('$argon2id$');
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];
  if (!salt || !expectedHex || !Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
    return false;
  }
  try {
    const derivedHex = crypto.scryptSync(password, salt, 64, { N, r, p }).toString('hex');
    return timingSafeEqualHex(expectedHex, derivedHex);
  } catch {
    return false;
  }
}

export function verifyPassword(password: string, storedHash: string): {
  valid: boolean;
  needsUpgrade: boolean;
} {
  if (!password || !storedHash) {
    return { valid: false, needsUpgrade: false };
  }
  if (isArgon2idHash(storedHash)) {
    try {
      const valid = argon2VerifySync(storedHash, password);
      return { valid, needsUpgrade: false };
    } catch {
      return { valid: false, needsUpgrade: false };
    }
  }
  if (storedHash.startsWith('scrypt$')) {
    const valid = verifyPasswordScrypt(password, storedHash);
    return { valid, needsUpgrade: valid };
  }
  return { valid: false, needsUpgrade: false };
}

export function verifyPasswordAndUpgradeIfNeeded(
  user: ServerAuthUser,
  password: string
): boolean {
  if (!user.passwordHash) return false;
  const check = verifyPassword(password, user.passwordHash);
  if (!check.valid) return false;
  if (check.needsUpgrade) {
    user.passwordHash = hashPasswordArgon2id(password);
    user.updatedAtIso = new Date().toISOString();
    persistStoreNow();
    void syncAuthUserToSupabase(user);
  }
  return true;
}

// --- AES-256-GCM TOTP Secret Encryption & RFC 6238 Verification ---
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecretBase32(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function encryptTotpSecret(secretBase32: string): string {
  const key = getTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(payload: string): string | null {
  try {
    const [version, ivHex, tagHex, dataHex] = payload.split(':');
    if (version !== 'v1' || !ivHex || !tagHex || !dataHex) return null;
    const key = getTotpEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function generateTotpCodeAtStep(secretBase32: string, stepCounter: number): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(stepCounter / 0x100000000), 0);
  counterBuf.writeUInt32BE(stepCounter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, code: string, windowSteps = 1): boolean {
  const clean = (code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const currentStep = Math.floor(Date.now() / 30_000);
  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const candidate = generateTotpCodeAtStep(secretBase32, currentStep + delta);
    if (timingSafeEqualStr(candidate, clean)) return true;
  }
  return false;
}

export function generateBackupCodes(uid: string): { plaintext: string[]; hashes: string[] } {
  const plaintext: string[] = [];
  const hashes: string[] = [];
  for (let i = 0; i < 8; i += 1) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plaintext.push(formatted);
    hashes.push(sha256Hex(`backup:${uid}:${formatted}`));
  }
  return { plaintext, hashes };
}

export function verifyAndConsumeBackupCode(user: ServerAuthUser, rawCode: string): boolean {
  const normalized = (rawCode || '').trim().toUpperCase();
  if (!normalized || user.backupCodeHashes.length === 0) return false;
  const candidateHash = sha256Hex(`backup:${user.uid}:${normalized}`);
  const idx = user.backupCodeHashes.findIndex((h) => timingSafeEqualHex(h, candidateHash));
  if (idx === -1) return false;
  user.backupCodeHashes.splice(idx, 1);
  user.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  void syncAuthUserToSupabase(user);
  return true;
}

// --- User Lookup, Registration & Verified-Email Identity Linking ---
export function findUserByEmail(email: string): ServerAuthUser | undefined {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return undefined;
  return Object.values(persistentStore.authUsers).find(
    (u) => !u.deletedAtIso && u.email.toLowerCase() === clean
  );
}

export function findUserByUid(uid: string): ServerAuthUser | undefined {
  const user = persistentStore.authUsers[uid];
  if (!user || user.deletedAtIso) return undefined;
  return user;
}

export function isUserLocked(user: ServerAuthUser): { locked: boolean; retryAfterSeconds: number } {
  if (!user.lockedUntilIso) return { locked: false, retryAfterSeconds: 0 };
  const untilMs = Date.parse(user.lockedUntilIso);
  const diff = untilMs - Date.now();
  if (Number.isNaN(untilMs) || diff <= 0) {
    user.lockedUntilIso = undefined;
    user.failedLoginAttempts = 0;
    return { locked: false, retryAfterSeconds: 0 };
  }
  return { locked: true, retryAfterSeconds: Math.ceil(diff / 1000) };
}

export function recordFailedLoginAttempt(user: ServerAuthUser): void {
  user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
  if (user.failedLoginAttempts >= LOCKOUT_MAX_ATTEMPTS) {
    user.lockedUntilIso = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
  }
  user.updatedAtIso = new Date().toISOString();
  persistStoreNow();
  void syncAuthUserToSupabase(user);
}

export function clearFailedLoginAttempts(user: ServerAuthUser): void {
  if (user.failedLoginAttempts > 0 || user.lockedUntilIso) {
    user.failedLoginAttempts = 0;
    user.lockedUntilIso = undefined;
    user.updatedAtIso = new Date().toISOString();
    persistStoreSoon();
    void syncAuthUserToSupabase(user);
  }
}

export function computeIsAdmin(
  email: string | undefined,
  emailVerified: boolean | undefined,
  adminEmailSet: Set<string>
): boolean {
  if (!email || emailVerified !== true) return false;
  return adminEmailSet.has(email.trim().toLowerCase());
}

const ACTION_MAX_ATTEMPTS = 5;
const authRateGlobals = globalThis as typeof globalThis & {
  __varkyroAuthActionRateBuckets?: Map<string, number[]>;
};
const authActionRateBuckets = (authRateGlobals.__varkyroAuthActionRateBuckets ??= new Map());

export function resetAuthActionRateLimitsForTest(): void {
  authActionRateBuckets.clear();
}

export function checkAuthActionRateLimit(
  scope: 'otp_request' | 'otp_verify' | 'email_verify_request' | 'email_verify_confirm',
  identifier: string
): { allowed: boolean; retryAfterSeconds: number; reason?: string } {
  const key = `${scope}:${identifier.trim().toLowerCase()}`;
  const now = Date.now();
  const isRequest = scope === 'otp_request' || scope === 'email_verify_request';
  const windowMs = isRequest ? 60 * 60 * 1000 : 15 * 60 * 1000;
  const maxInWindow = isRequest ? 5 : 15;
  const cooldownMs = isRequest ? 60 * 1000 : 0;

  const bucket: number[] = authActionRateBuckets.get(key) || [];
  const existing = bucket.filter((t: number) => now - t < windowMs);
  if (cooldownMs > 0 && existing.length > 0) {
    const sinceLast = now - existing[existing.length - 1];
    if (sinceLast < cooldownMs) {
      authActionRateBuckets.set(key, existing);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((cooldownMs - sinceLast) / 1000)),
        reason: 'Please wait before requesting another verification code.',
      };
    }
  }
  if (existing.length >= maxInWindow) {
    const retryMs = windowMs - (now - existing[0]);
    authActionRateBuckets.set(key, existing);
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)),
      reason: 'Too many verification attempts. Please try again later.',
    };
  }
  existing.push(now);
  authActionRateBuckets.set(key, existing);
  if (authActionRateBuckets.size > 5000) {
    const oldestKey = authActionRateBuckets.keys().next().value;
    if (oldestKey) authActionRateBuckets.delete(oldestKey);
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

export function buildPublicUserProfile(user: ServerAuthUser) {
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    workspaceName: user.workspaceName,
    authProvider: user.authProvider,
    picture: user.picture,
    emailVerified: user.emailVerified,
    totpEnabled: user.totpEnabled,
    hasPassword: Boolean(user.passwordHash),
    backupCodesRemaining: user.backupCodeHashes.length,
    identities: user.identities.map((id) => ({
      provider: id.provider,
      email: id.email,
      emailVerified: id.emailVerified,
      linkedAtIso: id.linkedAtIso,
    })),
    createdAtIso: user.createdAtIso,
  };
}

export function registerEmailPasswordUser(input: {
  email: string;
  password: string;
  displayName?: string;
  workspaceName?: string;
}): { ok: boolean; user?: ServerAuthUser; error?: string; statusCode?: number } {
  const cleanEmail = (input.email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please provide a valid email address.', statusCode: 400 };
  }
  const pwCheck = validatePasswordStrength(input.password);
  if (!pwCheck.valid) {
    return { ok: false, error: pwCheck.reason, statusCode: 400 };
  }
  const existing = findUserByEmail(cleanEmail);
  if (existing) {
    return {
      ok: false,
      error: 'An account with this email already exists. Please sign in or reset your password.',
      statusCode: 409,
    };
  }

  const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const nowIso = new Date().toISOString();
  const displayName =
    (input.displayName || '').trim() || cleanEmail.split('@')[0] || 'Varkyro Developer';
  const emailDomain = cleanEmail.split('@')[1] || 'varkyro.app';
  const workspaceName = (input.workspaceName || '').trim() || `${displayName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'workspace'}.${emailDomain.includes('.') ? emailDomain : 'varkyro.app'}`;

  const user: ServerAuthUser = {
    uid,
    email: cleanEmail,
    displayName,
    workspaceName,
    authProvider: 'email',
    passwordHash: hashPasswordArgon2id(input.password),
    emailVerified: false,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [
      {
        provider: 'email',
        subject: cleanEmail,
        email: cleanEmail,
        emailVerified: false,
        linkedAtIso: nowIso,
      },
    ],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  persistentStore.authUsers[uid] = user;
  persistStoreNow();
  return { ok: true, user };
}

export function findOrLinkOAuthUser(input: {
  provider: 'google' | 'github';
  subject: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  picture?: string;
}): { ok: boolean; user?: ServerAuthUser; isNew?: boolean; error?: string; statusCode?: number } {
  const cleanEmail = (input.email || '').trim().toLowerCase();
  if (!cleanEmail || !input.subject) {
    return { ok: false, error: 'OAuth provider did not return an account identifier.', statusCode: 400 };
  }
  if (!input.emailVerified) {
    return {
      ok: false,
      error: `Your ${input.provider} email address (${cleanEmail}) must be verified before signing in or linking accounts.`,
      statusCode: 403,
    };
  }

  const nowIso = new Date().toISOString();

  // 1. Exact identity link lookup (provider + provider subject ID)
  for (const candidate of Object.values(persistentStore.authUsers)) {
    if (candidate.deletedAtIso) continue;
    const match = candidate.identities.find(
      (i) => i.provider === input.provider && i.subject === input.subject
    );
    if (match) {
      if (input.picture) candidate.picture = input.picture;
      if (input.displayName?.trim() && !candidate.displayName) {
        candidate.displayName = input.displayName.trim();
      }
      candidate.emailVerified = true;
      candidate.updatedAtIso = nowIso;
      persistStoreNow();
      return { ok: true, user: candidate, isNew: false };
    }
  }

  // 2. Safe verified-email linking onto existing account (no duplicate user creation).
  // Prevent account pre-hijacking: if the existing account was unverified, wipe its
  // password, TOTP, backup codes, active sessions, and API keys before linking.
  const existingByEmail = findUserByEmail(cleanEmail);
  if (existingByEmail) {
    if (!existingByEmail.emailVerified) {
      existingByEmail.passwordHash = undefined;
      existingByEmail.totpSecretEncrypted = undefined;
      existingByEmail.totpEnabled = false;
      existingByEmail.backupCodeHashes = [];
      existingByEmail.failedLoginAttempts = 0;
      existingByEmail.lockedUntilIso = undefined;
      existingByEmail.identities = [];
      existingByEmail.authProvider = input.provider;
      revokeAllUserSessions(existingByEmail.uid);
      persistentStore.apiKeys = persistentStore.apiKeys.filter(
        (k) => k.ownerId !== existingByEmail.uid
      );
      for (const tok of persistentStore.authActionTokens) {
        if (tok.ownerId === existingByEmail.uid && !tok.consumedAtIso) {
          tok.consumedAtIso = nowIso;
        }
      }
    }
    existingByEmail.identities.push({
      provider: input.provider,
      subject: input.subject,
      email: cleanEmail,
      emailVerified: true,
      linkedAtIso: nowIso,
    });
    existingByEmail.emailVerified = true;
    if (input.picture && !existingByEmail.picture) existingByEmail.picture = input.picture;
    if (input.displayName?.trim() && existingByEmail.displayName === existingByEmail.email.split('@')[0]) {
      existingByEmail.displayName = input.displayName.trim();
    }
    existingByEmail.updatedAtIso = nowIso;
    persistStoreNow();
    return { ok: true, user: existingByEmail, isNew: false };
  }

  // 3. Create brand-new Varkyro user backed by PostgreSQL + store
  const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const displayName = (input.displayName || '').trim() || cleanEmail.split('@')[0] || 'Varkyro User';
  const emailDomain = cleanEmail.split('@')[1] || 'varkyro.app';
  const newUser: ServerAuthUser = {
    uid,
    email: cleanEmail,
    displayName,
    workspaceName: `${displayName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'workspace'}.${emailDomain}`,
    authProvider: input.provider,
    picture: input.picture,
    emailVerified: true,
    totpEnabled: false,
    backupCodeHashes: [],
    failedLoginAttempts: 0,
    identities: [
      {
        provider: input.provider,
        subject: input.subject,
        email: cleanEmail,
        emailVerified: true,
        linkedAtIso: nowIso,
      },
    ],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.authUsers[uid] = newUser;
  persistStoreNow();
  return { ok: true, user: newUser, isNew: true };
}

// --- Multi-Device Session Management ---
function parseDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
    ? 'Chrome'
    : /Firefox\//.test(ua)
    ? 'Firefox'
    : /Safari\//.test(ua)
    ? 'Safari'
    : 'API / Client';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X/.test(ua)
    ? 'macOS'
    : /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Linux/.test(ua)
    ? 'Linux'
    : 'Device';
  return `${browser} on ${os}`;
}

export function createUserSession(
  user: ServerAuthUser,
  req: Request,
  authMethod: string
): { sessionToken: string; refreshToken: string; session: ServerUserSessionRecord } {
  const sessionToken = `vks_${crypto.randomBytes(32).toString('base64url')}`;
  const refreshToken = `vkr_${crypto.randomBytes(32).toString('base64url')}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ua = String(req.headers['user-agent'] || 'Unknown client').slice(0, 180);
  const ip = req.ip || req.socket.remoteAddress || '127.0.0.1';

  const record: ServerUserSessionRecord = {
    id: `sess_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: user.uid,
    tokenHash: sha256Hex(sessionToken),
    refreshTokenHash: sha256Hex(refreshToken),
    tokenFamilyId: `fam_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
    deviceLabel: parseDeviceLabel(ua),
    ipAddress: ip,
    userAgent: ua,
    authMethod,
    createdAtIso: nowIso,
    lastSeenAtIso: nowIso,
    accessExpiresAtIso: new Date(nowMs + ACCESS_SESSION_TTL_MS).toISOString(),
    refreshTokenExpiresAtIso: new Date(nowMs + SESSION_TTL_MS).toISOString(),
    expiresAtIso: new Date(nowMs + SESSION_TTL_MS).toISOString(),
  };

  persistentStore.userSessions.unshift(record);
  if (persistentStore.userSessions.length > 2000) {
    persistentStore.userSessions = persistentStore.userSessions.slice(0, 2000);
  }
  persistStoreNow();
  void syncUserSessionToSupabase(record);
  return { sessionToken, refreshToken, session: record };
}

export function verifySessionToken(
  rawToken: string
): { user: ServerAuthUser; session: ServerUserSessionRecord } | null {
  if (!rawToken || !rawToken.startsWith('vks_')) return null;
  const tokenHash = sha256Hex(rawToken);
  const session = persistentStore.userSessions.find(
    (s) => !s.revokedAtIso && timingSafeEqualHex(s.tokenHash, tokenHash)
  );
  if (!session) return null;
  const nowMs = Date.now();
  if (Date.parse(session.expiresAtIso) <= nowMs) {
    session.revokedAtIso = new Date(nowMs).toISOString();
    session.revokedReason = 'expired';
    persistStoreSoon();
    void revokeUserSessionInSupabase(session.tokenHash, session.revokedAtIso);
    return null;
  }
  if (session.accessExpiresAtIso && Date.parse(session.accessExpiresAtIso) <= nowMs) {
    // Access token window expired; client must call POST /api/v1/auth/refresh to rotate.
    return null;
  }
  const user = findUserByUid(session.ownerId);
  if (!user) return null;
  session.lastSeenAtIso = new Date(nowMs).toISOString();
  persistStoreSoon();
  return { user, session };
}

export function rotateRefreshSession(
  rawRefreshToken: string,
  req: Request
):
  | {
      ok: true;
      user: ServerAuthUser;
      session: ServerUserSessionRecord;
      sessionToken: string;
      refreshToken: string;
    }
  | { ok: false; error: string; reuseDetected?: boolean } {
  if (!rawRefreshToken || !rawRefreshToken.startsWith('vkr_')) {
    return { ok: false, error: 'Invalid refresh token.' };
  }
  const presentedHash = sha256Hex(rawRefreshToken);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Detect refresh-token reuse attacks (replaying an already rotated-out token)
  const reusedSession = persistentStore.userSessions.find(
    (s) =>
      typeof s.previousRefreshTokenHash === 'string' &&
      timingSafeEqualHex(s.previousRefreshTokenHash, presentedHash)
  );
  if (reusedSession) {
    const familyId = reusedSession.tokenFamilyId;
    for (const s of persistentStore.userSessions) {
      if (
        !s.revokedAtIso &&
        (s.id === reusedSession.id || (familyId && s.tokenFamilyId === familyId))
      ) {
        s.revokedAtIso = nowIso;
        s.revokedReason = 'refresh_reuse_detected';
        void revokeUserSessionInSupabase(s.tokenHash, nowIso);
      }
    }
    persistStoreNow();
    return {
      ok: false,
      reuseDetected: true,
      error: 'Refresh token reuse detected. Session family has been revoked.',
    };
  }

  const session = persistentStore.userSessions.find(
    (s) =>
      !s.revokedAtIso &&
      typeof s.refreshTokenHash === 'string' &&
      timingSafeEqualHex(s.refreshTokenHash, presentedHash)
  );
  if (!session) {
    return { ok: false, error: 'Invalid or revoked refresh token.' };
  }
  const refreshExpiryMs = Date.parse(session.refreshTokenExpiresAtIso || session.expiresAtIso);
  if (Number.isNaN(refreshExpiryMs) || refreshExpiryMs <= nowMs) {
    session.revokedAtIso = nowIso;
    session.revokedReason = 'refresh_expired';
    persistStoreNow();
    void revokeUserSessionInSupabase(session.tokenHash, nowIso);
    return { ok: false, error: 'Refresh token has expired.' };
  }
  const user = findUserByUid(session.ownerId);
  if (!user) {
    return { ok: false, error: 'Account associated with session no longer exists.' };
  }

  const oldTokenHash = session.tokenHash;
  const newSessionToken = `vks_${crypto.randomBytes(32).toString('base64url')}`;
  const newRefreshToken = `vkr_${crypto.randomBytes(32).toString('base64url')}`;

  session.previousRefreshTokenHash = presentedHash;
  session.tokenHash = sha256Hex(newSessionToken);
  session.refreshTokenHash = sha256Hex(newRefreshToken);
  session.lastSeenAtIso = nowIso;
  session.accessExpiresAtIso = new Date(nowMs + ACCESS_SESSION_TTL_MS).toISOString();
  session.refreshTokenExpiresAtIso = new Date(nowMs + SESSION_TTL_MS).toISOString();
  session.expiresAtIso = new Date(nowMs + SESSION_TTL_MS).toISOString();
  const ua = String(req.headers['user-agent'] || '').slice(0, 180);
  if (ua) {
    session.userAgent = ua;
    session.deviceLabel = parseDeviceLabel(ua);
  }
  session.ipAddress = req.ip || req.socket.remoteAddress || session.ipAddress;

  persistStoreNow();
  // Revoke old token hash in Supabase and upsert rotated session record
  if (oldTokenHash !== session.tokenHash) {
    void revokeUserSessionInSupabase(oldTokenHash, nowIso);
  }
  void syncUserSessionToSupabase(session);

  return {
    ok: true,
    user,
    session,
    sessionToken: newSessionToken,
    refreshToken: newRefreshToken,
  };
}

export function revokeSessionById(
  ownerId: string,
  sessionId: string,
  reason = 'logout',
  revokedBy?: string
): boolean {
  const sess = persistentStore.userSessions.find(
    (s) => s.id === sessionId && s.ownerId === ownerId && !s.revokedAtIso
  );
  if (!sess) return false;
  sess.revokedAtIso = new Date().toISOString();
  sess.revokedReason = reason;
  if (revokedBy) sess.revokedBy = revokedBy;
  persistStoreNow();
  void revokeUserSessionInSupabase(sess.tokenHash, sess.revokedAtIso);
  return true;
}

export function adminRevokeSessionById(
  sessionId: string,
  adminActor: string,
  reason = 'admin_revoked'
): { revoked: boolean; ownerId?: string } {
  const sess = persistentStore.userSessions.find(
    (s) => s.id === sessionId && !s.revokedAtIso
  );
  if (!sess) return { revoked: false };
  sess.revokedAtIso = new Date().toISOString();
  sess.revokedReason = reason;
  sess.revokedBy = adminActor;
  persistStoreNow();
  void revokeUserSessionInSupabase(sess.tokenHash, sess.revokedAtIso);
  return { revoked: true, ownerId: sess.ownerId };
}

export function revokeAllUserSessions(
  ownerId: string,
  exceptSessionId?: string,
  reason = 'logout_all',
  revokedBy?: string
): number {
  const nowIso = new Date().toISOString();
  let count = 0;
  let exceptTokenHash: string | undefined;
  for (const sess of persistentStore.userSessions) {
    if (sess.ownerId === ownerId && sess.id === exceptSessionId) {
      exceptTokenHash = sess.tokenHash;
    }
    if (sess.ownerId === ownerId && !sess.revokedAtIso && sess.id !== exceptSessionId) {
      sess.revokedAtIso = nowIso;
      sess.revokedReason = reason;
      if (revokedBy) sess.revokedBy = revokedBy;
      count += 1;
    }
  }
  if (count > 0) persistStoreNow();
  void revokeAllUserSessionsInSupabase(ownerId, exceptTokenHash);
  return count;
}

export type CompleteOrChallengeLoginResult =
  | {
      ok: false;
      locked: true;
      retryAfterSeconds: number;
      error: string;
    }
  | {
      ok: true;
      requires2fa: true;
      pending2faToken: string;
      message: string;
    }
  | {
      ok: true;
      requires2fa: false;
      sessionToken: string;
      refreshToken: string;
      session: ServerUserSessionRecord;
    };

export function completeOrChallengeLogin(
  user: ServerAuthUser,
  req: Request,
  authMethod: string
): CompleteOrChallengeLoginResult {
  const lock = isUserLocked(user);
  if (lock.locked) {
    return {
      ok: false,
      locked: true,
      retryAfterSeconds: lock.retryAfterSeconds,
      error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
    };
  }

  clearFailedLoginAttempts(user);

  if (user.totpEnabled && user.totpSecretEncrypted) {
    const { rawToken } = issueAuthActionToken({
      user,
      purpose: 'pending_2fa',
      ttlMs: 10 * 60 * 1000,
      meta: { authMethod },
    });
    return {
      ok: true,
      requires2fa: true,
      pending2faToken: rawToken,
      message: 'Two-factor authentication code required.',
    };
  }

  const { sessionToken, refreshToken, session } = createUserSession(user, req, authMethod);
  return {
    ok: true,
    requires2fa: false,
    sessionToken,
    refreshToken,
    session,
  };
}

// --- Single-Use Auth Action Tokens (Verify Email, Reset Password, Email OTP, Pending 2FA) ---
export function issueAuthActionToken(input: {
  user: ServerAuthUser;
  purpose: ServerAuthActionTokenRecord['purpose'];
  ttlMs: number;
  numericOtp?: boolean;
  meta?: Record<string, unknown>;
}): { rawToken: string; record: ServerAuthActionTokenRecord } {
  // Invalidate prior unconsumed tokens of same purpose for user
  const nowIso = new Date().toISOString();
  for (const existing of persistentStore.authActionTokens) {
    if (
      existing.ownerId === input.user.uid &&
      existing.purpose === input.purpose &&
      !existing.consumedAtIso
    ) {
      existing.consumedAtIso = nowIso;
    }
  }

  const rawToken = input.numericOtp
    ? String(crypto.randomInt(100_000, 1_000_000))
    : `vat_${crypto.randomBytes(24).toString('base64url')}`;

  const tokenHash = sha256Hex(
    `${input.purpose}:${input.user.uid}:${input.numericOtp ? rawToken : rawToken}`
  );

  const record: ServerAuthActionTokenRecord = {
    id: `atok_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: input.user.uid,
    email: input.user.email,
    purpose: input.purpose,
    tokenHash: input.numericOtp ? tokenHash : sha256Hex(rawToken),
    expiresAtIso: new Date(Date.now() + input.ttlMs).toISOString(),
    createdAtIso: nowIso,
    failedAttempts: 0,
    meta: input.meta,
  };
  persistentStore.authActionTokens.unshift(record);
  if (persistentStore.authActionTokens.length > 1000) {
    persistentStore.authActionTokens.length = 1000;
  }
  persistStoreNow();
  return { rawToken, record };
}

export function consumeAuthActionToken(input: {
  purpose: ServerAuthActionTokenRecord['purpose'];
  rawToken: string;
  emailOrUid?: string;
}): {
  ok: boolean;
  user?: ServerAuthUser;
  record?: ServerAuthActionTokenRecord;
  error?: string;
  statusCode?: number;
  retryAfterSeconds?: number;
} {
  const cleanToken = (input.rawToken || '').trim();
  if (!cleanToken) {
    return { ok: false, error: 'Verification token or code is required.', statusCode: 400 };
  }
  const requiresIdentity =
    input.purpose === 'email_otp_login' || input.purpose === 'email_verify';
  const cleanIdentity = (input.emailOrUid || '').trim().toLowerCase();
  if (requiresIdentity && !cleanIdentity) {
    return {
      ok: false,
      error: 'Email address or user ID is required for verification.',
      statusCode: 400,
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const isNumericPurpose = requiresIdentity;

  if (cleanIdentity && (input.purpose === 'email_otp_login' || input.purpose === 'pending_2fa')) {
    const candidateUser =
      findUserByEmail(cleanIdentity) || findUserByUid(input.emailOrUid?.trim() || '');
    if (candidateUser) {
      const lock = isUserLocked(candidateUser);
      if (lock.locked) {
        return {
          ok: false,
          error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
          statusCode: 429,
          retryAfterSeconds: lock.retryAfterSeconds,
        };
      }
    }
  }

  // Locate active candidate tokens for this purpose (and identity when provided)
  const candidates = persistentStore.authActionTokens.filter((tok) => {
    if (tok.purpose !== input.purpose || tok.consumedAtIso) return false;
    if (Date.parse(tok.expiresAtIso) <= nowMs) return false;
    if ((tok.failedAttempts || 0) >= ACTION_MAX_ATTEMPTS) return false;
    if (cleanIdentity) {
      return (
        tok.email.toLowerCase() === cleanIdentity ||
        tok.ownerId.toLowerCase() === cleanIdentity
      );
    }
    return true;
  });

  let matched: ServerAuthActionTokenRecord | undefined;
  for (const tok of candidates) {
    const expectedHash = isNumericPurpose
      ? sha256Hex(`${input.purpose}:${tok.ownerId}:${cleanToken}`)
      : sha256Hex(cleanToken);
    if (timingSafeEqualHex(tok.tokenHash, expectedHash)) {
      matched = tok;
      break;
    }
  }

  if (!matched) {
    // Record failed attempt against active token(s) for this identity and toward account lockout
    if (candidates.length > 0 && cleanIdentity) {
      for (const tok of candidates) {
        tok.failedAttempts = (tok.failedAttempts || 0) + 1;
        if (tok.failedAttempts >= ACTION_MAX_ATTEMPTS) {
          tok.consumedAtIso = nowIso;
        }
        const targetUser = findUserByUid(tok.ownerId);
        if (targetUser) {
          recordFailedLoginAttempt(targetUser);
        }
      }
      persistStoreNow();
    }
    return { ok: false, error: 'Invalid or expired verification code/token.', statusCode: 401 };
  }

  const user = findUserByUid(matched.ownerId);
  if (!user) {
    return {
      ok: false,
      error: 'Account associated with this token no longer exists.',
      statusCode: 401,
    };
  }

  if (input.purpose === 'email_otp_login' || input.purpose === 'pending_2fa') {
    const lock = isUserLocked(user);
    if (lock.locked) {
      return {
        ok: false,
        error: `Account temporarily locked after repeated failures. Retry in ${lock.retryAfterSeconds}s.`,
        statusCode: 429,
        retryAfterSeconds: lock.retryAfterSeconds,
      };
    }
  }

  matched.consumedAtIso = nowIso;
  persistStoreNow();
  return { ok: true, user, record: matched };
}

const AUTH_MAIL_DEFAULT_TTL_MS: Record<ServerAuthMailRetryItem['kind'], number> = {
  email_otp: 10 * 60 * 1000,
  email_verify: 24 * 60 * 60 * 1000,
  password_reset: 60 * 60 * 1000,
  welcome: 24 * 60 * 60 * 1000,
  auth_other: 60 * 60 * 1000,
};

export function enqueueAuthMailRetry(input: {
  ownerId: string;
  recipientEmail: string;
  kind: ServerAuthMailRetryItem['kind'];
  subject: string;
  text: string;
  html: string;
  expiresAtIso?: string;
  lastError?: string;
}): ServerAuthMailRetryItem {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ttlMs = AUTH_MAIL_DEFAULT_TTL_MS[input.kind] ?? 60 * 60 * 1000;
  const item: ServerAuthMailRetryItem = {
    id: `amq_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: input.ownerId,
    recipientEmail: input.recipientEmail.trim().toLowerCase(),
    kind: input.kind,
    subject: input.subject,
    text: input.text,
    html: input.html,
    attempts: 0,
    maxAttempts: 5,
    status: 'queued',
    nextAttemptAtIso: new Date(nowMs + 30_000).toISOString(),
    expiresAtIso: input.expiresAtIso || new Date(nowMs + ttlMs).toISOString(),
    lastError: input.lastError?.slice(0, 200),
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  if (!Array.isArray(persistentStore.authMailRetryQueue)) {
    persistentStore.authMailRetryQueue = [];
  }
  persistentStore.authMailRetryQueue.unshift(item);
  if (persistentStore.authMailRetryQueue.length > 500) {
    persistentStore.authMailRetryQueue.length = 500;
  }
  persistStoreNow();
  return item;
}

export async function processAuthMailRetryTick(
  sendFn?: (item: ServerAuthMailRetryItem) => Promise<{ dispatched: boolean; status: string; message?: string }>
): Promise<{ processed: number; sent: number; expired: number; retried: number; failed: number }> {
  const queue = persistentStore.authMailRetryQueue || [];
  const nowMs = Date.now();
  let processed = 0;
  let sent = 0;
  let expired = 0;
  let retried = 0;
  let failed = 0;
  let mutated = false;

  for (const item of queue) {
    if (item.status !== 'queued') continue;
    // Strict expiry guard: NEVER deliver expired OTP / verification / reset emails.
    if (nowMs >= Date.parse(item.expiresAtIso)) {
      item.status = 'expired';
      item.updatedAtIso = new Date(nowMs).toISOString();
      expired += 1;
      mutated = true;
      continue;
    }
    if (nowMs < Date.parse(item.nextAttemptAtIso)) continue;

    processed += 1;
    item.attempts += 1;
    item.updatedAtIso = new Date(nowMs).toISOString();
    mutated = true;

    try {
      const result = sendFn
        ? await sendFn(item)
        : await dispatchEmailWithIntelligentRouting({
            ownerId: item.ownerId,
            idempotencyKey: `auth_retry_${item.id}_${item.attempts}`,
            payload: {
              ownerId: item.ownerId,
              from: process.env.SYSTEM_FROM_EMAIL?.trim() || 'auth@varkyro.com',
              to: item.recipientEmail,
              subject: item.subject,
              text: item.text,
              html: item.html,
            },
          });

      if (result.dispatched) {
        item.status = 'sent';
        item.sentAtIso = new Date().toISOString();
        item.lastError = undefined;
        sent += 1;
      } else if (item.attempts >= item.maxAttempts) {
        item.status = 'failed';
        item.lastError = (result.message || result.status || 'All providers failed').slice(0, 200);
        failed += 1;
      } else {
        const backoffMs = Math.min(30 * 60 * 1000, 30_000 * 2 ** (item.attempts - 1));
        item.nextAttemptAtIso = new Date(Date.now() + backoffMs).toISOString();
        item.lastError = (result.message || result.status || 'Retry scheduled').slice(0, 200);
        retried += 1;
      }
    } catch (err) {
      if (item.attempts >= item.maxAttempts) {
        item.status = 'failed';
        item.lastError = (err instanceof Error ? err.message : String(err)).slice(0, 200);
        failed += 1;
      } else {
        const backoffMs = Math.min(30 * 60 * 1000, 30_000 * 2 ** (item.attempts - 1));
        item.nextAttemptAtIso = new Date(Date.now() + backoffMs).toISOString();
        item.lastError = (err instanceof Error ? err.message : String(err)).slice(0, 200);
        retried += 1;
      }
    }
  }

  if (mutated) persistStoreNow();
  return { processed, sent, expired, retried, failed };
}

export async function dispatchTransactionalAuthEmail(input: {
  user: ServerAuthUser;
  subject: string;
  text: string;
  html: string;
  kind?: ServerAuthMailRetryItem['kind'];
  expiresAtIso?: string;
  skipQueueOnFailure?: boolean;
}): Promise<{ dispatched: boolean; provider: string; status: string; queuedRetryId?: string }> {
  const from = process.env.SYSTEM_FROM_EMAIL?.trim() || 'auth@varkyro.com';
  const res = await dispatchEmailWithIntelligentRouting({
    ownerId: input.user.uid,
    idempotencyKey: `auth_mail_${input.user.uid}_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`,
    payload: {
      ownerId: input.user.uid,
      from,
      to: input.user.email,
      subject: input.subject,
      text: input.text,
      html: input.html,
    },
  });

  if (!res.dispatched && !input.skipQueueOnFailure) {
    const queued = enqueueAuthMailRetry({
      ownerId: input.user.uid,
      recipientEmail: input.user.email,
      kind: input.kind || 'auth_other',
      subject: input.subject,
      text: input.text,
      html: input.html,
      expiresAtIso: input.expiresAtIso,
      lastError: res.message || res.status,
    });
    return {
      dispatched: false,
      provider: res.providerName,
      status: res.status,
      queuedRetryId: queued.id,
    };
  }

  return {
    dispatched: res.dispatched,
    provider: res.providerName,
    status: res.status,
  };
}

export async function sendWelcomeEmailOnce(
  user: ServerAuthUser
): Promise<{ sent: boolean; alreadySent: boolean; status?: string; queuedRetryId?: string }> {
  if (!user || !user.email || user.deletedAtIso) {
    return { sent: false, alreadySent: false };
  }
  if (user.welcomeEmailSentAtIso) {
    return { sent: false, alreadySent: true };
  }
  // Claim atomically BEFORE async dispatch so concurrent requests never double-send.
  user.welcomeEmailSentAtIso = new Date().toISOString();
  user.updatedAtIso = user.welcomeEmailSentAtIso;
  persistStoreNow();
  void syncAuthUserToSupabase(user);

  const safeName = (user.displayName || user.email.split('@')[0] || 'there')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const appBase = (process.env.APP_URL || 'https://varkyro.com').replace(/\/$/, '');

  const mail = await dispatchTransactionalAuthEmail({
    user,
    kind: 'welcome',
    subject: 'Welcome to Varkyro',
    text: `Welcome to Varkyro, ${user.displayName || user.email}! Your workspace (${user.workspaceName}) is ready. Open your dashboard at ${appBase}/dashboard.`,
    html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:8px;"><h2>Welcome to Varkyro, ${safeName}</h2><p>Your account is verified and your workspace <strong>${user.workspaceName.replace(/</g, '&lt;')}</strong> is ready.</p><p style="margin:20px 0;"><a href="${appBase}/dashboard" style="background:#ffffff;color:#09090b;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Open Dashboard</a></p></div>`,
  });
  return {
    sent: mail.dispatched,
    alreadySent: false,
    status: mail.status,
    queuedRetryId: mail.queuedRetryId,
  };
}

export function deleteAndAnonymizeUserAccount(ownerId: string): { deleted: boolean } {
  const user = persistentStore.authUsers[ownerId];
  revokeAllUserSessions(ownerId);

  // 1. Clean up mailbox attachments & messages
  for (let i = persistentStore.mailboxMessages.length - 1; i >= 0; i -= 1) {
    const msg = persistentStore.mailboxMessages[i];
    if (msg.ownerId === ownerId) {
      for (const att of msg.attachments) {
        deleteAttachmentFileSafely(att);
      }
      persistentStore.mailboxMessages.splice(i, 1);
    }
  }

  // 2. Remove staged attachments
  for (let i = persistentStore.stagedAttachments.length - 1; i >= 0; i -= 1) {
    const att = persistentStore.stagedAttachments[i];
    if (att.ownerId === ownerId) {
      deleteAttachmentFileSafely(att);
      persistentStore.stagedAttachments.splice(i, 1);
    }
  }

  // 3. Purge all user data records across store collections (contacts, templates, broadcasts, automations, logs, suppressions, webhooks, domains, etc.)
  persistentStore.hostedMailboxes = persistentStore.hostedMailboxes.filter((m) => m.ownerId !== ownerId);
  persistentStore.apiKeys = persistentStore.apiKeys.filter((k) => k.ownerId !== ownerId);
  persistentStore.webhooks = persistentStore.webhooks.filter((w) => w.ownerId !== ownerId);
  persistentStore.domains = persistentStore.domains.filter((d) => d.ownerId !== ownerId);
  persistentStore.contacts = persistentStore.contacts.filter((c) => c.ownerId !== ownerId);
  persistentStore.contactProperties = persistentStore.contactProperties.filter((p) => p.ownerId !== ownerId);
  persistentStore.segments = persistentStore.segments.filter((s) => s.ownerId !== ownerId);
  persistentStore.topics = persistentStore.topics.filter((t) => t.ownerId !== ownerId);
  persistentStore.broadcasts = persistentStore.broadcasts.filter((b) => b.ownerId !== ownerId);
  persistentStore.suppressions = persistentStore.suppressions.filter((s) => s.ownerId !== ownerId);
  persistentStore.templates = persistentStore.templates.filter((t) => t.ownerId !== ownerId);
  persistentStore.emailRecords = persistentStore.emailRecords.filter((e) => e.ownerId !== ownerId);
  persistentStore.requestLogs = persistentStore.requestLogs.filter((l) => l.ownerId !== ownerId);
  persistentStore.webhookEvents = persistentStore.webhookEvents.filter((ev) => ev.ownerId !== ownerId);
  persistentStore.systemEmailNotifications = persistentStore.systemEmailNotifications.filter((n) => n.ownerId !== ownerId);
  persistentStore.whatsappConsents = persistentStore.whatsappConsents.filter((c) => c.ownerId !== ownerId);
  persistentStore.whatsappMessages = persistentStore.whatsappMessages.filter((m) => m.ownerId !== ownerId);
  persistentStore.smsConsents = persistentStore.smsConsents.filter((c) => c.ownerId !== ownerId);
  persistentStore.smsMessages = persistentStore.smsMessages.filter((m) => m.ownerId !== ownerId);
  persistentStore.routingDecisions = persistentStore.routingDecisions.filter((r) => r.ownerId !== ownerId);
  persistentStore.auditLogStore = persistentStore.auditLogStore.filter((a) => a.ownerId !== ownerId);
  persistentStore.mmdTimelineStore = persistentStore.mmdTimelineStore.filter((m) => m.ownerId !== ownerId);
  persistentStore.legacyAutomations = persistentStore.legacyAutomations.filter((l) => l.ownerId !== ownerId);
  persistentStore.workspacePermissions = persistentStore.workspacePermissions.filter((p) => p.ownerId !== ownerId);
  delete persistentStore.mmdServiceConfigs[ownerId];
  delete persistentStore.emailRoutingConfigs[ownerId];
  delete persistentStore.channelRoutingConfigs[ownerId];
  delete persistentStore.workspaceSettings[ownerId];

  // 4. Cancel active subscriptions (downgrade to Free plan / canceled status while preserving legally required billing records such as payments and invoices)
  const existingSub = persistentStore.workspaceSubscriptions[ownerId];
  if (existingSub) {
    existingSub.status = 'canceled';
    existingSub.planSlug = 'free';
    existingSub.planName = 'Free';
    existingSub.emailsLimit = 1000;
    existingSub.updatedAtIso = new Date().toISOString();
  }

  // 5. Anonymize auth user record
  if (user) {
    user.deletedAtIso = new Date().toISOString();
    user.passwordHash = undefined;
    user.totpSecretEncrypted = undefined;
    user.totpEnabled = false;
    user.backupCodeHashes = [];
    user.identities = [];
    user.displayName = 'Deleted Account';
    user.email = `deleted+${ownerId}@redacted.invalid`;
    user.updatedAtIso = user.deletedAtIso;
    void syncAuthUserToSupabase(user);
    void deleteUserIdentitiesInSupabase(ownerId);
  }
  void revokeAllApiKeysDurableInSupabase(ownerId);

  persistStoreNow();
  return { deleted: true };
}
