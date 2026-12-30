import crypto from 'node:crypto';

export interface VarkyroClientOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
}

export class VarkyroError extends Error {
  statusCode?: number;
  code?: string;
  requestId?: string;
  details?: unknown;

  constructor(
    message: string,
    options?: { statusCode?: number; code?: string; requestId?: string; details?: unknown }
  ) {
    super(message);
    this.name = 'VarkyroError';
    this.statusCode = options?.statusCode;
    this.code = options?.code;
    this.requestId = options?.requestId;
    this.details = options?.details;
  }
}

export class VarkyroAuthenticationError extends VarkyroError {
  constructor(message = 'Unauthorized', statusCode = 401, requestId?: string, details?: unknown) {
    super(message, { statusCode, code: 'unauthorized', requestId, details });
    this.name = 'VarkyroAuthenticationError';
  }
}

export class VarkyroNotFoundError extends VarkyroError {
  constructor(message = 'Resource not found', requestId?: string, details?: unknown) {
    super(message, { statusCode: 404, code: 'not_found', requestId, details });
    this.name = 'VarkyroNotFoundError';
  }
}

export class VarkyroRateLimitError extends VarkyroError {
  retryAfterSeconds?: number;
  constructor(message = 'Rate limit exceeded', options?: { retryAfterSeconds?: number; requestId?: string; details?: unknown }) {
    super(message, { statusCode: 429, code: 'rate_limit_exceeded', requestId: options?.requestId, details: options?.details });
    this.name = 'VarkyroRateLimitError';
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function computeWebhookSignature(secret: string, timestamp: string | number, payload: string): string {
  const content = `${timestamp}.${payload}`;
  return crypto.createHmac('sha256', secret).update(content, 'utf8').digest('hex');
}

export function verifyWebhookSignature(options: {
  payload: string;
  signatureHeader: string;
  timestampHeader: string | number;
  secret: string;
  toleranceSeconds?: number;
  nowEpochSeconds?: number;
}): boolean {
  const { payload, signatureHeader, timestampHeader, secret, toleranceSeconds = 300 } = options;
  const now = options.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const tsNum = typeof timestampHeader === 'string' ? parseInt(timestampHeader, 10) : timestampHeader;

  if (Number.isFinite(tsNum) && toleranceSeconds > 0) {
    if (Math.abs(now - tsNum) > toleranceSeconds) {
      return false;
    }
  }

  const cleanSig = signatureHeader.replace(/^sha256=/, '').trim();
  const expected = computeWebhookSignature(secret, timestampHeader, payload);

  try {
    const a = Buffer.from(cleanSig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export class VarkyroNodeClient {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;

  constructor(options: string | VarkyroClientOptions) {
    const opts = typeof options === 'string' ? { apiKey: options } : options;
    if (!opts?.apiKey) {
      throw new VarkyroAuthenticationError('API key is required for VarkyroNodeClient.');
    }
    this.apiKey = opts.apiKey.trim();
    this.baseUrl = (opts.baseUrl || 'https://varkyro.com').replace(/\/$/, '');
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.maxRetries = opts.maxRetries ?? 2;
  }

  emails = {
    send: (payload: {
      from?: string;
      to: string;
      cc?: string[];
      bcc?: string[];
      replyTo?: string;
      subject?: string;
      html?: string;
      text?: string;
      region?: string;
      strictResidency?: boolean;
      templateId?: string;
      variables?: Record<string, string>;
      attachments?: Array<{
        filename: string;
        contentBase64?: string;
        content?: string;
        contentType?: string;
      }>;
      headers?: Record<string, string>;
    }) => this._request('POST', '/api/v1/emails', payload),
    list: async (direction: 'sending' | 'receiving' = 'sending') => {
      const res = await this._request('GET', `/api/v1/emails?direction=${encodeURIComponent(direction)}`);
      return (res as { emails?: unknown[] }).emails || [];
    },
    get: async (id: string) => {
      const res = await this._request('GET', `/api/v1/emails/${encodeURIComponent(id)}`);
      return (res as { email?: unknown }).email;
    },
  };

  domains = {
    list: async () => ((await this._request('GET', '/api/v1/domains')) as { domains?: unknown[] }).domains || [],
    create: async (data: { domainName: string; region?: string }) =>
      ((await this._request('POST', '/api/v1/domains', data)) as { domain?: unknown }).domain,
    get: async (id: string) =>
      ((await this._request('GET', `/api/v1/domains/${encodeURIComponent(id)}`)) as { domain?: unknown }).domain,
    verify: (id: string) => this._request('POST', `/api/v1/domains/${encodeURIComponent(id)}/verify`),
    health: (id: string) => this._request('POST', `/api/v1/domains/${encodeURIComponent(id)}/health`),
    delete: (id: string) => this._request('DELETE', `/api/v1/domains/${encodeURIComponent(id)}`),
  };

  domainHealth = {
    scan: (data: { domain: string; region?: string }) =>
      this._request('POST', '/api/v1/domain-health/scan', data),
    history: async (domain?: string) => {
      const qs = domain ? `?domain=${encodeURIComponent(domain)}` : '';
      return ((await this._request('GET', `/api/v1/domain-health/history${qs}`)) as { reports?: unknown[] }).reports || [];
    },
  };

  templates = {
    list: async () => ((await this._request('GET', '/api/v1/templates')) as { templates?: unknown[] }).templates || [],
    create: async (data: { name: string; subject: string; bodyPreview?: string; html?: string; category?: string }) =>
      ((await this._request('POST', '/api/v1/templates', data)) as { template?: unknown }).template,
    update: async (id: string, data: { name?: string; subject?: string; bodyPreview?: string; html?: string; category?: string }) =>
      ((await this._request('PATCH', `/api/v1/templates/${encodeURIComponent(id)}`, data)) as { template?: unknown }).template,
    preview: (id: string, variables: Record<string, string>) =>
      this._request('POST', `/api/v1/templates/${encodeURIComponent(id)}/preview`, { variables }),
    get: async (idOrSlug: string) =>
      ((await this._request('GET', `/api/v1/templates/${encodeURIComponent(idOrSlug)}`)) as { template?: unknown }).template,
    delete: (id: string) => this._request('DELETE', `/api/v1/templates/${encodeURIComponent(id)}`),
  };

  otp = {
    issue: (data: { recipient: string; channel?: 'email' | 'whatsapp' | 'sms' | 'totp'; purpose?: string }) =>
      this._request('POST', '/api/v1/mmd/otp/issue', data),
    verify: (data: { otpId?: string; recipient?: string; purpose?: string; code: string }) =>
      this._request('POST', '/api/v1/mmd/otp/verify', data),
  };

  webhooks = {
    list: async () => ((await this._request('GET', '/api/v1/webhooks')) as { webhooks?: unknown[] }).webhooks || [],
    create: (data: { url: string; events?: string[] }) => this._request('POST', '/api/v1/webhooks', data),
    events: async (limit = 25) =>
      ((await this._request('GET', `/api/v1/webhooks/events?limit=${limit}`)) as { events?: unknown[] }).events || [],
    delete: (id: string) => this._request('DELETE', `/api/v1/webhooks/${encodeURIComponent(id)}`),
    verifySignature: verifyWebhookSignature,
  };

  apiKeys = {
    list: async () => ((await this._request('GET', '/api/v1/apikeys')) as { apiKeys?: unknown[] }).apiKeys || [],
    create: (data: { name: string; permission?: string; domainScope?: string }) =>
      this._request('POST', '/api/v1/apikeys', data),
    rotate: (id: string) => this._request('POST', `/api/v1/apikeys/${encodeURIComponent(id)}/rotate`),
    revoke: (id: string) => this._request('DELETE', `/api/v1/apikeys/${encodeURIComponent(id)}`),
  };

  requests = {
    list: async (filters: { method?: string; limit?: number } = {}) => {
      const qs = new URLSearchParams();
      if (filters.method) qs.set('method', filters.method);
      if (filters.limit) qs.set('limit', String(filters.limit));
      const s = qs.toString() ? `?${qs.toString()}` : '';
      return ((await this._request('GET', `/api/v1/requests${s}`)) as { requests?: unknown[] }).requests || [];
    },
  };

  health() {
    return this._request('GET', '/api/health');
  }

  private async _request(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const url = `${this.baseUrl}${path}`;
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const raw = await res.text();
    let data: Record<string, unknown> = {};
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = { raw };
      }
    }

    if (res.ok) return data;
    if (res.status === 401 || res.status === 403) {
      throw new VarkyroAuthenticationError(String(data.error || 'Authentication error'), res.status, undefined, data);
    }
    if (res.status === 404) {
      throw new VarkyroNotFoundError(String(data.error || 'Not found'), undefined, data);
    }
    if (res.status === 429) {
      throw new VarkyroRateLimitError(String(data.error || 'Rate limit exceeded'), { details: data });
    }
    throw new VarkyroError(String(data.error || `HTTP ${res.status}`), { statusCode: res.status, details: data });
  }
}

export const Varkyro = VarkyroNodeClient;

