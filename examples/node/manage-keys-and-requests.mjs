import { Varkyro } from '../../sdks/node/src/index.ts';

const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY || '',
  baseUrl: process.env.VARKYRO_BASE_URL || 'http://127.0.0.1:3000',
});

async function run() {
  const keys = await varkyro.apiKeys.list();
  console.log('Active workspace keys:', keys.map((k) => ({ id: k.id, prefix: k.prefix, permission: k.permission })));

  const requests = await varkyro.requests.list({ limit: 10 });
  console.log('Recent API request history:', requests.map((r) => ({
    requestId: r.requestId,
    method: r.method,
    endpoint: r.endpoint,
    statusCode: r.statusCode,
    processingStatus: r.processingStatus,
  })));
}

run();
