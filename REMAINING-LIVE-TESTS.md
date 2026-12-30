# REMAINING LIVE TESTS — VARKYRO EMAIL PLATFORM

Source-code integration and local automated verification are complete (`253/253` tests across `70` suites passing via `scripts/verify.sh`). The following checks are **BLOCKED** locally because they require live production credentials, external cloud services, DNS records, or runtimes not installed in this container.

Run these checklists after pushing to GitHub and configuring production secrets (`PRODUCTION-ENVIRONMENT-SETUP.md`).

## 1. Live Database & Migrations (BLOCKED — Requires Live Supabase)
- [ ] Apply `supabase/migrations/001_varkyro_schema.sql` through `021_real_pg_connections_and_full_hydration.sql` on a fresh staging Supabase PostgreSQL instance.
- [ ] Verify RLS policies isolate two separate real user accounts at the PostgreSQL layer.
- [ ] Restart Render API (`REQUIRE_SUPABASE=true`) and verify `GET /api/health` + session/domain/email hydration persist across restarts.
- [ ] Provision a real Database Cloud PostgreSQL project via Neon / Supabase Management API / managed PG webhook and verify MCP `create_table`, `get_table_schema`, and `query_database` execute against live PostgreSQL.

## 2. Live Email, SMTP, OTP & Inbound Delivery (BLOCKED — Requires Provider Credentials & DNS)
- [ ] Configure DNS records (`SPF`, `DKIM`, `DMARC`, `MX`) for a verified sending/receiving domain.
- [ ] Send a real transactional email via configured provider (SMTP / Resend / Brevo / SES / SendGrid / Mailgun / Postmark / SparkPost) and verify inbox placement and DKIM/SPF/DMARC headers.
- [ ] Trigger real delivery, bounce, and complaint webhooks from the provider and confirm signature verification, state transitions, and automatic suppression list creation.
- [ ] Issue and verify a real OTP email (and SMS/WhatsApp OTP if configured) and confirm `dispatched: true` only after provider acceptance.
- [ ] Send an inbound email to a verified receiving domain and verify it appears in the Mailbox UI (plus IMAP client login if `IMAP_ENABLED=true`).

## 3. OAuth 2.0, Payments & Storage (BLOCKED — Requires External Credentials)
- [ ] Complete live Google OAuth login roundtrip via `https://varkyro.com/auth/google/callback`.
- [ ] Complete live GitHub OAuth login roundtrip via `https://varkyro.com/auth/github/callback`.
- [ ] Run Razorpay checkout order, payment signature verification, subscription webhook, and refund approval flow in Razorpay test mode before switching to live keys.
- [ ] Upload, download, sign, and delete real files in Cloudflare R2 / S3 storage and verify ClamAV scanning (`CLAMAV_HOST`) rejects EICAR test payload.
- [ ] Connect an external MCP client (OAuth 2.1 PKCE `S256` against `https://varkyro.com/mcp`) and verify consent UI, token refresh rotation, and revocation.

## 4. Production Edge Proxy & Browser E2E (BLOCKED — No Chromium/Playwright Binary in Container)
- [ ] Deploy Cloudflare Worker (`bun run build:workers && npx wrangler deploy`) and verify `https://varkyro.com/api/health`, `/mcp/health`, `/.well-known/oauth-authorization-server`, and SPA deep-link refresh work end-to-end.
- [ ] Smoke-test desktop and mobile viewports in a real browser (login, dashboard navigation, Landing page Test Mode button, OTP UI, Trust/About founder/company/team photos, Database Cloud UI, MCP Consent UI).
- [ ] Verify `POST /api/v1/mmd/sandbox/test-send` returns real sandbox confirmation when reachable and displays an error (never a fake ID) when offline.

## 5. Additional Language SDK Runtime (BLOCKED — `go` Not Installed Locally)
- [ ] Run `cd sdks/go && go vet ./... && go test ./...` in GitHub Actions (already configured in `.github/workflows/ci.yml`).
- [ ] Verify optional PHP and Ruby SDK examples (`sdks/php`, `sdks/ruby`) against a staging API token if publishing those packages.
