# Varkyro Production Environment Variables, Migration Order & Render Deployment Guide

No real secrets, passwords, or private keys belong in this repository or in `render.yaml`. Configure every `sync: false` variable inside the Render Dashboard under the exact service listed below.

---

## 1. Complete Render Environment Variable Matrix

### A. Mandatory Core (Required for Production Readiness)

| Variable | Source Service | Configure On | Required | Secret | Notes |
| --- | --- | --- | --- | --- | --- |
| `BUN_VERSION` | Render / Bun | `varkyro-api`, `varkyro-web` | Yes | No | Set to `1.4.5` (matches `.bun-version` & `bun.lock`). |
| `NODE_VERSION` | Render / Node | `varkyro-api`, `varkyro-web` | Yes | No | Set to `22` (matches `.node-version`). |
| `NODE_ENV` | Render Blueprint | `varkyro-api` | Yes | No | Must be `production`. |
| `API_ONLY` | Render Blueprint | `varkyro-api` | Yes | No | `true` when frontend runs on `varkyro-web`. |
| `FRONTEND_URL` | Your Domain | `varkyro-api` | Yes | No | `https://varkyro.com`. |
| `ALLOWED_ORIGINS` | Your Domain | `varkyro-api` | Yes | No | `https://varkyro.com,https://www.varkyro.com`. |
| `SUPABASE_URL` | Supabase Dashboard → Project Settings → API | `varkyro-api` | Yes | No | Primary persistent database URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase Dashboard → Project Settings → API | `varkyro-api` | Yes | **Yes** | Server-only key. Never expose in frontend or `VITE_*`. |
| `SUPABASE_ANON_KEY` | Supabase Dashboard → Project Settings → API | `varkyro-api` | Optional | No | Only needed if secondary anon checks are used. |
| `AUTH_ENCRYPTION_KEY` | Operator Generated (32+ bytes) | `varkyro-api` | Yes | **Yes** | Encrypts TOTP secrets at rest. |
| `AUTH_SESSION_SECRET` | Operator Generated (32+ bytes) | `varkyro-api` | Yes | **Yes** | Signs native Varkyro session tokens. |
| `APP_URL` | Your Domain | `varkyro-api` | Yes (for OAuth) | No | Exact origin for your deployment (no hardcoded defaults). |
| `GOOGLE_CLIENT_ID` | Google Cloud Console | `varkyro-api` | Optional | No | Required with secret, `APP_URL`, and `GOOGLE_REDIRECT_URI`. |
| `GOOGLE_CLIENT_SECRET` | Google Cloud Console | `varkyro-api` | Optional | **Yes** | Required to enable Google OAuth. |
| `GOOGLE_REDIRECT_URI` | Google Cloud Console | `varkyro-api` | Optional | No | Explicit callback URL matching `APP_URL` origin. |
| `GITHUB_CLIENT_ID` | GitHub OAuth App | `varkyro-api` | Optional | No | Required with secret, `APP_URL`, and `GITHUB_REDIRECT_URI`. |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App | `varkyro-api` | Optional | **Yes** | Required to enable GitHub OAuth. |
| `GITHUB_REDIRECT_URI` | GitHub OAuth App | `varkyro-api` | Optional | No | Explicit callback URL matching `APP_URL` origin. |
| `ADMIN_EMAILS` | Operator Policy | `varkyro-api` | Yes | No | Comma-separated admin emails allowed for `/api/v1/admin/*`. |
| `WEBHOOK_SIGNING_SECRET` | Render `generateValue: true` | `varkyro-api` | Yes | **Yes** | Auto-generated secret for outbound webhook HMAC signatures. |
| `API_SIGNING_SECRET` | Render `generateValue: true` | `varkyro-api` | Yes | **Yes** | Auto-generated internal API signing secret. |
| `VITE_API_BASE_URL` | Render `varkyro-api` public URL | `varkyro-web` | Yes | No | e.g. `https://api.varkyro.com`. |
| `VITE_SUPABASE_URL` | Supabase Dashboard → API | `varkyro-web` | Optional | No | Public Supabase URL if client-side features are enabled. |
| `VITE_SUPABASE_ANON_KEY` | Supabase Dashboard → API | `varkyro-web` | Optional | Public Key | Safe anon key with strict RLS enforced. |

