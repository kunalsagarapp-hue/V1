# Varkyro REST API v1 Reference

Base URL: `https://varkyro.com` (or `http://127.0.0.1:3000` locally)

All `/api/v1/*` endpoints below require `Authorization: Bearer <vk_api_key_or_varkyro_session_token>` (or `HttpOnly` `varkyro_session` cookie) and isolate data strictly by `ownerId`.

## Emails & Regions

- `POST /api/v1/emails` — Send a transactional email or render a saved `templateId` with `variables`.
  - Body: `{ from?, to, cc?, bcc?, replyTo?, subject?, html?, text?, templateId?, variables?, region?, strictResidency?, attachments?, headers? }`
    - `attachments`: up to 5 objects `{ filename, contentType?, contentBase64 }`
    - `region`: `us-east-1` | `eu-west-1` | `ap-south-1` | `ap-northeast-1` | `sa-east-1`
    - `strictResidency`: boolean (when `true`, pins routing metadata without cross-region fallback)
  - Responses: `200` (`Sent`, `Delivered`, or `Queued (Sandbox)`), `400` invalid payload, `404` template missing, `422` suppressed recipient, `429` quota or rate limit, `502` upstream provider failure.
- `GET /api/v1/emails?direction=sending|receiving` — List workspace email logs.
- `GET /api/v1/emails/:id` — Fetch a single workspace email record.
- `GET /api/v1/regions` — Public regional routing catalog & supported transports.

## Domain Health & Deliverability Intelligence

- `POST /api/v1/domain-health/scan` — Run a live `node:dns` SPF, DKIM (`varkyro._domainkey` / `default._domainkey`), DMARC, MX, Edge A/CNAME, and STARTTLS posture audit for `{ domain, region? }`. Core score uses the 6 `checks`; extended DNS records (**MTA-STS**, **TLS-RPT**, **BIMI**, **PTR / rDNS**) are returned in `extendedChecks`.
- `GET /api/v1/domain-health/history?domain=` — List past workspace domain health reports (latest 50).
- `POST /api/v1/domains/:id/health` — Scan a registered workspace domain by ID and store the report.
- `GET /api/v1/domains/:id/health/report?refresh=true` — Retrieve latest cached report or trigger a fresh scan.

## Domains & DKIM Signing Keys

- `GET /api/v1/domains` / `GET /api/v1/domains/:id`
- `POST /api/v1/domains` (`full_access`) — Register `{ domainName, region, enableSending?, enableReceiving? }` with a unique 2048-bit RSA DKIM key pair (private key encrypted at rest via AES-256-GCM).
- `POST /api/v1/domains/:id/verify` (`full_access`) — Execute live `node:dns` TXT lookup and update domain status.
- `POST /api/v1/domains/:id/dkim/rotate` (`full_access`) — Rotate the domain's unique 2048-bit RSA DKIM selector key pair and return updated public DNS TXT record metadata.
- `POST /api/v1/domains/:id/dkim/self-test` — Run a server-side RFC 6376 `relaxed/relaxed` sign-and-verify round-trip check using the domain's encrypted DKIM key.
- `DELETE /api/v1/domains/:id` (`full_access`)

## Dedicated IP Pools & Warm-Up

- `GET /api/v1/ip-pools` — List tenant-owned dedicated IP pools and IP warm-up states.
- `POST /api/v1/ip-pools` (`full_access`) — Create a dedicated IP pool scoped to the authenticated owner.
- `POST /api/v1/ip-pools/:poolId/ips` (`full_access`) — Assign a dedicated IP to an owned pool with 14-day staged warm-up caps (`50` → `50,000` emails/day).
- `POST /api/v1/ip-pools/:poolId/pause` (`full_access`) — Manually pause or resume sending across an owned pool.
- `POST /api/v1/ip-pools/ips/:ipId/feedback` (`full_access`) — Record bounce/complaint events; automatically pauses sending if bounce rate ≥ `2.0%` or complaint rate ≥ `0.1%`.
- `POST /api/v1/ip-pools/ips/:ipId/reserve` (`full_access`) — Reserve daily warm-up quota before dispatch.

## Templates

- `GET /api/v1/templates` / `GET /api/v1/templates/:idOrSlug`
- `POST /api/v1/templates` (`full_access`) — Create `{ name, subject, bodyPreview?, html?, category? }` with `{{variable}}` placeholders.
- `PATCH /api/v1/templates/:id` (`full_access`) — Update template fields and bump `version` with `versionHistory`.
- `POST /api/v1/templates/:id/preview` — Render HTML-escaped `renderedSubject`, `renderedHtml`, and `renderedText` using `{ variables }`.
- `POST /api/v1/templates/:id/test` — Dispatch a test send to `{ to, from?, variables?, region? }`.
- `DELETE /api/v1/templates/:id` (`full_access`)

## OTP Verification (Leak-Free Server-Verified)

