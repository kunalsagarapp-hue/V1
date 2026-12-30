# Webhooks & HMAC Signature Verification

Varkyro signs outbound webhook requests using HMAC-SHA256 over `${timestamp}.${rawBody}`:

- `x-varkyro-timestamp`: Unix epoch seconds
- `x-varkyro-signature`: `v1=<hex_hmac_sha256>`

## Supported Events

- `email.sent`
- `email.queued`
- `email.delivered`
- `email.bounced`
- `email.complained`
- `email.failed`
- `domain.verified`
- `otp.verified`

## Verification & Telemetry

- Reject requests where `Math.abs(now - Number(timestamp)) > 300` to mitigate replay attacks.
- Always compare digests using constant-time equality (`crypto.timingSafeEqual` in Node, `hmac.compare_digest` in Python, `hmac.Equal` in Go).
- Webhook target URLs are validated server-side against private/loopback/link-local IPv4 & IPv6 SSRF ranges (`http://` only allowed in local development loopback if explicitly permitted; HTTPS enforced in production).
- Retrieve sanitized webhook logs via `GET /api/v1/webhooks/events`.
- Inbound provider webhook callbacks (`POST /api/v1/webhooks/provider/:provider` for `resend`, `brevo`, `smtp-relay`, `whatsapp`) validate provider HMAC signatures, deduplicate by idempotency key, update email statuses, and auto-suppress bounced/complained recipients.
