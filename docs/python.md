# Python SDK (`varkyro`)

Location: `sdks/python/`

## Installation (Local Workspace)

```bash
pip install -e ./sdks/python
```

Zero third-party dependencies are required—the SDK uses Python 3.9+ standard library modules (`urllib.request`, `json`, `hmac`, `hashlib`).

## Usage

```python
import os
from varkyro import Varkyro, VarkyroRateLimitError, verify_webhook_signature

client = Varkyro(
    api_key=os.environ["VARKYRO_API_KEY"],
    base_url=os.environ.get("VARKYRO_BASE_URL", "https://varkyro.com"),
)

res = client.emails.send(
    from_address="ops@yourdomain.com",
    to="user@example.com",
    cc=["audit@yourdomain.com"],
    reply_to="support@yourdomain.com",
    subject="Security Alert",
    html="<p>New workspace sign-in detected.</p>",
    region="ap-south-1",
    strict_residency=True,
)
print(res["id"], res["status"], res["region"])

health = client.domain_health.scan("yourdomain.com", region="ap-south-1")
print(health["overallScore"], health["grade"])

events = client.webhooks.events(limit=10)
```
