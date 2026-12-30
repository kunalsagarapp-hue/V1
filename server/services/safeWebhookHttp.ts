import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import type { LookupAddress } from 'node:dns';

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  let lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (lower.startsWith('::ffff:')) {
    lower = lower.slice(7);
  }
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '::' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  // Block single-integer / hex numeric IPv4 representations (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(lower)) {
    return true;
  }
  // Block dotted octal/hex IPv4 literals (e.g. 0177.0.0.1, 0x7f.0.0.1)
  if (lower.split('.').length === 4 && /(^|\.)(0[0-7]+|0x[0-9a-f]+)(\.|$)/i.test(lower)) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  // Block IPv6 ULA (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if (
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80:') ||
    lower.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function validateWebhookTargetUrl(rawUrl: string): { valid: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl);
    const isProduction = process.env.NODE_ENV === 'production';
    const allowHttp = process.env.ALLOW_HTTP_WEBHOOKS === 'true' && !isProduction;
    if (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:')) {
      return { valid: false, reason: 'Webhook endpoints must use HTTPS.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'Webhook URLs must not contain embedded credentials.' };
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false, reason: 'Private or loopback webhook hosts are blocked.' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Malformed webhook URL.' };
  }
}

export type WebhookDnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<LookupAddress[]>;

export async function resolveSafeWebhookTarget(
  rawUrl: string,
  lookupFn?: WebhookDnsLookupFn
): Promise<{
  valid: boolean;
  reason?: string;
  parsed?: URL;
  pinnedIp?: string;
  family?: 4 | 6;
}> {
  const base = validateWebhookTargetUrl(rawUrl);
  if (!base.valid) return base;

  const parsed = new URL(rawUrl);
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const resolve = lookupFn || ((h: string, opts: { all: true }) => dns.lookup(h, opts));

  let resolved: LookupAddress[];
  try {
    resolved = await resolve(cleanHost, { all: true });
  } catch (err) {
    return {
      valid: false,
      reason: `DNS lookup failed for webhook host: ${err instanceof Error ? err.message : 'unreachable'}.`,
    };
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    return { valid: false, reason: 'Webhook target did not resolve to any IP address.' };
  }

  for (const addr of resolved) {
    if (isPrivateOrLoopbackHost(addr.address)) {
      return {
        valid: false,
        reason: 'Webhook target resolves to a blocked private or loopback IP address.',
      };
    }
  }

  const chosen = resolved[0];
  return {
    valid: true,
    parsed,
    pinnedIp: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

export interface SafeWebhookDeliveryResult {
  status: number;
  ok: boolean;
  bodyText: string;
  pinnedIp: string;
  redirectedBlocked: boolean;
}

/**
 * Delivers an outbound webhook POST pinned directly to a single validated public IP
 * to defeat DNS rebinding, and never follows HTTP redirects (redirect: 'manual' equivalent).
 */
export async function deliverWebhookSafely(params: {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs?: number;
  lookupFn?: WebhookDnsLookupFn;
}): Promise<SafeWebhookDeliveryResult> {
  const target = await resolveSafeWebhookTarget(params.url, params.lookupFn);
  if (!target.valid || !target.parsed || !target.pinnedIp) {
    throw new Error(target.reason || 'Blocked unsafe webhook target URL.');
  }

  const { parsed, pinnedIp, family } = target;
  const isHttps = parsed.protocol === 'https:';
  const transport = isHttps ? https : http;
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;
  const timeoutMs = params.timeoutMs ?? 5000;
  const bodyBuf = Buffer.from(params.body, 'utf8');

  return new Promise<SafeWebhookDeliveryResult>((resolve, reject) => {
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port,
        path: `${parsed.pathname || '/'}${parsed.search || ''}`,
        method: 'POST',
        headers: {
          ...params.headers,
          Host: parsed.host,
          'Content-Length': String(bodyBuf.byteLength),
        },
        servername: isHttps ? parsed.hostname.replace(/^\[|\]$/g, '') : undefined,
        // Pin DNS resolution directly to the validated public IP so the socket
        // cannot re-resolve to a private/loopback IP (DNS rebinding protection).
        lookup: (_host, opts, cb) => {
          if (opts && typeof opts === 'object' && 'all' in opts && opts.all) {
            cb(null, [{ address: pinnedIp, family: family || 4 }]);
          } else {
            cb(null, pinnedIp, family || 4);
          }
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const maxBytes = 64 * 1024;
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total <= maxBytes) chunks.push(chunk);
        });
        res.on('end', () => {
          const status = res.statusCode || 0;
          const redirectedBlocked = status >= 300 && status < 400;
          resolve({
            status,
            ok: status >= 200 && status < 300,
            bodyText: Buffer.concat(chunks).toString('utf8'),
            pinnedIp,
            redirectedBlocked,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Webhook delivery timed out after ${timeoutMs}ms.`));
    });
    req.on('error', (err) => {
      reject(err);
    });
    req.write(bodyBuf);
    req.end();
  });
}
