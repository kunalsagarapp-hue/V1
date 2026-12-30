# `@varkyro/sdk` (Isomorphic JavaScript SDK)

Zero-dependency Fetch + Web Crypto SDK for Varkyro, compatible with browsers, Edge runtimes (Cloudflare Workers, Vercel Edge), Deno, Bun, and Node.js 18+.

> **Security Note:** Never ship a `full_access` secret key inside public browser bundles. In client-side apps, call your own backend proxy or pass a short-lived user session token; keep `vk_...` keys in server environments.

## Quick Start

```js
import { VarkyroClient } from '@varkyro/sdk';

const varkyro = new VarkyroClient({
  apiKey: process.env.VARKYRO_API_KEY,
  baseUrl: 'https://varkyro.com',
});

const templates = await varkyro.templates.list();
console.log(templates);
```

## Running Tests

```bash
node --test sdks/javascript/tests/*.test.mjs
```
