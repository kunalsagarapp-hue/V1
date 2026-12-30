import json
import urllib.request
import urllib.error
import urllib.parse
from .errors import (
    VarkyroError,
    VarkyroAuthenticationError,
    VarkyroNotFoundError,
    VarkyroRateLimitError,
    VarkyroValidationError
)
from .webhooks import verify_webhook_signature

class EmailsResource:
    def __init__(self, client):
        self.client = client

    def send(
        self,
        to: str,
        subject: str = None,
        html: str = None,
        text: str = None,
        from_address: str = None,
        cc: list = None,
        bcc: list = None,
        reply_to: str = None,
        region: str = None,
        strict_residency: bool = None,
        template_id: str = None,
        variables: dict = None,
        attachments: list = None,
        headers: dict = None,
    ):
        payload = {
            "to": to,
            "subject": subject,
            "html": html,
            "text": text,
            "from": from_address,
            "cc": cc,
            "bcc": bcc,
            "replyTo": reply_to,
            "region": region,
            "strictResidency": strict_residency,
            "templateId": template_id,
            "variables": variables,
            "attachments": attachments,
            "headers": headers,
        }
        payload = {k: v for k, v in payload.items() if v is not None}
        return self.client._request("POST", "/api/v1/emails", payload)

    def list(self, direction: str = "sending"):
        res = self.client._request("GET", f"/api/v1/emails?direction={urllib.parse.quote(direction)}")
        return res.get("emails", [])

    def get(self, email_id: str):
        res = self.client._request("GET", f"/api/v1/emails/{urllib.parse.quote(email_id)}")
        return res.get("email")

class DomainsResource:
    def __init__(self, client):
        self.client = client

    def list(self):
        res = self.client._request("GET", "/api/v1/domains")
        return res.get("domains", [])

    def create(self, domain_name: str, region: str = "us-east-1"):
        res = self.client._request("POST", "/api/v1/domains", {"domainName": domain_name, "region": region})
        return res.get("domain")

    def get(self, domain_id: str):
        res = self.client._request("GET", f"/api/v1/domains/{urllib.parse.quote(domain_id)}")
        return res.get("domain")

    def verify(self, domain_id: str):
        return self.client._request("POST", f"/api/v1/domains/{urllib.parse.quote(domain_id)}/verify")

    def health(self, domain_id: str):
        return self.client._request("POST", f"/api/v1/domains/{urllib.parse.quote(domain_id)}/health")

    def delete(self, domain_id: str):
        return self.client._request("DELETE", f"/api/v1/domains/{urllib.parse.quote(domain_id)}")

class DomainHealthResource:
    def __init__(self, client):
        self.client = client

    def scan(self, domain: str, region: str = None):
        payload = {"domain": domain}
        if region:
            payload["region"] = region
        return self.client._request("POST", "/api/v1/domain-health/scan", payload)

    def history(self, domain: str = None):
        qs = f"?domain={urllib.parse.quote(domain)}" if domain else ""
        res = self.client._request("GET", f"/api/v1/domain-health/history{qs}")
        return res.get("reports", [])

class TemplatesResource:
    def __init__(self, client):
        self.client = client

    def list(self):
        res = self.client._request("GET", "/api/v1/templates")
        return res.get("templates", [])

    def create(self, name: str, subject: str, html: str = None, body_preview: str = None, category: str = "transactional"):
        payload = {"name": name, "subject": subject, "html": html, "bodyPreview": body_preview, "category": category}
        payload = {k: v for k, v in payload.items() if v is not None}
        res = self.client._request("POST", "/api/v1/templates", payload)
        return res.get("template")

    def update(self, template_id: str, **fields):
        res = self.client._request("PATCH", f"/api/v1/templates/{urllib.parse.quote(template_id)}", fields)
        return res.get("template")

    def preview(self, template_id: str, variables: dict = None):
        return self.client._request("POST", f"/api/v1/templates/{urllib.parse.quote(template_id)}/preview", {"variables": variables or {}})

    def get(self, template_id: str):
        res = self.client._request("GET", f"/api/v1/templates/{urllib.parse.quote(template_id)}")
        return res.get("template")

    def delete(self, template_id: str):
        return self.client._request("DELETE", f"/api/v1/templates/{urllib.parse.quote(template_id)}")

