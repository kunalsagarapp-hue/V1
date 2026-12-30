# Isomorphic JavaScript SDK (`@varkyro/sdk`)

Location: `sdks/javascript/`

Works across browser bundles, Vercel Edge, Cloudflare Workers, Deno, Bun, and Node.js 18+ using standard `fetch` and `crypto.subtle`.

> **Security Warning:** Never expose `full_access` `vk_...` keys inside public browser client code. Call Varkyro from server actions/API routes or pass user-scoped session tokens.

```js
import { VarkyroClient } from '@varkyro/sdk';

const client = new VarkyroClient({
  apiKey: process.env.VARKYRO_API_KEY,
  baseUrl: 'https://varkyro.com',
});

const domains = await client.domains.list();
const report = await client.domainHealth.scan({ domain: 'yourdomain.com', region: 'us-east-1' });
const events = await client.webhooks.events(10);

console.log({ domains: domains.length, score: report.overallScore, events: events.length });
```
