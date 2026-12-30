# Varkyro Production Readiness Checklist

**Date:** 2026-12-22  
**Overall Verdict:** **CODE-READY FOR STAGING DEPLOY — NOT YET LIVE-VERIFIED FOR PUBLIC PRODUCTION**

The codebase, TypeScript compilation, Vite production build, dependency audit, Node/JS/Python SDK tests, and **109 automated tests (27 suites)** all pass. Public production launch remains gated only on live external infrastructure, database migrations (`001`–`011`), and real provider credentials.

---

## 1. Completed & Verified in Repository

- [x] Existing UI, `LandingPage.tsx`, `FirstPage.tsx` (`/first-page`), reference images, branding, SDKs, `bun.lock`, and migrations `001`–`010` preserved
- [x] Vite production build passes (`compile_applet`)
- [x] TypeScript type check passes with 0 errors (`lint_applet` / `tsc --noEmit`)
- [x] `bun audit v1.4.5`: 0 vulnerabilities found across 510 packages (233 ms)
- [x] Automated test suite: **109 passed, 0 failed, 0 cancelled, 0 skipped (27 suites, 23.57 s)**
- [x] Node/TS (`1.31 s`), JS (`1.18 s`), and Python (`0.52 s`) SDK unit tests passing
- [x] Additive migration `011_distributed_queue_dkim_ip_and_observability.sql` (PostgreSQL `FOR UPDATE SKIP LOCKED` queue, idempotency keys, encrypted DKIM keys, IP pools, dedicated IPs, attachment objects, provider health events)
- [x] Fail-closed DB startup when `REQUIRE_SUPABASE=true` (`process.exit(1)` if unavailable/non-durable)
- [x] Unique 2048-bit RSA per-domain DKIM keys (AES-256-GCM encrypted) + RFC 6376 `relaxed/relaxed` signing wired into SMTP `DATA` + `POST /api/v1/domains/:id/dkim/self-test`
- [x] Extended DNS checks (`extendedChecks`: MTA-STS, TLS-RPT, BIMI, PTR) alongside the 6 core `checks`
- [x] Dedicated IP pools & 14-day warm-up caps (`50` → `50,000`) with auto-pause on bounce ≥ `2.0%` or complaint ≥ `0.1%`
- [x] Multi-region failover router with strict GDPR/residency-zone pinning
- [x] ClamAV `clamd` TCP `zINSTREAM` scanner + EICAR/magic-byte/MIME heuristics + pure-Node SigV4 S3/R2/MinIO adapter
- [x] Raw inbound SMTP ignores spoofed `Authentication-Results` headers + rate/connection/command/TLS limits + `MAX_MIME_PARTS = 64`
- [x] W3C `traceparent` tracing, structured JSON logs (`STRUCTURED_LOGS=true`), `p50`/`p95`/`p99` metrics, and admin-only `GET /api/v1/admin/observability`
- [x] Hardened HTTP headers (`x-powered-by` disabled, `Permissions-Policy`, `COOP`, `HSTS`, `nosniff`, `Referrer-Policy`)
- [x] Deployment configs ready: `render.yaml`, `railway.toml` (`DOCKERFILE`), `netlify.toml` (frontend-only), `Dockerfile`, `.dockerignore`

---

## 2. Mandatory External Launch Gates (Pending Live Credentials / Infra)

- [ ] **Supabase PostgreSQL:** Supply live `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`; run `preflight_identity_check.sql`; apply migrations `001`–`011` in exact order; verify live RLS policies with real JWTs.
- [ ] **Firebase Admin:** Supply live `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, and `ADMIN_EMAILS`.
- [ ] **Secrets Vault / Deploy Env Vars:** Set `DKIM_ENCRYPTION_KEY`, verify `WEBHOOK_SIGNING_SECRET` & `API_SIGNING_SECRET`, set `REQUIRE_SUPABASE=true` and `DISTRIBUTED_QUEUE_BACKEND=postgres`, and keep `RAZORPAY_ALLOW_SANDBOX` unset/false.
- [ ] **Email Deliverability & DNS:** Configure live SMTP/ESP keys (Resend/Brevo/SMTP), SPF/DKIM/DMARC/MX/PTR/MTA-STS/TLS-RPT/BIMI DNS records, valid TLS cert for STARTTLS, and run live Gmail/Outlook/Yahoo/Apple Mail inbox placement tests.
- [ ] **ClamAV & Object Storage:** Provision live `clamd` service (`CLAMAV_*`) and S3/Cloudflare R2 bucket (`S3_*`).
- [ ] **Billing (Razorpay), WhatsApp & SMS:** Supply live credentials and verify Indian DLT / webhook signature flows on staging/live.
- [ ] **Edge Security Headers:** Enforce `Content-Security-Policy` and `frame-ancestors 'self'` at the public CDN/reverse proxy for `varkyro.com`.
- [ ] **CI Checks Missing in Sandbox:** Run `go test ./...` for `sdks/go`, `docker build .` + container CVE scan (Trivy/Grype), staging k6 load tests, and DAST / penetration test.
