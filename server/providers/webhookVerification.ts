import crypto from 'node:crypto';

/**
 * Extracts and decodes the Svix secret key bytes.
 * Svix secrets are typically formatted as "whsec_<base64>", where the part
 * after the prefix is base64-encoded. If the prefix is absent, the raw utf8 bytes are used.
 */
export function getSvixSecretBytes(secret: string): Buffer {
  const clean = String(secret || '').trim();
  if (clean.startsWith('whsec_')) {
    try {
      return Buffer.from(clean.slice(6), 'base64');
    } catch {
      return Buffer.from(clean, 'utf8');
    }
  }
  return Buffer.from(clean, 'utf8');
}

/**
 * Computes a Svix signature for a given message ID, timestamp, and payload.
 * Signature is Base64(HMAC-SHA256(key, `${svix_id}.${svix_timestamp}.${payload}`)).
 */
export function computeSvixSignature(
  secret: string,
  svixId: string,
  svixTimestamp: string | number,
  body: string | Buffer
): string {
  const keyBytes = getSvixSecretBytes(secret);
  const bodyStr = body instanceof Buffer ? body.toString('utf8') : String(body);
  const payloadToSign = `${svixId}.${svixTimestamp}.${bodyStr}`;
  return crypto.createHmac('sha256', keyBytes).update(payloadToSign).digest('base64');
}

export interface SvixVerificationOptions {
  secret: string;
  id?: string;
  timestamp?: string | number;
  signatureHeader?: string;
  rawBody: Buffer | string;
  toleranceSeconds?: number;
  currentTimeSeconds?: number;
}

export interface SvixVerificationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verifies a Svix webhook signature (used by Resend and other Svix-backed providers).
 * Rejects missing headers, timestamps older or newer than tolerance window (default 300s = 5m),
 * and tampered or invalid v1 signatures using constant-time comparison.
 */
export function verifySvixWebhook(opts: SvixVerificationOptions): SvixVerificationResult {
  const secret = String(opts.secret || '').trim();
  if (!secret) {
    return { ok: false, reason: 'Webhook signing secret is not configured.' };
  }

  const id = String(opts.id || '').trim();
  if (!id) {
    return { ok: false, reason: 'Missing required svix-id header.' };
  }

  const rawTimestamp = opts.timestamp !== undefined ? String(opts.timestamp).trim() : '';
  if (!rawTimestamp) {
    return { ok: false, reason: 'Missing required svix-timestamp header.' };
  }

  let tsNum = Number(rawTimestamp);
  if (!Number.isFinite(tsNum) || tsNum <= 0) {
    return { ok: false, reason: 'Invalid svix-timestamp format.' };
  }
  // If timestamp was sent in milliseconds (>1e11), convert to seconds
  if (tsNum > 1e11) {
    tsNum = Math.floor(tsNum / 1000);
  }

  const tolerance = opts.toleranceSeconds ?? 300; // 5 minutes standard
  const now = opts.currentTimeSeconds ?? Math.floor(Date.now() / 1000);
  const delta = Math.abs(now - tsNum);
  if (delta > tolerance) {
    return {
      ok: false,
      reason: `Webhook timestamp is outside tolerance window (skew: ${delta}s > ${tolerance}s).`,
    };
  }

  const sigHeader = String(opts.signatureHeader || '').trim();
  if (!sigHeader) {
    return { ok: false, reason: 'Missing required svix-signature header.' };
  }

  const expectedBase64 = computeSvixSignature(secret, id, rawTimestamp, opts.rawBody);
  const expectedBuf = Buffer.from(expectedBase64, 'utf8');

  // Svix signature header may contain space-separated signatures: "v1,sig1 v1,sig2 v2,sig3"
  const tokens = sigHeader.split(/\s+/).filter(Boolean);
  let matched = false;

  for (const token of tokens) {
    const commaIdx = token.indexOf(',');
    if (commaIdx === -1) continue;
    const version = token.slice(0, commaIdx).trim();
    const sigValue = token.slice(commaIdx + 1).trim();

    if (version === 'v1' && sigValue) {
      try {
        const candidateBuf = Buffer.from(sigValue, 'utf8');
        if (candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf)) {
          matched = true;
          break;
        }
      } catch {
        // Continue checking next token
      }
    }
  }

  if (!matched) {
    return { ok: false, reason: 'Invalid Svix webhook signature.' };
  }

  return { ok: true };
}

/**
 * Verifies Mailgun webhook signature.
 * Mailgun webhooks include a signature object: { timestamp, token, signature }
 * Computed as HMAC-SHA256(secret, `${timestamp}${token}`) -> hex.
 */
