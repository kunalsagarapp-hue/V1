# Security Policy

Varkyro takes platform, cryptographic, email-authentication, and tenant-isolation security seriously.

## Supported Deployment Architecture

- **Frontend Edge / SPA:** Cloudflare Worker (`wrangler.jsonc` / `cloudflare/web-worker.js`) serving `./dist` or Cloudflare Pages (`cloudflare/wrangler.pages.toml`) / Netlify static SPA (`netlify.toml`).
- **Backend API:** Unified Node/Bun Express server (`server.ts`, `API_ONLY=true` on Render).
- **Authoritative Auth:** Varkyro Native Auth (`server/services/authService.ts`, `server/services/oauthService.ts`) — Argon2id password hashing, `HttpOnly`/`SameSite=Lax` rotating session & refresh cookies, double-submit CSRF + `Origin`/`Referer` enforcement, RFC 6238 TOTP 2FA, and direct Google/GitHub OAuth 2.0.
- **Authoritative Primary Database:** PostgreSQL via Supabase (`supabase/migrations/001`–`021`) with Row Level Security (`ENABLE ROW LEVEL SECURITY`) and `anon` privilege revocation.

## Implemented Security Controls

1. **API System & Scope Isolation**
   - Email API keys (`vk_live_*`, `vk_test_*`) and Database API keys (`vk_db_live_*`, `vk_db_test_*`) are hashed with SHA-256 at rest and strictly isolated — cross-system usage returns HTTP `403` (`wrong_api_system`).
2. **Remote MCP Server (OAuth 2.1 + PKCE)**
   - Enforces `S256` PKCE, exact resource audience binding (`/.well-known/oauth-protected-resource`), single-use authorization codes, rotating refresh tokens with reuse-detection family revocation, and rate-limited client registration.
3. **SSRF, CSRF & Injection Protection**
   - Outbound webhooks and custom connectors pass strict public HTTPS + private/link-local IP blocking (`safeWebhookHttp.ts`) and `redirect: 'manual'` enforcement (`connectorAuthVerifier.ts`).
   - Database Cloud SQL editor enforces single-statement safe SQL parsing and parameterized query helpers.
   - Proxy client IP headers (`x-varkyro-client-ip`) are trusted exclusively when accompanied by `x-varkyro-proxy-secret` matching `PROXY_SHARED_SECRET`.
4. **Encryption & Fail-Closed Production Behavior**
   - Per-domain DKIM private keys, TOTP secrets, connector credentials, and managed PostgreSQL connection URIs are encrypted with AES-256-GCM server-side and never returned in API/MCP responses.
   - Production runs fail closed when `REQUIRE_SUPABASE=true` without a reachable Supabase instance, or when R2/S3 credentials are missing for persistent object uploads.

## Reporting a Vulnerability

If you discover a security vulnerability, please **do not** open a public issue. Report it privately with reproduction steps and impact details to:

- **Security Contact:** `ks9739116@gmail.com` (or `sales@varkyro.com`)
- **Expected Acknowledgement:** Within 48 hours

Please avoid accessing other users' data, disrupting production traffic, or exfiltrating secrets during testing.