---

### B. Email / SMTP Configuration (Required for Live Inbox Delivery)

In `NODE_ENV=production`, if no real transport is configured (and the send is not a Free Sandbox log), the API returns `dispatched: false` and `status: "Failed"`.

| Variable | Source Service | Configure On | Required | Secret | Notes |
| --- | --- | --- | --- | --- | --- |
| `EMAIL_PROVIDER` | Operator Config | `varkyro-api` | Yes (for live mail) | No | `smtp` \| `resend` \| `brevo` \| `auto`. Set `smtp` to make Varkyro's own SMTP primary. |
| `SMTP_HOST` | Your SMTP Server (Postfix / Stalwart / Mailcow / Relay) | `varkyro-api` | Yes if `EMAIL_PROVIDER=smtp` | No | Must match TLS certificate CN/SAN. |
| `SMTP_PORT` | Your SMTP Server | `varkyro-api` | Yes if SMTP | No | `587` (STARTTLS) or `465` (implicit TLS). |
| `SMTP_SECURE` | Your SMTP Server | `varkyro-api` | Optional | No | `true` for port `465`; `false` for port `587`. |
| `SMTP_USER` | Your SMTP Server | `varkyro-api` | Yes unless VPC no-auth | No/Low | SMTP auth username. |
| `SMTP_PASS` | Your SMTP Server | `varkyro-api` | Yes unless VPC no-auth | **Yes** | SMTP auth password / app password. |
| `SMTP_ALLOW_NO_AUTH` | Operator Network Config | `varkyro-api` | Optional (`false`) | No | Set `true` only for IP-allowlisted private VPC relays. |
| `SYSTEM_FROM_EMAIL` | Verified Domain Sender | `varkyro-api` | Optional | No | Default: `auth@varkyro.com` for OTP/system mail. |
| `RESEND_API_KEY` | Resend Dashboard → API Keys | `varkyro-api` | Optional | **Yes** | Resend HTTP API route (`resend`). |
| `BREVO_API_KEY` | Brevo Dashboard → SMTP & API | `varkyro-api` | Optional | **Yes** | Brevo HTTP API route (`brevo`). |
| `AWS_ACCESS_KEY_ID` | AWS IAM → SES User | `varkyro-api` | If `ses` | **Yes** | Amazon SES v2 SigV4 access key ID. |
| `AWS_SECRET_ACCESS_KEY` | AWS IAM → SES User | `varkyro-api` | If `ses` | **Yes** | Amazon SES v2 SigV4 secret key. |
| `AWS_SES_REGION` | AWS SES Console | `varkyro-api` | If `ses` | No | e.g. `ap-south-1`, `us-east-1`, `eu-west-1`. |
| `SENDGRID_API_KEY` | Twilio SendGrid → API Keys | `varkyro-api` | If `sendgrid` | **Yes** | SendGrid v3 Mail Send API key. |
| `MAILGUN_API_KEY` | Mailgun Dashboard | `varkyro-api` | If `mailgun` | **Yes** | Mailgun private API key (`MAILGUN_EU_REGION=true` for EU). |
| `MAILGUN_DOMAIN` | Mailgun Sending Domains | `varkyro-api` | If `mailgun` | No | Verified Mailgun sending domain. |
| `POSTMARK_SERVER_TOKEN` | Postmark → Server API Tokens | `varkyro-api` | If `postmark` | **Yes** | Postmark transactional server token. |
| `SPARKPOST_API_KEY` | SparkPost → API Keys | `varkyro-api` | If `sparkpost` | **Yes** | SparkPost Transmissions v1 API key (`SPARKPOST_EU_REGION=true` for EU). |
| `INBOUND_SMTP_ENABLED` | Operator Config | `varkyro-api` | Optional (`false`) | No | Set `true` to start the built-in TCP/STARTTLS inbound SMTP Server / MTA (`server/inbound/smtpServer.ts`). |
| `INBOUND_SMTP_HOST` | Operator Config | `varkyro-api` | Optional | No | Bind host (default `0.0.0.0`). |
| `INBOUND_SMTP_PORT` | Operator Config | `varkyro-api` | Optional | No | Listening port (default `2525`, use `25` behind dedicated VPS/Docker MX routing). |
| `INBOUND_SMTP_HOSTNAME` | Your MX Domain | `varkyro-api` | Optional | No | Banner/EHLO hostname (default `mail.varkyro.com`). |
| `INBOUND_SMTP_TLS_CERT_PATH` / `INBOUND_SMTP_TLS_KEY_PATH` | Let's Encrypt / TLS | `varkyro-api` | Recommended | **Yes** (key) | Enables `STARTTLS` upgrade on inbound SMTP sessions. |
| `INBOUND_WEBHOOK_SECRET` | Operator Random String | `varkyro-api` | For relay webhook | **Yes** | Verifies HMAC-SHA256 signatures on `POST /api/v1/inbound/webhook`. |

