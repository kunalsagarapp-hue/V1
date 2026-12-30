# Varkyro Performance & Scalability Report

**Date:** 2026-12-22

> **Measurement Scope:** Benchmarks below come from actual build, type-check, and automated test execution in this sandbox (including a 50-request local micro-load check against `observabilityMiddleware`). Live production load/stress testing (k6/Artillery against deployed Supabase PostgreSQL and live SMTP relays) has **NOT been performed** in this environment.

---

## 1. Verified Execution Timings (Sandbox)

| Check / Suite | Result | Duration |
| :--- | :--- | :--- |
| Vite Production Client Build (`compile_applet`) | PASS | Clean build |
| TypeScript Full Typecheck (`tsc --noEmit` / `lint_applet`) | PASS (0 errors) | Exit code 0 |
| Dependency Audit (`bun audit v1.4.5`, 510 packages) | PASS (0 vulns) | **233 ms** |
| Full Backend & Security Test Suite (`npm test -- --test-concurrency=1`, 109 tests / 27 suites) | PASS (109/109) | **23.57 s** |
| Master Production Hardening Suite (9 tests incl. loopback SMTP DKIM, ClamAV, SigV4, IP warm-up, 50-req micro-load check) | PASS (9/9) | Included in 27 suites |
| Node/TS SDK Test (`sdks/node`) | PASS (1/1) | **1.31 s** |
| JS SDK Test (`sdks/javascript`) | PASS (1/1) | **1.18 s** |
| Python SDK Test (`sdks/python`) | PASS (1/1) | **0.52 s** |

---

## 2. Observability, Resource & Abuse Controls Implemented

- **W3C Tracing & Percentiles (`server/services/observability.ts`):**
  - Propagates `traceparent` and `x-varkyro-trace-id` on every HTTP request.
  - Optional structured JSON logs (`STRUCTURED_LOGS=true`).
  - Rolling latency window exposes real `p50`, `p95`, and `p99` percentiles via admin-only `GET /api/v1/admin/observability` alongside `getDatabaseMonitoringSnapshot()`.
  - OTLP exporter configuration detection (`OTEL_EXPORTER_OTLP_ENDPOINT`).
- **Inbound SMTP Server (`server/inbound/smtpServer.ts`):**
  - Global concurrent socket limit (`INBOUND_SMTP_MAX_CONNECTIONS`, default `100`).
  - Per-IP connection rate limit (`INBOUND_SMTP_MAX_PER_IP_MIN`, default `30/min`).
  - Invalid-command termination after `5` bad commands (`421`).
- **MIME Parser (`server/inbound/mimeParser.ts`):**
  - Multipart segment cap (`MAX_MIME_PARTS = 64`) verified against a 120-part fuzz test.
- **Static Asset Caching (`render.yaml`, `netlify.toml`):**
  - `/assets/*` served with `Cache-Control: public, max-age=31536000, immutable`.
  - `/index.html` served with `no-cache, no-store, must-revalidate`.
- **Worker Scalability (`server/workers/distributedQueue.ts`, migration `011`):**
  - PostgreSQL `claim_next_job` (`FOR UPDATE SKIP LOCKED`) + `job_idempotency_keys` ready for multi-instance worker scaling once `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` and `DISTRIBUTED_QUEUE_BACKEND=postgres` are active.

---

## 3. Remaining Staging Load Verification Items

1. Run **k6 / Artillery** load tests against live Render/Railway staging with pooled Supabase PostgreSQL and live SMTP relays (`p50`/`p95`/`p99` latency, DB pool saturation, queue backlog drain, and outbound backpressure).
2. Confirm horizontal worker replica behavior (`VARKYRO_WORKER_ONLY=true`) against live `claim_next_job` (`FOR UPDATE SKIP LOCKED`) locks.
3. Benchmark live ClamAV `clamd` TCP throughput and S3/R2 upload latency under concurrent inbound attachments.
