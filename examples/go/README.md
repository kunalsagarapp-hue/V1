# Go (`net/http`) Integration Example

Demonstrates calling `POST /api/v1/emails` and verifying `x-varkyro-signature` (`v1=...`) HMAC-SHA256 webhooks using Go's standard library (`net/http`, `crypto/hmac`, `crypto/sha256`).

```bash
export VARKYRO_API_KEY="vk_..."
export VARKYRO_BASE_URL="http://127.0.0.1:3000"
go run .
```
