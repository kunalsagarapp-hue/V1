# Domain Health & Deliverability Intelligence

Varkyro's Domain Health analyzer performs live DNS resolution via `node:dns/promises` and evaluates transport configuration to compute an honest `0–100` score across 6 weighted checks:

| Check | Max Score | What It Inspects |
|---|---|---|
| **SPF Authorization** | 25 | Root (`@`) and `send.<domain>` TXT `v=spf1` records, duplicate SPF PermError detection, `+all`/`?all` risks, RFC 7208 lookup count, and `include:mmd.varkyro.net`. |
| **DKIM Signing** | 25 | `varkyro._domainkey.<domain>` (full points) or `default._domainkey.<domain>` (partial points) TXT public keys (`p=...`), flagging revoked empty `p=` tags. |
| **DMARC Policy** | 20 | `_dmarc.<domain>` TXT `v=DMARC1` enforcement (`p=quarantine` / `p=reject` vs monitoring `p=none`) and `rua=mailto:...` reporting. |
| **MX Routing** | 15 | Inbound & bounce mail exchanger records (`MX @`). |
| **Edge / Custom Return-Path** | 10 | Root/edge `A` records and `vk.<domain>` `CNAME` routing alignment. |
| **Transport & STARTTLS** | 5 | Live TLS 1.3 API relay or TLS 1.2+ STARTTLS SMTP configuration posture. |

> **Transparency Note:** Scores reflect live DNS and transport configuration only. Varkyro never fabricates 100% scores or guarantees third-party ISP inbox placement.

## API Endpoints

- `POST /api/v1/domain-health/scan` with `{ "domain": "mail.example.com", "region": "ap-south-1" }`
- `GET /api/v1/domain-health/history?domain=mail.example.com`
- `POST /api/v1/domains/:id/health`
- `GET /api/v1/domains/:id/health/report?refresh=true`
