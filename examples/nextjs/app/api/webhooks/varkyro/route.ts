import { NextResponse } from 'next/server';
import { verifyWebhookSignature } from '@varkyro/node';

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-varkyro-signature') || '';
  const timestamp = req.headers.get('x-varkyro-timestamp') || '';
  const secret = process.env.WEBHOOK_SIGNING_SECRET || '';

  const valid = verifyWebhookSignature({
    payload: rawBody,
    signatureHeader: signature,
    timestampHeader: timestamp,
    secret,
    toleranceSeconds: 300,
  });

  if (!valid) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  const event = JSON.parse(rawBody) as { id: string; event: string };
  console.log('Verified Varkyro webhook event:', event.event, event.id);
  return NextResponse.json({ received: true });
}
