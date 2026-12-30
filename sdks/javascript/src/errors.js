export class VarkyroError extends Error {
  constructor(message, { statusCode = 500, code = 'varkyro_error', requestId, details } = {}) {
    super(message);
    this.name = 'VarkyroError';
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

export class VarkyroAuthenticationError extends VarkyroError {
  constructor(message, statusCode = 401, requestId, details) {
    super(message, {
      statusCode,
      code: statusCode === 403 ? 'insufficient_scope' : 'authentication_error',
      requestId,
      details,
    });
    this.name = 'VarkyroAuthenticationError';
  }
}

export class VarkyroValidationError extends VarkyroError {
  constructor(message, statusCode = 400, requestId, details) {
    super(message, { statusCode, code: 'validation_error', requestId, details });
    this.name = 'VarkyroValidationError';
  }
}

export class VarkyroNotFoundError extends VarkyroError {
  constructor(message, requestId, details) {
    super(message, { statusCode: 404, code: 'not_found', requestId, details });
    this.name = 'VarkyroNotFoundError';
  }
}

export class VarkyroRateLimitError extends VarkyroError {
  constructor(message, { retryAfterSeconds, requestId, details } = {}) {
    super(message, {
      statusCode: 429,
      code: 'rate_limit_exceeded',
      requestId,
      details,
    });
    this.name = 'VarkyroRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}
