# Contributing to Varkyro

Thank you for contributing to Varkyro!

## Development Standards

1. **Architecture Unification:** Keep **one** frontend SPA (`src/`), **one** backend Express API (`server.ts`), **one** auth authority (Varkyro Native Auth), **one** primary database (Supabase PostgreSQL `001`–`021`), and **one** canonical MCP tool execution engine (`server/mcp/canonicalExecutor.ts`).
2. **Design Consistency:** Maintain Varkyro's monochrome black-and-white palette, crisp hairline borders, clean typography (`Plus Jakarta Sans`, `Cormorant Garamond`, `JetBrains Mono`), and balanced card density.
3. **Type & Lint Safety:** Ensure `npm run typecheck` (`tsc --noEmit`) and `npm run lint` (`eslint .`) pass cleanly before submitting changes.
4. **Security Hygiene:**
   - Never hardcode secrets, API keys, or fallback secret literals in source files, or expose secrets in `VITE_*` variables.
   - Keep authenticated endpoints isolated via `resolveCallerSession`, `resolveCallerOrApiKey`, or `resolveDatabaseApiCaller` and owner-scoped queries.
   - Preserve fail-closed R2/S3, webhook HMAC, SSRF, CSRF, and Supabase `REQUIRE_SUPABASE` guards.
5. **Database Migrations:** Keep Supabase migrations `001`–`021` strictly additive and immutable; never modify historical applied migrations or RLS policies without a dedicated verification plan.

## Verification Checklist

```bash
bun install --frozen-lockfile
npm run typecheck
npm run lint
npm test
npm run test:sdks
npm run build
bash scripts/verify.sh
```
