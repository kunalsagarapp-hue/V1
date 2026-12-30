export interface MmdModule {
  id: 'email' | 'otp' | 'domain' | 'api' | 'analytics' | 'automation' | 'saas';
  name: string;
  tagline: string;
  summary: string;
  capabilities: string[];
  latency: string;
  endpoint: string;
  metricLabel: string;
  metricValue: string;
}

export const MMD_MODULES: MmdModule[] = [
  {
    id: 'email',
    name: 'Email Engine',
    tagline: 'Transactional dispatch, templates & logs',
    summary: 'Transactional email delivery, reusable React templates, searchable logs, and real-time delivery status tracking.',
    capabilities: ['Transactional emails', 'Templates', 'Email logs'],
    latency: '14ms',
    endpoint: 'mmd.email.send()',
    metricLabel: 'Deliverability',
    metricValue: '99.8%',
  },
  {
    id: 'otp',
    name: 'OTP Service',
    tagline: 'Authentication codes & verification',
    summary: 'Sub-second 6-digit authentication codes with TTL expiry checks and automated verification security flows.',
    capabilities: ['Authentication OTP', 'Verification', 'Security flow'],
    latency: '0.6s',
    endpoint: 'mmd.otp.issue()',
    metricLabel: 'Median arrival',
    metricValue: '620ms',
  },
  {
    id: 'domain',
    name: 'Domain System',
    tagline: 'DNS verification & edge routing',
    summary: 'Guided domain onboarding with automated TXT, CNAME, A, DMARC, and MX verification with status timer.',
    capabilities: ['Add domain', 'TXT & CNAME DNS', 'Verification timer'],
    latency: 'Edge',
    endpoint: 'mmd.domains.verify()',
    metricLabel: 'Propagation',
    metricValue: 'Active',
  },
  {
    id: 'api',
    name: 'API Platform',
    tagline: 'Scoped keys & developer tools',
    summary: 'Fine-grained API keys, idempotent REST endpoints, and typed SDKs built for global workloads.',
    capabilities: ['API keys', 'Developer tools', 'REST docs'],
    latency: 'REST v1',
    endpoint: 'mmd.gateway.invoke()',
    metricLabel: 'API auth',
    metricValue: 'Scoped',
  },
  {
    id: 'analytics',
    name: 'Analytics',
    tagline: 'Real-time metrics & reports',
    summary: 'Real-time analytics, performance monitoring, reputation telemetry, searchable event logs, and exportable reports.',
    capabilities: ['Real-time analytics', 'Performance', 'Reports'],
    latency: 'Live',
    endpoint: 'mmd.metrics.stream()',
    metricLabel: 'Retention',
    metricValue: '90 days',
  },
  {
    id: 'automation',
    name: 'Automation',
    tagline: 'Workflows, events & webhooks',
    summary: 'Event-driven workflows, signed webhook dispatch, and automated triggers linking domains, OTPs, and emails.',
    capabilities: ['Workflows', 'Events', 'Webhooks'],
    latency: '18ms',
    endpoint: 'mmd.flows.trigger()',
    metricLabel: 'Delivery',
    metricValue: 'Signed',
  },
  {
    id: 'saas',
    name: 'SaaS Services',
    tagline: 'Workspaces, teams & permissions',
    summary: 'Multi-tenant workspace management, role-based team permissions, and migration-ready user controls.',
    capabilities: ['Workspaces', 'Teams', 'Permissions'],
    latency: 'RBAC',
    endpoint: 'mmd.tenants.resolve()',
    metricLabel: 'Isolation',
    metricValue: 'Per-user',
  },
];

export interface ServiceShowcaseItem {
  id: string;
  moduleKey: MmdModule['id'];
  iconKey:
    | 'email'
    | 'otp'
    | 'domain'
    | 'domain-health'
    | 'dns'
    | 'api'
    | 'analytics'
    | 'automation'
    | 'saas'
    | 'security'
    | 'devtools'
    | 'webhooks'
    | 'templates'
    | 'notifications'
    | 'monitoring'
    | 'audit'
    | 'backup'
    | 'admin';
  title: string;
  subtitle: string;
  description: string;
  tags: string[];
  metric: string;
}

