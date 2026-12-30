/**
 * VARKYRO EMAIL — Failure Isolation & Circuit Breaker Layer
 * Ensures a fault in one module (e.g. MCP, Storage, Realtime, Edge) never
 * crashes Login, Email delivery, or the main portal.
 */

export type CircuitState = 'closed' | 'open' | 'half_open';

export interface ModuleCircuitStatus {
  module: string;
  state: CircuitState;
  consecutiveFailures: number;
  totalFailures: number;
  totalSuccesses: number;
  lastError?: string;
  lastFailureAtIso?: string;
  lastSuccessAtIso?: string;
  openedUntilMs?: number;
  lastLatencyMs: number;
}

interface InternalCircuit {
  state: CircuitState;
  consecutiveFailures: number;
  totalFailures: number;
  totalSuccesses: number;
  lastError?: string;
  lastFailureAtIso?: string;
  lastSuccessAtIso?: string;
  openedUntilMs: number;
  lastLatencyMs: number;
  failureThreshold: number;
  cooldownMs: number;
}

const circuits = new Map<string, InternalCircuit>();

function getOrCreateCircuit(moduleKey: string): InternalCircuit {
  let c = circuits.get(moduleKey);
  if (!c) {
    c = {
      state: 'closed',
      consecutiveFailures: 0,
      totalFailures: 0,
      totalSuccesses: 0,
      openedUntilMs: 0,
      lastLatencyMs: 0,
      failureThreshold: 3,
      cooldownMs: 30_000,
    };
    circuits.set(moduleKey, c);
  }
  return c;
}

export class CircuitOpenError extends Error {
  public readonly moduleKey: string;
  public readonly retryAfterMs: number;
  constructor(moduleKey: string, retryAfterMs: number) {
    super(`Service module "${moduleKey}" is temporarily isolated (circuit open). Retry in ${Math.ceil(retryAfterMs / 1000)}s.`);
    this.name = 'CircuitOpenError';
    this.moduleKey = moduleKey;
    this.retryAfterMs = retryAfterMs;
  }
}

export class TimeoutError extends Error {
  public readonly moduleKey: string;
  constructor(moduleKey: string, timeoutMs: number) {
    super(`Operation in module "${moduleKey}" exceeded timeout of ${timeoutMs}ms.`);
    this.name = 'TimeoutError';
    this.moduleKey = moduleKey;
  }
}

export async function executeWithTimeout<T>(
  moduleKey: string,
  fn: () => Promise<T>,
  timeoutMs = 5000
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T>([
      fn(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(moduleKey, timeoutMs)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function executeWithIsolation<T>(
  moduleKey: string,
  fn: () => Promise<T>,
  options: {
    timeoutMs?: number;
    retries?: number;
    fallback?: () => T;
    shouldCountFailure?: (err: unknown) => boolean;
  } = {}
): Promise<T> {
  const c = getOrCreateCircuit(moduleKey);
  const now = Date.now();

  if (c.state === 'open') {
    if (now < c.openedUntilMs) {
      if (options.fallback) return options.fallback();
      throw new CircuitOpenError(moduleKey, c.openedUntilMs - now);
    }
    c.state = 'half_open';
  }

  const maxAttempts = 1 + Math.max(0, Math.min(options.retries ?? 0, 2));
  const timeoutMs = options.timeoutMs ?? 8000;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const started = Date.now();
    try {
      const value = await executeWithTimeout(moduleKey, fn, timeoutMs);
      c.lastLatencyMs = Date.now() - started;
      c.consecutiveFailures = 0;
      c.totalSuccesses += 1;
      c.state = 'closed';
      c.lastSuccessAtIso = new Date().toISOString();
      c.openedUntilMs = 0;
      return value;
    } catch (err) {
      lastErr = err;
      c.lastLatencyMs = Date.now() - started;
      const countAsFailure = options.shouldCountFailure ? options.shouldCountFailure(err) : true;
      if (!countAsFailure) {
        break;
      }
      c.consecutiveFailures += 1;
      c.totalFailures += 1;
      c.lastError = err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200);
      c.lastFailureAtIso = new Date().toISOString();
      if (c.consecutiveFailures >= c.failureThreshold) {
        c.state = 'open';
        c.openedUntilMs = Date.now() + c.cooldownMs;
        break;
      }
    }
  }

  if (options.fallback) return options.fallback();
  throw lastErr;
}

export function getCircuitStatus(moduleKey: string): ModuleCircuitStatus {
  const c = getOrCreateCircuit(moduleKey);
  const now = Date.now();
  const effectiveState: CircuitState =
    c.state === 'open' && now >= c.openedUntilMs ? 'half_open' : c.state;
  return {
    module: moduleKey,
    state: effectiveState,
    consecutiveFailures: c.consecutiveFailures,
    totalFailures: c.totalFailures,
    totalSuccesses: c.totalSuccesses,
    lastError: c.lastError,
    lastFailureAtIso: c.lastFailureAtIso,
    lastSuccessAtIso: c.lastSuccessAtIso,
    openedUntilMs: c.openedUntilMs || undefined,
    lastLatencyMs: c.lastLatencyMs,
  };
}

export function getAllCircuitStatuses(): ModuleCircuitStatus[] {
  const keys = Array.from(circuits.keys()).sort();
  return keys.map(getCircuitStatus);
}

export function resetCircuitForTest(moduleKey?: string): void {
  if (moduleKey) {
    circuits.delete(moduleKey);
  } else {
    circuits.clear();
  }
}
