# Varkyro Security Audit

**Audit Date:** 2026-12-22  
**Target:** Varkyro Email Platform (`server.ts`, `server/`, `src/`, `supabase/migrations/001`–`011`, `firestore.rules`, `Dockerfile`, `render.yaml`, `railway.toml`, `netlify.toml`)  
**Methodology:** Static source audit, dependency audit (`bun audit`), negative/regression security testing (`tests/security-and-api.test.ts`, `tests/security-hardening-master.test.ts`, `tests/production-master-hardening.test.ts`), auth/header/input boundary inspection.

> **Disclaimer:** Security audits reduce attack surface and eliminate verified vulnerabilities; they do not guarantee invulnerability. Findings below clearly separate verified code-level safeguards from residual risks and external verification blockers.

---

## 1. Security Posture by Control Domain

### 1.1 Secrets & Cryptographic Controls
- **Per-Domain DKIM Signing Keys & RFC 6376 Pipeline (`server/services/dkimKeyService.ts`, `server/providers/emailAdapter.ts`) — FIXED & VERIFIED:**
  - Unique **2048-bit RSA key pair per `(ownerId, domainName)`**; static shared key removed from both client and server.
  - Private keys are encrypted at rest with **AES-256-GCM** using an HKDF-derived key from `DKIM_ENCRYPTION_KEY` (falling back to `API_SIGNING_SECRET`, required in production).
  - Full **RFC 6376 `relaxed/relaxed` canonicalization**, `signMimeMessageWithDkim`, and `verifyDkimSignatureLocal` are wired directly into outbound SMTP `DATA` transmission (`sendViaSmtp`).
  - Public APIs expose only DNS TXT metadata; key rotation (`POST /api/v1/domains/:id/dkim/rotate`) enforces `full_access` and tenant ownership; self-test (`POST /api/v1/domains/:id/dkim/self-test`) verifies sign/verify round-trips.
- **Production Readiness & Fail-Closed DB Gate (`server.ts`) — FIXED & VERIFIED:**
  - `evaluateHealthAndReadiness()` treats missing `WEBHOOK_SIGNING_SECRET`, `API_SIGNING_SECRET`, and Supabase connectivity as production blockers.
  - When `REQUIRE_SUPABASE=true`, `startServer()` **fails closed (`process.exit(1)`)** if Supabase PostgreSQL is unavailable or non-durable.
- **Razorpay Sandbox Secrets (`server.ts:5244–5256`) — CONTAINED RISK:**
  - Ephemeral `crypto.randomBytes(32)` sandbox secrets are used strictly in non-production fallback when live keys are omitted (production returns `503` unless live keys or `RAZORPAY_ALLOW_SANDBOX=true` are set).
- **Secret Redaction in Error Logging — VERIFIED:**
  - Supabase error tests confirm bearer tokens and API keys are sanitized before logging (`tests/persistence-and-supabase-errors.test.ts`).

### 1.2 Authentication, Authorization & Tenant Isolation
- **API Keys:** Stored hashed with SHA-256; scoped (`sending_access` vs `full_access`); owner-isolated rotation and revocation.
- **Session & Admin RBAC:** `resolveCallerSession` verifies caller identity; admin endpoints (`GET /api/v1/admin/worker-health`, `GET /api/v1/admin/observability`) enforce `requireAdmin`.
- **Tenant Isolation:** Verified across domains, webhooks, templates, mailboxes, dead-letter job replay (`404` cross-tenant), and dedicated IP pools (`/api/v1/ip-pools*`).
- **OTP Hardening:** Cooldown, attempt lockout, expiration, constant-time HMAC-SHA256 verification, and single-use invalidation verified in `tests/security-and-api.test.ts`.
- **Firestore Rules (`firestore.rules`):** Enforces default-deny, verified user authentication, and `ownerId == request.auth.uid`.