---

### C. Optional Integrations (WhatsApp, Payments, SMS & OAuth Providers)

| Variable | Source Service | Configure On | Required | Secret | Notes |
| --- | --- | --- | --- | --- | --- |
| `WHATSAPP_PROVIDER` | Operator Config | `varkyro-api` | Optional | No | `meta` \| `aisensy` \| `twilio_production` \| `dialog360` \| `gupshup` \| `wati` \| `interakt` \| `twilio_sandbox` (dev/test only). |
| `WHATSAPP_CLOUD_TOKEN` | Meta Developers → WhatsApp | `varkyro-api` | If `meta` | **Yes** | Meta permanent System User token. |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta Developers → WhatsApp | `varkyro-api` | If `meta` | No | Meta sender phone number ID. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Meta Developers → WhatsApp | `varkyro-api` | If `meta` | No | WABA ID. |
| `WHATSAPP_VERIFY_TOKEN` | Operator-chosen random string | `varkyro-api` | If `meta` webhook | **Yes** | Meta webhook GET challenge verify token. |
| `WHATSAPP_APP_SECRET` | Meta Developers → App Settings | `varkyro-api` | If `meta` webhook | **Yes** | Validates `X-Hub-Signature-256`. |
| `WHATSAPP_WEBHOOK_SECRET` | Operator / Meta | `varkyro-api` | Optional fallback | **Yes** | Additional webhook secret if used. |
| `AISENSY_API_KEY` | AiSensy Dashboard | `varkyro-api` | If `aisensy` | **Yes** | Paid AiSensy API key. |
| `AISENSY_CAMPAIGN_NAME` | AiSensy Dashboard | `varkyro-api` | If `aisensy` | No | Approved campaign name. |
| `AISENSY_WEBHOOK_SECRET` | AiSensy / Operator | `varkyro-api` | If `aisensy` webhook | **Yes** | Webhook signature secret. |
| `TWILIO_ACCOUNT_SID` | Twilio Console | `varkyro-api` | If Twilio WA/SMS | No | Twilio Account SID. |
| `TWILIO_AUTH_TOKEN` | Twilio Console | `varkyro-api` | If Twilio WA/SMS | **Yes** | Signs outbound requests & validates `X-Twilio-Signature`. |
| `TWILIO_WHATSAPP_PROD_FROM` | Twilio Console | `varkyro-api` | If `twilio_production` | No | Dedicated approved WhatsApp sender (rejects sandbox `+14155238886`). |
| `TWILIO_WHATSAPP_FROM` | Twilio Console | `varkyro-api` | If `twilio_sandbox` | No | e.g. `whatsapp:+14155238886` (sandbox test only). |
| `DIALOG360_API_KEY` | 360dialog Client Hub | `varkyro-api` | If `dialog360` | **Yes** | 360dialog `D360-API-KEY`. |
| `GUPSHUP_API_KEY` / `GUPSHUP_APP_NAME` / `GUPSHUP_SOURCE_NUMBER` | Gupshup Console | `varkyro-api` | If `gupshup` | **Yes** (key) | Official Gupshup WhatsApp API credentials. |
| `WATI_API_ENDPOINT` / `WATI_ACCESS_TOKEN` | WATI Workspace | `varkyro-api` | If `wati` | **Yes** (token) | Tenant endpoint & Bearer token. |
| `INTERAKT_API_KEY` | Interakt Developer Settings | `varkyro-api` | If `interakt` | **Yes** | Interakt Basic auth API key. |
| `TWILIO_WEBHOOK_SECRET` | Twilio / Operator | `varkyro-api` | If Twilio webhook | **Yes** | Falls back to `TWILIO_AUTH_TOKEN` / `PROVIDER_WEBHOOK_SECRET`. |
| `TWILIO_WEBHOOK_URL` | Exact Public Webhook URL | `varkyro-api` | **Yes if Twilio in prod** | No | Required (`503` if missing) for `X-Twilio-Signature` validation. |
| `PROVIDER_WEBHOOK_SECRET` | Operator-chosen random string | `varkyro-api` | Optional | **Yes** | Shared verifier for provider webhooks (`resend`, `brevo`, `ses`, `sendgrid`, `mailgun`, `postmark`, `sparkpost`, `smtp-relay`, etc.). |
| `SMS_PROVIDER` | Operator Config | `varkyro-api` | Optional | No | `twilio_sms` \| `vonage` \| `bird` \| `plivo` \| `textlocal` \| `msg91`. |
| `TWILIO_SMS_FROM` | Twilio Console | `varkyro-api` | If `twilio_sms` | No | SMS sender phone number / alphanumeric ID. |
| `VONAGE_API_KEY` / `VONAGE_API_SECRET` | Vonage Dashboard | `varkyro-api` | If `vonage` | **Yes** | Vonage SMS REST credentials. |
| `BIRD_ACCESS_KEY` | MessageBird / Bird Console | `varkyro-api` | If `bird` | **Yes** | Bird Messages REST AccessKey. |
| `PLIVO_AUTH_ID` / `PLIVO_AUTH_TOKEN` / `PLIVO_SMS_FROM` | Plivo Console | `varkyro-api` | If `plivo` | **Yes** (token) | Supports optional `PLIVO_DLT_ENTITY_ID` & `PLIVO_DLT_TEMPLATE_ID`. |
| `TEXTLOCAL_API_KEY` | Textlocal Dashboard | `varkyro-api` | If `textlocal` | **Yes** | Supports India & UK (`TEXTLOCAL_REGION=uk`). |
| `MSG91_AUTH_KEY` / `MSG91_SENDER_ID` | MSG91 Dashboard | `varkyro-api` | If `msg91` | **Yes** (key) | Supports `MSG91_FLOW_ID` / `MSG91_DLT_TE_ID` for India DLT. |
| `RAZORPAY_KEY_ID` | Razorpay Dashboard → API Keys | `varkyro-api` | For live billing | No | Without live keys, production paid checkout returns `503`. |
| `RAZORPAY_KEY_SECRET` | Razorpay Dashboard → API Keys | `varkyro-api` | For live billing | **Yes** | Server-side signature & order verification secret. |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay Dashboard → Webhooks | `varkyro-api` | For live webhooks | **Yes** | Required in prod (`503` if missing). |
| `RAZORPAY_PLAN_STARTER` / `RAZORPAY_PLAN_PRO` / `RAZORPAY_PLAN_BUSINESS` | Razorpay Dashboard → Subscriptions → Plans | `varkyro-api` | Optional | No | Pre-created Razorpay Plan IDs (auto-created via `/v1/plans` if omitted in live mode). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Google Cloud Console / GitHub OAuth Apps | `varkyro-api` (server env) | Optional | **Yes** (secrets) | Varkyro native direct OAuth 2.0 (set `APP_URL` and exact `*_REDIRECT_URI`). |
| `NEON_API_KEY` / `SUPABASE_MANAGEMENT_TOKEN` + `SUPABASE_ORG_ID` / `VARKYRO_MANAGED_PG_PROVISION_URL` | Neon / Supabase / Managed PG | `varkyro-api` | For Database Cloud | **Yes** | Real PostgreSQL database provisioning adapter (`503` if unset in prod). |
| `R2_ENDPOINT` / `R2_BUCKET` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (`S3_REGION=auto`) | Cloudflare R2 | `varkyro-api` | For persistent storage | **Yes** | Cloudflare R2 / S3 object storage for attachments & buckets. |
| `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` | Firebase Service Account | `varkyro-api` | Optional (Push only) | **Yes** | Scoped exclusively to Firebase Cloud Messaging (FCM) push notifications. |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API | `varkyro-api` | Optional (AI draft) | **Yes** | Server-side Gemini adapter (`@google/genai`); never put in `VITE_*`. |

