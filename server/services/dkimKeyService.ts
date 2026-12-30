import crypto from 'node:crypto';
import {
  persistentStore,
  persistStoreNow,
  type ServerDomainDkimKeyRecord,
} from '../store.ts';

const DKIM_KEY_VERSION = 'v1';
const DEFAULT_SELECTOR = 'varkyro';

function deriveEncryptionKey(version = DKIM_KEY_VERSION): Buffer {
  const configured =
    process.env.DKIM_ENCRYPTION_KEY?.trim() ||
    process.env.API_SIGNING_SECRET?.trim() ||
    '';

  if (!configured) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'DKIM_ENCRYPTION_KEY (or API_SIGNING_SECRET) must be set in production to encrypt per-domain DKIM private keys.'
      );
    }
    // Non-production deterministic dev key derived from process metadata so local dev restarts stay readable
    return crypto
      .createHash('sha256')
      .update(`varkyro-dev-dkim-key:${version}:${process.cwd()}`)
      .digest();
  }

  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(configured, 'utf8'),
      Buffer.from(`varkyro-dkim-salt-${version}`, 'utf8'),
      Buffer.from('varkyro-dkim-private-key-aes256gcm', 'utf8'),
      32
    )
  );
}

function encryptPrivateKeyPem(privateKeyPem: string): {
  iv: string;
  authTag: string;
  ciphertext: string;
  keyVersion: string;
} {
  const key = deriveEncryptionKey(DKIM_KEY_VERSION);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(privateKeyPem, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
    keyVersion: DKIM_KEY_VERSION,
  };
}

function decryptPrivateKeyPem(envelope: {
  iv: string;
  authTag: string;
  ciphertext: string;
  keyVersion: string;
}): string {
  const key = deriveEncryptionKey(envelope.keyVersion || DKIM_KEY_VERSION);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
}

