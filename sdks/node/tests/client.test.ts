import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import {
  VarkyroNodeClient,
  VarkyroAuthenticationError,
  computeWebhookSignature,
  verifyWebhookSignature,
} from '../src/index.ts';

describe('VarkyroNodeClient SDK Tests', () => {
  it('instantiates client, authenticates requests, and verifies HMAC signatures', async () => {
    const server = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer vk_node_test_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid API key' }));
        return;
      }
      if (req.url === '/api/v1/emails' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'eml_node_1', status: 'Queued (Sandbox)' }));
        return;
      }
      if (req.url === '/api/v1/domains' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ domains: [{ id: 'dom_node_1', domainName: 'node.varkyro.test' }] }));
        return;
      }
      if (req.url === '/api/v1/domain-health/scan' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ report: { domain: 'node.varkyro.test', overallScore: 90, grade: 'Optimal' } }));
        return;
      }
      if (req.url === '/api/v1/mmd/otp/issue' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'otp_node_1', status: 'Pending' }));
        return;
      }
      if (req.url === '/api/v1/mmd/otp/verify' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ verified: true, status: 'Verified' }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const client = new VarkyroNodeClient({ apiKey: 'vk_node_test_key', baseUrl });

      // Send email with CC & region
      const sent = await client.emails.send({
        to: 'test@example.com',
        cc: ['audit@example.com'],
        subject: 'Node SDK Test',
        text: 'Testing Node client',
        region: 'ap-south-1',
      });
      assert.equal(sent.id, 'eml_node_1');

      // List domains
      const doms = await client.domains.list();
      assert.equal(doms.length, 1);

      // Scan domain health
      const health = await client.domainHealth.scan({ domain: 'node.varkyro.test' });
      assert.equal((health as { report: { overallScore: number } }).report.overallScore, 90);

      // Issue & verify OTP without plaintext code leak
      const issued = await client.otp.issue({ recipient: 'test@example.com', channel: 'email', purpose: 'login' });
      assert.equal('code' in issued, false);
      const verified = await client.otp.verify({ otpId: String(issued.id), code: '123456' });
      assert.equal(verified.verified, true);

      // Verify HMAC webhook signature
      const payload = JSON.stringify({ id: 'evt_1', event: 'email.delivered' });
      const ts = Math.floor(Date.now() / 1000);
      const secret = 'whsec_node_test_secret';
      const sig = computeWebhookSignature(secret, ts, payload);

      const isValid = verifyWebhookSignature({
        payload,
        signatureHeader: `sha256=${sig}`,
        timestampHeader: ts,
        secret,
        toleranceSeconds: 60,
      });
      assert.equal(isValid, true);

      // Rejects bad auth
      const badClient = new VarkyroNodeClient({ apiKey: 'bad_key', baseUrl });
      await assert.rejects(() => badClient.domains.list(), VarkyroAuthenticationError);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