---

## 2. Exact Supabase Migration Execution Order

**Mandatory safety rules before running any production SQL:**
1. Create a verified Supabase backup (`pg_dump` or PITR snapshot) AND confirm restore capability on a staging project.
2. Never run `DROP TABLE`, `TRUNCATE`, or destructive resets on production.
3. Run migrations in exact order below:

1. `supabase/migrations/001_varkyro_schema.sql` — Core `profiles` (`id UUID PK`, `external_uid TEXT UNIQUE`) and UUID-owned tables.
2. `supabase/migrations/002_production_architecture.sql` — Storage assets, jobs, diagnostics, audit logs, backups (`owner_id UUID`).
3. `supabase/migrations/003_billing_razorpay.sql` — Pricing catalog & Razorpay billing tables (`owner_id UUID`).
4. `supabase/migrations/004_email_infrastructure_v2.sql` — Launch INR pricing plans (**soft-deactivates** legacy slugs via `UPDATE ... SET active = false`, no `DELETE`) + `api_keys_v2`, audience, broadcasts, suppressions, billing profile, quota ledger (`owner_id UUID`).
5. `supabase/migrations/005_sync_outbox_and_request_logs.sql` — `api_request_logs` & `firestore_sync_outbox`.
6. `supabase/migrations/006_domain_health_notifications_otp.sql` — `domain_health_reports`, `otp_challenges`, `webhook_events`, `system_email_notifications`, `whatsapp_consents`.
7. **STOP & RUN READ-ONLY AUDIT:** `supabase/migrations/preflight_identity_check.sql`
   - Query 1 (duplicate `external_uid`) **must return 0 rows**.
   - Query 2 (NULL/blank `external_uid`) **must return 0 rows**.
   - Record total row counts from Query 3 for post-migration comparison.
   - Reconcile any unexpected non-`system` unmapped `owner_id` rows listed in Query 4 before proceeding.
