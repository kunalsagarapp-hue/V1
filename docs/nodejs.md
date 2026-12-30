# Node.js SDK (`@varkyro/node`)

Location: `sdks/node/`

## Installation (Local Workspace)

```bash
npm install ./sdks/node
```

## Usage

```ts
import {
  Varkyro,
  VarkyroAuthenticationError,
  VarkyroRateLimitError,
  verifyWebhookSignature,
} from '@varkyro/node';

const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY!,
  baseUrl: process.env.VARKYRO_BASE_URL || 'https://varkyro.com',
  timeoutMs: 15000,
  maxRetries: 2,
});

// Send email with CC, Reply-To & strict region pinning
const sent = await varkyro.emails.send({
  from: 'ops@yourdomain.com',
  to: 'user@example.com',
  cc: ['audit@yourdomain.com'],
  replyTo: 'support@yourdomain.com',
  templateId: 'welcome-onboarding',
  variables: { firstName: 'Aarav' },
  region: 'eu-west-1',
  strictResidency: true,
});

// Run a live DNS Domain Health audit
const report = await varkyro.domainHealth.scan({
  domain: 'yourdomain.com',
  region: 'eu-west-1',
});
console.log(report.overallScore, report.grade);

// Preview & version-update templates
const preview = await varkyro.templates.preview('welcome-onboarding', { firstName: 'Aarav' });

// Inspect recent request & webhook events
const logs = await varkyro.requests.list({ endpoint: '/api/v1/emails', limit: 25 });
const webhookEvents = await varkyro.webhooks.events(20);
```
