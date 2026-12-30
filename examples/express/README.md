# Express Integration Example

Demonstrates:
1. Dispatching transactional email via `@varkyro/node` inside `POST /send-transactional`.
2. Verifying signed Varkyro webhooks using `express.raw({ type: 'application/json' })` and `verifyWebhookSignature`.
