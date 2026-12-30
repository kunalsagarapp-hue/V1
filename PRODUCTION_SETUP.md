# Varkyro Email Platform — Production Setup Guide

This guide covers configuring Varkyro across **Development**, **Staging**, and **Production** using your own domains, credentials, and mail infrastructure. No preview domains, AI Studio URLs, Cloud Run URLs, or Firebase dependencies are included.

## 1. User-Owned OAuth Configuration (Google & GitHub)

Google and GitHub OAuth are **disabled by default** until you explicitly configure **all four** required environment variables per provider:

| Provider | Required Environment Variables |
|---|---|
| Google OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL`, `GOOGLE_REDIRECT_URI` |
| GitHub OAuth | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `APP_URL`, `GITHUB_REDIRECT_URI` |

Rules enforced by the server:
- No callback URLs are ever auto-generated or guessed.
- `GOOGLE_REDIRECT_URI` and `GITHUB_REDIRECT_URI` must use `http://` or `https://`, contain no URL fragment, and match the exact origin of `APP_URL`.
- Platform/preview callback hosts (`*.run.app`, AI Studio, Firebase Hosting) are rejected.
- If any required variable is missing or invalid, the provider stays disabled and returns HTTP `503` with a clear configuration-required message.

### Google Cloud Console Setup
1. Open https://console.cloud.google.com/apis/credentials and create an **OAuth 2.0 Client ID** (Web application).
2. Add your own Authorized JavaScript origin (`<YOUR_APP_URL>`).
3. Add your exact Authorized Redirect URI (`<YOUR_GOOGLE_REDIRECT_URI>`, e.g. `https://YOUR-DOMAIN/auth/google/callback`).
4. Set server-side env vars: `APP_URL=https://varkyro.com`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://varkyro.com/auth/google/callback`, `AUTH_ENCRYPTION_KEY`, and `AUTH_SESSION_SECRET` (32+ random bytes).

### GitHub OAuth App Setup
1. Open https://github.com/settings/developers -> **OAuth Apps**.
2. Create separate OAuth apps per environment (GitHub allows one callback URL per OAuth App).
3. Set Authorization callback URL to `<YOUR_GITHUB_REDIRECT_URI>` (e.g. `https://varkyro.com/auth/github/callback`).
4. Set server-side env vars: `APP_URL=https://varkyro.com`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_REDIRECT_URI=https://varkyro.com/auth/github/callback`.

> Note: Varkyro enforces single-use CSRF `state`, `HttpOnly` browser-bound nonce cookie (`varkyro_oauth_nonce`), double-submit `X-CSRF-Token` + `Origin`/`Referer` verification, PKCE `S256` on Google, verified-email-only account linking, native Argon2id password hashing (with automatic scrypt upgrade on login), rotating `HttpOnly` refresh cookies with reuse detection, Email OTP, and TOTP 2FA with zero Firebase Auth dependencies.

## 2. Database & Migrations (Supabase / PostgreSQL)

1. Run `supabase/migrations/preflight_identity_check.sql` against your target PostgreSQL/Supabase instance.
2. Apply migrations in numeric order: `001_varkyro_schema.sql` through `021_real_pg_connections_and_full_hydration.sql`.
3. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `REQUIRE_SUPABASE=true`.
4. Verify `/api/health/ready` returns HTTP `200` with `supabaseDurable: true`.

## 3. Razorpay Live Billing & Webhooks

