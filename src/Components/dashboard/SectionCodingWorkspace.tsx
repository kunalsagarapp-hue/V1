import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  Play,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { executeLiveWorkspaceApiTest, type LiveWorkspaceApiTestResult } from '../../lib/apiClient';
import type {
  ApiKeyRecord,
  DashboardSection,
  DomainRecord,
  EmailLogRecord,
  EmailTemplateRecord,
  UserSession,
  WebhookEndpointRecord,
} from '../../lib/types';

export interface SectionCodingWorkspaceProps {
  section: DashboardSection;
  session?: UserSession;
  domains?: DomainRecord[];
  activeDomain?: DomainRecord | null;
  apiKeys?: ApiKeyRecord[];
  templates?: EmailTemplateRecord[];
  activeTemplate?: EmailTemplateRecord | null;
  webhooks?: WebhookEndpointRecord[];
  emailLogs?: EmailLogRecord[];
  onClose?: () => void;
}

type LangId = 'node' | 'python' | 'javascript' | 'nextjs' | 'express' | 'go' | 'rest';
type WorkspaceTab = 'code' | 'schema' | 'context' | 'tester';

interface LanguageOption {
  id: LangId;
  label: string;
  fileName: string;
}

interface EndpointPreset {
  label: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
}

const LANGUAGES: LanguageOption[] = [
  { id: 'node', label: 'Node.js', fileName: 'varkyro-client.ts' },
  { id: 'python', label: 'Python', fileName: 'varkyro_client.py' },
  { id: 'javascript', label: 'JavaScript', fileName: 'varkyro-sdk.mjs' },
  { id: 'nextjs', label: 'Next.js', fileName: 'app/api/varkyro/route.ts' },
  { id: 'express', label: 'Express', fileName: 'server.ts' },
  { id: 'go', label: 'Go', fileName: 'main.go' },
  { id: 'rest', label: 'REST / cURL', fileName: 'request.sh' },
];

