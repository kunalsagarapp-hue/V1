import { VarkyroClient } from '../../sdks/javascript/src/index.js';

const client = new VarkyroClient({
  apiKey: process.env.VARKYRO_API_KEY || '',
  baseUrl: process.env.VARKYRO_BASE_URL || 'http://127.0.0.1:3000',
});

const result = await client.emails.send({
  from: 'alerts@yourdomain.com',
  to: 'customer@example.com',
  replyTo: 'support@yourdomain.com',
  templateId: 'welcome-onboarding',
  variables: {
    firstName: 'Kunal',
    workspace: 'Production',
  },
  region: 'ap-northeast-1',
});

console.log('Dispatched template email:', result);

const health = await client.domainHealth.scan({
  domain: 'varkyro.com',
  region: 'ap-northeast-1',
});
console.log('Domain health score:', health.report?.overallScore, health.report?.grade);
