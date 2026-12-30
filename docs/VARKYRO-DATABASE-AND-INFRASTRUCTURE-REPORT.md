# Varkyro Database and Infrastructure Report

**Date:** 2026-12-22  
**Primary Database Target:** Supabase PostgreSQL (authoritative source of truth)  
**Auth / Companion Store:** Firebase Authentication & Firestore (`gen-lang-client-0425730227`, DB `ai-studio-3be98f52-8218-44cc-be5a-a9f02091d931`)  
**Deployment Targets:** Render (`render.yaml`), Railway (`railway.toml`), Netlify frontend-only (`netlify.toml`), and Docker (`Dockerfile` / `.dockerignore`)

---

## 1. Supabase PostgreSQL Migration Inventory

All migration files reside in `supabase/migrations/` and are preserved intact:

1. `001_varkyro_schema.sql` — Base schema (UUID `profiles.id`, core tables)
2. `002_production_architecture.sql` — Production tables, indexes, and policies
3. `003_billing_razorpay.sql` — Billing, invoices, and Razorpay records
4. `004_email_infrastructure_v2.sql` — Enhanced email infrastructure tables
5. `005_sync_outbox_and_request_logs.sql` — Outbox pattern & safe API request logs
6. `006_domain_health_notifications_otp.sql` — Domain health, notifications, OTP records
7. `007_identity_uuid_alignment.sql` — Aligns `owner_id` columns to `profiles.id` UUID with `external_uid` TEXT resolution for Firebase UIDs
8. `008_domains_owner_name_unique_index.sql` — Unique index on `(owner_id, domain_name)` for concurrency-safe domain sync
9. `009_messaging_providers_and_routing.sql` — Multi-provider WhatsApp/SMS/email routing tables (additive, UUID FK, RLS enabled)
10. `010_inbound_mailboxes_and_subscriptions.sql` — Inbound emails, threads, mailboxes, and Razorpay subscriptions
11. `011_distributed_queue_dkim_ip_and_observability.sql` — Additive, RLS-hardened tables with UUID `profiles(id)` FKs for `job_queue` (with atomic `claim_next_job` RPC using `FOR UPDATE SKIP LOCKED`), `job_idempotency_keys`, `domain_dkim_keys` (AES-256-GCM encrypted private keys), `ip_pools`, `dedicated_ips`, `attachment_objects`, and `provider_health_events`
- Companion preflight script: `preflight_identity_check.sql`

> **Execution Status:** Static SQL and policy tests pass (`tests/identity-and-deployment.test.ts`, `tests/domain-id-sync.test.ts`, `tests/inbound-smtp-and-subscriptions.test.ts`, `tests/production-master-hardening.test.ts`), **but live execution against a production Supabase PostgreSQL instance is PENDING credentials (`BLOCKED`).**

---

## 2. Database Safety, Identity Model & Fail-Closed Startup

- **Authoritative Persistence:** Supabase PostgreSQL remains ON and authoritative in production. Customer data is never silently reset or redirected to ephemeral files.
- **Fail-Closed Startup (`REQUIRE_SUPABASE=true`):** `startServer()` calls `process.exit(1)` if `REQUIRE_SUPABASE=true` and Supabase is unavailable or non-durable. When `REQUIRE_SUPABASE` is false, degraded production mode returns **`503 Service Unavailable`** on readiness (`/api/ready`, `/api/health/ready`) and database writes.
- **Identity Alignment:** `profiles.id` remains `UUID` everywhere in PostgreSQL; Firebase UIDs (`TEXT`) map through `profiles.external_uid`.
- **Error Hygiene & Monitoring:** `getDatabaseMonitoringSnapshot()` exposes connection/durability health inside admin-only `GET /api/v1/admin/observability`; error logs redact sensitive tokens (`tests/persistence-and-supabase-errors.test.ts`).

---

## 3. Distributed Queue, Object Storage & Shared Infrastructure

- **PostgreSQL Distributed Queue (`server/workers/distributedQueue.ts`):** Implements `enqueueJobToPostgres`, `claimNextJobFromPostgres` (`claim_next_job` RPC using `FOR UPDATE SKIP LOCKED`), `finishPostgresJob`, and `getDistributedQueueStatus` alongside `job_idempotency_keys`.
- **Single-Instance Dev/Test Fallback:** Retains `server/store.ts` (`data/varkyro-store.json`) with immediate `persistStoreNow()`, stale-lock recovery, and corruption backups strictly for local dev/tests.
- **Object Storage (`server/inbound/objectStorage.ts`):** Pure-Node AWS SigV4 adapter supporting S3, Cloudflare R2, and MinIO with path-traversal protection (`saveInboundAttachmentAsync`).
- **Antivirus Scanning (`server/inbound/attachmentScanner.ts`):** Real ClamAV `clamd` TCP `zINSTREAM\0` scanner with built-in EICAR, magic-byte (PE/ELF/Mach-O), and MIME/extension heuristic blocking.
- **Dedicated IP Pools (`server/services/ipWarmupService.ts`):** Tenant-isolated pools with 14-day warm-up cap schedule (`50` → `50,000`) and auto-pause thresholds (`bounce >= 2.0%` or `complaint >= 0.1%`).

---

## 4. Infrastructure & Deployment Files

### `render.yaml`
- **`varkyro-api`** (Bun/Node web service): `bun install --frozen-lockfile`, `bun run start:api`, `healthCheckPath: /api/health`, `REQUIRE_SUPABASE=true`, `DISTRIBUTED_QUEUE_BACKEND=postgres`, `INBOUND_SMTP_REQUIRE_TLS=true`, `TRUST_RELAY_AUTH_RESULTS=false`, `STRUCTURED_LOGS=true`, `generateValue: true` for signing secrets, plus `DKIM_ENCRYPTION_KEY`, `CLAMAV_*`, `S3_*`, and `OTEL_EXPORTER_OTLP_ENDPOINT` configuration slots.
- **`varkyro-web`** (Static site): `bun install --frozen-lockfile && bun run build:client`, publishes `dist/`, immutable asset caching, `no-cache` for `index.html`, SPA rewrite `/* -> /index.html`.

### `railway.toml`
- Uses **`DOCKERFILE`** builder running `bun run start:api` with `/api/health/ready` health check and notes for horizontal worker scaling (`VARKYRO_WORKER_ONLY`).

### `netlify.toml`
- Explicitly **frontend-only**: `bun install --frozen-lockfile && bun run build:client`, publishes `dist/`, SPA rewrite, immutable asset caching, and `Strict-Transport-Security` header.

### `Dockerfile` & `.dockerignore`
- Multi-stage `oven/bun:1.4.5-alpine` image running as non-root `USER varkyro`, with `HEALTHCHECK`.
- **Verification note:** Not built in this environment (`DOCKER_NOT_INSTALLED`).

---

## 5. Firestore Configuration
- Project ID: `gen-lang-client-0425730227`
- Database ID: `ai-studio-3be98f52-8218-44cc-be5a-a9f02091d931`
- Rules (`firestore.rules`) enforce verified user authentication and owner-scoped access.