### 1.3 Inbound Email, Malware Scanning & Object Storage
- **Spoofed `Authentication-Results` Rejection (`server/inbound/mimeParser.ts`, `server/inbound/smtpServer.ts`) — FIXED & VERIFIED:**
  - Raw TCP SMTP strictly sets `trustedAuthBoundary: false`; sender-supplied `Authentication-Results` headers are ignored (`none` + `[untrusted-sender-header-ignored]`).
  - `POST /api/v1/inbound/webhook` enables `trustedAuthBoundary` only when a signing secret is configured **and** `TRUST_RELAY_AUTH_RESULTS === 'true'`.
- **SMTP Abuse & Resource Limits (`server/inbound/smtpServer.ts`) — FIXED & VERIFIED:**
  - Configurable `INBOUND_SMTP_MAX_CONNECTIONS` (default `100`), `INBOUND_SMTP_MAX_PER_IP_MIN` (default `30/min`), invalid-command disconnect cap (`5` → `421`), and `INBOUND_SMTP_REQUIRE_TLS`.
- **MIME Fuzz Protection (`server/inbound/mimeParser.ts`) — FIXED & VERIFIED:**
  - Capped multipart traversal at `MAX_MIME_PARTS = 64` (verified against 120-part fuzzed payload).
- **Attachment Antivirus & Object Storage (`server/inbound/attachmentScanner.ts`, `server/inbound/objectStorage.ts`, `server/inbound/attachmentStore.ts`) — FIXED & VERIFIED (LIVE INFRA PENDING):**
  - Real ClamAV `clamd` TCP `zINSTREAM\0` scanner adapter wired into `saveInboundAttachmentAsync`.
  - Built-in heuristic fallback blocks disallowed executable extensions/MIME types, PE/ELF/Mach-O magic bytes, and EICAR signatures.
  - Pure-Node AWS SigV4 S3/Cloudflare R2/MinIO adapter rejects path-traversal keys. Live ClamAV daemon and live S3/R2 bucket testing remain pending credentials.

### 1.4 Outbound Webhooks & SSRF Protection
- `assertSafeWebhookTarget` resolves hostnames and blocks loopback, private RFC 1918, link-local, and cloud metadata ranges before dispatching outbound webhook HTTP requests.
- Residual note: Harden DNS rebinding TOCTOU further with container/host egress firewall rules.

### 1.5 HTTP Security Headers, Observability & Container Hardening
- **`server.ts` Headers — FIXED & VERIFIED:**
  - `app.disable('x-powered-by')`; emits `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Strict-Transport-Security` (when `IS_PRODUCTION || req.secure`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - `netlify.toml` and `render.yaml` reinforce edge security headers (`HSTS`, `nosniff`, `Referrer-Policy`).
  - `X-Frame-Options: DENY` intentionally omitted in preview/dev so AI Studio iframe preview remains functional. Enforce `Content-Security-Policy` + `frame-ancestors 'self'` at the public production edge/CDN.
- **Tracing (`server/services/observability.ts`):** Propagates W3C `traceparent` and `x-varkyro-trace-id`, supports structured JSON logs (`STRUCTURED_LOGS=true`), exposes `p50`/`p95`/`p99` metrics strictly behind `requireAdmin`.
- **Container (`Dockerfile`, `.dockerignore`):** Multi-stage non-root `oven/bun:1.4.5-alpine` build with `HEALTHCHECK`; build verification blocked (`DOCKER_NOT_INSTALLED`).

### 1.6 Dependency Security
- **`bun audit v1.4.5`:** **0 vulnerabilities found** across **510 checked packages (233 ms)**.

---

## 2. External / Unverified Security Items
- Live execution of migrations `001`–`011` and RLS policy enforcement across real JWT roles (`BLOCKED` — Supabase creds absent).
- Live TLS/STARTTLS certificate chain validation on public SMTP port 25/587 (`BLOCKED` — sandbox).
- Live ClamAV `clamd` daemon & live S3/R2 bucket access control checks (`BLOCKED` — live services absent).
- Live SPF/DKIM/DMARC/MTA-STS/TLS-RPT/BIMI/PTR verification with external mail receivers (`BLOCKED`).
- Staging DAST / penetration test & container image CVE scan (Trivy/Grype) (`BLOCKED` / `NOT TESTED`).
