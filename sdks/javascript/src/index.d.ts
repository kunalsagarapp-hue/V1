export class VarkyroError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: unknown;
}
export class VarkyroAuthenticationError extends VarkyroError {}
export class VarkyroValidationError extends VarkyroError {}
export class VarkyroNotFoundError extends VarkyroError {}
export class VarkyroRateLimitError extends VarkyroError {
  readonly retryAfterSeconds?: number;
}

export declare function computeWebhookSignature(
  secret: string,
  timestamp: string,
  rawBody: string | Uint8Array
): Promise<string>;

export declare function verifyWebhookSignature(input: {
  payload: string | Uint8Array;
  signatureHeader: string;
  timestampHeader: string;
  secret: string;
  toleranceSeconds?: number;
  nowEpochSeconds?: number;
}): Promise<boolean>;

export declare class VarkyroClient {
  constructor(
    options:
      | string
      | {
          apiKey: string;
          baseUrl?: string;
          timeoutMs?: number;
          maxRetries?: number;
          fetch?: typeof globalThis.fetch;
        }
  );
  readonly emails: {
    send(input: {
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
      variables?: Record<string, string | number | boolean>;
      attachments?: Array<{
        filename: string;
        contentBase64?: string;
        content?: string;
        contentType?: string;
      }>;
      headers?: Record<string, string>;
    }): Promise<Record<string, unknown>>;
    list(direction?: 'sending' | 'receiving'): Promise<Array<Record<string, unknown>>>;
    get(id: string): Promise<Record<string, unknown>>;
  };
  readonly domains: {
    list(): Promise<Array<Record<string, unknown>>>;
    get(id: string): Promise<Record<string, unknown>>;
    create(input: {
      domainName: string;
      region?: string;
      enableSending?: boolean;
      enableReceiving?: boolean;
    }): Promise<Record<string, unknown>>;
    verify(id: string): Promise<Record<string, unknown>>;
    health(id: string): Promise<Record<string, unknown>>;
    delete(id: string): Promise<{ deleted: boolean; id: string }>;
  };
  readonly domainHealth: {
    scan(input: { domain: string; region?: string }): Promise<Record<string, unknown>>;
    history(domain?: string): Promise<Array<Record<string, unknown>>>;
  };
  readonly templates: {
    list(): Promise<Array<Record<string, unknown>>>;
    get(idOrSlug: string): Promise<Record<string, unknown>>;
    create(input: {
      name: string;
      subject: string;
      bodyPreview?: string;
      html?: string;
      slug?: string;
      category?: 'transactional' | 'otp' | 'digest';
    }): Promise<Record<string, unknown>>;
    update(
      id: string,
      input: {
        name?: string;
        subject?: string;
        bodyPreview?: string;
        html?: string;
        category?: 'transactional' | 'otp' | 'digest';
      }
    ): Promise<Record<string, unknown>>;
    preview(id: string, variables?: Record<string, string>): Promise<Record<string, unknown>>;
    delete(id: string): Promise<{ deleted: boolean; id: string }>;
  };
  readonly otp: {
    issue(input: {
      recipient: string;
      channel?: 'email' | 'whatsapp' | 'sms' | 'totp';
      purpose?: string;
    }): Promise<Record<string, unknown>>;
    verify(input: {
      otpId?: string;
      recipient?: string;
      purpose?: string;
      code: string;
    }): Promise<Record<string, unknown>>;
  };
  readonly webhooks: {
    list(): Promise<Array<Record<string, unknown>>>;
    create(input: { url: string; events: string[] }): Promise<Record<string, unknown>>;
    events(limit?: number): Promise<Array<Record<string, unknown>>>;
    update(
      id: string,
      input: { active?: boolean; events?: string[] }
    ): Promise<Record<string, unknown>>;
    test(id: string, event?: string): Promise<Record<string, unknown>>;
    delete(id: string): Promise<{ deleted: boolean; id: string }>;
    verifySignature: typeof verifyWebhookSignature;
  };
  readonly apiKeys: {
    list(): Promise<Array<Record<string, unknown>>>;
    create(input: {
      name: string;
      permission?: 'full_access' | 'sending_access';
      domainScope?: string;
    }): Promise<Record<string, unknown>>;
    rotate(id: string): Promise<Record<string, unknown>>;
    revoke(id: string): Promise<{ deleted: boolean; id: string }>;
  };
  readonly requests: {
    list(filters?: {
      method?: string;
      status?: string;
      endpoint?: string;
      limit?: number;
    }): Promise<Array<Record<string, unknown>>>;
    get(requestId: string): Promise<Record<string, unknown>>;
  };
  readonly analytics: {
    summary(): Promise<Record<string, unknown>>;
  };
  health(): Promise<Record<string, unknown>>;
}
