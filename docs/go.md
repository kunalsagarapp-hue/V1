# Go SDK (`github.com/varkyro/varkyro-go`)

Location: `sdks/go/`

Standard-library Go client (`net/http`, `crypto/hmac`, `crypto/sha256`, `encoding/json`) with zero third-party runtime dependencies.

## Usage

```go
package main

import (
	"context"
	"fmt"
	"os"

	varkyro "github.com/varkyro/varkyro-go"
)

func main() {
	client := varkyro.NewClient(os.Getenv("VARKYRO_API_KEY"))

	sent, err := client.Emails.Send(context.Background(), varkyro.SendEmailInput{
		From:            "ops@yourdomain.com",
		To:              "recipient@example.com",
		CC:              []string{"audit@yourdomain.com"},
		ReplyTo:         "support@yourdomain.com",
		Subject:         "Welcome from Go",
		HTML:            "<p>Dispatched via Varkyro Go SDK.</p>",
		Region:          "ap-south-1",
		StrictResidency: true,
	})
	if err != nil {
		panic(err)
	}
	fmt.Println(sent.ID, sent.Status, sent.Region)

	health, err := client.DomainHealth.Scan(context.Background(), "yourdomain.com", "ap-south-1")
	if err != nil {
		panic(err)
	}
	fmt.Printf("Domain Health: %d/100 (%s)\n", health.OverallScore, health.Grade)
}
```

## Webhook Verification

```go
valid := varkyro.VerifyWebhookSignature(
	rawBody,
	r.Header.Get("x-varkyro-signature"),
	r.Header.Get("x-varkyro-timestamp"),
	os.Getenv("WEBHOOK_SIGNING_SECRET"),
	300,
)
```
