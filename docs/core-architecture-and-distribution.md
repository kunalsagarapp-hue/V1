# VARKYRO EMAIL — Core Architecture, Service Distribution & Remote MCP Guide

> **Architecture Decision:** **Modular Monolith + Provider Adapters + Controlled Independent Deployments**
> **Initial Deployment:** Single canonical GitHub repository, single customer-facing portal (`https://varkyro.com`), single VARKYRO authentication system, zero mandatory paid upgrades.

---

## 1. Initial Architecture Audit Summary

| Component | Existing Implementation | Action Taken |
|---|---|---|
| Frontend Framework | React 19 + Vite 8 + Tailwind v4 | Preserved; added canonical route aliases (`/email`, `/database`, `/mcp`, `/mcp/consent`, etc.) without breaking `/dashboard/*` |
| Backend Framework | Express 4 + TypeScript (`server.ts`, `tsx`/`bun`) | Preserved; mounted shared contracts, failure isolation, provider adapters, and official `@modelcontextprotocol/sdk` `/mcp` server |
| Auth System | Native VARKYRO Argon2id + HttpOnly cookies + rotating refresh + CSRF | Preserved (NO Supabase Auth / Firebase Auth migration) |
| Authoritative DB | Supabase PostgreSQL (`supabase/migrations/001`–`018`) | Extended additively with `019_mcp_oauth21_and_architecture_registry.sql` |
| Object Storage | `server/inbound/objectStorage.ts` (S3/R2 SigV4 + local fallback) | Reused cleanly via `server/adapters/providerAdapters.ts` |
| Email Platform | `server/providers/emailAdapter.ts`, SMTP/Resend/Brevo failover, SDKs | Preserved and strictly isolated from Database API & MCP |
| Remote MCP | Custom `/api/v1/mcp` JSON-RPC handler | Upgraded with **official `@modelcontextprotocol/sdk` v1.32.3 Streamable HTTP at `/mcp`**, OAuth 2.1 PKCE (S256), RFC 9728/8414 discovery, RFC 7591 registration, consent UI, rotating refresh tokens, and **15 tools** (including `upload_file` and `download_file`) |
| Render Config | `render.yaml` (`plan: starter`, separate static + API) | Preserved untouched; added `render.unified-free.example.yaml` for zero-cost single-service initial deployment |

---

## 2. Final Architecture Diagram

```text
                        ┌──────────────────────────────────┐
                        │     GitHub (Canonical Repo)      │
                        │  Source + Migrations 001–019     │
                        └────────────────┬─────────────────┘
                                         │
                        ┌────────────────▼─────────────────┐
                        │   Cloudflare (DNS / CDN / TLS)   │
                        │   varkyro.com  (no dup frontend) │
                        └────────────────┬─────────────────┘
                                         │ HTTPS
┌────────────────────────────────────────▼────────────────────────────────────────┐
│                     RENDER (Primary Unified Application)                        │
│                                                                                 │
│  Frontend Portal (SPA)              Backend Modular Monolith (Express 4)        │
│  /, /first-page, /login, /signup    ├── Auth & Sessions (HttpOnly + Argon2id)   │
│  /email, /email/api                 ├── Email Services & Email API (vk_live_*)  │
│  /database, /database/api           ├── Database API (vk_db_*) & Projects       │
│  /storage, /realtime                ├── Realtime SSE Gateway                    │
│  /edge-functions, /vector-database  ├── Edge Functions (node:vm sandbox)        │
│  /connectors, /developer            ├── Connectors + SSRF-guarded Custom REST   │
│  /mcp, /mcp/consent, /backups       ├── Remote MCP Server (/mcp, OAuth 2.1)     │
│  /account, /billing, /settings      ├── Backups, Billing, Audit, Monitoring     │
│                                     └── Failure Isolation (Circuit Breakers)    │
└───────────┬─────────────────────────────┬──────────────────────────┬────────────┘
            │                             │                          │
┌───────────▼───────────┐   ┌─────────────▼───────────┐   ┌──────────▼────────────┐
│ Existing PostgreSQL   │   │ Cloudflare R2 (Optional)│   │ Cloudflare Workers    │
│ (Supabase DB ONLY)    │   │ SigV4 S3/R2 Adapter     │   │ (Optional Edge)       │
│ Metadata, Auth, Audit │   │ Local fallback if unset │   │ Local vm fallback     │
│ + pgvector if avail.  │   └─────────────────────────┘   └───────────────────────┘
```

