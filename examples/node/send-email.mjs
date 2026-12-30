import { Varkyro, VarkyroRateLimitError } from '../../sdks/node/src/index.ts';

const apiKey = process.env.VARKYRO_API_KEY;
if (!apiKey) {
  throw new Error('Set VARKYRO_API_KEY before running this example.');
}

const varkyro = new Varkyro({
  apiKey,
  baseUrl: process.env.VARKYRO_BASE_URL || 'http://127.0.0.1:3000',
});

async function main() {
  try {
    const email = await varkyro.emails.send({
      from: 'ops@yourdomain.com',
      to: 'recipient@example.com',
      cc: ['audit@yourdomain.com'],
      replyTo: 'support@yourdomain.com',
      subject: 'Varkyro Node.js SDK Dispatch',
      html: '<strong>Your transactional payload was accepted.</strong>',
      region: 'ap-south-1',
      strictResidency: true,
    });

    console.log('Email dispatched:', {
      id: email.id,
      status: email.status,
      region: email.region,
      provider: email.provider,
    });

    const health = await varkyro.domainHealth.scan({
      domain: 'varkyro.com',
      region: 'ap-south-1',
    });
    console.log('Domain health report:', health);
  } catch (err) {
    if (err instanceof VarkyroRateLimitError) {
      console.error('Rate limited. Retry after seconds:', err.retryAfterSeconds);
      return;
    }
    throw err;
  }
}

main();
