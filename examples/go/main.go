package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"time"
)

type SendEmailRequest struct {
	From            string   `json:"from,omitempty"`
	To              string   `json:"to"`
	CC              []string `json:"cc,omitempty"`
	ReplyTo         string   `json:"replyTo,omitempty"`
	Subject         string   `json:"subject"`
	HTML            string   `json:"html,omitempty"`
	Region          string   `json:"region,omitempty"`
	StrictResidency bool     `json:"strictResidency,omitempty"`
}

func verifyWebhookSignature(secret, timestampHeader, signatureHeader string, rawBody []byte) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestampHeader))
	mac.Write([]byte("."))
	mac.Write(rawBody)
	expected := "v1=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(signatureHeader))
}

func doJSONRequest(client *http.Client, method, url, apiKey string, body any) (int, string, []byte, error) {
	var reader io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, "", nil, err
		}
		reader = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, url, reader)
	if err != nil {
		return 0, "", nil, err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return 0, "", nil, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	return resp.StatusCode, resp.Header.Get("X-Varkyro-Request-Id"), data, err
}

func main() {
	apiKey := os.Getenv("VARKYRO_API_KEY")
	if apiKey == "" {
		fmt.Fprintln(os.Stderr, "Set VARKYRO_API_KEY before running.")
		os.Exit(1)
	}

	baseURL := os.Getenv("VARKYRO_BASE_URL")
	if baseURL == "" {
		baseURL = "https://varkyro.com"
	}

	client := &http.Client{Timeout: 15 * time.Second}

	// 1. Send Transactional Email with CC, Reply-To & Region Pinning
	status, reqID, body, err := doJSONRequest(client, http.MethodPost, baseURL+"/api/v1/emails", apiKey, SendEmailRequest{
		From:            "ops@yourdomain.com",
		To:              "recipient@example.com",
		CC:              []string{"audit@yourdomain.com"},
		ReplyTo:         "support@yourdomain.com",
		Subject:         "Varkyro Go net/http Dispatch",
		HTML:            "<p>Authenticated via Go standard library.</p>",
		Region:          "ap-south-1",
		StrictResidency: true,
	})
	if err != nil {
		panic(err)
	}
	fmt.Printf("Email HTTP %d (Request-ID: %s): %s\n", status, reqID, string(body))

	// 2. Run Domain Health Scan
	hStatus, hReqID, hBody, err := doJSONRequest(client, http.MethodPost, baseURL+"/api/v1/domain-health/scan", apiKey, map[string]string{
		"domain": "varkyro.com",
		"region": "ap-south-1",
	})
	if err != nil {
		panic(err)
	}
	fmt.Printf("Domain Health HTTP %d (Request-ID: %s): %s\n", hStatus, hReqID, string(hBody))
}