export const SERVICE_SHOWCASE_ITEMS: ServiceShowcaseItem[] = [
  {
    id: 'email-engine',
    moduleKey: 'email',
    iconKey: 'email',
    title: 'Email Engine',
    subtitle: 'Transactional delivery',
    description: 'Dispatch transactional emails globally with reusable templates, live status tracking, and searchable delivery logs.',
    tags: ['Transactional', '14ms'],
    metric: '99.8%',
  },
  {
    id: 'otp-authentication',
    moduleKey: 'otp',
    iconKey: 'otp',
    title: 'OTP Authentication',
    subtitle: 'Sub-second codes',
    description: 'Issue and validate 6-digit authentication OTPs across email, SMS, and TOTP with strict expiry windows.',
    tags: ['Auth OTP', 'TTL 300s'],
    metric: '0.6s',
  },
  {
    id: 'domain-management',
    moduleKey: 'domain',
    iconKey: 'domain',
    title: 'Domain Management',
    subtitle: 'Multi-region routing',
    description: 'Provision sending and inbound receiving domains with isolated per-tenant routing across global edge nodes.',
    tags: ['Domains', '4 Regions'],
    metric: 'Global',
  },
  {
    id: 'dns-verification',
    moduleKey: 'domain',
    iconKey: 'dns',
    title: 'DNS Verification',
    subtitle: 'TXT, CNAME & DMARC',
    description: 'Guided DNS provisioning for DKIM, SPF, A, DMARC, and MX records with live verification timer validation.',
    tags: ['DKIM / SPF', 'Live Timer'],
    metric: '100%',
  },
  {
    id: 'api-platform',
    moduleKey: 'api',
    iconKey: 'api',
    title: 'API Platform',
    subtitle: 'Scoped REST gateway',
    description: 'Fine-grained bearer API keys, idempotent REST endpoints, and high-throughput dispatch via MMD Core.',
    tags: ['API Keys', 'REST v1'],
    metric: 'Scoped',
  },
  {
    id: 'analytics',
    moduleKey: 'analytics',
    iconKey: 'analytics',
    title: 'Analytics',
    subtitle: 'Telemetry & exports',
    description: 'Monitor delivery health, latency curves, domain reputation, and downloadable SQL or JSON reports.',
    tags: ['Telemetry', 'Reports'],
    metric: '90d',
  },
  {
    id: 'automation',
    moduleKey: 'automation',
    iconKey: 'automation',
    title: 'Automation',
    subtitle: 'Background job queues',
    description: 'Chain domain verification or bounce events into queued background workflows with automated retry recovery.',
    tags: ['Queues', 'Retries'],
    metric: 'Async',
  },
  {
    id: 'saas-workspace',
    moduleKey: 'saas',
    iconKey: 'saas',
    title: 'SaaS Workspace',
    subtitle: 'Teams & RBAC',
    description: 'Manage workspace identities, role-based team permissions, and strict per-user tenant boundaries.',
    tags: ['Workspaces', 'RBAC'],
    metric: 'Isolated',
  },
  {
    id: 'security-center',
    moduleKey: 'otp',
    iconKey: 'security',
    title: 'Security Center',
    subtitle: 'Zero-trust guardrails',
    description: 'Enforce tenant isolation, private-host webhook safeguards, replay protection, and server-side key validation.',
    tags: ['Zero-Trust', 'TLS 1.3'],
    metric: 'Strict',
  },
  {
    id: 'developer-tools',
    moduleKey: 'api',
    iconKey: 'devtools',
    title: 'Developer Tools',
    subtitle: 'SDKs, CLI & test mode',
    description: 'Simulate dispatches safely in test mode with official SDKs for Node.js, Next.js, Express, Python, and Go.',
    tags: ['6 SDKs', 'Test Mode'],
    metric: '9ms',
  },
  {
    id: 'webhooks',
    moduleKey: 'automation',
    iconKey: 'webhooks',
    title: 'Webhooks',
    subtitle: 'HMAC-SHA256 signed',
    description: 'Receive verified real-time HTTP callbacks for email deliveries, OTP checks, bounces, and DNS status shifts.',
    tags: ['HMAC-256', 'Signed'],
    metric: '200 OK',
  },
  {
    id: 'email-templates',
    moduleKey: 'email',
    iconKey: 'templates',
    title: 'Email Templates',
    subtitle: 'Reusable React layouts',
    description: 'Author, version, and preview transactional React email layouts with instant workspace template syncing.',
    tags: ['React TSX', 'Preview'],
    metric: 'Synced',
  },
  {
    id: 'notifications',
    moduleKey: 'automation',
    iconKey: 'notifications',
    title: 'Notifications',
    subtitle: 'Real-time alert streams',
    description: 'Broadcast operational notifications and critical bounce or expiry alerts across workspace channels cleanly.',
    tags: ['Alerts', 'Streams'],
    metric: 'Instant',
  },
  {
    id: 'monitoring',
    moduleKey: 'analytics',
    iconKey: 'monitoring',
    title: 'Monitoring',
    subtitle: 'Health & queue metrics',
    description: 'Inspect live API latency, worker queue throughput, service health probes, and node process diagnostics.',
    tags: ['Diagnostics', 'Uptime'],
    metric: 'Live',
  },
  {
    id: 'audit-logs',
    moduleKey: 'analytics',
    iconKey: 'audit',
    title: 'Audit Logs',
    subtitle: 'Immutable event trail',
    description: 'Track authentication events, key creation, domain modifications, and admin actions with owner attribution.',
    tags: ['Compliance', 'Trace'],
    metric: '90d Keep',
  },
  {
    id: 'backup-restore',
    moduleKey: 'saas',
    iconKey: 'backup',
    title: 'Backup & Restore',
    subtitle: 'SQL & JSON snapshots',
    description: 'Export portable PostgreSQL DDL dumps and workspace JSON snapshots anytime for effortless self-hosting.',
    tags: ['PostgreSQL', 'JSON'],
    metric: 'Portable',
  },
  {
    id: 'domain-health',
    moduleKey: 'domain',
    iconKey: 'domain-health',
    title: 'Domain Health',
    subtitle: 'SPF, DKIM, DMARC & MX',
    description: 'Audit live DNS records and TLS posture with a 0-100 deliverability score and actionable remediation.',
    tags: ['DNS Audit', 'Deliverability'],
    metric: 'Score /100',
  },
  {
    id: 'admin-console',
    moduleKey: 'saas',
    iconKey: 'admin',
    title: 'Admin Console',
    subtitle: 'Internal operations',
    description: 'Manage workspace users, inspect email and domain monitors, control job queues, and recover failed tasks.',
    tags: ['Users', 'Queues'],
    metric: 'Admin v1',
  },
];

