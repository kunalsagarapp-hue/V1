# Next.js App Router Integration Example

Server-side Route Handlers using `@varkyro/node` so your `VARKYRO_API_KEY` and `WEBHOOK_SIGNING_SECRET` remain strictly on the server.

- `app/api/send-email/route.ts` — Dispatches transactional emails via `POST /api/v1/emails`
- `app/api/webhooks/varkyro/route.ts` — Verifies `x-varkyro-signature` (`v1=...`) and `x-varkyro-timestamp` headers with constant-time HMAC SHA-256 checks
