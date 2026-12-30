const encoder = new TextEncoder();

function toHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualString(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return mismatch === 0;
}

export async function computeWebhookSignature(secret, timestamp, rawBody) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto subtle API is required to compute webhook signatures.');
  }
  const key = await subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const bodyStr = typeof rawBody === 'string' ? rawBody : new TextDecoder().decode(rawBody);
  const sig = await subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${bodyStr}`));
  return `v1=${toHex(new Uint8Array(sig))}`;
}

export async function verifyWebhookSignature({
  payload,
  signatureHeader,
  timestampHeader,
  secret,
  toleranceSeconds = 300,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!secret || !signatureHeader || !timestampHeader) return false;
  const parsedTs = Number(timestampHeader);
  if (!Number.isFinite(parsedTs)) return false;
  if (toleranceSeconds > 0 && Math.abs(nowEpochSeconds - parsedTs) > toleranceSeconds) {
    return false;
  }
  const expected = await computeWebhookSignature(secret, timestampHeader, payload);
  return timingSafeEqualString(expected, String(signatureHeader).trim());
}