---

## 3. Remote MCP OAuth 2.1 + PKCE Flow

```text
AI Client ──(1) POST /mcp (unauth)──► 401 WWW-Authenticate (resource_metadata)
AI Client ──(2) GET /.well-known/oauth-protected-resource
AI Client ──(3) GET /.well-known/oauth-authorization-server
AI Client ──(4) POST /oauth/register (RFC 7591 dynamic client registration)
Browser   ──(5) GET /oauth/authorize?code_challenge=...&code_challenge_method=S256
Browser   ──(6) Redirect → /mcp/consent (VARKYRO Login + Granular Scope Review)
User      ──(7) Clicks Allow → POST /oauth/authorize/approve (single-use code)
AI Client ──(8) POST /oauth/token (code + PKCE code_verifier) → access + refresh token
AI Client ──(9) POST /mcp (Bearer vkmcp_at_*) → @modelcontextprotocol/sdk tools
User      ──(10) Revoke anytime in Dashboard → MCP Server (/api/v1/mcp/oauth/grants/:id)
```

---

## 4. Cloudflare DNS, TLS & Optional R2 Checklist

- **DNS & TLS:** Point `varkyro.com` (`@`) and `www` to your Render service using Cloudflare Proxied (`SSL/TLS: Full (strict)`). Do NOT deploy a duplicate frontend to Cloudflare Pages.
- **Optional R2 Storage:** Create a bucket if free-tier allowance (10 GB, 0 egress) is available in your account. Set `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` on Render only (never `VITE_*`). If unset, VARKYRO uses `local_confined` storage transparently.
- **Optional Workers:** See `cloudflare/wrangler.edge-worker.example.toml`. Free plan limits apply (100k req/day, 10 ms CPU).

---

## 5. External Credentials Required for Live Production

| Variable Group | Required For | Zero-Cost Status |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Authoritative PostgreSQL durability | Free tier available (500 MB, pauses when idle) |
| `AUTH_ENCRYPTION_KEY`, `API_SIGNING_SECRET`, `WEBHOOK_SIGNING_SECRET`, `DKIM_ENCRYPTION_KEY`, `UNSUBSCRIBE_SECRET` | Encryption, signing & webhooks | Auto-generated on Render |
| `SMTP_*` / `RESEND_API_KEY` / `BREVO_API_KEY` | Live outbound email delivery | Optional free tiers / self-hosted SMTP |
| `R2_*` / `S3_*` | Durable cloud object storage | Optional free tier |
| `GOOGLE_*`, `GITHUB_*` | Social OAuth sign-in | Free OAuth apps (native login works without them) |
| `RAZORPAY_*` | Paid subscriptions | Only needed when charging customers |

---

## 6. Rollback Instructions

1. **Render Rollback:** Open Render Dashboard → Service → **Events** → select previous healthy deploy → click **Rollback**.
2. **Git Rollback:** `git revert <commit-sha> && git push origin main` (do NOT force-push `main`).
3. **Database Migrations:** Migrations `018` and `019` are strictly additive (`CREATE TABLE IF NOT EXISTS`). Existing app versions ignore unused tables safely; no destructive rollback DDL is required.
4. **OAuth Grant Emergency Revocation:** Revoke any active MCP grant via `DELETE /api/v1/mcp/oauth/grants/:id` or `POST /oauth/revoke`.