- `GET /api/v1/mmd/otp` — List workspace OTP challenge metadata (never contains plaintext codes or hashes).
- `POST /api/v1/mmd/otp/issue` — Generate a 6-digit OTP hashed with HMAC-SHA256 + per-challenge salt, dispatch via `email` / `whatsapp` / `sms`, enforce 15s resend cooldown (`429`), and return `{ id, recipient, channel, purpose, status, deliveryStatus, attemptsRemaining, expiresAtIso, createdAtIso }`. **Never returns plaintext `code` or `codeHash`.**
- `POST /api/v1/mmd/otp/verify` — Constant-time verification of `{ otpId?, recipient?, purpose?, code }`:
  - `200` on valid single-use verification (`status: "Verified"`)
  - `400` on wrong code (`attemptsRemaining` decremented)
  - `409` on replay of an already verified challenge
  - `410` on expired challenge
  - `429` after 5 failed attempts (`status: "Locked"`)

## Audience, Broadcasts & Suppressions (Dashboard Session)

- `GET /api/v1/audience` — Contacts, custom properties, segments, topics, suppressions, and broadcasts.
- `POST /api/v1/audience/contacts` / `POST /api/v1/audience/contacts/import` (`csvText` or `contacts[]`, optional `segment`).
- `POST /api/v1/broadcasts` / `POST /api/v1/broadcasts/:id/send` / `POST /api/v1/broadcasts/:id/pause` / `POST /api/v1/broadcasts/:id/cancel` — Queues background `email_send` jobs skipping unsubscribed & suppressed contacts.
- `POST /api/v1/suppressions` / `DELETE /api/v1/suppressions/:id`

## Webhooks (`full_access`)

- `GET /api/v1/webhooks` — List endpoints (signing secrets stripped).
- `GET /api/v1/webhooks/events?limit=25` — Sanitized inbound/outbound webhook telemetry feed.
- `POST /api/v1/webhooks` — Register HTTPS URL (SSRF-validated against private IPv4/IPv6 ranges) and event subscriptions.
- `PATCH /api/v1/webhooks/:id` — Toggle `active` or update `events`.
- `POST /api/v1/webhooks/:id/test` — Generate a signed `v1=...` test event.
- `POST /api/v1/webhooks/provider/:provider` — Verify and ingest signed `resend`, `brevo`, `smtp-relay`, or `whatsapp` provider callbacks with idempotency deduplication and automatic bounce/complaint suppression.
- `DELETE /api/v1/webhooks/:id`

## Background Queue, Dead-Letter Recovery & Operations

- `GET /api/v1/jobs/dead-letter` — List workspace-owned failed jobs awaiting inspection or replay.
- `POST /api/v1/jobs/dead-letter/:id/replay` (`full_access`) — Replay an owned dead-letter job (cross-tenant IDs return `404`).
- `GET /api/v1/admin/worker-health` (`admin` only) — Queue depth, stale-lock recovery metrics, and PostgreSQL `distributedQueue` backend status.
- `GET /api/v1/admin/observability` (`admin` only) — Request latency percentiles (`p50`, `p95`, `p99`), W3C trace propagation status, OTLP export configuration, and database monitoring snapshot.

## WhatsApp Cloud API & System Notifications (Dashboard Session)

- `GET /api/v1/whatsapp/status` — Adapter readiness (`Configured` vs `Not Configured`).
- `GET /api/v1/whatsapp/consents` / `POST /api/v1/whatsapp/consents` — E.164 opt-in consent ledger.
- `POST /api/v1/whatsapp/send` — Consent-gated Meta WhatsApp Cloud API v21.0 dispatch.
- `GET /api/v1/notifications/system` / `POST /api/v1/auth/verification-email` / `POST /api/v1/auth/password-reset-email`

## API Keys (`full_access`) & Request History

- `GET /api/v1/requests?method=&status=&endpoint=&limit=` / `GET /api/v1/requests/:id`
- `GET /api/v1/apikeys` / `POST /api/v1/apikeys` / `POST /api/v1/apikeys/:id/rotate` / `DELETE /api/v1/apikeys/:id`

## Health, Readiness & Analytics

- `GET /api/health` — Public server health & persistence status (includes `x-varkyro-trace-id` and W3C `traceparent` headers).
- `GET /api/health/ready` / `GET /api/ready` — Readiness probe returning `503` when production database durability or required signing secrets are missing.
- `GET /api/v1/mmd/analytics` — Real workspace delivery rate, open rate, bounce rate, and median latency.

## Unified Control Center & Enterprise Modules

- `GET /api/v1/control-center` — Aggregated real-time workspace snapshot across domains, IP pools, workflows, security posture, AI agent workforce, channels, onboarding checklist, SRE SLOs, and developer diagnostics.

