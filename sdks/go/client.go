package varkyro

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const DefaultBaseURL = "https://varkyro.com"

type ClientOptions struct {
	APIKey     string
	BaseURL    string
	HTTPClient *http.Client
	Timeout    time.Duration
}

type VarkyroError struct {
	StatusCode int
	Code       string
	Message    string
	RequestID  string
}

func (e *VarkyroError) Error() string {
	if e.RequestID != "" {
		return fmt.Sprintf("varkyro: HTTP %d (%s, requestId=%s): %s", e.StatusCode, e.Code, e.RequestID, e.Message)
	}
	return fmt.Sprintf("varkyro: HTTP %d (%s): %s", e.StatusCode, e.Code, e.Message)
}

type AttachmentInput struct {
	Filename      string `json:"filename"`
	ContentBase64 string `json:"contentBase64,omitempty"`
	Content       string `json:"content,omitempty"`
	ContentType   string `json:"contentType,omitempty"`
}

type SendEmailRequest struct {
	From            string            `json:"from,omitempty"`
	To              string            `json:"to"`
	CC              []string          `json:"cc,omitempty"`
	BCC             []string          `json:"bcc,omitempty"`
	ReplyTo         string            `json:"replyTo,omitempty"`
	Subject         string            `json:"subject,omitempty"`
	HTML            string            `json:"html,omitempty"`
	Text            string            `json:"text,omitempty"`
	Region          string            `json:"region,omitempty"`
	StrictResidency bool              `json:"strictResidency,omitempty"`
	TemplateID      string            `json:"templateId,omitempty"`
	Variables       map[string]string `json:"variables,omitempty"`
	Attachments     []AttachmentInput `json:"attachments,omitempty"`
	Headers         map[string]string `json:"headers,omitempty"`
}

type DomainHealthScanRequest struct {
	Domain string `json:"domain"`
	Region string `json:"region,omitempty"`
}

type OtpIssueRequest struct {
	Recipient string `json:"recipient"`
	Channel   string `json:"channel,omitempty"`
	Purpose   string `json:"purpose,omitempty"`
}

type OtpVerifyRequest struct {
	OtpID     string `json:"otpId,omitempty"`
	Recipient string `json:"recipient,omitempty"`
	Purpose   string `json:"purpose,omitempty"`
	Code      string `json:"code"`
}

type Client struct {
	apiKey     string
	baseURL    string
	httpClient *http.Client

	Emails       *EmailsService
	Domains      *DomainsService
	DomainHealth *DomainHealthService
	Templates    *TemplatesService
	Otp          *OtpService
	Webhooks     *WebhooksService
}

func NewClient(opts ClientOptions) (*Client, error) {
	if strings.TrimSpace(opts.APIKey) == "" {
		return nil, &VarkyroError{StatusCode: 401, Code: "unauthorized", Message: "API key is required"}
	}
	baseURL := strings.TrimRight(opts.BaseURL, "/")
	if baseURL == "" {
		baseURL = DefaultBaseURL
	}
	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = 15 * time.Second
	}
	hc := opts.HTTPClient
	if hc == nil {
		hc = &http.Client{Timeout: timeout}
	}

	c := &Client{
		apiKey:     strings.TrimSpace(opts.APIKey),
		baseURL:    baseURL,
		httpClient: hc,
	}
	c.Emails = &EmailsService{client: c}
	c.Domains = &DomainsService{client: c}
	c.DomainHealth = &DomainHealthService{client: c}
	c.Templates = &TemplatesService{client: c}
	c.Otp = &OtpService{client: c}
	c.Webhooks = &WebhooksService{client: c}
	return c, nil
}

func (c *Client) Health(ctx context.Context) (map[string]any, error) {
	return c.request(ctx, http.MethodGet, "/api/health", nil)
}

