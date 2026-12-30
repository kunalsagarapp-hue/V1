# Getting Started with Varkyro

Varkyro is an email infrastructure and MMD Core Control Plane platform. Every API call, email record, domain verification check, domain health report, template, webhook, and request telemetry entry is strictly scoped to your authenticated workspace (`ownerId`).

## 1. Issue a Workspace API Key

1. Sign in to the Varkyro Dashboard (`/login` -> `/dashboard`).
2. Open **API Keys** in the sidebar.
3. Click **+ Create API key**, select a permission (`full_access` or `sending_access`) and domain scope, and copy the secret (`vk_...`) once—Varkyro stores only the SHA-256 hash and masked prefix.

## 2. Choose an SDK or REST Endpoint

| Integration | Location | Requirements |
|---|---|---|
| Node.js / TypeScript | `sdks/node/` (`@varkyro/node`) | Node.js 18+ |
| Python | `sdks/python/` (`varkyro`) | Python 3.9+ (zero external deps) |
| Isomorphic JavaScript | `sdks/javascript/` (`@varkyro/sdk`) | Browser / Edge / Node 18+ |
| Go | `sdks/go/` (`github.com/varkyro/varkyro-go`) | Go 1.22+ (stdlib only) |
| REST API (`v1`) | `https://varkyro.com/api/v1/*` | Any HTTP client |

## 3. Send Your First Email & Audit Domain Health

```bash
curl -X POST https://varkyro.com/api/v1/emails \
  -H "Authorization: Bearer $VARKYRO_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "from": "ops@yourdomain.com",
    "to": "recipient@example.com",
    "replyTo": "support@yourdomain.com",
    "subject": "Welcome to Varkyro",
    "html": "<p>Your workspace delivery engine is connected.</p>",
    "region": "ap-south-1"
  }'

curl -X POST https://varkyro.com/api/v1/domain-health/scan \
  -H "Authorization: Bearer $VARKYRO_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"domain": "yourdomain.com", "region": "ap-south-1"}'
```

Inspect execution and provider outcomes anytime via `GET /api/v1/requests` or the **Logs** tab in the dashboard. If no external `SMTP_*`, `RESEND_API_KEY`, or `BREVO_API_KEY` credentials are configured, Varkyro honestly records messages as `Queued (Sandbox)`.
