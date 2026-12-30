#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${VARKYRO_BASE_URL:-http://127.0.0.1:3000}"
API_KEY="${VARKYRO_API_KEY:?Set VARKYRO_API_KEY (vk_...)}"

# 1. Send Transactional Email with CC, Reply-To & Region Pinning
curl -sS -X POST "${BASE_URL}/api/v1/emails" \
  -H "Authorization: Bearer ${API_KEY}" \
  -H "Content-Type: application/json" \
  -d '{
    "from": "ops@yourdomain.com",
    "to": "recipient@example.com",
    "cc": ["audit@yourdomain.com"],
    "replyTo": "support@yourdomain.com",
    "subject": "Welcome via cURL",
    "html": "<p>Sent via Varkyro REST API v1</p>",
    "region": "ap-south-1",
    "strictResidency": true
  }'

echo ""

# 2. Run Live DNS Domain Health Audit
curl -sS -X POST "${BASE_URL}/api/v1/domain-health/scan" \
  -H "Authorization: Bearer ${API_KEY}" \
  -H "Content-Type: application/json" \
  -d '{"domain": "varkyro.com", "region": "ap-south-1"}'

echo ""

# 3. List API Request History
curl -sS "${BASE_URL}/api/v1/requests?limit=10" \
  -H "Authorization: Bearer ${API_KEY}"

echo ""

# 4. List Webhook Delivery Events
curl -sS "${BASE_URL}/api/v1/webhooks/events?limit=10" \
  -H "Authorization: Bearer ${API_KEY}"
