import crypto from 'node:crypto';

export interface UnsubscribeTokenPayload {
  ownerId: string;
  email: string;
  contactId?: string;
  iat: number;
}

const unsubGlobals = globalThis as typeof globalThis & {
  __varkyroUnsubscribeFallbackSecret?: string;
};

function getUnsubscribeSecret(): string {
  const dedicated = (process.env.UNSUBSCRIBE_SECRET || '').trim();
  if (dedicated) return dedicated;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'UNSUBSCRIBE_SECRET is required in production to sign and verify unsubscribe links.'
    );
  }
  const devFallback = (
    process.env.SESSION_SECRET ||
    process.env.OTP_HMAC_SECRET ||
    ''
  ).trim();
  if (devFallback) return devFallback;
  if (!unsubGlobals.__varkyroUnsubscribeFallbackSecret) {
    unsubGlobals.__varkyroUnsubscribeFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return unsubGlobals.__varkyroUnsubscribeFallbackSecret;
}

function hmacSign(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getUnsubscribeSecret())
    .update(`unsub.v1.${encodedPayload}`)
    .digest('base64url');
}

export function signUnsubscribeToken(input: {
  ownerId: string;
  email: string;
  contactId?: string;
}): string {
  const payload: UnsubscribeTokenPayload = {
    ownerId: input.ownerId.trim(),
    email: input.email.trim().toLowerCase(),
    ...(input.contactId ? { contactId: input.contactId.trim() } : {}),
    iat: Math.floor(Date.now() / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSign(encoded);
  return `${encoded}.${sig}`;
}

export function verifyUnsubscribeToken(
  rawToken: string
): { valid: boolean; payload?: UnsubscribeTokenPayload; error?: string } {
  const token = (rawToken || '').trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1 || token.indexOf('.', dotIdx + 1) !== -1) {
    return { valid: false, error: 'Malformed unsubscribe token.' };
  }
  const encoded = token.slice(0, dotIdx);
  const suppliedSig = token.slice(dotIdx + 1);
  const expectedSig = hmacSign(encoded);

  const a = Buffer.from(suppliedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, error: 'Invalid unsubscribe token signature.' };
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<UnsubscribeTokenPayload>;
    if (!parsed.ownerId || typeof parsed.ownerId !== 'string') {
      return { valid: false, error: 'Missing workspace identifier in unsubscribe token.' };
    }
    if (!parsed.email || typeof parsed.email !== 'string' || !parsed.email.includes('@')) {
      return { valid: false, error: 'Missing email address in unsubscribe token.' };
    }
    return {
      valid: true,
      payload: {
        ownerId: parsed.ownerId,
        email: parsed.email.toLowerCase(),
        contactId: typeof parsed.contactId === 'string' ? parsed.contactId : undefined,
        iat: Number(parsed.iat || 0),
      },
    };
  } catch {
    return { valid: false, error: 'Corrupted unsubscribe token payload.' };
  }
}

export function buildUnsubscribeUrl(token: string): string {
  const rawApiBase = (process.env.API_PUBLIC_URL || '').trim().replace(/\/$/, '');
  if (!rawApiBase && process.env.NODE_ENV === 'production') {
    throw new Error(
      'API_PUBLIC_URL is required in production so unsubscribe links reach the backend API.'
    );
  }
  const base = rawApiBase || `http://localhost:${Number(process.env.PORT) || 3000}`;
  return `${base}/unsubscribe?token=${encodeURIComponent(token)}`;
}