8. `supabase/migrations/007_identity_uuid_alignment.sql` — **Additive, non-destructive** migration:
   - Inline preflight guard aborts cleanly if duplicates/blanks exist.
   - Adds `profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL` to all 7 `005`/`006` tables.
   - Creates indexes on `(profile_id, ...)`.
   - Safely backfills `profile_id` from `public.profiles` matching `external_uid` or `id::text`.
   - Keeps legacy `owner_id` TEXT columns untouched (zero data loss, zero destructive casts).
   - Enables RLS on all 5 `006` tables and adds `profile_id = auth.uid()` policies.
   - Logs a `NOTICE` showing any remaining unmapped non-system rows.
9. `supabase/migrations/008_domains_owner_name_unique_index.sql` — **Safe, duplicate-guarded** domain uniqueness index:
   - Aborts cleanly via `RAISE EXCEPTION` if any duplicate `(owner_id, lower(btrim(domain_name)))` rows exist (never deletes customer records).
   - Safely normalizes `domain_name` casing/whitespace only when zero collisions exist.
   - Creates `CREATE UNIQUE INDEX IF NOT EXISTS idx_domains_owner_name ON public.domains (owner_id, lower(domain_name));`.
10. `supabase/migrations/009_messaging_providers_and_routing.sql` — **Strictly additive, RLS-enabled** multi-provider routing & messaging tables:
    - Creates `provider_routing_configs`, `email_dispatch_attempts`, `sms_consents`, `sms_messages`, `whatsapp_provider_configs` (`owner_id UUID REFERENCES public.profiles(id)`).
    - Adds partial unique idempotency indexes and enables RLS (`auth.uid() = owner_id`) on every new table.
