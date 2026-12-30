import {
  VarkyroAuthenticationError,
  VarkyroError,
  VarkyroNotFoundError,
  VarkyroRateLimitError,
  VarkyroValidationError,
} from './errors.js';
import { computeWebhookSignature, verifyWebhookSignature } from './webhooks.js';

const DEFAULT_BASE_URL = 'https://varkyro.com';

export class VarkyroClient {
  constructor(options) {
    const resolved = typeof options === 'string' ? { apiKey: options } : options || {};
    if (!resolved.apiKey || typeof resolved.apiKey !== 'string') {
      throw new VarkyroAuthenticationError('Varkyro API key or Bearer token is required.');
    }
    this.apiKey = resolved.apiKey.trim();
    this.baseUrl = (resolved.baseUrl || DEFAULT_BASE_URL).replace(/\/$/, '');
    this.timeoutMs = resolved.timeoutMs ?? 15000;
    this.maxRetries = resolved.maxRetries ?? 2;
    this.fetchImpl = resolved.fetch ?? globalThis.fetch;

    this.emails = {
      send: (input) => this._request('POST', '/api/v1/emails', input),
      list: async (direction = 'sending') => {
        const res = await this._request(
          'GET',
          `/api/v1/emails?direction=${encodeURIComponent(direction)}`
        );
        return res.emails || [];
      },
      get: async (id) => {
        const res = await this._request('GET', `/api/v1/emails/${encodeURIComponent(id)}`);
        return res.email;
      },
    };

    this.domains = {
      list: async () => (await this._request('GET', '/api/v1/domains')).domains || [],
      get: async (id) =>
        (await this._request('GET', `/api/v1/domains/${encodeURIComponent(id)}`)).domain,
      create: async (input) => (await this._request('POST', '/api/v1/domains', input)).domain,
      verify: (id) =>
        this._request('POST', `/api/v1/domains/${encodeURIComponent(id)}/verify`),
      health: (id) =>
        this._request('POST', `/api/v1/domains/${encodeURIComponent(id)}/health`),
      delete: (id) =>
        this._request('DELETE', `/api/v1/domains/${encodeURIComponent(id)}`),
    };

    this.domainHealth = {
      scan: (input) => this._request('POST', '/api/v1/domain-health/scan', input),
      history: async (domain) => {
        const qs = domain ? `?domain=${encodeURIComponent(domain)}` : '';
        return (await this._request('GET', `/api/v1/domain-health/history${qs}`)).reports || [];
      },
    };

    this.templates = {
      list: async () => (await this._request('GET', '/api/v1/templates')).templates || [],
      get: async (idOrSlug) =>
        (await this._request('GET', `/api/v1/templates/${encodeURIComponent(idOrSlug)}`)).template,
      create: async (input) =>
        (await this._request('POST', '/api/v1/templates', input)).template,
      update: async (id, input) =>
        (await this._request('PATCH', `/api/v1/templates/${encodeURIComponent(id)}`, input)).template,
      preview: (id, variables = {}) =>
        this._request('POST', `/api/v1/templates/${encodeURIComponent(id)}/preview`, { variables }),
      delete: (id) =>
        this._request('DELETE', `/api/v1/templates/${encodeURIComponent(id)}`),
    };

    this.otp = {
      issue: (input) => this._request('POST', '/api/v1/mmd/otp/issue', input),
      verify: (input) => this._request('POST', '/api/v1/mmd/otp/verify', input),
    };

    this.webhooks = {
      list: async () => (await this._request('GET', '/api/v1/webhooks')).webhooks || [],
      create: (input) => this._request('POST', '/api/v1/webhooks', input),
      events: async (limit = 25) =>
        (await this._request('GET', `/api/v1/webhooks/events?limit=${limit}`)).events || [],
      update: async (id, input) =>
        (await this._request('PATCH', `/api/v1/webhooks/${encodeURIComponent(id)}`, input)).webhook,
      test: (id, event) =>
        this._request(
          'POST',
          `/api/v1/webhooks/${encodeURIComponent(id)}/test`,
          event ? { event } : {}
        ),
      delete: (id) =>
        this._request('DELETE', `/api/v1/webhooks/${encodeURIComponent(id)}`),
      verifySignature: verifyWebhookSignature,
    };

    this.apiKeys = {
      list: async () => (await this._request('GET', '/api/v1/apikeys')).apiKeys || [],
      create: (input) => this._request('POST', '/api/v1/apikeys', input),
      rotate: (id) =>
        this._request('POST', `/api/v1/apikeys/${encodeURIComponent(id)}/rotate`),
      revoke: (id) =>
        this._request('DELETE', `/api/v1/apikeys/${encodeURIComponent(id)}`),
    };

    this.requests = {
      list: async (filters = {}) => {
        const qs = new URLSearchParams();
        if (filters.method) qs.set('method', filters.method);
        if (filters.status) qs.set('status', filters.status);
        if (filters.endpoint) qs.set('endpoint', filters.endpoint);
        if (filters.limit) qs.set('limit', String(filters.limit));
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        return (await this._request('GET', `/api/v1/requests${suffix}`)).requests || [];
      },
      get: async (requestId) =>
        (await this._request('GET', `/api/v1/requests/${encodeURIComponent(requestId)}`)).request,
    };

    this.analytics = {
      summary: () => this._request('GET', '/api/v1/mmd/analytics'),
    };
  }

  health() {
    return this._request('GET', '/api/health');
  }

  async _request(method, path, body) {
    const url = `${this.baseUrl}${path}`;
    let lastError;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }

      const requestId = response.headers.get('x-varkyro-request-id') || undefined;
      const rawText = await response.text();
      let payload = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = { raw: rawText };
        }
      }

      if (response.ok) return payload;

      const msg =
        typeof payload.error === 'string'
          ? payload.error
          : `Request failed with HTTP ${response.status}`;

      if (response.status === 429 || response.status === 502 || response.status === 503) {
        const retryHdr = response.headers.get('retry-after');
        const retrySec = retryHdr ? Number(retryHdr) : undefined;
        lastError =
          response.status === 429
            ? new VarkyroRateLimitError(msg, {
                retryAfterSeconds: Number.isFinite(retrySec) ? retrySec : undefined,
                requestId,
                details: payload,
              })
            : new VarkyroError(msg, {
                statusCode: response.status,
                code: 'upstream_error',
                requestId,
                details: payload,
              });
        if (attempt < this.maxRetries) {
          const waitMs =
            Number.isFinite(retrySec) && retrySec > 0 && retrySec <= 5
              ? retrySec * 1000
              : Math.min(1500, 150 * Math.pow(2, attempt));
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        throw lastError;
      }

      if (response.status === 401 || response.status === 403) {
        throw new VarkyroAuthenticationError(msg, response.status, requestId, payload);
      }
      if (response.status === 404) {
        throw new VarkyroNotFoundError(msg, requestId, payload);
      }
      if (response.status === 400 || response.status === 422) {
        throw new VarkyroValidationError(msg, response.status, requestId, payload);
      }

      throw new VarkyroError(msg, {
        statusCode: response.status,
        code: payload.code || 'api_error',
        requestId,
        details: payload,
      });
    }

    throw lastError || new VarkyroError('Request failed.');
  }
}

export {
  VarkyroError,
  VarkyroAuthenticationError,
  VarkyroValidationError,
  VarkyroNotFoundError,
  VarkyroRateLimitError,
  computeWebhookSignature,
  verifyWebhookSignature,
};
