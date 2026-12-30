import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  EMAIL_PROVIDER_IDS,
  buildAwsSigV4Headers,
  getEmailProvidersCatalog,
  probeSmtpConnectivity,
  type EmailDispatchResult,
} from '../server/providers/emailAdapter.ts';
import {
  dispatchEmailWithIntelligentRouting,
  getMailInfrastructureSnapshot,
  selectCandidateProviders,
  updateEmailRoutingConfig,
} from '../server/routing/sendingRouter.ts';
import {
  WHATSAPP_PRODUCTION_PROVIDER_IDS,
  WHATSAPP_PROVIDER_IDS,
  dispatchTwilioProductionMessage,
  getWhatsappProvidersStatus,
  selectEligibleWhatsappProviders,
} from '../server/providers/whatsappAdapter.ts';
import {
  SMS_PROVIDER_IDS,
  dispatchSmsWithRouting,
  getSmsProvidersStatus,
} from '../server/providers/smsAdapter.ts';
import { persistentStore, resetStoreForTest } from '../server/store.ts';

describe('Multi-Provider Email Adapters & Intelligent Sending Router', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('registers all 8 official email provider routes honestly', () => {
    assert.equal(EMAIL_PROVIDER_IDS.length, 8);
    const catalog = getEmailProvidersCatalog();
    assert.deepEqual(
      catalog.map((c) => c.id),
      ['smtp', 'resend', 'brevo', 'ses', 'sendgrid', 'mailgun', 'postmark', 'sparkpost']
    );
    for (const entry of catalog) {
      assert.ok(entry.envRequired.length >= 1, `${entry.id} should list required env vars`);
      assert.ok(entry.costPer1kUsd > 0, `${entry.id} should have estimated cost metadata`);
      assert.ok(['Configured', 'Setup Required', 'Not Configured'].includes(entry.statusLabel));
    }
  });

  it('builds valid AWS SigV4 Authorization headers for Amazon SES v2', () => {
    const fixedDate = new Date('2026-12-20T12:00:00.000Z');
    const headers = buildAwsSigV4Headers({
      method: 'POST',
      host: 'email.ap-south-1.amazonaws.com',
      canonicalUri: '/v2/email/outbound-emails',
      service: 'ses',
      region: 'ap-south-1',
      body: JSON.stringify({ test: true }),
      accessKeyId: 'AKIAEXAMPLEKEYID',
      secretAccessKey: 'SECRETEXAMPLEACCESSKEY',
      now: fixedDate,
    });
    assert.equal(headers['X-Amz-Date'], '20261220T120000Z');
    assert.match(
      headers.Authorization,
      /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEYID\/20261220\/ap-south-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/
    );
  });

  it('fails over on unambiguous pre-accept failure (quota_exhausted)', async () => {
    const ownerId = 'owner_failover';
    updateEmailRoutingConfig(ownerId, {
      mode: 'auto',
      preferredProvider: 'smtp',
      secondaryProvider: 'ses',
      fallbackOrder: ['smtp', 'ses', 'brevo'],
      allowVarkyroMta: true,
    });

    const called: string[] = [];
    const res = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: {
        from: 'noreply@varkyro.com',
        to: 'user@example.com',
        subject: 'Failover Test',
        text: 'Hello',
      },
      idempotencyKey: 'idem_failover_1',
      sendFn: async (providerId): Promise<EmailDispatchResult> => {
        called.push(providerId);
        if (providerId === 'smtp') {
          return {
            dispatched: false,
            configured: true,
            providerId: 'smtp',
            providerName: 'SMTP',
            status: 'Deferred',
            errorClass: 'quota_exhausted',
            latencyMs: 25,
            message: 'Daily SMTP quota reached.',
          };
        }
        return {
          dispatched: true,
          configured: true,
          providerId,
          providerName: 'SES',
          status: 'Sent',
          externalMessageId: 'ses_msg_123',
          latencyMs: 42,
          message: 'Accepted by SES.',
        };
      },
    });

    assert.equal(res.dispatched, true);
    assert.equal(res.providerId, 'ses');
    assert.deepEqual(called, ['smtp', 'ses']);
    assert.ok(persistentStore.routingDecisions.some((d) => d.id === res.routingDecisionId));
  });

  it('REFUSES blind failover after ambiguous_timeout to prevent duplicate delivery', async () => {
    const ownerId = 'owner_ambiguous';
    updateEmailRoutingConfig(ownerId, {
      mode: 'auto',
      preferredProvider: 'sendgrid',
      secondaryProvider: 'ses',
      fallbackOrder: ['sendgrid', 'ses', 'resend'],
    });

    const called: string[] = [];
    const first = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: {
        from: 'noreply@varkyro.com',
        to: 'user@example.com',
        subject: 'Ambiguous Timeout Test',
        text: 'Hello',
      },
      idempotencyKey: 'idem_ambig_1',
      sendFn: async (providerId): Promise<EmailDispatchResult> => {
        called.push(providerId);
        return {
          dispatched: false,
          configured: true,
          providerId,
          providerName: 'SendGrid',
          status: 'Deferred',
          errorClass: 'ambiguous_timeout',
          ambiguousTimeout: true,
          latencyMs: 10000,
          message: 'Socket timed out waiting for response.',
        };
      },
    });

    assert.equal(first.dispatched, false);
    assert.equal(first.errorClass, 'ambiguous_timeout');
    assert.deepEqual(called, ['sendgrid']);

    // Retry with same idempotencyKey MUST stay blocked instead of failing over to SES
    const retry = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: {
        from: 'noreply@varkyro.com',
        to: 'user@example.com',
        subject: 'Ambiguous Timeout Test',
        text: 'Hello',
      },
      idempotencyKey: 'idem_ambig_1',
      sendFn: async (providerId): Promise<EmailDispatchResult> => {
        called.push(providerId);
        return {
          dispatched: true,
          configured: true,
          providerId,
          providerName: 'SES',
          status: 'Sent',
          latencyMs: 20,
          message: 'Should never be called.',
        };
      },
    });

    assert.equal(retry.dispatched, false);
    assert.equal(retry.errorClass, 'ambiguous_timeout');
    assert.deepEqual(called, ['sendgrid']);
  });

  it('blocks duplicate dispatch for already accepted idempotency keys', async () => {
    const ownerId = 'owner_idem';
    let sendCount = 0;
    const sendFn = async (providerId: 'smtp' | 'resend' | 'brevo' | 'ses' | 'sendgrid' | 'mailgun' | 'postmark' | 'sparkpost'): Promise<EmailDispatchResult> => {
      sendCount += 1;
      return {
        dispatched: true,
        configured: true,
        providerId,
        providerName: 'Resend',
        status: 'Sent',
        externalMessageId: `msg_${sendCount}`,
        latencyMs: 18,
        message: 'Sent.',
      };
    };

    const r1 = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: { from: 'a@varkyro.com', to: 'b@example.com', subject: 'Once' },
      idempotencyKey: 'idem_once_1',
      sendFn,
    });
    const r2 = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: { from: 'a@varkyro.com', to: 'b@example.com', subject: 'Once' },
      idempotencyKey: 'idem_once_1',
      sendFn,
    });

    assert.equal(r1.dispatched, true);
    assert.equal(r2.duplicateBlocked, true);
    assert.equal(sendCount, 1);
  });

  it('honors cost_aware ordering and allowVarkyroMta toggle', () => {
    const ownerId = 'owner_cost';
    const cfg = updateEmailRoutingConfig(ownerId, {
      mode: 'cost_aware',
      allowVarkyroMta: false,
      preferredProvider: 'postmark',
    });
    const { candidates, skipped } = selectCandidateProviders(cfg, ownerId, () => true);
    assert.equal(candidates.includes('smtp'), false);
    assert.ok(skipped.some((s) => s.provider === 'smtp'));
    assert.equal(candidates[0], 'ses'); // cheapest after excluded smtp
  });

  it('reports honest SMTP probe failure when SMTP_HOST is unset', async () => {
    const prevHost = process.env.SMTP_HOST;
    delete process.env.SMTP_HOST;
    try {
      const probe = await probeSmtpConnectivity();
      assert.equal(probe.ok, false);
      assert.equal(probe.configured, false);
    } finally {
      if (prevHost !== undefined) process.env.SMTP_HOST = prevHost;
    }
  });

  it('builds Mail Infrastructure snapshot with honest readiness metadata', () => {
    const snap = getMailInfrastructureSnapshot('owner_snap');
    assert.equal(snap.providers.length, 8);
    assert.ok(snap.varkyroMta.prerequisites.length >= 3);
    assert.equal(typeof snap.queueStats.queueDepth, 'number');
  });
});

