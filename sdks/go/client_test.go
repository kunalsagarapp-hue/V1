package varkyro

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

func TestClientAndWebhooks(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer vk_go_test" {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "Unauthorized"})
			return
		}
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/emails":
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "eml_go_1", "status": "Queued (Sandbox)"})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/domain-health/scan":
			_ = json.NewEncoder(w).Encode(map[string]any{"report": map[string]any{"overallScore": 85, "grade": "Optimal"}})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/mmd/otp/issue":
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "otp_go_1", "status": "Pending"})
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/mmd/otp/verify":
			_ = json.NewEncoder(w).Encode(map[string]any{"verified": true, "status": "Verified"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, err := NewClient(ClientOptions{APIKey: "vk_go_test", BaseURL: srv.URL})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}

	ctx := context.Background()
	sent, err := client.Emails.Send(ctx, SendEmailRequest{
		To:      "dev@example.com",
		Subject: "Go SDK Test",
		Text:    "Hello from Go",
		Region:  "ap-south-1",
	})
	if err != nil || sent["id"] != "eml_go_1" {
		t.Fatalf("Emails.Send failed: %v %v", sent, err)
	}

	health, err := client.DomainHealth.Scan(ctx, DomainHealthScanRequest{Domain: "acme.io"})
	if err != nil || health["report"] == nil {
		t.Fatalf("DomainHealth.Scan failed: %v %v", health, err)
	}

	issued, err := client.Otp.Issue(ctx, OtpIssueRequest{Recipient: "user@example.com", Channel: "email", Purpose: "login"})
	if err != nil {
		t.Fatalf("Otp.Issue failed: %v", err)
	}
	if _, leaked := issued["code"]; leaked {
		t.Fatalf("Otp.Issue leaked plaintext code")
	}

	payload := []byte(`{"id":"evt_go","event":"email.delivered"}`)
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	sig := ComputeWebhookSignature("whsec_go", ts, payload)
	if !VerifyWebhookSignature("whsec_go", ts, "v1="+sig, payload, 300) {
		t.Fatalf("expected webhook signature to verify")
	}
}
