import { NextResponse } from 'next/server';
import { Varkyro, VarkyroError } from '@varkyro/node';

const varkyro = new Varkyro({
  apiKey: process.env.VARKYRO_API_KEY || '',
  baseUrl: process.env.VARKYRO_BASE_URL || 'https://varkyro.com',
});

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      to?: string;
      cc?: string[];
      replyTo?: string;
      subject?: string;
      html?: string;
      templateId?: string;
      variables?: Record<string, string>;
      region?: string;
      strictResidency?: boolean;
    };

    if (!body.to) {
      return NextResponse.json({ error: 'Recipient email is required.' }, { status: 400 });
    }

    const result = await varkyro.emails.send({
      from: process.env.VARKYRO_FROM_EMAIL || 'ops@yourdomain.com',
      to: body.to,
      cc: body.cc,
      replyTo: body.replyTo,
      subject: body.subject,
      html: body.html,
      templateId: body.templateId,
      variables: body.variables,
      region: body.region,
      strictResidency: body.strictResidency,
    });

    return NextResponse.json({ email: result }, { status: 200 });
  } catch (err) {
    if (err instanceof VarkyroError) {
      return NextResponse.json(
        { error: err.message, code: err.code, requestId: err.requestId },
        { status: err.statusCode || 500 }
      );
    }
    return NextResponse.json({ error: 'Unexpected dispatch error' }, { status: 500 });
  }
}