describe('WhatsApp (7 Official BSPs + Sandbox Guard) & SMS (6 Gateways)', () => {
  it('registers 7 production WhatsApp BSPs plus Twilio Sandbox clearly flagged', () => {
    assert.equal(WHATSAPP_PRODUCTION_PROVIDER_IDS.length, 7);
    assert.equal(WHATSAPP_PROVIDER_IDS.length, 8);
    const status = getWhatsappProvidersStatus();
    assert.equal(status.providers.length, 8);
    const sandbox = status.providers.find((p) => p.id === 'twilio_sandbox');
    assert.equal(sandbox?.sandboxOnly, true);
    assert.equal(status.providers.filter((p) => !p.sandboxOnly).length, 7);
  });

  it('NEVER auto-routes production WhatsApp traffic to twilio_sandbox', () => {
    const { candidates, skipped } = selectEligibleWhatsappProviders(
      'twilio_sandbox',
      ['meta', 'dialog360'],
      true,
      (id) => id === 'twilio_sandbox' || id === 'dialog360'
    );
    assert.deepEqual(candidates, ['dialog360']);
    assert.ok(skipped.some((s) => s.provider === 'twilio_sandbox'));
  });

  it('rejects sandbox number +14155238886 in twilio_production adapter', async () => {
    const prevSid = process.env.TWILIO_ACCOUNT_SID;
    const prevTok = process.env.TWILIO_AUTH_TOKEN;
    const prevFrom = process.env.TWILIO_WHATSAPP_PROD_FROM;
    process.env.TWILIO_ACCOUNT_SID = 'ACtest';
    process.env.TWILIO_AUTH_TOKEN = 'test_token';
    process.env.TWILIO_WHATSAPP_PROD_FROM = 'whatsapp:+14155238886';
    try {
      const res = await dispatchTwilioProductionMessage({ toPhone: '+919876543210', bodyText: 'Hello' }, true);
      assert.equal(res.dispatched, false);
      assert.equal(res.status, 'Blocked (Sandbox Guard)');
    } finally {
      if (prevSid === undefined) delete process.env.TWILIO_ACCOUNT_SID;
      else process.env.TWILIO_ACCOUNT_SID = prevSid;
      if (prevTok === undefined) delete process.env.TWILIO_AUTH_TOKEN;
      else process.env.TWILIO_AUTH_TOKEN = prevTok;
      if (prevFrom === undefined) delete process.env.TWILIO_WHATSAPP_PROD_FROM;
      else process.env.TWILIO_WHATSAPP_PROD_FROM = prevFrom;
    }
  });

  it('registers all 6 official SMS gateways with DLT and cost metadata', () => {
    assert.equal(SMS_PROVIDER_IDS.length, 6);
    const status = getSmsProvidersStatus();
    assert.equal(status.providers.length, 6);
    for (const p of status.providers) {
      assert.ok(p.estimatedCostPerSmsUsd > 0);
      assert.ok(p.envRequired.length >= 1);
    }
  });

  it('fails over across SMS gateways when primary fails and honors opt-in check', async () => {
    const attempted: string[] = [];
    const res = await dispatchSmsWithRouting({
      payload: { toPhone: '+919876543210', bodyText: 'Your code is 123456', purpose: 'otp' },
      hasOptInConsent: true,
      preferredProvider: 'twilio_sms',
      fallbackOrder: ['msg91'],
      allowFallback: true,
      sendFn: async (provider) => {
        attempted.push(provider);
        if (provider === 'twilio_sms') {
          return {
            dispatched: false,
            configured: true,
            provider,
            status: 'Failed',
            latencyMs: 30,
            message: 'Rate limited',
          };
        }
        return {
          dispatched: true,
          configured: true,
          provider,
          status: 'Sent',
          externalMessageId: 'm91_ok',
          latencyMs: 45,
          message: 'Accepted by MSG91',
        };
      },
    });
    assert.equal(res.dispatched, true);
    assert.equal(res.provider, 'msg91');
    assert.deepEqual(attempted, ['twilio_sms', 'msg91']);
  });
});

describe('Migration 009 Safety & RLS Policies', () => {
  it('is strictly additive, uses UUID owner_id FK, and enables RLS on all new tables', () => {
    const sqlPath = path.resolve(process.cwd(), 'supabase/migrations/009_messaging_providers_and_routing.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.doesNotMatch(sql, /\bDROP\s+TABLE\b/i);
    assert.doesNotMatch(sql, /\bTRUNCATE\b/i);
    assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);

    for (const table of [
      'provider_routing_configs',
      'email_dispatch_attempts',
      'sms_consents',
      'sms_messages',
      'whatsapp_provider_configs',
    ]) {
      assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`));
      assert.match(sql, new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`));
    }
    assert.match(sql, /owner_id UUID NOT NULL REFERENCES public\.profiles\(id\)/);
  });
});
