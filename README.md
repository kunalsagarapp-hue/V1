# VARKYRO

**Enterprise Email Infrastructure, Authentication, Domain Orchestration & Workflow Platform Powered by MMD Core.**

[![Production URL](https://img.shields.io/badge/URL-varkyro.com-09090b?style=flat-square)](https://varkyro.com)
[![Deployment](https://img.shields.io/badge/Deploy-Railway%20Single%20Service-09090b?style=flat-square)](#railway-deployment-guide)
[![Database](https://img.shields.io/badge/Database-Supabase%20PostgreSQL%20(001--021)-09090b?style=flat-square)](#supabase-setup)
[![Runtime](https://img.shields.io/badge/Runtime-Bun%201.4.5%20%C2%B7%20Express%20%C2%B7%20React%2019-09090b?style=flat-square)](#technology-stack)
[![License](https://img.shields.io/badge/License-See%20LICENSE-09090b?style=flat-square)](./LICENSE)

---

## Product Showcase (Current Production Build)

> **Visual Note:** Vector UI previews below match the current production design system (`#000000` / `#08080A` obsidian workspace and `#F8FAFC` / `#FFFFFF` enterprise Trust Center), current navigation, honest telemetry states, and exact INR pricing tiers (`public/assets/readme/*.svg`).

### Landing Page
![VARKYRO Landing Page Preview](./public/assets/readme/landing-page.svg)

### Login & Native Auth Page
![VARKYRO Login Page Preview](./public/assets/readme/login-page.svg)

### Developer Dashboard
![VARKYRO Dashboard Preview](./public/assets/readme/dashboard.svg)

### Pricing Page
![VARKYRO Pricing Page Preview](./public/assets/readme/pricing-page.svg)

### Trust Center
![VARKYRO Trust Center Preview](./public/assets/readme/trust-center.svg)

---

## Table of Contents

- [Email Platform Overview](#email-platform-overview)
- [Features Overview](#features-overview)
- [Pricing Plans (INR Monthly)](#pricing-plans-inr-monthly)
- [Technology Stack](#technology-stack)
- [Project Architecture](#project-architecture)
- [Installation Guide](#installation-guide)
- [Environment Variables](#environment-variables)
- [Supabase Setup](#supabase-setup)
- [Railway Deployment Guide](#railway-deployment-guide)
- [Production Deployment Checklist](#production-deployment-checklist)
- [Security Features](#security-features)
- [API Documentation](#api-documentation)
- [Folder Structure](#folder-structure)
- [Testing & Verification](#testing--verification)
- [Changelog](#changelog)
- [Roadmap](#roadmap)
- [Trust Center & Support](#trust-center--support)

---

## Email Platform Overview

**VARKYRO** is a unified, production-grade email and authentication infrastructure platform built around **MMD Core (Master Management & Distribution)**. A single deployable service serves the frontend SPA, REST API, plugin-based connector gateway, webhooks, Remote MCP server (`/mcp`), and background worker backed solely by **Supabase PostgreSQL (`001–021`)**.

Every workspace reports **honest runtime state** — never fabricated metrics or simulated deliveries:
- Unconfigured mail relays record dispatches as **`Queued (Sandbox)`** rather than claiming live delivery.
- Unconfigured optional integrations report **`Not Connected`** or **`Setup Required`**.
- Fresh workspaces display **`No Data Yet`** until real events exist.

---

## Features Overview

| Capability | Description |
| --- | --- |
| **Native Authentication** | Argon2id password hashing (transparent legacy `scrypt` upgrade), Email OTP, RFC 6238 TOTP 2FA with 8 backup codes, direct Google & GitHub OAuth 2.0, rotating `HttpOnly` sessions, and remote device revocation. |
| **Transactional Email Engine** | Unified outbound pipeline supporting SMTP + RFC 6376 `relaxed/relaxed` DKIM signing, Resend API, Brevo API, SES, SendGrid, Mailgun, Postmark, SparkPost, or honest `Queued (Sandbox)` persistence. |
| **Domain & DNS Verification** | Live server-side authoritative `dns/promises` lookups covering `DKIM`, `SPF`, `DMARC`, `MX`, `A`, `MTA-STS`, `TLS-RPT`, `BIMI`, and `PTR` records. |
| **API Platform & Keys** | Scoped `vk_...` Bearer tokens stored exclusively as SHA-256 hashes at rest (shown once on creation). |
| **Signed Webhooks** | SSRF-safe HTTPS endpoints signed with `v1=` HMAC-SHA256 timestamps plus inbound verification (Svix/Resend, Twilio, Meta, Mailgun, SendGrid, Postmark, Razorpay). |
| **Audience, Templates & Workflows** | Contacts, custom properties, segments, suppression lists, versioned templates, opted-in broadcasts, and event-driven automation rules. |
| **Billing & Invoices** | Server-verified INR Razorpay checkout & subscriptions, HMAC-SHA256 webhook idempotency, GSTIN billing profiles, receipts, and refund workflows. |
| **Observability & Admin Console** | `/api/health` and `/api/health/ready`, W3C `traceparent` propagation, structured JSON logs, latency percentiles (`p50`/`p95`/`p99`), storage catalog, and audit trails. |
| **In-Process Connector Engine** | Free-first centralized hub for AI, developer, productivity, and SSRF-guarded Custom REST connectors with live verification, enable/disable toggles, and redacted logs. See [`docs/CONNECTOR-SETUP-GUIDE.md`](./docs/CONNECTOR-SETUP-GUIDE.md). |
| **Remote MCP Server** | Canonical 16-tool executor exposed via Streamable HTTP (`POST /mcp` + OAuth 2.1 PKCE `S256`) and JSON-RPC (`POST /api/v1/mcp`). |
| **Public Trust Center** | Transparent light-mode governance portal (`/trust`) separating VARKYRO, Founder (**Kunal Sagar**), Official Project Partner (**Kuer Company**), and partner-company **CO Team**. |

---

## Pricing Plans (INR Monthly)

Prices shown in `README.md`, `PricingPage`, `SettingsSection`, and `GET /api/v1/billing/plans` are strictly synchronized.

| Plan | Monthly Price (INR) | Included Volume | Sending Domains | Target Audience & Scope |
| --- | --- | --- | --- | --- |
| **Free** *(Sandbox)* | `₹0` | `1,000 test emails` (`50/day`, Sandbox only) | Up to 1 domain | Developer sandbox & integration testing |
| **Starter** | `₹299 / Month` | `5,000 emails / mo` | Up to 2 domains | Solo developers & early production apps |
| **Basic** | `₹599 / Month` | `10,000 emails / mo` | Up to 3 domains | Growing projects, MVPs & transactional mail |
| **Professional** *(Popular)* | `₹999 / Month` | `25,000 emails / mo` | Up to 5 domains | Teams, SaaS products & API orchestration |
| **Business** | `₹4,999 / Month` | `75,000 emails / mo` | Up to 15 domains | Scaling workloads, priority queue & audit logs |
| **Enterprise** | `₹11,999 / Month` | `200,000 emails / mo` | Up to 30 domains | High-volume multi-region failover & governance |

**Billing Policy:**
- GST extra where applicable.
- All active plans (`Free`–`Enterprise`, up to `₹11,999/mo`) focus on transactional email APIs, DNS authentication, and delivery reliability.
- Previously offered **Enterprise Unlimited (`₹29,000/mo`)** and **Enterprise Ultimate (`₹40,000/mo`)** tiers have been reversibly retired from new purchases (`HTTP 410 PLAN_RETIRED`); existing subscriptions, historical invoices, and webhook records remain intact.
- SMS/OTP channels are billed separately based on actual provider cost + platform margin.
- Razorpay signatures and webhooks are verified server-side with constant-time `crypto.timingSafeEqual` HMAC-SHA256.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Motion, Three.js, Lucide Icons
- **Typography:** `Cormorant Garamond` (editorial display), `Plus Jakarta Sans` (UI/body), `JetBrains Mono` (code & tabular metrics)
- **Backend & Runtime:** Bun `1.4.5` / Node.js + Express (`server.ts`)
- **Primary Database:** Supabase PostgreSQL (`supabase/migrations/001`–`021`) + `pg` live SQL executor
- **Authentication:** Varkyro Native Auth (Argon2id, rotating `HttpOnly` cookies, CSRF double-submit, TOTP 2FA, direct Google & GitHub OAuth 2.0)
- **Billing:** Razorpay Checkout & Subscriptions API + HMAC webhook verification
- **Object Storage:** Pure-Node AWS SigV4 compatible client for Cloudflare R2 / S3
- **AI / MCP:** `@modelcontextprotocol/sdk` (Streamable HTTP + OAuth 2.1 PKCE) & optional `@google/genai`
- **Container & Hosting:** Multi-stage non-root `Dockerfile` + `railway.toml` (single unified Railway service)

---

## Project Architecture

```text
Browser / API Client / MCP Client (https://varkyro.com)
   │
   ▼
Unified VARKYRO Service on Railway (Dockerfile · railway.toml · Bun 1.4.5 · API_ONLY=false)
   ├── Built SPA Frontend (./dist — Landing, Auth, Dashboard, Pricing, Trust Center)
   ├── Express REST API (/api/v1/*) & Health Probes (/api/health, /api/health/ready)
   ├── Varkyro Native Auth (Argon2id · HttpOnly Cookies · CSRF · Direct OAuth 2.0)
   ├── MMD Core Email Engine (SMTP+DKIM, Resend, Brevo, SES, Inbound MX, ClamAV)
   ├── In-Process Connector Gateway & Plugin Enable/Disable Toggles
   ├── Remote MCP Server (/mcp Streamable HTTP + OAuth 2.1 PKCE & /api/v1/mcp)
   └── Background Job Worker (PostgreSQL FOR UPDATE SKIP LOCKED Queue)
          │
          ▼
Authoritative Primary Database: Supabase PostgreSQL (Migrations 001–021 + RLS)
```

- **One Backend, One Frontend, One Domain, One `.env`, One Dashboard.**
- Optional integrations (Email relays, OAuth, Razorpay, S3/R2, WhatsApp, SMS, ClamAV, FCM, Gemini) stay cleanly disabled when unset without crashing startup.

---

## Installation Guide

```bash
# 1. Clone the repository
git clone <your-repo-url> varkyro
cd varkyro

# 2. Install locked dependencies (Bun 1.4.5 is the canonical package manager)
bun install --frozen-lockfile

# 3. Configure environment variables
cp .env.example .env

# 4. Run full-stack development server on http://localhost:3000
npm run dev
```

---

## Environment Variables

All supported variables are documented in [`.env.example`](./.env.example) and split into **Minimal Required** vs **Optional**. Never commit `.env` or real secrets to version control.

### Mandatory (Core Production Startup)
| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set to `production` |
| `PORT` | Server port (default `3000`; injected automatically on Railway) |
| `API_ONLY` | Set to `false` so the single service serves both `dist/` and `/api/*` |
| `APP_URL` | Public HTTPS origin (e.g., `https://varkyro.com`) |
| `REQUIRE_SUPABASE` | Set to `true` to fail closed if PostgreSQL is unreachable |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase service role key |
| `AUTH_ENCRYPTION_KEY` | Strong random secret (32+ bytes) for encrypted keys & tokens |
| `SESSION_SECRET` | Strong random secret for signed session & CSRF cookies |
| `WEBHOOK_SIGNING_SECRET` | HMAC-SHA256 signing secret for outbound webhooks |

### Optional (Cleanly Disabled When Unset)
- **Payments:** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, optional `RAZORPAY_PLAN_*` IDs
- **OAuth 2.0:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`
- **Email Delivery:** `RESEND_API_KEY`, `BREVO_API_KEY`, or `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS`
- **Object Storage:** `R2_*` or `S3_*` credentials for durable attachments and buckets
- **Messaging & Security:** `WHATSAPP_PROVIDER` (+ Meta/AiSensy/Twilio creds), `TEXTLOCAL_API_KEY` / `TEXTLOCAL_SENDER_ID`, `SMS_PROVIDER_API_KEY`, `CLAMAV_HOST` / `CLAMAV_PORT`
- **Push / AI:** `FIREBASE_*` (strictly scoped to secondary FCM push notifications), `GEMINI_API_KEY`

See [`PRODUCTION-ENVIRONMENT-SETUP.md`](./PRODUCTION-ENVIRONMENT-SETUP.md) for the complete operator guide.

---

## Supabase Setup

1. Create a **Supabase PostgreSQL** project (keep your service role key strictly server-side).
2. Run [`supabase/migrations/preflight_identity_check.sql`](./supabase/migrations/preflight_identity_check.sql) if upgrading an existing database.
3. Apply migrations **`001` through `021`** in ascending order from `supabase/migrations/`:
   - `001–010`: Core identity, billing, email engine, outbox, DNS health, domains, messaging, inbound mailboxes
   - `011–013`: Distributed queue (`FOR UPDATE SKIP LOCKED`), encrypted DKIM keys, automations, Festival Intelligence Engine
   - `014–017`: Native Auth, durable source-of-truth tables, `SECURITY DEFINER` lockdown, session rotation
   - `018–021`: Database Cloud, Connectors, MCP OAuth 2.1, durable runtime parity, FCM tokens, live `pg` connection hydration
4. Verify readiness via `GET /api/health/ready` (`supabaseDurable: true`).

Full fresh-install and upgrade runbook: [`docs/database-migration-guide.md`](./docs/database-migration-guide.md).

---

## Railway Deployment Guide

VARKYRO is optimized for **single-service Railway deployment** using the included [`Dockerfile`](./Dockerfile) and [`railway.toml`](./railway.toml):

1. Push this repository to GitHub (confirm zero `.env` files or secrets are tracked).
2. In Railway, click **New Project → Deploy from GitHub repo**.
3. Railway detects `railway.toml` (`builder = "DOCKERFILE"`) and builds the multi-stage non-root `oven/bun:1.4.5` image (`bun install --frozen-lockfile`, `bun run build`, `USER bun`, `API_ONLY=false`).
4. Add the **Mandatory** environment variables above (plus whichever **Optional** integrations you need).
5. Attach your custom domain (e.g., `varkyro.com`) — `RAILWAY_PUBLIC_DOMAIN` is automatically allowed in CORS, and you should set `APP_URL=https://varkyro.com`.
6. Railway probes `/api/health` automatically and restarts on failure (`ON_FAILURE`).
7. Confirm live readiness at `https://<your-domain>/api/health/ready`.

---

## Production Deployment Checklist

- [ ] Apply Supabase migrations `001`–`021` and verify `REQUIRE_SUPABASE=true`.
- [ ] Generate unique production values for `AUTH_ENCRYPTION_KEY`, `SESSION_SECRET`, and `WEBHOOK_SIGNING_SECRET`.
- [ ] Configure `APP_URL` and exact OAuth redirect URIs (`https://varkyro.com/auth/google/callback`, `https://varkyro.com/auth/github/callback`).
- [ ] Configure live `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` before accepting customer payments.
- [ ] Configure at least one outbound email relay (`RESEND_API_KEY`, `BREVO_API_KEY`, or `SMTP_*`) — HTTPS APIs are recommended on hosts that block outbound SMTP ports `25`/`465`/`587`.
- [ ] Configure `R2_*` or `S3_*` for persistent attachments and object storage.
- [ ] Disable CDN caching on `index.html` (`Cache-Control: no-cache, no-store, must-revalidate`).

---

## Security Features

- **Password & Session Hardening:** Argon2id hashing (with legacy `scrypt` upgrade), lockout protection, RFC 6238 TOTP 2FA, single-use backup codes, rotating `HttpOnly` cookies, and remote session revocation.
- **CSRF & CORS Discipline:** Origin/Referer checks + double-submit `X-CSRF-Token` validation on cookie-authenticated unsafe requests.
- **API Keys & Secrets:** Scoped `vk_...` keys hashed with SHA-256 at rest; encrypted per-domain 2048-bit RSA DKIM keys (AES-256-GCM).
- **Webhooks & Payments:** Constant-time `crypto.timingSafeEqual` HMAC-SHA256 verification, replay/idempotency tracking, and SSRF private-IP blocking.
- **Attachment Safety:** Extension, MIME, magic-byte (PE/ELF/Mach-O), EICAR heuristics, and ClamAV `zINSTREAM` scanning (fails closed in production when required).
- **Tenant Isolation & Compliance Transparency:** Strict workspace ownership checks across PostgreSQL tables, data export (`/api/v1/account/export`), deletion endpoints, and honest disclosure on `/trust` (no fabricated SOC 2 / ISO 27001 / uptime SLA claims).

---

## API Documentation

Authenticated requests accept a verified Varkyro `HttpOnly` cookie session, Bearer session token, or scoped `vk_...` Bearer API key. Full reference: [`docs/api-reference.md`](./docs/api-reference.md).

| Method & Endpoint | Description |
| --- | --- |
| `GET /api/health` / `GET /api/health/ready` | Runtime liveness, version/build info, and Supabase durability readiness |
| `POST /api/v1/auth/register` · `login` · `logout` | Native auth lifecycle, Email OTP, password reset, and TOTP 2FA |
| `POST /api/v1/emails` · `GET /api/v1/emails` | Dispatch transactional emails & inspect workspace send logs |
| `POST /api/v1/mmd/domains/verify` | Authoritative DNS verification (`DKIM`, `SPF`, `DMARC`, `MX`, `A`) |
| `GET/POST/DELETE /api/v1/apikeys` | Create, list, and revoke SHA-256 scoped API keys |
| `GET/POST/DELETE /api/v1/audience*` · `/suppressions` | Contacts, properties, segments, topics, and suppression lists |
| `GET/POST /api/v1/broadcasts` · `/automations` | Opted-in broadcasts and event-driven automation workflows |
| `GET /api/v1/billing/plans` | Authoritative INR pricing catalog |
| `POST /api/v1/billing/razorpay/create-order` | Create server-verified Razorpay checkout order |
| `POST /api/v1/billing/razorpay/verify` · `/webhooks/razorpay` | Constant-time payment verification & idempotent webhook handler |
| `POST /api/v1/db/connectors/:provider/toggle` | Enable/disable plugin connectors cleanly in-process |
| `POST /mcp` · `POST /api/v1/mcp` | Remote MCP Server (16 canonical tools; OAuth 2.1 PKCE / `vk_db_*` only) |

---

## Folder Structure

```text
├── Dockerfile                          # Multi-stage non-root Bun 1.4.5 production image
├── railway.toml                        # Single-service Railway deploy + /api/health probe
├── .dockerignore                       # Excludes secrets, local state, and dev artifacts
├── .env.example                        # Minimal required + optional environment template
├── server.ts                           # Unified Express API, SPA static serving & MMD routes
├── server/
│   ├── store.ts                        # Local dev/test atomic store fallback
│   ├── db/                             # Supabase client, durable hydration & query helpers
│   ├── providers/                      # Email (SMTP+DKIM, Resend, Brevo, SES) & WhatsApp adapters
│   ├── inbound/                        # Inbound SMTP, MIME parser, ClamAV & R2/S3 storage
│   ├── mcp/                            # Remote MCP server & canonical 16-tool executor
│   ├── routing/                        # Multi-region failover router
│   ├── services/                       # Auth, OAuth, DKIM, connectors, warm-up & observability
│   ├── routes/                         # Modular Database Cloud & connector routes
│   └── workers/                        # Background job worker & SKIP LOCKED queue
├── src/
│   ├── App.tsx                         # Router shell & authenticated workspace state
│   ├── Logo/                           # Official Varkyro brand mark & wordmark
│   ├── Pages/                          # LandingPage, AuthPage, PricingPage, TrustCenterPage, AdminConsolePage
│   ├── Components/                     # Dashboard sections, previews & shared UI primitives
│   └── lib/                            # authClient, apiClient, mmdEngine & shared types
├── public/assets/readme/               # Current production UI vector previews for README
├── supabase/migrations/                # Additive PostgreSQL migrations 001–021 + preflight
├── sdks/                               # Node.js, JavaScript & Python SDKs + tests
├── docs/                               # API reference, runbooks & engineering reports
└── tests/                              # Unit, security, billing, MCP & regression test suites
```

---

## Testing & Verification

```bash
npm run typecheck             # TypeScript static type check (tsc --noEmit)
npm run lint                  # ESLint static checks
npm run build                 # Production Vite client bundle
npm test                      # Backend, billing, security, MCP & regression tests
npm run test:sdks             # Node.js, JavaScript & Python SDK tests
```

---

## Changelog

See the complete release history in [`CHANGELOG.md`](./CHANGELOG.md).

- **v1.3.1 (Current Production Release):** Reversibly retired `Enterprise Unlimited` (`₹29,000`) and `Enterprise Ultimate` (`₹40,000`) from new sales (`HTTP 410 PLAN_RETIRED`) while preserving historical subscriptions and keeping `Free` through `Enterprise` (`₹11,999/mo`) active; hardened free-first centralized connectors with execution-time DNS SSRF protection, provider-specific test headers, secret redaction, custom connector toggles, and redacted execution logs; fixed `Dockerfile` runtime `src/` copy and writable directories; escaped plain-text fallback HTML in outbound email adapters.
- **v1.3.0:** Single-service Railway deployment (`Dockerfile` + `railway.toml`) backed solely by Supabase PostgreSQL (`001–021`), enterprise light Trust Center redesign, and refreshed README previews.
- **v1.2.0:** Unified Remote MCP Gateway (`/mcp` & `/api/v1/mcp`), unified frontend API/auth client, and end-to-end journey verification.
- **v1.1.0:** Varkyro Native Auth authority, migrations `001–021`, Database Cloud, and OAuth 2.1 PKCE support.
- **v1.0.0:** Initial landing experience, auth workflows, dashboard workspace, storage, queue, monitoring, and admin console.

---

## Roadmap

- Dedicated verified mailbox routing for `security@varkyro.com` and `abuse@varkyro.com` via DNS/MX.
- Expanded SDK parity (Go SDK automated integration suite alongside Node, JS, and Python).
- Automated multi-region failover rehearsal scripts and dedicated IP warm-up analytics dashboards.
- Independent third-party security assessment before publishing formal compliance attestations.

---

## Trust Center & Support

- **Public Trust Center:** [https://varkyro.com/trust](https://varkyro.com/trust)
- **Founder & Owner:** Kunal Sagar (Founder & CEO · Uttar Pradesh, India)
- **Official Project Partner:** Kuer Company (United States — domain registration partner; not owner/co-founder)
- **Platform & Enterprise Inquiries:** `sales@varkyro.com`
- **Security Policy & Responsible Disclosure:** [`SECURITY.md`](./SECURITY.md)
- **Contributing:** [`CONTRIBUTING.md`](./CONTRIBUTING.md)
- **License & Notices:** [`LICENSE`](./LICENSE) · [`NOTICE`](./NOTICE)
