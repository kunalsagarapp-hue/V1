import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  VarkyroClient,
  VarkyroAuthenticationError,
  computeWebhookSignature,
  verifyWebhookSignature,
} from '../src/index.js';

test('VarkyroClient executes REST requests and Web Crypto webhook verification', async () => {
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer vk_js_test_key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.url === '/api/v1/templates' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ templates: [{ id: 'tpl_1', slug: 'welcome' }] }));
      return;
    }

    if (req.url === '/api/v1/emails' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'eml_js_1', processingStatus: 'queued' }));
      return;
    }

    if (req.url === '/api/v1/domain-health/scan' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ report: { domain: 'js.varkyro.test', overallScore: 88, grade: 'Optimal' } }));
      return;
    }

    if (req.url === '/api/v1/mmd/otp/issue' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'otp_js_1', status: 'Pending' }));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const client = new VarkyroClient({ apiKey: 'vk_js_test_key', baseUrl });
    const tpls = await client.templates.list();
    assert.equal(tpls[0].slug, 'welcome');

    const sent = await client.emails.send({
      to: 'dev@example.com',
      templateId: 'welcome',
      variables: { name: 'Kunal' },
    });
    assert.equal(sent.id, 'eml_js_1');

    const health = await client.domainHealth.scan({ domain: 'js.varkyro.test' });
    assert.equal(health.report.overallScore, 88);

    const issued = await client.otp.issue({ recipient: 'dev@example.com', channel: 'email' });
    assert.equal('code' in issued, false);

    const bad = new VarkyroClient({ apiKey: 'vk_bad', baseUrl, maxRetries: 0 });
    await assert.rejects(() => bad.templates.list(), VarkyroAuthenticationError);

    const payload = '{"id":"evt_js","event":"email.delivered"}';
    const ts = '1760000200';
    const sig = await computeWebhookSignature('whsec_js', ts, payload);
    assert.equal(
      await verifyWebhookSignature({
        payload,
        signatureHeader: sig,
        timestampHeader: ts,
        secret: 'whsec_js',
        nowEpochSeconds: 1760000210,
      }),
      true
    );
  } finally {
    await new Promise((r) => server.close(r));
  }
});
