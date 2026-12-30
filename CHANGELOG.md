# Changelog

All notable changes to **Varkyro** are documented in this file.

## [1.3.1] - 2026-12-30

### Changed & Hardened
- **Reversible Pricing Cleanup:** Retired `Enterprise Unlimited` (`₹29,000/mo`, slug `scale`) and `Enterprise Ultimate` (`₹40,000/mo`, slug `enterprise-ultimate`) from `GET /api/v1/billing/plans`, UI, and new checkout/subscription creation (`HTTP 410 PLAN_RETIRED`). Preserved records internally so existing grandfathered subscriptions, historical invoices, and Razorpay webhooks remain intact. Kept `Free` (`₹0`), `Starter` (`₹299`), `Basic` (`₹599`), `Professional` (`₹999`), `Business` (`₹4,999`), and `Enterprise` (`₹11,999`) active and unchanged.
- **Free-First Centralized Connector Hardening:** Added execution-time DNS-rebinding SSRF checks (`assertSafeConnectorUrlWithDns`), fixed provider-specific auth headers on catalog `/test`, enforced `409 CONNECTOR_DISABLED` on custom connector tests, added secret redaction on errors, honestly labeled Slack incoming webhook checks as host/DNS-only, added `GET /api/v1/db/connectors/logs`, and added search/category filters, cost badges, catalog Test buttons, and custom connector toggles in the dashboard.
- **Docker & Email Safety:** Copied `/app/src` and created writable `/app/data`, `/app/backups`, and `/app/storage_uploads` owned by `bun:bun` in `Dockerfile`; escaped plain-text fallback HTML across MIME builder and all 7 REST email adapters; added `docs/CONNECTOR-SETUP-GUIDE.md`.

## [1.3.0] - 2026-12-26

### Final Production Release
- **Single-Service Railway Deployment:** Standardized production hosting on one unified Railway container (`Dockerfile` + `railway.toml`, Bun `1.4.5`, `API_ONLY=false`) backed solely by Supabase PostgreSQL (`001–021`).
- **Final INR Pricing Structure:** Synchronized `Free` (`₹0` Sandbox), `Starter` (`₹299/mo`), `Basic` (`₹599/mo`), `Professional` (`₹999/mo`), `Business` (`₹4,999/mo`), and `Enterprise` (`₹11,999/mo`) (historical `₹29,000` and `₹40,000` tiers retired in `1.3.1`).
- **Enterprise Trust Center Redesign:** Refined `/trust` into a light enterprise governance portal with an executive About VARKYRO section, square-stroke Lucide icons, full-perimeter hairline cards, smooth hover transitions, zero black boxes/round dots, and preserved founder/partner/CO Team photos and links.
- **Production README Refresh:** Replaced legacy preview imagery with 5 vector UI previews matching the current production build (Landing, Login, Dashboard, Pricing, Trust Center) and updated deployment, security, API, and roadmap documentation.
- **In-Process Connector Toggles:** Added enable/disable toggles persisted inside existing Supabase JSONB config without schema changes.

## [1.2.0] - 2026-12-25

### Unified & Fixed
- **Unified MCP Gateway (`/mcp` & `/api/v1/mcp`):** Consolidated the official `@modelcontextprotocol/sdk` Streamable HTTP server (`server/mcp/remoteMcpServer.ts`) and legacy JSON-RPC endpoint (`server/routes/databaseCloudRoutes.ts`) onto a single canonical 16-tool execution engine (`server/mcp/canonicalExecutor.ts`) with fault isolation (`executeWithIsolation`), Zod/schema consistency, and full audit logging.
- **Unified Frontend API & Auth Client:** Exported `authenticatedFetch` and `resolveApiUrl` from `src/lib/apiClient.ts` and migrated `DatabaseCloudSection.tsx`, `DatabaseApiAndPortalSection.tsx`, and `McpConsentPage.tsx` so all API, SSE realtime stream, OAuth consent, and export/download links share `VITE_API_BASE_URL` resolution, CSRF headers, Bearer fallback, and silent 401 token refresh.
- **Cloudflare Worker Edge Proxy + Render Backend Unification:** Added root `wrangler.jsonc` and `cloudflare/web-worker.js` with `PROXY_SHARED_SECRET` trusted client-IP forwarding, OAuth state fallback cookie + replay guard, and hardened MCP resource audience & registration rate limiting.
- **Verification & Documentation:** Added `SECURITY.md`, `docs/VARKYRO-DATABASE-MIGRATION-GUIDE.md`, and `tests/unified-e2e-journey.test.ts` covering the full platform journey and multi-tenant isolation; corrected `CONTRIBUTING.md`, `netlify.toml`, and `README.md`.

## [1.1.0] - 2026-12-22

### Changed & Added
- **Varkyro Native Auth Authority:** Removed third-party Firebase Auth dependencies (`VITE_FIREBASE_*` and `firebase/auth`); standardized on native Argon2id password hashing, rotating `HttpOnly` session cookies, double-submit CSRF protection, RFC 6238 TOTP 2FA + backup codes, Email OTP, and direct Google/GitHub OAuth 2.0 callbacks. Firebase integration (`FIREBASE_*`) is strictly scoped to secondary server-side FCM push notifications only.
- **Authoritative PostgreSQL Durability (`001`–`021`):** Added Database Cloud projects (`pg` live query execution + encrypted connection URIs), Object Storage (R2/S3/signed URLs), Realtime SSE, sandboxed Edge Functions, Vector DB (`pgvector`), authenticated third-party Connectors, Backups/Migrations, Scheduled Account Deletion, and OAuth 2.1 PKCE (`S256`) Remote MCP support.
- **Deployment Targets:** Standardized on Render (`render.yaml`, `API_ONLY=true`) for the backend and Cloudflare Workers/Pages (`wrangler.jsonc`, `cloudflare/wrangler.pages.toml`) plus optional Netlify SPA (`netlify.toml`), retiring obsolete Railway and Dockerfile configurations.

## [1.0.1] - 2026-12-19

### Fixed & Added
- **Token Refresh & Diagnostics:** Added `authenticatedFetch()` in `src/lib/apiClient.ts` with single-retry refresh on `401` and structured JWT/session diagnostics without logging raw secrets.
- **Modular WhatsApp Provider Architecture:** Added AiSensy Campaign API and Twilio WhatsApp Sandbox alongside Meta WhatsApp Cloud API in `server/providers/whatsappAdapter.ts` with webhook HMAC verification and status ledger.
- **Render Caching & Version Diagnostics:** Added `no-store` headers on `index.html`, immutable `/assets/*` caching, and build version/commit telemetry on `GET /api/health`.

## [1.0.0] - 2026-12-14

### Added
- **Landing & Product Showcases:** Interactive `LiveActivityChart`, product showcases, and 17-service `#mmd-core` grid.
- **Authentication & Backend Infrastructure:** Initial Storage, Background Job Queue, Monitoring/Diagnostics, Admin Console, PWA manifest/icons, and canonical `https://varkyro.com` metadata.
