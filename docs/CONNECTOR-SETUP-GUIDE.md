# VARKYRO Connector Setup Guide (Free-First)

This guide explains how VARKYRO's centralized Connector Hub works, which integrations are implemented versus awaiting credentials, what is free versus billed by third-party providers, and how to configure and test a connector safely.

## Free vs. Paid Cost Breakdown

1. **Free Connector Software:** Built directly into VARKYRO (`server/services/databaseCloudService.ts`, `server/services/connectorAuthVerifier.ts`, and `server/routes/databaseCloudRoutes.ts`) with no extra VARKYRO connector license fee.
2. **Provider Free Usage Allowance:** Several providers (Google Gemini, GitHub, Google Drive, Notion, Slack) offer free accounts or limited free API quotas subject to each provider's rate limits and terms.
3. **Provider APIs Requiring Billing:** OpenAI and Anthropic require your own billed API account for live API usage.
4. **Hosting, Database & Usage Costs:** Running VARKYRO on Railway, storing data in Supabase PostgreSQL, and sending mail through SMTP/API providers incur their own hosting/usage fees outside the connector software.
5. **Optional Paid Features:** Higher provider quotas, dedicated IPs, SMS/OTP delivery, object storage overages, and paid SaaS tiers are billed separately by their respective providers.

> VARKYRO never bypasses provider billing, rate limits, access controls, or terms of service, and does not advertise unimplemented integrations (such as Zapier or managed DNS auto-push) as live.

## Connector Inventory & Honest Status

| Connector | Implementation | Auth & Verification Endpoint | Typical Provider Cost | Minimum Recommended Scopes |
| --- | --- | --- | --- | --- |
| **OpenAI** (`openai`) | Implemented (awaiting your API key) | API key verified via `GET https://api.openai.com/v1/models` | BYO paid API account | Models read |
| **Google Gemini** (`gemini`) | Implemented (awaiting your API key) | `x-goog-api-key` verified via `GET https://generativelanguage.googleapis.com/v1beta/models` | Limited free tier + paid quotas | Models list read |
| **Anthropic Claude** (`anthropic`) | Implemented (awaiting your API key) | `x-api-key` + `anthropic-version` verified via `GET https://api.anthropic.com/v1/models` | BYO paid API account | Models read |
| **GitHub** (`github`) | Implemented (awaiting your token) | Bearer token verified via `GET https://api.github.com/user` | Free accounts + API rate limits | Read user profile |
| **Google Drive** (`google_drive`) | Implemented (awaiting your OAuth token) | OAuth token verified via `GET https://www.googleapis.com/oauth2/v3/userinfo` | Free storage tier + quotas | `openid`, `email`, `drive.file` |
| **Notion** (`notion`) | Implemented (awaiting your token) | Bearer + `Notion-Version` verified via `GET https://api.notion.com/v1/users/me` | Free workspace tier + rate limits | Read user + shared pages only |
| **Slack** (`slack`) | Partial (Bot Token live-verified; Webhook host/DNS checked only; no bundled OAuth app install) | Bot token via `POST https://slack.com/api/auth.test` or `https://hooks.slack.com/` host/DNS check | Free workspace tier + app limits | `chat:write` or single-channel webhook |
| **Custom REST API** (`custom_rest`) | Implemented (SSRF & DNS-rebinding guarded) | HTTPS only; Bearer / API Key / None | Free open standard (target API may bill) | Least-privilege credentials |
| **Zapier / Managed DNS Auto-Push** | **Not Implemented** | Not available | N/A | Listed transparently as unavailable |

## Where to Obtain Credentials

- **OpenAI:** https://platform.openai.com/api-keys
- **Google Gemini:** https://aistudio.google.com/apikey
- **Anthropic:** https://console.anthropic.com/settings/keys
- **GitHub (Fine-grained PAT):** https://github.com/settings/personal-access-tokens
- **Google Drive (OAuth 2.0 Client):** https://console.cloud.google.com/apis/credentials
- **Notion (Internal Integration):** https://www.notion.so/profile/integrations
- **Slack (App / Bot Token / Webhook):** https://api.slack.com/apps

## How to Configure & Test a Connector Safely

1. Open the VARKYRO Dashboard → **Connectors**.
2. Search or filter by category (`AI`, `Developer`, `Productivity`).
3. Paste your provider API key or token into the connector card and click **Save**.
   - VARKYRO encrypts secrets server-side with AES-256-GCM and immediately authenticates against the provider before marking it `connected`.
   - If authentication fails, the connector is marked `error` with a redacted error message (raw keys/tokens are never echoed or logged).
4. Click **Test** to re-verify connectivity at any time using the provider's required headers.
5. Use **Disable** / **Enable** to turn a connector or custom REST connector off without deleting its configuration; disabled connectors block tests with `HTTP 409 CONNECTOR_DISABLED`.
6. Review **Recent Connector Execution Logs (Redacted)** for owner-scoped execution status and timing (`GET /api/v1/db/connectors/logs`).
7. Click **Disconnect** to wipe stored encrypted credentials immediately.

## Security Protections

- **SSRF & DNS-Rebinding Guard:** Custom REST connectors and Slack webhooks reject non-HTTPS URLs, private/loopback/link-local IPs, cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`), `.internal`/`.local` domains, and DNS answers resolving to blocked IPs at both save time and execution time.
- **No Redirect Following:** All outbound verification and probe requests set `redirect: 'manual'` and reject `3xx` redirects.
- **Secret Redaction:** Bearer tokens and known key prefixes are scrubbed from error responses and stored `lastError` fields.
- **Strict Scope & Auth Separation:** Email API keys (`vk_live_*`) cannot access `/api/v1/db/*` routes, and Database API keys (`vk_db_*`) enforce `read`/`write` scopes and tenant ownership.