function escapeHtmlSnippet(input: string): string {
  return input.replace(/'/g, "\\'");
}

export const SectionCodingWorkspace: React.FC<SectionCodingWorkspaceProps> = ({
  section,
  session,
  domains = [],
  activeDomain = null,
  apiKeys = [],
  templates = [],
  activeTemplate = null,
  webhooks = [],
  emailLogs = [],
  onClose,
}) => {
  const [lang, setLang] = useState<LangId>('node');
  const [tab, setTab] = useState<WorkspaceTab>('code');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const targetDomain = activeDomain || domains[0] || null;
  const targetTemplate = activeTemplate || templates[0] || null;
  const targetWebhook = webhooks[0] || null;
  const verifiedDomain = domains.find((d) => d.status === 'verified') || targetDomain;
  const defaultFromEmail = verifiedDomain
    ? `notifications@${verifiedDomain.domainName}`
    : 'notifications@your-verified-domain.com';
  const defaultToEmail = session?.email || 'recipient@example.com';

  const spec = useMemo(() => {
    const domainName = targetDomain?.domainName || 'mail.example.com';
    const domainId = targetDomain?.id || 'dom_123';
    const domainRegion = targetDomain?.region || 'us-east-1';
    const templateSlugOrId = targetTemplate?.slug || targetTemplate?.id || 'welcome-email';
    const templateVars = targetTemplate?.variables?.length
      ? targetTemplate.variables
      : ['name', 'action_url'];
    const varsObj: Record<string, string> = {};
    for (const v of templateVars) {
      varsObj[v] = v === 'action_url' ? 'https://app.example.com/verify' : 'Developer';
    }
    const varsJson = JSON.stringify(varsObj, null, 2);
    const webhookId = targetWebhook?.id || 'whk_123';

    if (section === 'domains') {
      return {
        title: targetDomain ? `Domain DNS & Verification (${domainName})` : 'Domains API & DNS Verification',
        endpoint: targetDomain ? `POST /api/v1/domains/${domainId}/verify` : 'POST /api/v1/domains',
        authScope: 'full_access or Varkyro Session',
        installCmd: 'npm install @varkyro/node   # or: pip install varkyro',
        summary:
          'Register sending/receiving domains, inspect generated DKIM/SPF/DMARC/MX/A DNS records, and run live DNS lookups.',
        presets: [
          ...(targetDomain
            ? [
                {
                  label: `Verify DNS (${domainName})`,
                  method: 'POST' as const,
                  path: `/api/v1/domains/${domainId}/verify`,
                  body: {},
                },
              ]
            : []),
          { label: 'List Domains', method: 'GET' as const, path: '/api/v1/domains' },
          {
            label: 'Register Domain',
            method: 'POST' as const,
            path: '/api/v1/domains',
            body: {
              domainName: 'mail.example.com',
              region: 'us-east-1',
              enableSending: true,
              enableReceiving: false,
            },
          },
        ] as EndpointPreset[],
        requestSchema: `{
  "domainName": "string (FQDN, e.g. mail.example.com)",
  "region": "us-east-1 | eu-west-1 | ap-south-1 | ap-northeast-1",
  "enableSending": true,
  "enableReceiving": false
}`,
        errorCodes: [
          '400 / 422 — Invalid FQDN or unsupported region',
          '401 — Missing or invalid API key / Varkyro session',
          '403 — Key has sending_access only (full_access required for domains)',
          '404 — Domain not found in current user workspace',
        ],
        snippets: {
          node: `import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!, {
  baseUrl: process.env.VARKYRO_BASE_URL || 'https://varkyro.com',
});

// 1. Register or reuse domain
const created = await varkyro.domains.create({
  domainName: '${escapeHtmlSnippet(domainName)}',
  region: '${domainRegion}',
  enableSending: true,
});

// 2. Trigger live DNS verification (DKIM, SPF, DMARC, MX, A)
const result = await varkyro.domains.verify(created.domain.id);
console.log(result.verification.checks);`,
          python: `import os
from varkyro import Varkyro

client = Varkyro(
    api_key=os.environ["VARKYRO_API_KEY"],
    base_url=os.environ.get("VARKYRO_BASE_URL", "https://varkyro.com"),
)

# Register domain & inspect generated DNS records
created = client.domains.create(
    domain_name="${escapeHtmlSnippet(domainName)}",
    region="${domainRegion}",
    enable_sending=True,
)
verification = client.domains.verify(created["domain"]["id"])
print(verification["verification"]["checks"])`,
          javascript: `import { Varkyro } from '@varkyro/sdk';

const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY,
  baseUrl: 'https://varkyro.com',
});

const { domains } = await varkyro.domains.list();
const result = await varkyro.domains.verify('${domainId}');
console.log(result.verification);`,
          nextjs: `import { NextResponse } from 'next/server';
import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

export async function POST() {
  const verification = await varkyro.domains.verify('${domainId}');
  return NextResponse.json(verification);
}`,
          express: `import express from 'express';
import { Varkyro } from '@varkyro/node';

const app = express();
const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

app.post('/internal/domains/:id/verify', async (req, res, next) => {
  try {
    const data = await varkyro.domains.verify(req.params.id);
    res.json(data);
  } catch (err) {
    next(err);
  }
});`,
          go: `req, _ := http.NewRequest("POST", baseURL+"/api/v1/domains/${domainId}/verify", nil)
req.Header.Set("Authorization", "Bearer "+os.Getenv("VARKYRO_API_KEY"))
resp, err := http.DefaultClient.Do(req)`,
          rest: `curl -X POST "https://varkyro.com/api/v1/domains/${domainId}/verify" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY" \\
  -H "Content-Type: application/json"`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'domain-health') {
      return {
        title: 'Domain Health & Deliverability Intelligence API',
        endpoint: 'POST /api/v1/domain-health/scan · GET /api/v1/domain-health/history',
        authScope: 'full_access or Varkyro Session',
        installCmd: 'npm install @varkyro/node   # or: pip install varkyro',
        summary:
          'Run live DNS lookups across SPF, DKIM, DMARC, MX, Edge routing, and STARTTLS posture to score domain readiness (0-100).',
        presets: [
          {
            label: 'Scan Domain Health',
            method: 'POST' as const,
            path: '/api/v1/domain-health/scan',
            body: { domain: domainName, region: domainRegion },
          },
          {
            label: 'Scan History',
            method: 'GET' as const,
            path: `/api/v1/domain-health/history?domain=${encodeURIComponent(domainName)}`,
          },
        ] as EndpointPreset[],
        requestSchema: `// POST /api/v1/domain-health/scan
{
  "domain": "${domainName}",
  "region": "${domainRegion}"
}
// Response -> { report: { overallScore, grade, checks, warnings, recommendations, dnsTimingsMs } }`,
        errorCodes: [
          '400 — Invalid domain name format',
          '401 — Valid API key or Varkyro session token required',
        ],
        snippets: {
          node: `import { Varkyro } from '@varkyro/node';
const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);
const { report } = await varkyro.domainHealth.scan({ domain: '${domainName}', region: '${domainRegion}' });
console.log(report.overallScore, report.grade);`,
          python: `from varkyro import Varkyro
client = Varkyro(api_key=os.environ["VARKYRO_API_KEY"])
res = client.domain_health.scan(domain="${domainName}", region="${domainRegion}")
print(res["report"]["overallScore"], res["report"]["grade"])`,
          javascript: `import { Varkyro } from '@varkyro/sdk';
const varkyro = new Varkyro({ apiKey: process.env.VARKYRO_API_KEY });
const { report } = await varkyro.domainHealth.scan({ domain: '${domainName}' });`,
          nextjs: `import { NextResponse } from 'next/server';
import { Varkyro } from '@varkyro/node';
const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);
export async function POST(req: Request) {
  const { domain } = await req.json();
  return NextResponse.json(await varkyro.domainHealth.scan({ domain }));
}`,
          express: `app.post('/api/domain-health', async (req, res, next) => {
  try { res.json(await varkyro.domainHealth.scan({ domain: req.body.domain })); }
  catch (err) { next(err); }
});`,
          go: `res, err := client.DomainHealth.Scan(ctx, varkyro.DomainHealthScanRequest{Domain: "${domainName}", Region: "${domainRegion}"})`,
          rest: `curl -X POST "https://varkyro.com/api/v1/domain-health/scan" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"domain":"${domainName}","region":"${domainRegion}"}'`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'webhooks') {
      return {
        title: 'Webhooks API & HMAC-SHA256 Verification',
        endpoint: 'POST /api/v1/webhooks',
        authScope: 'full_access or Varkyro Session',
        installCmd: 'npm install @varkyro/node   # includes verifyWebhookSignature()',
        summary:
          'Subscribe HTTPS endpoints to delivery events and verify x-varkyro-signature (HMAC-SHA256 over timestamp.rawBody) against replay attacks.',
        presets: [
          { label: 'List Webhooks', method: 'GET' as const, path: '/api/v1/webhooks' },
          ...(targetWebhook
            ? [
                {
                  label: 'Test Webhook Delivery',
                  method: 'POST' as const,
                  path: `/api/v1/webhooks/${webhookId}/test`,
                  body: { event: targetWebhook.events[0] || 'email.delivered' },
                },
              ]
            : []),
          {
            label: 'Register Endpoint',
            method: 'POST' as const,
            path: '/api/v1/webhooks',
            body: {
              url: 'https://api.example.com/webhooks/varkyro',
              events: ['email.sent', 'email.delivered', 'email.bounced'],
            },
          },
        ] as EndpointPreset[],
        requestSchema: `// Signed Header Format
x-varkyro-timestamp: "1735000000"
x-varkyro-signature: "v1=<64-hex-hmac-sha256>"
x-varkyro-event: "email.delivered"

// Sample Event Payload
{
  "id": "evt_01J...",
  "type": "email.delivered",
  "createdAtIso": "2026-12-17T12:00:00.000Z",
  "data": { "emailId": "eml_123", "to": "${defaultToEmail}", "provider": "SMTP" }
}`,
        errorCodes: [
          'Supported events: email.sent, email.delivered, email.bounced, email.complained, domain.verified, otp.verified',
          '400 — SSRF protection blocks localhost/loopback/private IP targets in live delivery',
          'Replay guard — Reject events older than 300 seconds via toleranceSeconds',
        ],
        snippets: {
          node: `import { verifyWebhookSignature } from '@varkyro/node';

// Verify raw webhook payload bytes before JSON.parse
const isValid = verifyWebhookSignature({
  payload: rawBodyBuffer,
  signatureHeader: req.headers['x-varkyro-signature'],
  timestampHeader: req.headers['x-varkyro-timestamp'],
  secret: process.env.VARKYRO_WEBHOOK_SECRET!,
  toleranceSeconds: 300,
});`,
          python: `import os
from varkyro import verify_webhook_signature

is_valid = verify_webhook_signature(
    payload=raw_body_bytes,
    signature_header=request.headers["x-varkyro-signature"],
    timestamp_header=request.headers.get("x-varkyro-timestamp"),
    secret=os.environ["VARKYRO_WEBHOOK_SECRET"],
    tolerance_seconds=300,
)`,
          javascript: `import { verifyWebhookSignature } from '@varkyro/sdk';

const valid = await verifyWebhookSignature({
  payload: rawBodyText,
  signatureHeader: headers.get('x-varkyro-signature'),
  timestampHeader: headers.get('x-varkyro-timestamp'),
  secret: process.env.VARKYRO_WEBHOOK_SECRET,
});`,
          nextjs: `import { NextRequest, NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@varkyro/node';

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const valid = verifyWebhookSignature({
    payload: rawBody,
    signatureHeader: req.headers.get('x-varkyro-signature') || '',
    timestampHeader: req.headers.get('x-varkyro-timestamp') || '',
    secret: process.env.VARKYRO_WEBHOOK_SECRET!,
  });
  if (!valid) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  return NextResponse.json({ received: true });
}`,
          express: `import express from 'express';
import { verifyWebhookSignature } from '@varkyro/node';

const app = express();
app.post('/webhooks/varkyro', express.raw({ type: 'application/json' }), (req, res) => {
  const valid = verifyWebhookSignature({
    payload: req.body,
    signatureHeader: String(req.headers['x-varkyro-signature'] || ''),
    timestampHeader: String(req.headers['x-varkyro-timestamp'] || ''),
    secret: process.env.VARKYRO_WEBHOOK_SECRET!,
  });
  if (!valid) return res.status(401).json({ error: 'Invalid webhook signature' });
  res.json({ received: true });
});`,
          go: `mac := hmac.New(sha256.New, []byte(os.Getenv("VARKYRO_WEBHOOK_SECRET")))
mac.Write([]byte(timestamp + "." + string(rawBody)))
expected := "v1=" + hex.EncodeToString(mac.Sum(nil))
valid := hmac.Equal([]byte(expected), []byte(r.Header.Get("x-varkyro-signature")))`,
          rest: `curl -X POST "https://varkyro.com/api/v1/webhooks/${webhookId}/test" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"event":"email.delivered"}'`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'templates') {
      return {
        title: targetTemplate ? `Templates API (${targetTemplate.name})` : 'Templates API & Dynamic Rendering',
        endpoint: 'POST /api/v1/emails (with templateId & variables)',
        authScope: 'full_access (manage) · sending_access (render & send)',
        installCmd: 'npm install @varkyro/node',
        summary:
          'Store reusable HTML email templates on Varkyro and render HTML-escaped {{variable}} placeholders server-side on dispatch.',
        presets: [
          { label: 'List Templates', method: 'GET' as const, path: '/api/v1/templates' },
          {
            label: 'Send Using Template',
            method: 'POST' as const,
            path: '/api/v1/emails',
            body: {
              from: defaultFromEmail,
              to: defaultToEmail,
              templateId: templateSlugOrId,
              variables: varsObj,
            },
          },
        ] as EndpointPreset[],
        requestSchema: `{
  "from": "${defaultFromEmail}",
  "to": "${defaultToEmail}",
  "templateId": "${templateSlugOrId}",
  "variables": ${varsJson}
}`,
        errorCodes: [
          'Variables are HTML-escaped on server render to prevent markup injection',
          '404 — templateId/slug does not belong to authenticated user workspace',
        ],
        snippets: {
          node: `import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

const sent = await varkyro.emails.send({
  from: '${defaultFromEmail}',
  to: '${defaultToEmail}',
  templateId: '${escapeHtmlSnippet(templateSlugOrId)}',
  variables: ${varsJson.replace(/\n/g, '\n  ')},
});
console.log(sent.id, sent.status);`,
          python: `import os
from varkyro import Varkyro

client = Varkyro(api_key=os.environ["VARKYRO_API_KEY"])
sent = client.emails.send(
    from_email="${defaultFromEmail}",
    to="${defaultToEmail}",
    template_id="${escapeHtmlSnippet(templateSlugOrId)}",
    variables=${JSON.stringify(varsObj)},
)`,
          javascript: `import { Varkyro } from '@varkyro/sdk';

const varkyro = new Varkyro({ apiKey: process.env.VARKYRO_API_KEY });
const sent = await varkyro.emails.send({
  from: '${defaultFromEmail}',
  to: '${defaultToEmail}',
  templateId: '${escapeHtmlSnippet(templateSlugOrId)}',
  variables: ${varsJson.replace(/\n/g, '\n  ')},
});`,
          nextjs: `import { NextResponse } from 'next/server';
import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

export async function POST(req: Request) {
  const { to, variables } = await req.json();
  const data = await varkyro.emails.send({
    from: '${defaultFromEmail}',
    to,
    templateId: '${escapeHtmlSnippet(templateSlugOrId)}',
    variables,
  });
  return NextResponse.json(data);
}`,
          express: `app.post('/api/notify', async (req, res) => {
  const email = await varkyro.emails.send({
    from: '${defaultFromEmail}',
    to: req.body.to,
    templateId: '${escapeHtmlSnippet(templateSlugOrId)}',
    variables: req.body.variables,
  });
  res.json(email);
});`,
          go: `body := map[string]any{
  "from": "${defaultFromEmail}",
  "to": "${defaultToEmail}",
  "templateId": "${escapeHtmlSnippet(templateSlugOrId)}",
  "variables": map[string]string{"name": "Developer"},
}`,
          rest: `curl -X POST "https://varkyro.com/api/v1/emails" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({
    from: defaultFromEmail,
    to: defaultToEmail,
    templateId: templateSlugOrId,
    variables: varsObj,
  })}'`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'api-keys') {
      return {
        title: 'API Keys, Scopes, Rotation & Rate Limiting',
        endpoint: 'GET/POST /api/v1/apikeys · POST /api/v1/apikeys/:id/rotate',
        authScope: 'full_access or Varkyro Session (sending_access blocked)',
        installCmd: 'export VARKYRO_API_KEY="vk_live_..."',
        summary:
          'API keys are SHA-256 hashed at rest. Enforce sending_access vs full_access scopes, rotate secrets cleanly, and monitor X-RateLimit-* headers.',
        presets: [
          { label: 'List Masked Keys', method: 'GET' as const, path: '/api/v1/apikeys' },
          { label: 'Inspect Request History', method: 'GET' as const, path: '/api/v1/requests?limit=10' },
        ] as EndpointPreset[],
        requestSchema: `// Rate-Limit Response Headers
X-Varkyro-Request-Id: "req_..."
X-RateLimit-Limit: "240"
X-RateLimit-Remaining: "239"
X-RateLimit-Reset: "1735000060"

// Create Scoped Key Body
{
  "name": "CI Transactional Sender",
  "permission": "sending_access", // or "full_access"
  "domainScope": "All domains"
}`,
        errorCodes: [
          '401 unauthorized — Missing, malformed, or revoked Bearer vk_... token',
          '403 insufficient_scope — sending_access key cannot manage keys, domains, webhooks, or templates',
          '429 rate_limit_exceeded — Sliding 60s window exceeded; honor Retry-After header',
        ],
        snippets: {
          node: `import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

// Rotate an existing API key cleanly (returns fullSecret once)
const rotated = await varkyro.apiKeys.rotate('${apiKeys[0]?.id || 'key_123'}');
console.log('New prefix:', rotated.record.prefix);`,
          python: `import os
from varkyro import Varkyro

client = Varkyro(api_key=os.environ["VARKYRO_API_KEY"])
rotated = client.api_keys.rotate("${apiKeys[0]?.id || 'key_123'}")
print("Rotated key prefix:", rotated["record"]["prefix"])`,
          javascript: `import { Varkyro } from '@varkyro/sdk';

const varkyro = new Varkyro({ apiKey: process.env.VARKYRO_API_KEY });
const { apiKeys } = await varkyro.apiKeys.list();
console.log(apiKeys.map((k) => ({ name: k.name, permission: k.permission, prefix: k.prefix })));`,
          nextjs: `// Never expose VARKYRO_API_KEY to client components
import { Varkyro } from '@varkyro/node';
export const varkyroServer = new Varkyro(process.env.VARKYRO_API_KEY!);`,
          express: `// Use sending_access keys on email worker microservices
const senderClient = new Varkyro(process.env.VARKYRO_SENDING_KEY!);`,
          go: `req, _ := http.NewRequest("POST", baseURL+"/api/v1/apikeys/${apiKeys[0]?.id || 'key_123'}/rotate", nil)
req.Header.Set("Authorization", "Bearer "+os.Getenv("VARKYRO_API_KEY"))`,
          rest: `curl -X POST "https://varkyro.com/api/v1/apikeys/${apiKeys[0]?.id || 'key_123'}/rotate" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY"`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'logs' || section === 'metrics') {
      return {
        title: section === 'logs' ? 'API Request History & Audit Trail' : 'Deliverability & Analytics Telemetry',
        endpoint: section === 'logs' ? 'GET /api/v1/requests' : 'GET /api/v1/mmd/analytics',
        authScope: 'full_access, sending_access, or Varkyro Session',
        installCmd: 'npm install @varkyro/node',
        summary:
          'Inspect per-user API request logs (method, status, requestId, processingStatus, masked key prefix — never raw email bodies or secrets) and real dispatch telemetry.',
        presets: [
          { label: 'List Request History', method: 'GET' as const, path: '/api/v1/requests?limit=20' },
          { label: 'Analytics Snapshot', method: 'GET' as const, path: '/api/v1/mmd/analytics' },
          { label: 'List Sent Emails', method: 'GET' as const, path: '/api/v1/emails' },
        ] as EndpointPreset[],
        requestSchema: `{
  "requests": [
    {
      "requestId": "req_01J...",
      "method": "POST",
      "endpoint": "/api/v1/emails",
      "statusCode": 200,
      "processingStatus": "completed",
      "providerStatus": "Queued (Sandbox)",
      "deliveryStatus": "Queued (Sandbox)",
      "apiKeyPrefix": "vk_live_ab...",
      "latencyMs": 14,
      "timestampIso": "2026-12-17T12:00:00.000Z"
    }
  ]
}`,
        errorCodes: [
          'Logs strictly store safe metadata — raw HTML/text bodies and secrets are never logged',
          'Query params: ?method=POST&status=200&limit=50',
        ],
        snippets: {
          node: `import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);
const { requests } = await varkyro.requests.list({ method: 'POST', limit: 25 });
for (const r of requests) {
  console.log(r.requestId, r.statusCode, r.deliveryStatus, r.latencyMs + 'ms');
}`,
          python: `import os
from varkyro import Varkyro

client = Varkyro(api_key=os.environ["VARKYRO_API_KEY"])
logs = client.requests.list(method="POST", limit=25)
for row in logs["requests"]:
    print(row["requestId"], row["statusCode"], row.get("deliveryStatus"))`,
          javascript: `import { Varkyro } from '@varkyro/sdk';

const varkyro = new Varkyro({ apiKey: process.env.VARKYRO_API_KEY });
const { requests } = await varkyro.requests.list({ limit: 25 });`,
          nextjs: `import { NextResponse } from 'next/server';
import { Varkyro } from '@varkyro/node';

export async function GET() {
  const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);
  const data = await varkyro.requests.list({ limit: 20 });
  return NextResponse.json(data);
}`,
          express: `app.get('/ops/requests', async (_req, res) => {
  const data = await varkyro.requests.list({ limit: 50 });
  res.json(data);
});`,
          go: `req, _ := http.NewRequest("GET", baseURL+"/api/v1/requests?limit=25", nil)
req.Header.Set("Authorization", "Bearer "+os.Getenv("VARKYRO_API_KEY"))`,
          rest: `curl "https://varkyro.com/api/v1/requests?limit=20" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY"`,
        } as Record<LangId, string>,
      };
    }

    if (section === 'monitoring' || section === 'admin' || section === 'overview') {
      return {
        title:
          section === 'admin'
            ? 'Admin RBAC, Cluster Ops & Environment Configuration'
            : section === 'monitoring'
            ? 'Health Checks, Diagnostics & Background Queue'
            : 'MMD Orchestration Control Plane & Server Config',
        endpoint:
          section === 'admin'
            ? 'GET /api/v1/admin/overview'
            : section === 'monitoring'
            ? 'GET /api/v1/monitoring/diagnostics'
            : 'GET /api/v1/mmd/control-plane',
        authScope: section === 'admin' ? 'Admin RBAC (ADMIN_EMAILS)' : 'Varkyro Session / Public Health',
        installCmd: 'npm run start   # Express + Worker runtime on PORT=3000',
        summary:
          'Server environment configuration, cluster latency diagnostics, background queue recovery, and ADMIN_EMAILS role enforcement.',
        presets: [
          { label: 'Health Check', method: 'GET' as const, path: '/api/health' },
          { label: 'Diagnostics Telemetry', method: 'GET' as const, path: '/api/v1/monitoring/diagnostics' },
          { label: 'Control Plane Snapshot', method: 'GET' as const, path: '/api/v1/mmd/control-plane' },
          { label: 'Admin Overview (RBAC)', method: 'GET' as const, path: '/api/v1/admin/overview' },
        ] as EndpointPreset[],
        requestSchema: `# Required / Supported Server Environment Variables
PORT=3000
APP_URL=https://varkyro.com
ADMIN_EMAILS=admin@yourcompany.com
WEBHOOK_SIGNING_SECRET=<32-byte-hex>
# Optional Live SMTP / API Delivery Adapters:
RESEND_API_KEY=...
SMTP_HOST=smtp.provider.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...`,
        errorCodes: [
          '403 admin_required — /api/v1/admin/* rejects non-admin accounts server-side',
          '503 degraded — Returned by diagnostics if queue error threshold triggers',
        ],
        snippets: {
          node: `// Health & Control Plane polling from Node.js backend
const health = await fetch('https://varkyro.com/api/health').then((r) => r.json());
const diag = await fetch('https://varkyro.com/api/v1/monitoring/diagnostics').then((r) => r.json());
console.log(health.status, diag.queueDepth);`,
          python: `import urllib.request, json

with urllib.request.urlopen("https://varkyro.com/api/health") as resp:
    print(json.loads(resp.read().decode()))`,
          javascript: `const res = await fetch('/api/v1/monitoring/diagnostics');
const telemetry = await res.json();
console.log(telemetry.p50LatencyMs, telemetry.queueDepth);`,
          nextjs: `// app/api/health-proxy/route.ts
import { NextResponse } from 'next/server';
export async function GET() {
  const data = await fetch('https://varkyro.com/api/health').then((r) => r.json());
  return NextResponse.json(data);
}`,
          express: `// Mount health readiness probe for load balancers
app.get('/ready', async (_req, res) => {
  const h = await fetch('https://varkyro.com/api/health').then((r) => r.json());
  res.json(h);
});`,
          go: `resp, err := http.Get("https://varkyro.com/api/health")
// Check status == "ok" and inspect queueDepth in /api/v1/monitoring/diagnostics`,
          rest: `curl "https://varkyro.com/api/health"
curl "https://varkyro.com/api/v1/monitoring/diagnostics"`,
        } as Record<LangId, string>,
      };
    }

    // Default / Emails / OTP / Audience / Broadcasts / Automations / Inboxes / Billing / Settings
    return {
      title:
        section === 'emails'
          ? 'Transactional Email API & SMTP Dispatch'
          : `Varkyro API Workspace — ${section.toUpperCase()}`,
      endpoint: 'POST /api/v1/emails · GET /api/v1/emails/:id',
      authScope: 'sending_access, full_access, or Varkyro Session',
      installCmd: 'npm install @varkyro/node   # or: pip install varkyro',
      summary:
        'Send transactional emails via REST/SDK with live SMTP, Resend, Brevo, or Sandbox fallback, and inspect delivery status lifecycle.',
      presets: [
        {
          label: 'Send Transactional Email',
          method: 'POST' as const,
          path: '/api/v1/emails',
          body: {
            from: defaultFromEmail,
            to: defaultToEmail,
            subject: 'Varkyro API Dispatch Test',
            html: '<strong>Hello from Varkyro</strong>',
            text: 'Hello from Varkyro',
          },
        },
        { label: 'List Emails', method: 'GET' as const, path: '/api/v1/emails' },
        { label: 'Request Logs', method: 'GET' as const, path: '/api/v1/requests?limit=10' },
      ] as EndpointPreset[],
      requestSchema: `// POST /api/v1/emails Request
{
  "from": "${defaultFromEmail}",
  "to": "${defaultToEmail}",
  "cc": ["audit@company.com"],
  "replyTo": "support@company.com",
  "subject": "Welcome to Varkyro",
  "html": "<h1>Hello</h1>",
  "text": "Hello",
  "region": "${domainRegion}",
  "strictResidency": true
}
// SMTP Bridge Env Vars (Server-side only)
SMTP_HOST=smtp.example.com  SMTP_PORT=587  SMTP_USER=...  SMTP_PASS=...`,
      errorCodes: [
        'Lifecycle: Accepted -> Queued -> Processing -> Delivered | Queued (Sandbox) | Bounced | Failed',
        '400 / 422 — Invalid sender/recipient email or missing subject/templateId',
        '429 — Per-key rate limit exceeded (X-RateLimit-Reset / Retry-After)',
      ],
      snippets: {
        node: `import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!, {
  baseUrl: process.env.VARKYRO_BASE_URL || 'https://varkyro.com',
});

const sent = await varkyro.emails.send({
  from: '${defaultFromEmail}',
  to: '${defaultToEmail}',
  subject: 'Order Confirmation #1042',
  html: '<p>Your dispatch is confirmed via <strong>Varkyro</strong>.</p>',
  text: 'Your dispatch is confirmed via Varkyro.',
});
console.log(sent.id, sent.status, sent.processingStatus);`,
        python: `import os
from varkyro import Varkyro

client = Varkyro(api_key=os.environ["VARKYRO_API_KEY"])
result = client.emails.send(
    from_email="${defaultFromEmail}",
    to="${defaultToEmail}",
    subject="Order Confirmation #1042",
    html="<p>Your dispatch is confirmed.</p>",
    text="Your dispatch is confirmed.",
)
print(result["id"], result["status"])`,
        javascript: `import { Varkyro } from '@varkyro/sdk';

const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY,
  baseUrl: 'https://varkyro.com',
});

const sent = await varkyro.emails.send({
  from: '${defaultFromEmail}',
  to: '${defaultToEmail}',
  subject: 'Welcome to Varkyro',
  html: '<p>Hello from @varkyro/sdk</p>',
});`,
        nextjs: `import { NextResponse } from 'next/server';
import { Varkyro } from '@varkyro/node';

const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

export async function POST(req: Request) {
  const body = await req.json();
  const data = await varkyro.emails.send({
    from: '${defaultFromEmail}',
    to: body.to,
    subject: body.subject,
    html: body.html,
  });
  return NextResponse.json(data);
}`,
        express: `import express from 'express';
import { Varkyro } from '@varkyro/node';

const app = express();
app.use(express.json());
const varkyro = new Varkyro(process.env.VARKYRO_API_KEY!);

app.post('/api/send-email', async (req, res) => {
  const result = await varkyro.emails.send({
    from: '${defaultFromEmail}',
    to: req.body.to,
    subject: req.body.subject,
    html: req.body.html,
  });
  res.json(result);
});`,
        go: `payload, _ := json.Marshal(map[string]any{
  "from":    "${defaultFromEmail}",
  "to":      "${defaultToEmail}",
  "subject": "Welcome to Varkyro",
  "html":    "<p>Sent from Go net/http</p>",
})
req, _ := http.NewRequest("POST", "https://varkyro.com/api/v1/emails", bytes.NewReader(payload))
req.Header.Set("Authorization", "Bearer "+os.Getenv("VARKYRO_API_KEY"))
req.Header.Set("Content-Type", "application/json")`,
        rest: `curl -X POST "https://varkyro.com/api/v1/emails" \\
  -H "Authorization: Bearer $VARKYRO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "${defaultFromEmail}",
    "to": "${defaultToEmail}",
    "subject": "Welcome to Varkyro",
    "html": "<p>Transactional email via REST</p>"
  }'`,
      } as Record<LangId, string>,
    };
  }, [section, targetDomain, targetTemplate, targetWebhook, apiKeys, defaultFromEmail, defaultToEmail]);

  const [selectedPresetIdx, setSelectedPresetIdx] = useState(0);
  const [testMethod, setTestMethod] = useState<'GET' | 'POST' | 'PATCH' | 'DELETE'>(
    spec.presets[0]?.method || 'GET'
  );
  const [testPath, setTestPath] = useState(spec.presets[0]?.path || '/api/v1/emails');
  const [testBody, setTestBody] = useState(
    spec.presets[0]?.body ? JSON.stringify(spec.presets[0].body, null, 2) : ''
  );
  const [customApiKey, setCustomApiKey] = useState('');
  const [runningTest, setRunningTest] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<LiveWorkspaceApiTestResult | null>(null);

  useEffect(() => {
    setSelectedPresetIdx(0);
    const first = spec.presets[0];
    if (first) {
      setTestMethod(first.method);
      setTestPath(first.path);
      setTestBody(first.body ? JSON.stringify(first.body, null, 2) : '');
    }
    setTestResult(null);
    setTestError(null);
  }, [section, spec.presets]);

  const activeLangMeta = LANGUAGES.find((l) => l.id === lang) || LANGUAGES[0];
  const currentCode = spec.snippets[lang];
  const codeLines = currentCode.split('\n');

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore clipboard error
    }
  };

  const applyPreset = (idx: number) => {
    setSelectedPresetIdx(idx);
    const p = spec.presets[idx];
    if (!p) return;
    setTestMethod(p.method);
    setTestPath(p.path);
    setTestBody(p.body ? JSON.stringify(p.body, null, 2) : '');
    setTestError(null);
  };

  const handleRunLiveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunningTest(true);
    setTestError(null);
    try {
      let parsedBody: Record<string, unknown> | undefined;
      if ((testMethod === 'POST' || testMethod === 'PATCH') && testBody.trim()) {
        parsedBody = JSON.parse(testBody) as Record<string, unknown>;
      }
      const res = await executeLiveWorkspaceApiTest({
        method: testMethod,
        path: testPath.trim(),
        body: parsedBody,
        customApiKey: customApiKey.trim() || undefined,
      });
      setTestResult(res);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setRunningTest(false);
    }
  };

  return (
    <div className="rounded-xl border border-white/15 bg-[#08080A] text-white overflow-hidden">
      {/* Top Header */}
      <div className="px-4 py-3.5 bg-[#0C0C0F] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Code2 className="w-4 h-4 text-zinc-200 shrink-0" />
            <h3 className="text-sm font-semibold text-white truncate">{spec.title}</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/10 border border-white/15 text-zinc-200">
              {spec.endpoint}
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">{spec.summary}</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-zinc-400 hidden md:inline">
            Auth: {spec.authScope}
          </span>
          <button
            type="button"
            onClick={() => void handleCopy('install', spec.installCmd)}
            className="h-8 px-2.5 rounded-lg border border-white/15 bg-[#08080A] text-[11px] font-mono text-zinc-300 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            title={spec.installCmd}
          >
            <Terminal className="w-3 h-3" />
            <span>{copiedKey === 'install' ? 'Copied Install' : 'Copy Install'}</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 rounded-lg border border-white/15 bg-[#08080A] text-zinc-400 hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
              title="Close Developer Workspace"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="px-4 border-b border-white/10 bg-[#0A0A0D] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'code', label: 'Code Examples' },
              { id: 'schema', label: 'Payload & Errors' },
              { id: 'context', label: 'Live Workspace Context' },
              { id: 'tester', label: 'Live API Tester' },
            ] as Array<{ id: WorkspaceTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'border-white text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-mono text-zinc-500 py-1.5 hidden sm:inline">
          Base URL: https://varkyro.com/api/v1
        </span>
      </div>

      {/* TAB 1: CODE EXAMPLES */}
      {tab === 'code' && (
        <div className="p-4 space-y-3 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {LANGUAGES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setLang(l.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                    lang === l.id
                      ? 'bg-white text-zinc-950 font-semibold'
                      : 'bg-[#0D0D10] border border-white/10 text-zinc-400 hover:text-white'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono text-zinc-500">{activeLangMeta.fileName}</span>
              <button
                type="button"
                onClick={() => void handleCopy('code', currentCode)}
                className="px-2.5 py-1 rounded-md border border-white/15 bg-[#0D0D10] text-xs text-zinc-200 hover:bg-white/10 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedKey === 'code' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-[#050507] overflow-x-auto">
            <div className="p-3.5 font-mono text-xs leading-relaxed">
              {codeLines.map((line, i) => (
                <div key={i} className="flex gap-4">
                  <span className="w-6 shrink-0 text-right select-none text-zinc-600 tabular-nums">
                    {i + 1}
                  </span>
                  <span className="text-zinc-200 whitespace-pre">{line || ' '}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SCHEMA & ERRORS */}
      {tab === 'schema' && (
        <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 bg-black">
          <div className="rounded-lg border border-white/10 bg-[#08080A] p-3.5 space-y-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Request / Header Schema
            </p>
            <pre className="text-xs font-mono text-zinc-200 overflow-x-auto leading-relaxed">
              {spec.requestSchema}
            </pre>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#08080A] p-3.5 space-y-2">
            <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
              Status Codes &amp; Validation Rules
            </p>
            <ul className="space-y-2 text-xs text-zinc-300 font-mono">
              {spec.errorCodes.map((errLine) => (
                <li key={errLine} className="border-b border-white/8 pb-1.5 last:border-0">
                  {errLine}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* TAB 3: LIVE WORKSPACE CONTEXT */}
      {tab === 'context' && (
        <div className="p-4 space-y-4 bg-black text-xs">
          {section === 'domains' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-white">
                  {targetDomain
                    ? `Active Domain DNS Records — ${targetDomain.domainName} (${targetDomain.status})`
                    : 'No domain selected yet — add a domain to generate DKIM/SPF/DMARC records'}
                </p>
                {targetDomain && (
                  <span className="font-mono text-zinc-400">{targetDomain.region}</span>
                )}
              </div>
              {targetDomain && (
                <div className="rounded-lg border border-white/10 overflow-x-auto">
                  <table className="w-full text-left font-mono text-[11px]">
                    <thead className="bg-[#0C0C0F] text-zinc-400 border-b border-white/10">
                      <tr>
                        <th className="py-2 px-3">Category</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10 bg-[#08080A]">
                      {targetDomain.records.map((rec) => (
                        <tr key={rec.id}>
                          <td className="py-2 px-3 text-white">{rec.category}</td>
                          <td className="py-2 px-3 text-zinc-300">{rec.type}</td>
                          <td className="py-2 px-3 text-zinc-400 truncate max-w-[240px]">
                            {rec.name}
                          </td>
                          <td className="py-2 px-3 text-zinc-200">{rec.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {section === 'api-keys' && (
            <div className="space-y-2">
              <p className="font-semibold text-white">
                Masked API Keys in Current Workspace ({apiKeys.length})
              </p>
              <p className="text-zinc-400">
                Only SHA-256 digests and masked prefixes are retained server-side. Plaintext tokens are shown once at creation or rotation.
              </p>
              <div className="rounded-lg border border-white/10 divide-y divide-white/10 bg-[#08080A]">
                {apiKeys.length === 0 ? (
                  <p className="p-3 text-zinc-500">No API keys created yet.</p>
                ) : (
                  apiKeys.map((k) => (
                    <div key={k.id} className="p-3 flex items-center justify-between font-mono">
                      <span className="text-white">{k.name}</span>
                      <span className="text-zinc-400">
                        {k.prefix} · {k.permission} · {k.rateLimitRpm || 240} rpm
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {section === 'webhooks' && (
            <div className="space-y-2">
              <p className="font-semibold text-white">
                Registered Webhook Endpoints ({webhooks.length})
              </p>
              <div className="rounded-lg border border-white/10 divide-y divide-white/10 bg-[#08080A]">
                {webhooks.length === 0 ? (
                  <p className="p-3 text-zinc-500">No webhook endpoints registered yet.</p>
                ) : (
                  webhooks.map((w) => (
                    <div key={w.id} className="p-3 flex items-center justify-between font-mono">
                      <span className="text-white truncate max-w-[320px]">{w.url}</span>
                      <span className="text-zinc-400">
                        {w.events.join(', ')} · {w.signingPrefix}... · HTTP {w.lastStatusCode}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {section === 'templates' && (
            <div className="space-y-2">
              <p className="font-semibold text-white">
                {targetTemplate
                  ? `Selected Template: ${targetTemplate.name} (${targetTemplate.slug})`
                  : 'No saved templates yet'}
              </p>
              {targetTemplate && (
                <div className="rounded-lg border border-white/10 bg-[#08080A] p-3 space-y-1.5">
                  <p className="font-mono text-zinc-300">Subject: {targetTemplate.subject}</p>
                  <p className="text-zinc-400">{targetTemplate.bodyPreview}</p>
                </div>
              )}
            </div>
          )}

          {section !== 'domains' &&
            section !== 'api-keys' &&
            section !== 'webhooks' &&
            section !== 'templates' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-white/10 bg-[#08080A] p-3">
                  <p className="text-zinc-500 font-mono text-[11px]">WORKSPACE</p>
                  <p className="text-white font-medium mt-1 truncate">
                    {session?.workspaceName || 'Authenticated'}
                  </p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#08080A] p-3">
                  <p className="text-zinc-500 font-mono text-[11px]">ROLE</p>
                  <p className="text-white font-mono mt-1">
                    {session?.isAdmin ? 'admin' : 'member'}
                  </p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#08080A] p-3">
                  <p className="text-zinc-500 font-mono text-[11px]">DOMAINS</p>
                  <p className="text-white font-mono mt-1 tabular-nums">{domains.length}</p>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#08080A] p-3">
                  <p className="text-zinc-500 font-mono text-[11px]">RECENT EMAILS</p>
                  <p className="text-white font-mono mt-1 tabular-nums">{emailLogs.length}</p>
                </div>
              </div>
            )}
        </div>
      )}

      {/* TAB 4: LIVE API TESTER */}
      {tab === 'tester' && (
        <form onSubmit={handleRunLiveTest} className="p-4 space-y-3 bg-black">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {spec.presets.map((preset, idx) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyPreset(idx)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    selectedPresetIdx === idx
                      ? 'bg-white text-zinc-950'
                      : 'bg-[#0D0D10] border border-white/15 text-zinc-300 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Real backend HTTP call</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <select
              value={testMethod}
              onChange={(e) =>
                setTestMethod(e.target.value as 'GET' | 'POST' | 'PATCH' | 'DELETE')
              }
              className="md:col-span-2 h-9 px-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white"
            >
              <option value="GET">GET</option>
              <option value="POST">POST</option>
              <option value="PATCH">PATCH</option>
              <option value="DELETE">DELETE</option>
            </select>
            <input
              type="text"
              value={testPath}
              onChange={(e) => setTestPath(e.target.value)}
              placeholder="/api/v1/emails"
              className="md:col-span-6 h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white focus:outline-none focus:border-white/45"
            />
            <div className="md:col-span-4 relative">
              <KeyRound className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={customApiKey}
                onChange={(e) => setCustomApiKey(e.target.value)}
                placeholder="Optional vk_... (uses Varkyro session if blank)"
                className="w-full h-9 pl-8 pr-2.5 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
              />
            </div>
          </div>

          {(testMethod === 'POST' || testMethod === 'PATCH') && (
            <textarea
              rows={5}
              value={testBody}
              onChange={(e) => setTestBody(e.target.value)}
              placeholder='{ "key": "value" }'
              className="w-full p-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-mono text-zinc-200 focus:outline-none focus:border-white/45"
            />
          )}

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-zinc-500">
              {customApiKey.trim()
                ? 'Authenticating with supplied vk_... Bearer key.'
                : 'Authenticating with your active Varkyro session token.'}
            </p>
            <button
              type="submit"
              disabled={runningTest}
              className="h-9 px-4 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{runningTest ? 'Sending...' : 'Execute Request'}</span>
            </button>
          </div>

          {testError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300 font-mono">
              {testError}
            </div>
          )}

          {testResult && (
            <div className="rounded-lg border border-white/12 bg-[#08080A] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span
                  className={
                    testResult.status >= 200 && testResult.status < 300
                      ? 'text-emerald-400 font-semibold'
                      : 'text-amber-300 font-semibold'
                  }
                >
                  HTTP {testResult.status} {testResult.statusText} · {testResult.durationMs}ms
                </span>
                {testResult.requestId && (
                  <span className="text-zinc-400">Request ID: {testResult.requestId}</span>
                )}
              </div>
              {Object.keys(testResult.headers).length > 0 && (
                <div className="text-[11px] font-mono text-zinc-400 flex flex-wrap gap-x-4 gap-y-1">
                  {Object.entries(testResult.headers).map(([hk, hv]) => (
                    <span key={hk}>
                      {hk}: <span className="text-zinc-200">{hv}</span>
                    </span>
                  ))}
                </div>
              )}
              <pre className="text-xs font-mono text-zinc-200 overflow-x-auto max-h-60 leading-relaxed border-t border-white/10 pt-2.5">
                {JSON.stringify(testResult.body, null, 2)}
              </pre>
            </div>
          )}
        </form>
      )}
    </div>
  );
};