11. `supabase/migrations/010_inbound_mailboxes_and_subscriptions.sql` — **Strictly additive, RLS-enabled** inbound receiving & Razorpay Subscriptions tables:
    - Creates `mailboxes`, `message_threads`, `inbound_messages`, `inbound_attachments`, `razorpay_plans`, `razorpay_subscription_events` (`owner_id UUID REFERENCES public.profiles(id)`).
    - Enables RLS on all 6 tables with owner-scoped policies.
12. `supabase/migrations/011_dkim_keys_ip_warmup_and_analytics.sql` through `019_mcp_oauth21_and_architecture_registry.sql` — Encrypted DKIM keys, IP warm-up pools, Festival Intelligence Engine, native auth/mailboxes/storage, Database Cloud/Connector ecosystem, and MCP OAuth 2.1 tables.
13. `supabase/migrations/020_durable_runtime_parity_and_fcm.sql` — Additive RLS-enabled `push_device_tokens`, `mcp_oauth_consents`, `database_provisioning_events`, and atomic `SECURITY DEFINER` RPCs (`varkyro_consume_mcp_oauth_code`, `varkyro_rotate_mcp_oauth_token`).

> **Domain ID Synchronization (`public.domains.id` UUID ↔ App Alias):** `server/db/supabaseClient.ts` resolves existing rows by `(owner_id, domain_name)` before inserting, reads back the PostgreSQL-generated UUID via `.select('id').maybeSingle()`, and returns it in `recordId`. `server.ts` awaits DB writes on domain create/verify/delete (rolling back on error instead of returning false `201`/`200`), promotes `domain.id` / `domain.databaseId` to the DB UUID while preserving legacy `dom_*` in `domain.externalId`, serializes concurrent creates per `(owner_id, domain_name)`, and resolves lookups by either UUID or alias. Migration `008` enforces the same uniqueness constraint at the PostgreSQL layer.

---

## 3. Render Build & Post-Redeploy Verification Checklist

- **Package Manager:** `bun.lock` is the single lockfile. Both Render services (`varkyro-api` and `varkyro-web`) run `bun install --frozen-lockfile` with `BUN_VERSION=1.4.5` and `NODE_VERSION=22` (also pinned in `.bun-version` and `.node-version`).
- **Start Command:** `bun run start:api` (executes `API_ONLY=true NODE_ENV=production bun server.ts` directly on Bun runtime).
- **Degraded Boot Policy:** If Supabase is missing/unreachable in production, the server boots without crash-looping, reports `status: "degraded"` on `GET /api/health`, returns **HTTP `503`** on `GET /api/health/ready`, and returns **HTTP `503`** (`code: "DATABASE_UNAVAILABLE"`) on mutating `/api/v1/*` workspace writes.

### After Every Redeploy
1. `GET https://<api-host>/api/health` → confirm `status: "ok"`, `ready: true`, `storageDurability.durable: true`, `supabaseFailedWriteCount: 0`, `storeLoadError: null`.
2. `GET https://<api-host>/api/health/ready` → confirm **HTTP `200`** (if `503`, inspect `blockers`).
3. Confirm a record created **before** redeploy still exists **after** redeploy inside Supabase PostgreSQL.
4. Confirm native Varkyro auth / OAuth login resolves to the same `profiles.id` UUID (no duplicate profile row created).
5. Confirm live `TWILIO_WEBHOOK_URL` matches Twilio Console (if using Twilio).
6. Confirm live Razorpay keys & webhook secret (if billing is enabled).
7. Send one real transactional email via your configured `EMAIL_PROVIDER` (`smtp` / `resend` / `brevo`) and confirm SPF/DKIM/DMARC `pass` in recipient headers.
