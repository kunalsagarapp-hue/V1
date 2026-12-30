# VARKYRO — Railway + Supabase Production Setup Guide

VARKYRO runs as a **single unified Railway service** backed solely by **Supabase PostgreSQL**:
- One Backend, One Frontend (`dist/` served directly with `API_ONLY=false`), One Domain, One `.env`, One Dashboard
- In-process plugin-based Connector Engine (enable/disable per plugin)

Only the core configuration and APIs you actually use are required. If any optional provider variable is absent, startup succeeds normally and that feature stays cleanly disabled (never crashing the app).

**Never commit real secrets to Git or place private keys in `VITE_*` variables.**

---

## 1. Mandatory Production Configuration (One Railway `.env`)

| Area | Required Variables | Purpose |
| --- | --- | --- |
| **Core Runtime** | `NODE_ENV=production`, `API_ONLY=false`, `TRUST_PROXY=1`, `APP_URL=https://varkyro.com`, `ALLOWED_ORIGINS=https://varkyro.com,https://www.varkyro.com` | Single-service frontend + API + CORS/CSRF |
| **Core Secrets** | `AUTH_ENCRYPTION_KEY`, `AUTH_SESSION_SECRET`, `API_SIGNING_SECRET`, `WEBHOOK_SIGNING_SECRET`, `DKIM_ENCRYPTION_KEY`, `UNSUBSCRIBE_SECRET` | Unique 32+ byte random secrets |
| **Supabase (Sole Database)** | `REQUIRE_SUPABASE=true`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Authoritative PostgreSQL across migrations `001–021` |
| **Razorpay (Billing)** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Live checkout for Starter (₹299), Basic (₹599), Professional (₹999), Business (₹4,999), and Enterprise (₹11,999). Legacy ₹29,000 / ₹40,000 tiers are retired from new sales. |
| **Google OAuth** | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Direct Google sign-in |
| **GitHub OAuth** | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI` | Direct GitHub sign-in |
| **Email Provider (at least one)** | `SMTP_*` **or** `RESEND_API_KEY` **or** `BREVO_API_KEY` **or** `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` + `AWS_SES_REGION` **or** `SENDGRID_API_KEY` **or** `MAILGUN_API_KEY` + `MAILGUN_DOMAIN` **or** `POSTMARK_SERVER_TOKEN` **or** `SPARKPOST_API_KEY` | Live outbound transactional & campaign email |
| **AI Provider (if used)** | `GEMINI_API_KEY` | Optional AI features; cleanly disabled if unset |

### Deployment Steps (Railway)
1. Apply Supabase migrations `001`–`021` in order.
2. Create **one** Railway service from this repository. Railway detects `railway.toml` and `Dockerfile` automatically (multi-stage non-root Bun `1.4.5`, healthcheck at `/api/health`).
3. Paste your variables into Railway → Variables.
4. Connect your custom domain (`varkyro.com`) in Railway → Networking.

---

## 2. Optional Integrations (Cleanly Disabled When Unset)

Absence of any optional integration never crashes or blocks startup; startup logs list `enabled` vs `disabled` integrations clearly:
- **Object Storage (S3 / R2 / MinIO):** `S3_ENDPOINT`/`R2_ENDPOINT`, `S3_BUCKET`/`R2_BUCKET`, `S3_REGION=auto`, `S3_ACCESS_KEY_ID`/`R2_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`/`R2_SECRET_ACCESS_KEY`
- **Optional Razorpay Plan IDs:** `RAZORPAY_PLAN_STARTER` (₹299), `RAZORPAY_PLAN_BASIC` (₹599), `RAZORPAY_PLAN_GROWTH` (Professional ₹999), `RAZORPAY_PLAN_BUSINESS` (₹4,999), `RAZORPAY_PLAN_ENTERPRISE` (₹11,999). Legacy-only (retired for new checkouts): `RAZORPAY_PLAN_SCALE`, `RAZORPAY_PLAN_ENTERPRISE_ULTIMATE`.
- **WhatsApp / SMS / Push:** WhatsApp BSP keys, SMS provider keys, `FIREBASE_*` (FCM push only), `VAPID_*`
- **ClamAV / Redis / Inbound SMTP / IMAP:** `CLAMAV_HOST`, `REDIS_URL`, `INBOUND_SMTP_ENABLED=false`, `IMAP_ENABLED=false`
- **Plugin Connectors:** Enable or disable any plugin directly inside the unified backend via `/api/v1/db/connectors/:provider/toggle` or the dashboard UI.