### AI Email Intelligence & Inbound Rules
- `POST /api/v1/intelligence/analyze` — Score email content, spam triggers, bounce risk, subject line quality, authentication state, and optimal send window (`estimated` / `calculated` evidence labels; never claims inbox delivery without provider evidence).
- `GET /api/v1/intelligence/history?limit=25` — Workspace analysis history, send window recommendation, and provider selection ranking.
- `POST /api/v1/inbound/classify` — Categorize inbound email (`transactional`, `support`, `billing`, `security`, `marketing`, `bounce`, `spam_suspicious`) and compute phishing risk (ignores caller-supplied SPF/DKIM/DMARC claims).
- `GET /api/v1/inbound/search?q=&category=` — Search classified inbound workspace messages.
- `GET /api/v1/inbound/rules` / `POST /api/v1/inbound/rules` / `DELETE /api/v1/inbound/rules/:id` — Owner-isolated inbound routing and quarantine rules.

### Enterprise Automation Workflows
- `GET /api/v1/workflows` — List workspace workflows, starter templates, and execution logs.
- `POST /api/v1/workflows` — Create a drip, behavioral, scheduled, event, journey, lifecycle, or follow-up workflow with optional A/B test split and suppression guard.
- `PATCH /api/v1/workflows/:id/status` — Transition workflow between `draft`, `active`, `paused`, and `archived`.
- `POST /api/v1/workflows/:id/test-run` — Execute a `test` or `dry_run` pass with automatic suppression skipping, deterministic A/B assignment, and execution logging.
- `DELETE /api/v1/workflows/:id`

### Security Intelligence & Incidents
- `GET /api/v1/security/intelligence` — Real 24h posture evaluation (`healthy`, `elevated`, `critical`), risk score, active alerts, control checks, and incidents.
- `POST /api/v1/security/incidents` / `PATCH /api/v1/security/incidents/:id` — Open and update owner/admin-scoped security incidents with timestamped timelines.

### Coordinated AI Agent Workforce
- `GET /api/v1/agents` — List the 14 seeded specialist agents (plus custom agents), tasks, pending approval queue, cross-agent conflict flags, and immutable audit trail.
- `POST /api/v1/agents` — Create a custom specialist agent.
- `POST /api/v1/agents/tasks` — Assign an autonomous read-only internal investigation or a restricted action (automatically held in `awaiting_approval` for all 9 restricted action categories).
- `POST /api/v1/agents/tasks/:id/approval` (`admin` only) — Approve or reject a gated task with full audit attribution.

### Enterprise BI Analytics, Branding, Tickets, Multi-Channel & SRE
- `GET /api/v1/enterprise/analytics?from=&to=` — Custom date-range BI analytics separating `estimated`, `calculated`, and `provider_confirmed` metrics.
- `GET /api/v1/enterprise/analytics/export.csv` — Download workspace analytics as CSV.
- `GET /api/v1/enterprise/branding` / `PATCH /api/v1/enterprise/branding` — White-label organization branding (enforces HTTPS-only logo URLs and valid hex colors).
- `GET /api/v1/enterprise/support-tickets` / `POST /api/v1/enterprise/support-tickets` — Workspace support ticket desk.
- `GET /api/v1/channels/status` — Multi-channel readiness across Email, WhatsApp, SMS, and Web Push.
- `GET /api/v1/channels/history?channel=&limit=50` — Unified masked communication history across Email, WhatsApp, SMS, and OTP scoped strictly by `ownerId`.
- `GET /api/v1/sre/overview` (`admin` only) — SLO targets, latency percentiles, database durability, queue mode, ClamAV/object-storage readiness, and regional routing catalog.

### Batch Sending, Magic Links, OTP Audit & Workflow Replay
- `POST /api/v1/emails/batch` — Send up to 100 transactional messages in one request (`{ emails: [...] }` or JSON array) with per-item quota, suppression, and idempotency enforcement.
- `GET /api/v1/mmd/otp/audit` — Sanitized OTP & magic-link verification audit history (never returns plaintext codes, tokens, or hashes).
- `POST /api/v1/mmd/otp/magic-link` / `POST /api/v1/mmd/otp/magic-link/verify` — Issue and verify SHA-256 hashed, single-use, expiring passwordless magic links with timing-safe comparison.
- `PUT /api/v1/workflows/:id` — Update workflow definition and persist automatic `version` & `versionHistory` snapshots.
- `POST /api/v1/workflows/:id/replay/:logId` — Replay an owned workflow execution log in `test` / `dry_run` mode respecting suppressions.

### Official SDKs
- `sdks/node` (Node.js / TypeScript — tested)
- `sdks/javascript` (JavaScript ESM — tested)
- `sdks/python` (Python 3 — tested)
- `sdks/go` (Go — implemented; requires Go toolchain to execute `go test`)
- `sdks/php` (PHP 8.1+ — implemented; requires PHP runtime to execute smoke test)
- `sdks/ruby` (Ruby 3.0+ — implemented; requires Ruby runtime to execute Minitest)


