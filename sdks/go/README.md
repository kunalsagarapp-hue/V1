# Varkyro Go SDK

Official Go client (`github.com/varkyro/varkyro-go`) for Varkyro REST API v1.

## Installation

```bash
go get github.com/varkyro/varkyro-go
```

## Quick Start

```go
package main

import (
	"context"
	"fmt"
	"os"

	varkyro "github.com/varkyro/varkyro-go"
)

func main() {
	client, err := varkyro.NewClient(varkyro.ClientOptions{
		APIKey: os.Getenv("VARKYRO_API_KEY"),
	})
	if err != nil {
		panic(err)
	}

	ctx := context.Background()
	sent, err := client.Emails.Send(ctx, varkyro.SendEmailRequest{
		From:    "ops@yourdomain.com",
		To:      "recipient@example.com",
		Subject: "Hello from Varkyro Go SDK",
		HTML:    "<p>Dispatched via Varkyro MMD Core.</p>",
		Region:  "ap-south-1",
	})
	if err != nil {
		panic(err)
	}
	fmt.Println(sent["id"], sent["status"])
}
```