function extractSpkiBase64(publicKeyPem: string): string {
  return publicKeyPem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function keyStoreId(ownerId: string, domainName: string): string {
  return `${ownerId}::${domainName.trim().toLowerCase()}`;
}

export interface PublicDkimDnsInfo {
  selector: string;
  recordName: string;
  dnsTxtValue: string;
  publicKeyBase64: string;
  fingerprintSha256: string;
  keyBits: number;
  createdAtIso: string;
  rotatedAtIso?: string;
}

function toPublicInfo(rec: ServerDomainDkimKeyRecord): PublicDkimDnsInfo {
  return {
    selector: rec.selector,
    recordName: `${rec.selector}._domainkey`,
    dnsTxtValue: `v=DKIM1; k=rsa; p=${rec.publicKeyBase64}`,
    publicKeyBase64: rec.publicKeyBase64,
    fingerprintSha256: rec.fingerprintSha256,
    keyBits: rec.keyBits,
    createdAtIso: rec.createdAtIso,
    rotatedAtIso: rec.rotatedAtIso,
  };
}

function generateNewRecord(
  ownerId: string,
  domainName: string,
  selector = DEFAULT_SELECTOR
): ServerDomainDkimKeyRecord {
  const cleanDomain = domainName.trim().toLowerCase();
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const publicKeyBase64 = extractSpkiBase64(publicKey);
  const fingerprintSha256 = crypto
    .createHash('sha256')
    .update(publicKeyBase64)
    .digest('hex')
    .slice(0, 32);
  const nowIso = new Date().toISOString();

  return {
    id: `dkimk_${crypto.randomUUID().slice(0, 12)}`,
    ownerId,
    domainName: cleanDomain,
    selector,
    algorithm: 'rsa-sha256',
    keyBits: 2048,
    publicKeyBase64,
    fingerprintSha256,
    privateKeyEncrypted: encryptPrivateKeyPem(privateKey),
    createdAtIso: nowIso,
  };
}

/**
 * Returns the unique per-domain 2048-bit RSA DKIM public key record.
 * Private keys are encrypted at rest with AES-256-GCM and NEVER returned here.
 */
export function getOrCreateDomainDkimKey(
  ownerId: string,
  domainName: string,
  selector = DEFAULT_SELECTOR
): PublicDkimDnsInfo {
  const id = keyStoreId(ownerId, domainName);
  const existing = persistentStore.domainDkimKeys[id];
  if (existing) {
    return toPublicInfo(existing);
  }
  const created = generateNewRecord(ownerId, domainName, selector);
  persistentStore.domainDkimKeys[id] = created;
  persistStoreNow();
  return toPublicInfo(created);
}

/**
 * Rotates the per-domain DKIM key pair safely. Optionally accepts a new selector
 * so both old and new public keys can coexist during DNS propagation.
 */
export function rotateDomainDkimKey(
  ownerId: string,
  domainName: string,
  newSelector?: string
): PublicDkimDnsInfo {
  const id = keyStoreId(ownerId, domainName);
  const existing = persistentStore.domainDkimKeys[id];
  const selector = newSelector?.trim() || existing?.selector || DEFAULT_SELECTOR;
  const fresh = generateNewRecord(ownerId, domainName, selector);
  fresh.rotatedAtIso = new Date().toISOString();
  persistentStore.domainDkimKeys[id] = fresh;
  persistStoreNow();
  return toPublicInfo(fresh);
}

/**
 * Server-only helper for signing outbound mail headers with the domain's private key.
 * Never expose the returned digest input or private key over any HTTP response.
 */
export function signDigestWithDomainDkimKey(
  ownerId: string,
  domainName: string,
  canonicalContent: string
): { selector: string; signatureBase64: string; algorithm: 'rsa-sha256' } | null {
  const rec = persistentStore.domainDkimKeys[keyStoreId(ownerId, domainName)];
  if (!rec) return null;
  const privatePem = decryptPrivateKeyPem(rec.privateKeyEncrypted);
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(canonicalContent, 'utf8');
  signer.end();
  return {
    selector: rec.selector,
    signatureBase64: signer.sign(privatePem, 'base64'),
    algorithm: 'rsa-sha256',
  };
}

function canonicalizeHeaderRelaxed(name: string, value: string): string {
  const unfolded = value.replace(/\r?\n[ \t]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
  return `${name.trim().toLowerCase()}:${unfolded}`;
}

export function canonicalizeBodyRelaxed(rawBody: string): string {
  const normalized = rawBody.replace(/\r?\n/g, '\r\n');
  const lines = normalized.split('\r\n').map((line) =>
    line.replace(/[ \t]+/g, ' ').replace(/[ \t]+$/g, '')
  );
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.length > 0 ? `${lines.join('\r\n')}\r\n` : '\r\n';
}

function splitMimeHeadersAndBody(rawMime: string): { headersPart: string; bodyPart: string } {
  const crlfIdx = rawMime.indexOf('\r\n\r\n');
  if (crlfIdx !== -1) {
    return {
      headersPart: rawMime.slice(0, crlfIdx),
      bodyPart: rawMime.slice(crlfIdx + 4),
    };
  }
  const lfIdx = rawMime.indexOf('\n\n');
  if (lfIdx !== -1) {
    return {
      headersPart: rawMime.slice(0, lfIdx),
      bodyPart: rawMime.slice(lfIdx + 2),
    };
  }
  return { headersPart: rawMime, bodyPart: '' };
}

function parseMimeHeaderPairs(headersPart: string): Array<{ name: string; value: string }> {
  const unfolded = headersPart.replace(/\r?\n([ \t]+)/g, ' $1');
  const lines = unfolded.split(/\r?\n/).filter(Boolean);
  const pairs: Array<{ name: string; value: string }> = [];
  for (const line of lines) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    pairs.push({
      name: line.slice(0, colon).trim(),
      value: line.slice(colon + 1).trim(),
    });
  }
  return pairs;
}

export interface DkimSignResult {
  signed: boolean;
  signedMime: string;
  selector?: string;
  domain?: string;
  dkimHeader?: string;
  bodyHashBase64?: string;
  error?: string;
}

const DEFAULT_SIGNED_HEADERS = ['from', 'to', 'subject', 'date', 'message-id', 'mime-version'];

/**
 * Signs an RFC 5322 MIME message with RFC 6376 DKIM-Signature (rsa-sha256, relaxed/relaxed).
 * Never exposes the private key.
 */
export function signMimeMessageWithDkim(params: {
  rawMime: string;
  ownerId: string;
  domainName: string;
  signedHeaders?: string[];
}): DkimSignResult {
  const cleanDomain = params.domainName.trim().toLowerCase();
  const rec = persistentStore.domainDkimKeys[keyStoreId(params.ownerId, cleanDomain)];
  if (!rec) {
    return {
      signed: false,
      signedMime: params.rawMime,
      error: `No DKIM key registered for ${cleanDomain}`,
    };
  }

  try {
    const { headersPart, bodyPart } = splitMimeHeadersAndBody(params.rawMime);
    const allHeaders = parseMimeHeaderPairs(headersPart);
    const wanted = params.signedHeaders || DEFAULT_SIGNED_HEADERS;
    const chosen: Array<{ name: string; value: string }> = [];

    for (const target of wanted) {
      const lower = target.toLowerCase();
      const found = [...allHeaders].reverse().find((h) => h.name.toLowerCase() === lower);
      if (found) chosen.push(found);
    }
    if (chosen.length === 0) {
      return {
        signed: false,
        signedMime: params.rawMime,
        error: 'No signable RFC 5322 headers found in MIME payload.',
      };
    }

    const canonBody = canonicalizeBodyRelaxed(bodyPart);
    const bh = crypto.createHash('sha256').update(canonBody, 'utf8').digest('base64');
    const hTag = chosen.map((h) => h.name.toLowerCase()).join(':');
    const ts = Math.floor(Date.now() / 1000);

    const dkimHeaderPrefix =
      `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${cleanDomain}; s=${rec.selector}; ` +
      `t=${ts}; h=${hTag}; bh=${bh}; b=`;

    const signingLines = chosen.map((h) => canonicalizeHeaderRelaxed(h.name, h.value));
    signingLines.push(canonicalizeHeaderRelaxed('dkim-signature', dkimHeaderPrefix));
    const signingInput = signingLines.join('\r\n');

    const privatePem = decryptPrivateKeyPem(rec.privateKeyEncrypted);
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput, 'utf8');
    signer.end();
    const signatureBase64 = signer.sign(privatePem, 'base64');

    const dkimHeader = `DKIM-Signature: ${dkimHeaderPrefix}${signatureBase64}`;
    const signedMime = `${dkimHeader}\r\n${params.rawMime}`;
    return {
      signed: true,
      signedMime,
      selector: rec.selector,
      domain: cleanDomain,
      dkimHeader,
      bodyHashBase64: bh,
    };
  } catch (err) {
    return {
      signed: false,
      signedMime: params.rawMime,
      error: err instanceof Error ? err.message : 'DKIM signing failed.',
    };
  }
}