export function verifyMailgunWebhook(params: {
  secret: string;
  timestamp?: string | number;
  token?: string;
  signature?: string;
  toleranceSeconds?: number;
  currentTimeSeconds?: number;
}): { ok: boolean; reason?: string } {
  const secret = String(params.secret || '').trim();
  if (!secret) return { ok: false, reason: 'Mailgun secret is not configured.' };

  const timestamp = params.timestamp !== undefined ? String(params.timestamp).trim() : '';
  const token = String(params.token || '').trim();
  const signature = String(params.signature || '').trim();

  if (!timestamp || !token || !signature) {
    return { ok: false, reason: 'Missing required Mailgun signature fields (timestamp, token, signature).' };
  }

  let tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || tsNum <= 0) {
    return { ok: false, reason: 'Invalid Mailgun timestamp.' };
  }
  if (tsNum > 1e11) tsNum = Math.floor(tsNum / 1000);

  const tolerance = params.toleranceSeconds ?? 900; // 15 minutes standard Mailgun tolerance
  const now = params.currentTimeSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - tsNum) > tolerance) {
    return { ok: false, reason: 'Mailgun webhook timestamp expired.' };
  }

  const expectedHex = crypto.createHmac('sha256', secret).update(`${timestamp}${token}`).digest('hex');
  const cleanProvided = signature.toLowerCase().trim();

  if (!/^[a-f0-9]+$/.test(cleanProvided)) {
    return { ok: false, reason: 'Invalid signature encoding.' };
  }

  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(cleanProvided, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { ok: true };
    }
  } catch {
    // mismatch
  }

  return { ok: false, reason: 'Invalid Mailgun webhook signature.' };
}

/**
 * Verifies SendGrid Event Webhook signature.
 * SendGrid sends X-Twilio-Email-Event-Webhook-Signature and X-Twilio-Email-Event-Webhook-Timestamp.
 */
export function verifySendgridWebhook(params: {
  secret: string;
  timestamp?: string | number;
  signatureHeader?: string;
  rawBody: Buffer | string;
  toleranceSeconds?: number;
  currentTimeSeconds?: number;
}): { ok: boolean; reason?: string } {
  const secret = String(params.secret || '').trim();
  if (!secret) return { ok: false, reason: 'SendGrid secret is not configured.' };

  const rawBodyStr = params.rawBody instanceof Buffer ? params.rawBody.toString('utf8') : String(params.rawBody);
  const rawTimestamp = params.timestamp !== undefined ? String(params.timestamp).trim() : '';
  const sigHeader = String(params.signatureHeader || '').trim();

  if (!sigHeader) {
    return { ok: false, reason: 'Missing SendGrid signature header.' };
  }

  if (rawTimestamp) {
    let tsNum = Number(rawTimestamp);
    if (!Number.isFinite(tsNum) || tsNum <= 0) {
      return { ok: false, reason: 'Invalid SendGrid webhook timestamp format.' };
    }
    if (tsNum > 1e11) tsNum = Math.floor(tsNum / 1000);
    const tolerance = params.toleranceSeconds ?? 300;
    const now = params.currentTimeSeconds ?? Math.floor(Date.now() / 1000);
    if (Math.abs(now - tsNum) > tolerance) {
      return { ok: false, reason: 'SendGrid webhook timestamp expired.' };
    }
  }

  // Calculate HMAC-SHA256 (supporting both timestamp-prefixed and direct payload)
  const toSignWithTs = rawTimestamp ? `${rawTimestamp}${rawBodyStr}` : rawBodyStr;
  const expectedHexWithTs = crypto.createHmac('sha256', secret).update(toSignWithTs).digest('hex');
  const expectedBase64WithTs = crypto.createHmac('sha256', secret).update(toSignWithTs).digest('base64');
  const expectedHexRaw = crypto.createHmac('sha256', secret).update(rawBodyStr).digest('hex');
  const expectedBase64Raw = crypto.createHmac('sha256', secret).update(rawBodyStr).digest('base64');

  const cleanSig = sigHeader.replace(/^sha256=|^v1=/, '').trim();

  for (const expected of [expectedHexWithTs, expectedBase64WithTs, expectedHexRaw, expectedBase64Raw]) {
    try {
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(cleanSig, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return { ok: true };
      }
    } catch {
      // continue
    }
  }

  return { ok: false, reason: 'Invalid SendGrid webhook signature.' };
}

/**
 * Constant-time hex string equality check.
 */
export function timingSafeHexCompare(expectedHex: string, providedHex: string): boolean {
  try {
    const cleanExpected = expectedHex.trim().toLowerCase();
    const cleanProvided = providedHex.trim().toLowerCase();
    if (!/^[a-f0-9]+$/.test(cleanProvided) || !/^[a-f0-9]+$/.test(cleanExpected)) return false;
    const a = Buffer.from(cleanExpected, 'hex');
    const b = Buffer.from(cleanProvided, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Constant-time raw string equality check.
 */
export function timingSafeStringCompare(expected: string, provided: string): boolean {
  try {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
