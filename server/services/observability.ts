import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const MAX_LATENCY_SAMPLES = 1000;
const latencySamplesMs: number[] = [];
let totalRequestsObserved = 0;
let total5xxObserved = 0;

function generateTraceId(): string {
  return crypto.randomBytes(16).toString('hex');
}

function generateSpanId(): string {
  return crypto.randomBytes(8).toString('hex');
}

export function parseOrCreateTraceparent(headerValue?: string): {
  traceId: string;
  spanId: string;
  traceparent: string;
} {
  if (typeof headerValue === 'string') {
    const match = headerValue.trim().match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i);
    if (match) {
      const spanId = generateSpanId();
      return {
        traceId: match[1].toLowerCase(),
        spanId,
        traceparent: `00-${match[1].toLowerCase()}-${spanId}-${match[3].toLowerCase()}`,
      };
    }
  }
  const traceId = generateTraceId();
  const spanId = generateSpanId();
  return {
    traceId,
    spanId,
    traceparent: `00-${traceId}-${spanId}-01`,
  };
}

export function recordRequestLatencySample(durationMs: number, statusCode: number): void {
  totalRequestsObserved += 1;
  if (statusCode >= 500) total5xxObserved += 1;
  latencySamplesMs.push(Math.max(0, durationMs));
  if (latencySamplesMs.length > MAX_LATENCY_SAMPLES) {
    latencySamplesMs.shift();
  }
}

export function computePercentiles(samples: number[]): { p50: number; p95: number; p99: number } {
  if (samples.length === 0) return { p50: 0, p95: 0, p99: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (pct: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * pct))];
  return {
    p50: Number(pick(0.5).toFixed(2)),
    p95: Number(pick(0.95).toFixed(2)),
    p99: Number(pick(0.99).toFixed(2)),
  };
}

export function getObservabilitySnapshot() {
  const mem = process.memoryUsage();
  const percentiles = computePercentiles(latencySamplesMs);
  return {
    otelConfigured: Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()),
    otelEndpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() || null,
    totalRequestsObserved,
    total5xxObserved,
    sampleWindowSize: latencySamplesMs.length,
    latencyMs: percentiles,
    uptimeSeconds: Math.floor(process.uptime()),
    memoryMb: {
      rss: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      heapUsed: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
      heapTotal: Math.round((mem.heapTotal / (1024 * 1024)) * 10) / 10,
    },
  };
}

export function observabilityMiddleware(req: Request, res: Response, next: NextFunction): void {
  const startedNs = process.hrtime.bigint();
  const trace = parseOrCreateTraceparent(req.header('traceparent'));
  res.locals.traceId = trace.traceId;
  res.locals.spanId = trace.spanId;
  res.setHeader('x-varkyro-trace-id', trace.traceId);
  res.setHeader('traceparent', trace.traceparent);

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedNs) / 1_000_000;
    recordRequestLatencySample(durationMs, res.statusCode);
    if (process.env.STRUCTURED_LOGS === 'true') {
      console.log(
        JSON.stringify({
          level: res.statusCode >= 500 ? 'error' : 'info',
          service: 'varkyro-api',
          traceId: trace.traceId,
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Number(durationMs.toFixed(2)),
          ts: new Date().toISOString(),
        })
      );
    }
  });
  next();
}