/**
 * Verifies an RFC 6376 DKIM-Signature header locally against a base64 SPKI RSA public key.
 */
export function verifyDkimSignatureLocal(params: {
  rawMime: string;
  publicKeyBase64: string;
}): { valid: boolean; selector?: string; domain?: string; reason?: string } {
  const { headersPart, bodyPart } = splitMimeHeadersAndBody(params.rawMime);
  const allHeaders = parseMimeHeaderPairs(headersPart);
  const sigHeader = allHeaders.find((h) => h.name.toLowerCase() === 'dkim-signature');
  if (!sigHeader) {
    return { valid: false, reason: 'Missing DKIM-Signature header.' };
  }

  const tags: Record<string, string> = {};
  for (const part of sigHeader.value.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) {
      tags[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
    }
  }

  const bhExpected = tags.bh;
  const bValue = (tags.b || '').replace(/\s+/g, '');
  const hList = (tags.h || '').split(':').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!bhExpected || !bValue || hList.length === 0) {
    return { valid: false, reason: 'Malformed DKIM-Signature tags.' };
  }

  const canonBody = canonicalizeBodyRelaxed(bodyPart);
  const bhActual = crypto.createHash('sha256').update(canonBody, 'utf8').digest('base64');
  if (bhActual !== bhExpected) {
    return { valid: false, selector: tags.s, domain: tags.d, reason: 'DKIM body hash mismatch.' };
  }

  const signingLines: string[] = [];
  for (const hName of hList) {
    const found = [...allHeaders].reverse().find((h) => h.name.toLowerCase() === hName);
    if (!found) {
      return { valid: false, selector: tags.s, domain: tags.d, reason: `Missing signed header: ${hName}` };
    }
    signingLines.push(canonicalizeHeaderRelaxed(found.name, found.value));
  }

  const withoutSigValue = sigHeader.value.replace(/(\bb=)[^;]*/i, '$1');
  signingLines.push(canonicalizeHeaderRelaxed('dkim-signature', withoutSigValue));
  const signingInput = signingLines.join('\r\n');

  const publicKeyPem = `-----BEGIN PUBLIC KEY-----\n${params.publicKeyBase64.match(/.{1,64}/g)?.join('\n')}\n-----END PUBLIC KEY-----`;
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput, 'utf8');
  verifier.end();
  const ok = verifier.verify(publicKeyPem, Buffer.from(bValue, 'base64'));
  return {
    valid: ok,
    selector: tags.s,
    domain: tags.d,
    ...(ok ? {} : { reason: 'Cryptographic RSA-SHA256 verification failed.' }),
  };
}
