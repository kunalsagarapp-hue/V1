import express from 'express';
import { Varkyro, VarkyroError, verifyWebhookSignature } from '@varkyro/node';

const app = express();
const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY || '',
  baseUrl: process.env.VARKYRO_BASE_URL || 'https://varkyro.com',
});

// Capture raw body for webhook HMAC verification before JSON parsing
app.post('/webhooks/varkyro', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = String(req.headers['x-varkyro-signature'] || '');
  const ts = String(req.headers['x-varkyro-timestamp'] || '');
  const valid = verifyWebhookSignature({
    payload: req.body.toString('utf8'),
    signatureHeader: sig,
    timestampHeader: ts,
    secret: process.env.WEBHOOK_SIGNING_SECRET || '',
  });
  if (!valid) {
    res.status(401).json({ error: 'Invalid webhook signature' });
    return;
  }
  const event = JSON.parse(req.body.toString('utf8'));
  console.log('Webhook event verified:', event.event);
  res.json({ received: true });
});

app.use(express.json());

app.post('/send-transactional', async (req, res) => {
  try {
    const email = await varkyro.emails.send({
      from: req.body.from || 'ops@yourdomain.com',
      to: req.body.to,
      cc: req.body.cc,
      replyTo: req.body.replyTo,
      subject: req.body.subject,
      html: req.body.html,
      region: req.body.region,
      strictResidency: req.body.strictResidency,
    });
    res.json({ email });
  } catch (err) {
    if (err instanceof VarkyroError) {
      res.status(err.statusCode || 500).json({ error: err.message, requestId: err.requestId });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/domain-health', async (req, res) => {
  try {
    const report = await varkyro.domainHealth.scan({
      domain: req.body.domain,
      region: req.body.region,
    });
    res.json(report);
  } catch (err) {
    if (err instanceof VarkyroError) {
      res.status(err.statusCode || 500).json({ error: err.message, requestId: err.requestId });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.listen(4000, () => {
  console.log('Express Varkyro integration listening on :4000');
});