func (c *Client) request(ctx context.Context, method, path string, body any) (map[string]any, error) {
	var bodyReader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		bodyReader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, bodyReader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "varkyro-go/1.0.0")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	parsed := map[string]any{}
	if len(respBytes) > 0 {
		_ = json.Unmarshal(respBytes, &parsed)
	}

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return parsed, nil
	}

	msg, _ := parsed["error"].(string)
	if msg == "" {
		msg = fmt.Sprintf("HTTP %d", resp.StatusCode)
	}
	code := "api_error"
	if resp.StatusCode == 401 || resp.StatusCode == 403 {
		code = "unauthorized"
	} else if resp.StatusCode == 404 {
		code = "not_found"
	} else if resp.StatusCode == 429 {
		code = "rate_limit_exceeded"
	}
	return nil, &VarkyroError{
		StatusCode: resp.StatusCode,
		Code:       code,
		Message:    msg,
		RequestID:  resp.Header.Get("X-Varkyro-Request-Id"),
	}
}

type EmailsService struct{ client *Client }

func (s *EmailsService) Send(ctx context.Context, req SendEmailRequest) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/emails", req)
}

func (s *EmailsService) List(ctx context.Context, direction string) (map[string]any, error) {
	if direction == "" {
		direction = "sending"
	}
	return s.client.request(ctx, http.MethodGet, "/api/v1/emails?direction="+url.QueryEscape(direction), nil)
}

func (s *EmailsService) Get(ctx context.Context, id string) (map[string]any, error) {
	return s.client.request(ctx, http.MethodGet, "/api/v1/emails/"+url.PathEscape(id), nil)
}

type DomainsService struct{ client *Client }

func (s *DomainsService) List(ctx context.Context) (map[string]any, error) {
	return s.client.request(ctx, http.MethodGet, "/api/v1/domains", nil)
}

func (s *DomainsService) Create(ctx context.Context, domainName, region string) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/domains", map[string]string{
		"domainName": domainName,
		"region":     region,
	})
}

func (s *DomainsService) Verify(ctx context.Context, id string) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/domains/"+url.PathEscape(id)+"/verify", nil)
}

func (s *DomainsService) Delete(ctx context.Context, id string) (map[string]any, error) {
	return s.client.request(ctx, http.MethodDelete, "/api/v1/domains/"+url.PathEscape(id), nil)
}

type DomainHealthService struct{ client *Client }

func (s *DomainHealthService) Scan(ctx context.Context, req DomainHealthScanRequest) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/domain-health/scan", req)
}

func (s *DomainHealthService) History(ctx context.Context, domain string) (map[string]any, error) {
	q := ""
	if domain != "" {
		q = "?domain=" + url.QueryEscape(domain)
	}
	return s.client.request(ctx, http.MethodGet, "/api/v1/domain-health/history"+q, nil)
}

type TemplatesService struct{ client *Client }

func (s *TemplatesService) List(ctx context.Context) (map[string]any, error) {
	return s.client.request(ctx, http.MethodGet, "/api/v1/templates", nil)
}

func (s *TemplatesService) Update(ctx context.Context, id string, patch map[string]any) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPatch, "/api/v1/templates/"+url.PathEscape(id), patch)
}

func (s *TemplatesService) Preview(ctx context.Context, id string, variables map[string]string) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/templates/"+url.PathEscape(id)+"/preview", map[string]any{
		"variables": variables,
	})
}

type OtpService struct{ client *Client }

func (s *OtpService) Issue(ctx context.Context, req OtpIssueRequest) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/mmd/otp/issue", req)
}

func (s *OtpService) Verify(ctx context.Context, req OtpVerifyRequest) (map[string]any, error) {
	return s.client.request(ctx, http.MethodPost, "/api/v1/mmd/otp/verify", req)
}

type WebhooksService struct{ client *Client }

func (s *WebhooksService) List(ctx context.Context) (map[string]any, error) {
	return s.client.request(ctx, http.MethodGet, "/api/v1/webhooks", nil)
}

func (s *WebhooksService) Events(ctx context.Context, limit int) (map[string]any, error) {
	if limit <= 0 {
		limit = 25
	}
	return s.client.request(ctx, http.MethodGet, fmt.Sprintf("/api/v1/webhooks/events?limit=%d", limit), nil)
}
