# Varkyro Release and Rollback Guide

**Updated:** 2026-12-22  
**Target Topology:**  
- **Backend API & Worker:** Render (`render.yaml`, `bun install --frozen-lockfile`, `bun run start:api`), backed by **Supabase PostgreSQL** (authoritative DB) and **Varkyro Native Auth** (Argon2id + direct Google/GitHub OAuth).  
- **Frontend SPA:** **Cloudflare Pages** (`cloudflare/wrangler.pages.toml` + `public/_redirects`, with `varkyro-web` in `render.yaml` kept only as legacy fallback).

---

## 1. Pre-Release Checklist

1. Run clean verification on the release branch:
   - `bun install --frozen-lockfile`
   - `bun run lint` (`tsc --noEmit` → 0 errors)
   - `bun run build` (`vite build` → clean `dist/`)
   - `npm test -- --test-concurrency=1` (109/109 pass expected)
   - `npm run test:sdks` (Node/TS, JS, Python pass) + `cd sdks/go && go test ./...`
   - `bun audit` (0 vulnerabilities)
2. Take a **full Supabase PostgreSQL backup / snapshot** before applying migrations.
3. Confirm required secrets are configured in Render Dashboard env vars (never committed to git or placed in `VITE_*` Cloudflare Pages vars):
   - `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `ADMIN_EMAILS`
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `REQUIRE_SUPABASE=true`
   - `DISTRIBUTED_QUEUE_BACKEND=postgres`, `STRUCTURED_LOGS=true`, optional `OTEL_EXPORTER_OTLP_ENDPOINT`
   - `WEBHOOK_SIGNING_SECRET`, `API_SIGNING_SECRET`, `DKIM_ENCRYPTION_KEY`
   - Inbound & attachment hardening: `INBOUND_SMTP_REQUIRE_TLS=true`, `INBOUND_SMTP_MAX_CONNECTIONS=100`, `INBOUND_SMTP_MAX_PER_IP_MIN=30`, `TRUST_RELAY_AUTH_RESULTS=false`, `CLAMAV_*`, `S3_*`
   - Provider secrets: Email/SMTP, Razorpay (`RAZORPAY_ALLOW_SANDBOX` unset), WhatsApp, SMS

---

## 2. Release Steps (Staging First, Then Production)

1. **Apply Database Migrations** against target Supabase PostgreSQL in exact order:
   1. Run `supabase/migrations/preflight_identity_check.sql` and verify clean output.
   2. Apply `001_varkyro_schema.sql` through `011_distributed_queue_dkim_ip_and_observability.sql` sequentially.
   3. Confirm RLS is enabled on all tenant tables, unique index exists on `domains (owner_id, domain_name)`, and `claim_next_job` RPC is present.
2. **Deploy API (`varkyro-api`)** on Render:
   - Build: `bun install --frozen-lockfile`
   - Start: `bun run start:api` (`API_ONLY=true NODE_ENV=production bun server.ts`)
   - Wait for `/api/health` (`200`) and `/api/health/ready` (`200`, zero blockers). Note: if `REQUIRE_SUPABASE=true` and DB is unreachable, startup intentionally exits with code `1`.
3. **Deploy Frontend SPA (frontend-only)** on Cloudflare Pages (`cloudflare/wrangler.pages.toml`):
   - Build: `bun install --frozen-lockfile && bun run build:client`
   - Publish: `dist/` with SPA rewrite `/* /index.html 200` via `public/_redirects` (`dist/_redirects`)
4. **Post-Deploy Smoke Verification**:
   - Load `/` (`LandingPage`), `/first-page` (`FirstPage`), and dashboard login via Firebase Auth.
   - Verify unauthenticated calls to `/api/v1/*` return `401`.
   - Verify non-admin calls to `/api/v1/admin/worker-health` and `/api/v1/admin/observability` return `403`.
   - Verify `X-Powered-By` is absent, `x-varkyro-trace-id` / `traceparent` are returned, and hardened headers are present.
   - Run `POST /api/v1/domains/:id/dkim/self-test` and send a real test transactional email; verify DKIM/SPF/DMARC `pass` in receiver headers.
   - Verify ClamAV scan + S3/R2 upload on a test inbound email attachment.
   - Verify Razorpay webhook signature check with a signed test event.
   - Monitor `/api/v1/jobs/dead-letter`, `/api/v1/admin/worker-health`, and `/api/v1/admin/observability` for 30 minutes post-launch.

---

## 3. Rollback Procedure

### Application Rollback (Fast — ~1–2 minutes)
1. In Render (API) and Cloudflare Pages (Frontend), roll back to the **previous known-good deployment** for API and SPA.
2. Re-verify `/api/health`, `/api/health/ready`, login, and core email sending routes.
3. Preserve dead-letter jobs in `/api/v1/jobs/dead-letter` for root-cause inspection before replaying.

### Database Rollback
- Migrations `007`–`011` are additive/alignment-safe. Avoid destructive `DROP TABLE` rollbacks while live traffic is active.
- If a migration introduces a blocking regression:
  1. Pause writes / place API in maintenance mode.
  2. Restore from the pre-release Supabase PostgreSQL snapshot / PITR taken in Step 1.2.
  3. Roll back the API image to match the restored schema and re-run smoke checks.

### Secret / DKIM Key Compromise Rollback
1. Rotate `WEBHOOK_SIGNING_SECRET` / `API_SIGNING_SECRET` immediately and redeploy.
2. Call `POST /api/v1/domains/:id/dkim/rotate` for affected domains, publish the new DNS TXT selector record, verify propagation, then retire the old selector.
3. If `DKIM_ENCRYPTION_KEY` must be rotated, re-encrypt stored records before retiring the prior key version.
