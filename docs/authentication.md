# Authentication & Access Control

Varkyro supports two caller authentication mechanisms, both strictly isolating resources to the workspace `ownerId`.

## 1. API Keys (`Authorization: Bearer vk_...`)

- Secrets are generated server-side with `crypto.randomBytes(20)` and returned **once** at creation or rotation.
- Only the **SHA-256 hash** and a masked prefix (`vk_xxxxxxxx...`) are persisted on disk.
- Keys can be rotated via `POST /api/v1/apikeys/:id/rotate` (which immediately invalidates the previous hash) or revoked via `DELETE /api/v1/apikeys/:id`.

### Key Permission Scopes

| Scope | Allowed Operations | Blocked Operations (`403 insufficient_scope`) |
|---|---|---|
| `sending_access` | `POST /api/v1/emails`, `GET /api/v1/emails`, `GET /api/v1/emails/:id`, `GET /api/v1/requests*`, `GET /api/v1/domains`, `POST /api/v1/domain-health/scan`, `GET /api/v1/domain-health/history`, `GET /api/v1/templates`, `POST /api/v1/templates/:id/preview`, `POST /api/v1/templates/:id/test`, `GET /api/v1/mmd/analytics` | Creating/mutating/deleting domains, templates, webhooks, or API keys |
| `full_access` | All workspace email, domain, domain-health, template, webhook, request history, and API key endpoints | Platform Admin RBAC routes (`/api/v1/admin/*`) |

## 2. Firebase ID Tokens (Dashboard Sessions)

- Dashboard web sessions verify Google, GitHub, and Email/Password Firebase ID tokens server-side using the Firebase Admin SDK.
- Platform Admin routes (`/api/v1/admin/overview`, `/api/v1/admin/logs`, `/api/v1/admin/users/:id/role`) additionally enforce `emailVerified === true` and membership in `ADMIN_EMAILS`, returning `403` for standard members.
- OTP verification challenges (`/api/v1/mmd/otp/*`) are hashed with HMAC-SHA256 + per-challenge salt, expire in 5 minutes, lock after 5 failed attempts (`429`), enforce 15s resend cooldowns, and **never expose plaintext codes** in API responses.

## Rate Limiting Headers

Authenticated requests include rate-limit telemetry headers:

- `X-Varkyro-Request-Id`
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`
- `Retry-After` (returned on `429`)