1. Set server-side env vars: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and plan IDs (`RAZORPAY_PLAN_STARTER`, `RAZORPAY_PLAN_GROWTH`, `RAZORPAY_PLAN_BUSINESS`). Keep `RAZORPAY_ALLOW_SANDBOX=false` in production.
2. Configure Razorpay webhook endpoint: `<YOUR_APP_URL>/api/v1/billing/razorpay/webhook`.
3. Subscribe to events: `payment.captured`, `payment.failed`, `refund.processed`, `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `subscription.expired`.
4. Checkout closes automatically and displays **Payment Successful! / DONE** strictly after backend HMAC verification succeeds.

## 4. Email Infrastructure (Outbound SMTP, Inbound MX, Native IMAP4rev1, DNS & Storage)

- **Self-Hosted SMTP Server (Primary Route & MTA Setup)**:
  - **Environment Variables**: Configure `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT` (`587` for submission / `465` for implicit SMTPS / `25` for direct peer MTA), `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE=false`, `SMTP_ALLOW_SELF_SIGNED=false`.
  - **DNS Configuration**:
    1. **MX Record**: Point your domain's MX records to your mail server hostname (e.g. `mail.varkyro.com`).
    2. **A / AAAA Records**: Point `mail.varkyro.com` to your server's static public IPv4/IPv6 address.
    3. **PTR (rDNS / Reverse DNS)**: Set a reverse DNS pointer on your server IP pointing back to `mail.varkyro.com` (mandatory to avoid spam folder rejection).
    4. **SPF Record**: Publish a TXT record: `v=spf1 ip4:YOUR_SERVER_IP -all`.
    5. **DKIM Record**: Publish a 2048-bit RSA public key TXT record at `varkyro._domainkey.yourdomain.com` (generated automatically via Varkyro's DKIM key service).
    6. **DMARC Record**: Publish a TXT record at `_dmarc.yourdomain.com`: `v=DMARC1; p=reject; rua=mailto:dmarc-reports@yourdomain.com`.
  - **Port 25 & Firewall / Render Constraints**: Render blocks outbound port `25` globally and restricts outbound ports `465`/`587` on free tier instances. On Render, prefer HTTPS transactional email APIs (Resend, Brevo, AWS SES API, Postmark, Mailgun, SendGrid) or run paid instances with verified SMTP submission; for direct peer MTA / port `25` outbound or inbound MX/IMAP, host the mail server on a cloud VM with port `25` unblocked (AWS EC2, DigitalOcean, Hetzner) and configure TLS/STARTTLS (`server/providers/emailAdapter.ts`).
  - **IP Warmup Strategy**: When sending from a newly provisioned dedicated IP, start with small daily volumes (~50 emails/day on Day 1, doubling every 2–3 days up to target volume) while monitoring bounce/complaint rates and feedback loops.
- **Inbound SMTP Server (MX Receiving)**: Deploy on a separate host with inbound TCP `25`/`2525` open (Render web services only expose HTTP/HTTPS ports). Set `INBOUND_SMTP_ENABLED=true`, `INBOUND_SMTP_PORT` (`25` behind NAT/load balancer or `2525`), `INBOUND_SMTP_HOSTNAME`, `INBOUND_SMTP_TLS_CERT_PATH`, `INBOUND_SMTP_TLS_KEY_PATH`, and `INBOUND_SMTP_REQUIRE_TLS=true`.
- **Native IMAP4rev1 Server (`server/inbound/imapServer.ts`)**: Zero-dependency RFC 3501 (+ RFC 6851 `MOVE`) server supporting `CAPABILITY`, `NOOP`, `CHECK`, `LOGOUT`, `STARTTLS`, `LOGIN`, `AUTHENTICATE PLAIN`, `LIST`, `LSUB`, `STATUS`, `SELECT`, `EXAMINE`, `CREATE`, `DELETE`, `RENAME`, `FETCH`/`UID FETCH`, `STORE`/`UID STORE`, `SEARCH`/`UID SEARCH`, `COPY`/`UID COPY`, `MOVE`/`UID MOVE`, `EXPUNGE`, and `CLOSE` with strict per-user mailbox isolation.
  - Enable on your dedicated mail host with `IMAP_ENABLED=true`, `IMAP_HOST=0.0.0.0`, `IMAP_PORT=993` (or `1143` unprivileged behind proxy/firewall).
  - Configure TLS: `IMAP_TLS_CERT_PATH`, `IMAP_TLS_KEY_PATH`, `IMAP_REQUIRE_TLS=true` (set `IMAP_IMPLICIT_TLS=true` for port `993` implicit TLS; leave `false` for STARTTLS).
  - Non-TLS plaintext logins from non-loopback addresses are refused unless `IMAP_ALLOW_INSECURE_LOCAL=true`.
  - Users authenticate with their Varkyro account email (or hosted mailbox address/alias) and Varkyro scrypt-hashed password.
  - Status endpoint (authenticated): `GET /api/v1/mailbox/imap/status`.
- **DNS Records**: Publish the per-domain DKIM TXT (`v=DKIM1; k=rsa; p=...`), SPF TXT, DMARC TXT (`_dmarc.<domain>`), ownership verification TXT, MX record pointing to your inbound SMTP host, and PTR (rDNS) matching your outbound mail hostname.
- **Persistent Attachments & Storage (Required for Fail-Closed Uploads)**: Configure Cloudflare R2 (`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `S3_REGION=auto`) or AWS S3 (`S3_*`), plus `API_SIGNING_SECRET` and `CLAMAV_HOST`/`CLAMAV_PORT` (`CLAMAV_FAIL_CLOSED=true` in production).

## 5. Cloudflare Worker Edge Proxy, Render Backend, Database Cloud, Gemini & Scoped FCM

1. **Primary Edge & SPA (Cloudflare Worker)**: `https://varkyro.com` runs via root `wrangler.jsonc` and `cloudflare/web-worker.js` (`npm run build:workers`), serving `./dist` and proxying `/api/*`, `/oauth/*`, `/.well-known/*`, `/mcp`, `/mcp/health`, `/auth/(google|github)/callback`, and signed `/unsubscribe` requests to Render (`BACKEND_ORIGIN=https://varkyro-f9tq.onrender.com`). Set the identical `PROXY_SHARED_SECRET` secret on both Cloudflare Workers and Render so `x-varkyro-client-ip` is trusted exclusively from the Worker. (`cloudflare/wrangler.pages.toml` and `public/_redirects` remain preserved for Pages compatibility; leave `VITE_API_BASE_URL` unset on same-origin Worker builds.)
2. **Database Cloud Real PostgreSQL Provisioning & Execution**: Configure at least one provisioning adapter on Render (`NEON_API_KEY`, `SUPABASE_MANAGEMENT_TOKEN` + `SUPABASE_ORG_ID`, or `VARKYRO_MANAGED_PG_PROVISION_URL`). Provisioning verifies connectivity via an authenticated `SELECT` query (`server/services/postgresProjectExecutor.ts` via `pg`), stores `encrypted_connection_uri` in Supabase (never returned in API/MCP responses), and fails closed with HTTP `503` when unconfigured.
3. **Server-Side Gemini AI**: Set `GEMINI_API_KEY` on the backend only (`GET /api/v1/ai/status`, `POST /api/v1/ai/email-draft`).
4. **Scoped Secondary Firebase Cloud Messaging (FCM)**: Set `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` for FCM push notifications (`/api/v1/push/*`). Firebase Auth and Firestore data duplication remain intentionally disabled; Supabase PostgreSQL stays the single primary database.

## 6. Verification Commands

```bash
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run test:sdks
npm audit --omit=dev
```
