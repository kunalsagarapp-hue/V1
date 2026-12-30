import { VarkyroClient } from '../../sdks/javascript/src/index.js';

const client = new VarkyroClient({
  apiKey: process.env.VARKYRO_API_KEY || '',
  baseUrl: process.env.VARKYRO_BASE_URL || 'http://127.0.0.1:3000',
});

const domain = await client.domains.create({
  domainName: 'mail.example.com',
  region: 'ap-northeast-1',
  enableSending: true,
  enableReceiving: false,
});

console.log('Registered domain DNS records:', domain.records);
const verification = await client.domains.verify(domain.id);
console.log('Verification status:', verification);
