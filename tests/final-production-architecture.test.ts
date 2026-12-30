import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-final-arch-'));
process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.AUTH_ENCRYPTION_KEY = 'varkyro-final-arch-test-key-32bytes!!';

const { createVarkyroApp } = await import('../server.ts');
const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { assertSafeConnectorUrlWithDns } = await import('../server/services/databaseCloudService.ts');
const { redactConnectorSecret, verifyConnectorCredentials } = await import('../server/services/connectorAuthVerifier.ts');

let server: http.Server;
let baseUrl = '';

before(async () => {
  resetStoreForTest();
  const app = createVarkyroApp({
    enableBackgroundWorker: false,
    verifySessionFn: async (token: string) => {
      if (token === 'token-arch-owner') {
        return { uid: 'uid_arch_owner', email: 'owner@varkyro.test', role: 'owner' };
      }
      return null;
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
});

describe('Final Production Architecture — Railway, Retired Top Tiers, Hardened Connectors & Trust Center', () => {
  it('ships valid single-service Railway deployment files and minimal .env.example sections', () => {
    const dockerfile = fs.readFileSync(path.resolve('Dockerfile'), 'utf8');
    const railwayToml = fs.readFileSync(path.resolve('railway.toml'), 'utf8');
    const envExample = fs.readFileSync(path.resolve('.env.example'), 'utf8');
    const pkg = fs.readFileSync(path.resolve('package.json'), 'utf8');

    assert.ok(fs.existsSync(path.resolve('.dockerignore')));
    assert.ok(dockerfile.includes('oven/bun:1.4.5'));
    assert.ok(dockerfile.includes('bun install --frozen-lockfile'));
    assert.ok(dockerfile.includes('bun run build'));
    assert.ok(dockerfile.includes('COPY --from=builder --chown=bun:bun /app/src ./src'));
    assert.ok(dockerfile.includes('/app/data /app/backups /app/storage_uploads'));
    assert.ok(dockerfile.includes('USER bun'));
    assert.ok(dockerfile.includes('API_ONLY=false'));
    assert.ok(railwayToml.includes('builder = "DOCKERFILE"'));
    assert.ok(railwayToml.includes('healthcheckPath = "/api/health"'));
    assert.ok(railwayToml.includes('REQUIRE_SUPABASE = "true"'));
    assert.ok(pkg.includes('"start:railway"'));
    assert.ok(envExample.includes('MINIMAL REQUIRED FOR PRODUCTION STARTUP'));
    assert.ok(envExample.includes('OPTIONAL'));
  });

  it('keeps Free through Enterprise (₹11,999) active and reversibly retires ₹29,000 and ₹40,000 tiers without losing legacy history', async () => {
    const plansRes = await fetch(`${baseUrl}/api/v1/billing/plans`);
    assert.equal(plansRes.status, 200);
    const body = (await plansRes.json()) as {
      plans: Array<{
        slug: string;
        name: string;
        monthlyPriceMinor: number | null;
        monthlyDisplay: string;
        emailsLimit: number | null;
        domainsLimit: number | null;
      }>;
    };

    const slugs = body.plans.map((p) => p.slug);
    assert.deepEqual(slugs, ['free', 'starter', 'basic', 'growth', 'business', 'enterprise']);
    assert.equal(body.plans.find((p) => p.slug === 'scale'), undefined, '₹29,000 tier must not be in active public catalog');
    assert.equal(body.plans.find((p) => p.slug === 'enterprise-ultimate'), undefined, '₹40,000 tier must not be in active public catalog');

    for (const [slug, expectedName, expectedMinor, expectedFormatted] of [
      ['starter', 'Starter', 29900, '₹299'],
      ['basic', 'Basic', 59900, '₹599'],
      ['growth', 'Professional', 99900, '₹999'],
      ['business', 'Business', 499900, '₹4,999'],
      ['enterprise', 'Enterprise', 1199900, '₹11,999'],
    ] as const) {
      const orderRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-arch-owner',
        },
        body: JSON.stringify({ planSlug: slug, billingCycle: 'monthly' }),
      });
      assert.equal(orderRes.status, 201, `Expected active plan ${slug} to create order`);
      const order = (await orderRes.json()) as {
        orderId: string;
        planName: string;
        amountMinor: number;
        amountFormatted: string;
      };
      assert.equal(order.planName, expectedName);
      assert.equal(order.amountMinor, expectedMinor);
      assert.equal(order.amountFormatted, expectedFormatted);
    }

    // Both retired plans must fail closed with HTTP 410 PLAN_RETIRED on create-order AND create-subscription
    for (const retiredSlug of ['scale', 'enterprise-ultimate']) {
      const orderRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-arch-owner',
        },
        body: JSON.stringify({ planSlug: retiredSlug, billingCycle: 'monthly' }),
      });
      assert.equal(orderRes.status, 410, `Expected retired plan ${retiredSlug} create-order to return 410`);
      const orderErr = (await orderRes.json()) as { code?: string };
      assert.equal(orderErr.code, 'PLAN_RETIRED');

      const subRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-subscription`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-arch-owner',
        },
        body: JSON.stringify({ planSlug: retiredSlug }),
      });
      assert.equal(subRes.status, 410, `Expected retired plan ${retiredSlug} create-subscription to return 410`);
      const subErr = (await subRes.json()) as { code?: string };
      assert.equal(subErr.code, 'PLAN_RETIRED');
    }

    // Historical/grandfathered subscription record must remain intact in /api/v1/billing/summary
    persistentStore.workspaceSubscriptions['uid_arch_owner'] = {
      id: 'sub_legacy_scale_001',
      ownerId: 'uid_arch_owner',
      planSlug: 'scale',
      planName: 'Enterprise Unlimited',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: null,
      emailsUsed: 1200,
      dailyLimit: null,
      sandboxOnly: false,
      sandboxUsedToday: 0,
      sandboxUsageDate: '2026-12-30',
      domainsLimit: null,
      mailboxesLimit: null,
      storageLimitBytes: null,
      currentPeriodStartIso: '2026-12-01T00:00:00.000Z',
      currentPeriodEndIso: '2027-01-01T00:00:00.000Z',
      updatedAtIso: '2026-12-01T00:00:00.000Z',
    };
    const summaryRes = await fetch(`${baseUrl}/api/v1/billing/summary`, {
      headers: { Authorization: 'Bearer token-arch-owner' },
    });
    assert.equal(summaryRes.status, 200);
    const summaryBody = (await summaryRes.json()) as {
      subscription: { id: string; planSlug: string; planName: string; status: string };
    };
    assert.equal(summaryBody.subscription.id, 'sub_legacy_scale_001');
    assert.equal(summaryBody.subscription.planSlug, 'scale');
    assert.equal(summaryBody.subscription.planName, 'Enterprise Unlimited');
    assert.equal(summaryBody.subscription.status, 'active');
  });

  it('supports in-process plugin connector enable/disable toggles inside the unified backend', async () => {
    const disableRes = await fetch(`${baseUrl}/api/v1/db/connectors/openai/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-arch-owner',
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disableRes.status, 200);
    const disabledBody = (await disableRes.json()) as {
      enabled: boolean;
      installation: { enabled: boolean };
    };
    assert.equal(disabledBody.enabled, false);
    assert.equal(disabledBody.installation.enabled, false);

    const blockedTestRes = await fetch(`${baseUrl}/api/v1/db/connectors/openai/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-arch-owner',
      },
      body: JSON.stringify({ url: 'https://api.openai.com/v1/models' }),
    });
    assert.equal(blockedTestRes.status, 409);

    const enableRes = await fetch(`${baseUrl}/api/v1/db/connectors/openai/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-arch-owner',
      },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(enableRes.status, 200);
    const enabledBody = (await enableRes.json()) as {
      enabled: boolean;
      installation: { enabled: boolean };
    };
    assert.equal(enabledBody.enabled, true);
    assert.equal(enabledBody.installation.enabled, true);
  });

  it('keeps TrustCenterPage redesigned cleanly and README synced with current production previews & pricing', () => {
    const trust = fs.readFileSync(path.resolve('src/Pages/TrustCenterPage.tsx'), 'utf8');
    assert.equal(trust.includes('bg-black/'), false, 'TrustCenterPage must not contain nested black boxes');
    assert.equal(trust.includes('bg-[#0A0A0E]'), false);
    assert.equal(trust.includes('bg-[#0C0C10]'), false);
    assert.equal(trust.includes('rounded-full'), false, 'TrustCenterPage must not use round dots/avatars');
    assert.equal(trust.includes('border-l-2'), false, 'TrustCenterPage must not use thick left accent borders');
    assert.equal(trust.includes('localStorage'), false);
    assert.equal(trust.includes('001–016'), false, 'Stale migration copy must be updated');
    assert.ok(trust.includes('001–021'));
    assert.ok(trust.includes('file_000000002b089211b7246a1ae790d992_1fa9a87c.png'));
    assert.ok(trust.includes('Screenshot_20261223-221732_2_546cae03.jpg'));
    assert.ok(trust.includes('Screenshot_20261223-221918_2_1d4fcbf3.jpg'));

    const readme = fs.readFileSync(path.resolve('README.md'), 'utf8');
    assert.equal(
      fs.existsSync(path.resolve('public/assets/varkyro-dashboard-preview.jpg')),
      false,
      'Legacy dashboard preview screenshot must be removed'
    );
    assert.equal(readme.includes('varkyro-dashboard-preview.jpg'), false);
    for (const file of [
      'landing-page.svg',
      'login-page.svg',
      'dashboard.svg',
      'pricing-page.svg',
      'trust-center.svg',
    ]) {
      assert.ok(readme.includes(`./public/assets/readme/${file}`), `README missing ${file}`);
      assert.ok(fs.existsSync(path.resolve('public/assets/readme', file)), `Missing ${file}`);
    }
    for (const price of ['₹299', '₹599', '₹999', '₹4,999', '₹11,999']) {
      assert.ok(readme.includes(price), `README missing active pricing tier ${price}`);
    }
    const pricingSvg = fs.readFileSync(path.resolve('public/assets/readme/pricing-page.svg'), 'utf8');
    assert.equal(pricingSvg.includes('₹29,000'), false, 'pricing-page.svg must not display retired ₹29,000 tier');
    assert.equal(pricingSvg.includes('₹40,000'), false, 'pricing-page.svg must not display retired ₹40,000 tier');
    assert.ok(pricingSvg.includes('₹11,999'));
  });

  it('enforces DNS-rebinding SSRF blocking, secret redaction, honest Slack webhook status, custom connector disabled guards, and connector execution logs', async () => {
    // 1. Execution-time DNS rebinding protection blocks private/loopback/metadata IPs
    for (const blockedIp of ['127.0.0.1', '169.254.169.254', '10.0.0.5']) {
      await assert.rejects(
        () =>
          assertSafeConnectorUrlWithDns('https://rebind.example.com/hook', async () => [
            { address: blockedIp, family: 4 },
          ]),
        /SSRF|blocked|private|loopback/i
      );
    }

    // 2. Secret redaction scrubs raw secrets and common token prefixes
    const scrubbed = redactConnectorSecret(
      'Upstream failed using Bearer my-secret-token-123 and AIzaSyDummySecretValue1234',
      'my-secret-token-123'
    );
    assert.equal(scrubbed.includes('my-secret-token-123'), false);
    assert.equal(scrubbed.includes('AIzaSyDummySecretValue1234'), false);

    // 3. Slack Incoming Webhook explicitly reports host_check (never pretends live delivery passed)
    const slackCheck = await verifyConnectorCredentials({
      provider: 'slack',
      config: { webhookUrl: 'https://hooks.slack.com/services/T000/B000/XXXX' },
      assertSafeUrl: (u) => u,
      assertSafeUrlAsync: async (u) => u,
    });
    assert.equal(slackCheck.ok, true);
    assert.equal(slackCheck.verifiedVia, 'host_check');
    assert.match(slackCheck.message, /no test message was sent/i);

    // 4. Disabled custom connector rejects /test with 409 CONNECTOR_DISABLED and writes redacted connector log
    const createCustomRes = await fetch(`${baseUrl}/api/v1/db/custom-connectors`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-arch-owner',
      },
      body: JSON.stringify({
        name: 'Partner Webhook',
        baseUrl: 'https://api.example.com/status',
        authType: 'bearer',
        secret: 'tok_super_secret_987654',
      }),
    });
    assert.equal(createCustomRes.status, 201);
    const createdCustom = (await createCustomRes.json()) as { connector: { id: string } };

    const toggleOff = await fetch(`${baseUrl}/api/v1/db/custom-connectors/${createdCustom.connector.id}/toggle`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-arch-owner',
      },
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(toggleOff.status, 200);

    const blockedCustomTest = await fetch(`${baseUrl}/api/v1/db/custom-connectors/${createdCustom.connector.id}/test`, {
      method: 'POST',
      headers: { Authorization: 'Bearer token-arch-owner' },
    });
    assert.equal(blockedCustomTest.status, 409);

    const logsRes = await fetch(`${baseUrl}/api/v1/db/connectors/logs`, {
      headers: { Authorization: 'Bearer token-arch-owner' },
    });
    assert.equal(logsRes.status, 200);
    const logsBody = (await logsRes.json()) as { logs: Array<{ service: string; path: string }> };
    assert.ok(logsBody.logs.length > 0);
    assert.ok(logsBody.logs.every((l) => l.service === 'connectors'));
    assert.equal(JSON.stringify(logsBody).includes('tok_super_secret_987654'), false);
  });
});
