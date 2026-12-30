# Varkyro Repair Changelog

**Release Pass:** Master Production Hardening, Repair & Completion Pass  
**Date:** 2026-12-22

All existing features, `LandingPage.tsx`, `FirstPage.tsx` (`/first-page`), `bun.lock`, reference images, SDKs, and migrations `001`–`010` were preserved.

---

## Added Files (Across Security & Master Production Hardening Passes)

- **`/supabase/migrations/011_distributed_queue_dkim_ip_and_observability.sql`** — Additive, RLS-hardened migration with UUID `profiles(id)` FKs for `job_queue` (with atomic `claim_next_job` RPC using `FOR UPDATE SKIP LOCKED`), `job_idempotency_keys`, `domain_dkim_keys`, `ip_pools`, `dedicated_ips`, `attachment_objects`, and `provider_health_events`.
- **`/server/services/dkimKeyService.ts`** — Per-domain unique 2048-bit RSA DKIM keys (AES-256-GCM encrypted at rest), key rotation, RFC 6376 `relaxed/relaxed` canonicalization, `signMimeMessageWithDkim`, and `verifyDkimSignatureLocal`.
- **`/server/workers/distributedQueue.ts`** — PostgreSQL `claim_next_job` (`FOR UPDATE SKIP LOCKED`) + `job_idempotency_keys` adapter (`enqueueJobToPostgres`, `claimNextJobFromPostgres`, `finishPostgresJob`, `getDistributedQueueStatus`).
- **`/server/inbound/attachmentScanner.ts`** — Real ClamAV `clamd` TCP `zINSTREAM\0` scanner + strict MIME/extension/magic-byte (PE/ELF/Mach-O)/EICAR heuristic fallback.
- **`/server/inbound/objectStorage.ts`** — Pure-Node AWS SigV4 S3/Cloudflare R2/MinIO-compatible object storage adapter with path-traversal rejection.
- **`/server/services/ipWarmupService.ts`** — Tenant-isolated dedicated IP pools, 14-day staged warm-up caps (`50` → `50,000`), quota reservation, and auto-pause thresholds (`bounce >= 2.0%` or `complaint >= 0.1%`).
- **`/server/services/observability.ts`** — W3C `traceparent` propagation middleware (`x-varkyro-trace-id`), structured JSON logs (`STRUCTURED_LOGS=true`), `p50`/`p95`/`p99` rolling latency percentiles, and OTLP env awareness.
- **`/tests/security-hardening-master.test.ts`** — 7-test security hardening regression suite.
- **`/tests/production-master-hardening.test.ts`** — 9-test master production hardening suite covering migration 011, RFC 6376 DKIM round-trip & SMTP wire signing, ClamAV/EICAR, SigV4/path traversal, IP pools/warm-up/tenant isolation, strict residency failover, `extendedChecks` DNS, W3C tracing, admin RBAC, 50-req micro-load check, and backup/restore round-trip.
- **`/Dockerfile` & `/.dockerignore`** — Multi-stage non-root `oven/bun:1.4.5-alpine` container (`USER varkyro`) with `HEALTHCHECK`.
- **10 Engineering, Security, Deliverability, Test & Release Reports** (`VARKYRO-*.md`).

---

## Modified Files

- **`/server/providers/emailAdapter.ts`** — Integrated real RFC 6376 DKIM signing inside `sendViaSmtp` (returning `dkimSigned`, `dkimSelector`, `dkimError`; supporting `requireDkimSignature`) and replaced `activeSocket?.destroy()` with `activeSocket?.end(); activeSocket?.unref?.()` to prevent `ECONNRESET` races.
- **`/server/inbound/attachmentStore.ts`** — Wired `detectHeuristicThreat` into sync `saveInboundAttachment` and added `saveInboundAttachmentAsync` integrating ClamAV + S3/R2 object storage.
- **`/server/routing/regionRouter.ts`** — Expanded `supportedTransports` across all 8 routes in all 5 regions + added `resolveRegionFailoverRoute` with strict GDPR/residency-zone enforcement.
- **`/server/services/domainHealth.ts`** — Added real DNS lookups for MTA-STS (`_mta-sts`), TLS-RPT (`_smtp._tls`), BIMI (`default._bimi`), and PTR/rDNS inside `extendedChecks` (keeping `checks` at 6 core items for backward compatibility).
- **`/server/db/supabaseClient.ts`** — Added `getDatabaseMonitoringSnapshot()`.
- **`/server/store.ts`** — Added `domainDkimKeys`, `domainReputation`, `completedJobIdempotencyKeys`, and `workerHealthMeta` persistence.
- **`/server/workers/jobWorker.ts`** — Persisted idempotency keys, stale-lock recovery, owner-isolated DLQ replay, DNS-resolved SSRF checks, and `getWorkerHealthSnapshot()`.
- **`/server/inbound/mimeParser.ts` & `/server/inbound/smtpServer.ts`** — Untrusted `Authentication-Results` rejection (`trustedAuthBoundary: false`), `MAX_MIME_PARTS = 64`, global/per-IP connection caps, invalid-command disconnect cap, and `INBOUND_SMTP_REQUIRE_TLS`.
- **`/src/lib/dataService.ts`** — Removed static hardcoded placeholder DKIM public key.
- **`/server.ts`** — Registered `observabilityMiddleware`, hardened headers, added `WEBHOOK_SIGNING_SECRET`/`API_SIGNING_SECRET` readiness blockers, upgraded `/api/v1/admin/worker-health` with `distributedQueue`, added `GET /api/v1/admin/observability` (`requireAdmin`), added owner-scoped `/api/v1/ip-pools*` endpoints, added `POST /api/v1/domains/:id/dkim/rotate` and `/dkim/self-test`, and updated `startServer()` to fail closed (`process.exit(1)`) when `REQUIRE_SUPABASE=true` and Supabase is unavailable.
- **`/railway.toml`, `/netlify.toml`, `/render.yaml`, `/.env.example`** — Updated Railway (`DOCKERFILE`), Netlify (frontend-only + HSTS), Render (security/queue/storage/observability env vars), and `.env.example` safe placeholders.
- **`/docs/api-reference.md` & `/README.md`** — Documented migration `011`, new routes, and deployment split.
- **`/tests/inbound-smtp-and-subscriptions.test.ts`** — Updated assertion for spoofed `Authentication-Results` rejection.