class OtpResource:
    def __init__(self, client):
        self.client = client

    def issue(self, recipient: str, channel: str = "email", purpose: str = "verification"):
        return self.client._request("POST", "/api/v1/mmd/otp/issue", {
            "recipient": recipient,
            "channel": channel,
            "purpose": purpose,
        })

    def verify(self, code: str, otp_id: str = None, recipient: str = None, purpose: str = None):
        payload = {"code": code, "otpId": otp_id, "recipient": recipient, "purpose": purpose}
        payload = {k: v for k, v in payload.items() if v is not None}
        return self.client._request("POST", "/api/v1/mmd/otp/verify", payload)

class WebhooksResource:
    def __init__(self, client):
        self.client = client

    def list(self):
        res = self.client._request("GET", "/api/v1/webhooks")
        return res.get("webhooks", [])

    def create(self, url: str, events: list = None):
        payload = {"url": url, "events": events or ["email.delivered"]}
        return self.client._request("POST", "/api/v1/webhooks", payload)

    def events(self, limit: int = 25):
        res = self.client._request("GET", f"/api/v1/webhooks/events?limit={limit}")
        return res.get("events", [])

    def delete(self, webhook_id: str):
        return self.client._request("DELETE", f"/api/v1/webhooks/{urllib.parse.quote(webhook_id)}")

    def verify_signature(self, payload: str, signature: str, timestamp: int, secret: str, tolerance: int = 300) -> bool:
        return verify_webhook_signature(payload, signature, timestamp, secret, tolerance)

class ApiKeysResource:
    def __init__(self, client):
        self.client = client

    def list(self):
        res = self.client._request("GET", "/api/v1/apikeys")
        return res.get("apiKeys", [])

    def create(self, name: str, permission: str = "full_access", domain_scope: str = "All domains"):
        return self.client._request("POST", "/api/v1/apikeys", {"name": name, "permission": permission, "domainScope": domain_scope})

    def rotate(self, key_id: str):
        return self.client._request("POST", f"/api/v1/apikeys/{urllib.parse.quote(key_id)}/rotate")

    def revoke(self, key_id: str):
        return self.client._request("DELETE", f"/api/v1/apikeys/{urllib.parse.quote(key_id)}")

class VarkyroClient:
    def __init__(self, api_key: str, base_url: str = "https://varkyro.com", timeout: float = 15.0):
        if not api_key or not isinstance(api_key, str):
            raise VarkyroAuthenticationError("API key is required.")
        self.api_key = api_key.strip()
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

        self.emails = EmailsResource(self)
        self.domains = DomainsResource(self)
        self.domain_health = DomainHealthResource(self)
        self.templates = TemplatesResource(self)
        self.otp = OtpResource(self)
        self.webhooks = WebhooksResource(self)
        self.api_keys = ApiKeysResource(self)

    def health(self):
        return self._request("GET", "/api/health")

    def _request(self, method: str, path: str, body: dict = None):
        url = f"{self.base_url}{path}"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "User-Agent": "varkyro-python/1.0.0"
        }
        data_bytes = json.dumps(body).encode("utf-8") if body is not None else None

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                raw_text = resp.read().decode("utf-8")
                return json.loads(raw_text) if raw_text else {}
        except urllib.error.HTTPError as e:
            raw_text = e.read().decode("utf-8") if e.fp else ""
            payload = {}
            try:
                payload = json.loads(raw_text)
            except Exception:
                payload = {"raw": raw_text}

            msg = payload.get("error", f"HTTP {e.code}")
            req_id = e.headers.get("x-varkyro-request-id")

            if e.code in (401, 403):
                raise VarkyroAuthenticationError(msg, status_code=e.code, request_id=req_id, details=payload)
            elif e.code == 404:
                raise VarkyroNotFoundError(msg, status_code=404, request_id=req_id, details=payload)
            elif e.code == 429:
                retry_after = e.headers.get("retry-after")
                raise VarkyroRateLimitError(msg, retry_after=int(retry_after) if retry_after else None, request_id=req_id, details=payload)
            elif e.code in (400, 422):
                raise VarkyroValidationError(msg, status_code=e.code, request_id=req_id, details=payload)
            else:
                raise VarkyroError(msg, status_code=e.code, request_id=req_id, details=payload)
        except urllib.error.URLError as e:
            raise VarkyroError(f"Network error: {str(e.reason)}")