export interface SdkSnippet {
  id: string;
  label: string;
  filename: string;
  code: string;
}

export const SDK_SNIPPETS: SdkSnippet[] = [
  {
    id: 'nodejs',
    label: 'Node.js',
    filename: 'mmd-dispatch.ts',
    code: `import { Varkyro } from '@varkyro/mmd';

const varkyro = new Varkyro(process.env.VARKYRO_KEY);

(async function () {
  const { data, error } = await varkyro.mmd.email.send({
    from: 'auth@varkyro.dev',
    to: 'ops@acme.io',
    subject: 'Verify your workspace',
    html: '<strong>MMD Core ready.</strong>',
  });

  if (error) {
    return console.error(error);
  }

  console.log(data);
})();`,
  },
  {
    id: 'nextjs',
    label: 'Next.js',
    filename: 'route.ts',
    code: `import { Varkyro } from '@varkyro/mmd';
import { NextResponse } from 'next/server';

const varkyro = new Varkyro(process.env.VARKYRO_KEY);

export async function POST() {
  const result = await varkyro.mmd.otp.issue({
    domain: 'varkyro.dev',
    recipient: 'security@acme.io',
    ttlSeconds: 300,
  });

  return NextResponse.json(result);
}`,
  },
  {
    id: 'express',
    label: 'Express',
    filename: 'server.ts',
    code: `import express from 'express';
import { Varkyro } from '@varkyro/mmd';

const app = express();
const varkyro = new Varkyro(process.env.VARKYRO_KEY);

app.post('/verify-domain', async (req, res) => {
  const check = await varkyro.mmd.domains.verify({
    domain: req.body.domain,
    region: 'ap-northeast-1',
  });

  res.json(check);
});`,
  },
  {
    id: 'python',
    label: 'Python',
    filename: 'orchestrate.py',
    code: `import varkyro

client = varkyro.MMDClient(api_key="vk_live_984a2f...")

response = client.email.send({
    "from": "core@varkyro.dev",
    "to": ["engineering@acme.io"],
    "subject": "Domain verified via MMD Core",
    "html": "<p>DKIM and SPF checks passed.</p>"
})

print(response["id"])`,
  },
  {
    id: 'go',
    label: 'Go',
    filename: 'main.go',
    code: `package main

import (
  "fmt"
  "github.com/varkyro/mmd-go"
)

func main() {
  client := mmd.NewClient("vk_live_984a2f...")
  res, _ := client.Domains.Verify("workeron.com")
  fmt.Println(res.Status)
}`,
  },
  {
    id: 'rest',
    label: 'REST',
    filename: 'curl.sh',
    code: `curl -X POST https://varkyro.com/api/v1/mmd/email/send \\
  -H "Authorization: Bearer vk_live_984a2f..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "service": "email",
    "from": "core@varkyro.dev",
    "to": ["founder@acme.io"],
    "subject": "Varkyro MMD Core Active"
  }'`,
  },
];

export const REGION_OPTIONS = [
  { id: 'ap-northeast-1', label: 'Tokyo (ap-northeast-1)', code: 'JP' },
  { id: 'ap-south-1', label: 'Mumbai (ap-south-1)', code: 'IN' },
  { id: 'us-east-1', label: 'N. Virginia (us-east-1)', code: 'US' },
  { id: 'eu-west-1', label: 'Ireland (eu-west-1)', code: 'EU' },
  { id: 'sa-east-1', label: 'São Paulo (sa-east-1)', code: 'BR' },
];
