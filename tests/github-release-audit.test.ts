import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

process.env.VARKYRO_SKIP_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';
const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'varkyro-github-audit-'));
process.env.VARKYRO_STORE_FILE = path.join(TMP_DIR, 'store.json');
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_rzp_webhook_secret_audit';
process.env.API_SIGNING_SECRET = 'test_api_signing_secret_audit';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;

const { persistentStore, resetStoreForTest } = await import('../server/store.ts');
const { createVarkyroApp } = await import('../server.ts');

describe('GitHub Release Audit & Billing Hardening Regressions', () => {
  let httpServer: http.Server;
  let baseUrl: string;

  before(async () => {
    resetStoreForTest();
    const app = createVarkyroApp({
      enableBackgroundWorker: false,
      verifySessionFn: async (token: string) => {
        if (token === 'token-audit-alice') {
          return { uid: 'uid_audit_alice', email: 'audit-alice@example.com', emailVerified: true };
        }
        throw new Error('Unauthorized');
      },
    });
    httpServer = http.createServer(app);
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const addr = httpServer.address();
    baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  });

  it('blocks subscription planSlug privilege escalation and enterprise scale tampering', async () => {
    const createRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({ planSlug: 'starter' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      subscriptionId: string;
      previewPaymentId: string;
      previewSignature: string;
      planSlug: string;
    };
    assert.equal(created.planSlug, 'starter');

    // Attempt to escalate paid starter subscription to business using valid starter HMAC
    const escalateBizRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({
        subscriptionId: created.subscriptionId,
        paymentId: created.previewPaymentId,
        signature: created.previewSignature,
        planSlug: 'business',
      }),
    });
    assert.equal(escalateBizRes.status, 400);
    assert.equal(persistentStore.workspaceSubscriptions['uid_audit_alice'].planSlug, 'free');

    // Attempt to escalate to enterprise custom "scale" plan (unlimited quota)
    const escalateScaleRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({
        subscriptionId: created.subscriptionId,
        paymentId: created.previewPaymentId,
        signature: created.previewSignature,
        planSlug: 'scale',
      }),
    });
    assert.equal(escalateScaleRes.status, 400);
    assert.equal(persistentStore.workspaceSubscriptions['uid_audit_alice'].status, 'created');
  });

  it('rejects replayed verify-subscription requests and preserves active paid status during abandoned upgrade checkouts', async () => {
    const createStarter = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({ planSlug: 'starter' }),
    });
    assert.equal(createStarter.status, 201);
    const starterData = (await createStarter.json()) as {
      subscriptionId: string;
      previewPaymentId: string;
      previewSignature: string;
    };

    const verifyOk = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({
        subscriptionId: starterData.subscriptionId,
        paymentId: starterData.previewPaymentId,
        signature: starterData.previewSignature,
        planSlug: 'starter',
      }),
    });
    assert.equal(verifyOk.status, 200);
    const subAfterFirstVerify = persistentStore.workspaceSubscriptions['uid_audit_alice'];
    assert.equal(subAfterFirstVerify.status, 'active');
    assert.equal(subAfterFirstVerify.planSlug, 'starter');
    const firstPeriodEnd = subAfterFirstVerify.currentPeriodEndIso;

    // Replay same paymentId/signature -> must return 409 and NOT extend subscription period
    const replayRes = await fetch(`${baseUrl}/api/v1/billing/razorpay/verify-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({
        subscriptionId: starterData.subscriptionId,
        paymentId: starterData.previewPaymentId,
        signature: starterData.previewSignature,
        planSlug: 'starter',
      }),
    });
    assert.equal(replayRes.status, 409);
    assert.equal(persistentStore.workspaceSubscriptions['uid_audit_alice'].currentPeriodEndIso, firstPeriodEnd);

    // Initiating a new upgrade checkout while active must NOT wipe current active subscription status
    const createGrowth = await fetch(`${baseUrl}/api/v1/billing/razorpay/create-subscription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-audit-alice',
      },
      body: JSON.stringify({ planSlug: 'growth' }),
    });
    assert.equal(createGrowth.status, 201);
    const subDuringUpgrade = persistentStore.workspaceSubscriptions['uid_audit_alice'];
    assert.equal(subDuringUpgrade.status, 'active');
    assert.equal(subDuringUpgrade.planSlug, 'starter');
    assert.equal(subDuringUpgrade.pendingPlanSlug, 'growth');
  });

  it('keeps public assets clean of internal prompts/unused screenshots and keeps .gitignore + .env.example complete', () => {
    const aistudioDir = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
    const files = fs.existsSync(aistudioDir) ? fs.readdirSync(aistudioDir) : [];
    assert.equal(files.some((f) => f.startsWith('Paste_')), false, 'Internal prompt paste must not exist in public/');
    assert.equal(files.includes('Screenshot_20261219-190425_847e7a3f.png'), false, 'Unused AI Studio screenshot must be deleted');
    const allowedAssets = new Set([
      'Screenshot_20261219-185329_2_654b6cf2.jpg',
      'Screenshot_20261223-221732_2_546cae03.jpg',
      'Screenshot_20261223-221918_2_1d4fcbf3.jpg',
      'file_000000002b089211b7246a1ae790d992_1fa9a87c.png',
    ]);
    assert.ok(files.every((f) => allowedAssets.has(f)) && files.length === 4, 'Only verified reference and owner-uploaded Trust/About photos should remain in public/assets/aistudio');

    const gitignore = fs.readFileSync(path.resolve(process.cwd(), '.gitignore'), 'utf8');
    for (const entry of ['.env*', '!.env.example', 'data/', 'backups/', '.aistudio/', '*.pem', '*.key', '*.db']) {
      assert.ok(gitignore.includes(entry), `Expected ${entry} in .gitignore`);
    }

    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    assert.ok(envExample.includes('RAZORPAY_PLAN_GROWTH='), 'Expected RAZORPAY_PLAN_GROWTH in .env.example');
    assert.ok(envExample.includes('TEXTLOCAL_SENDER_ID='), 'Expected TEXTLOCAL_SENDER_ID in .env.example');
    assert.ok(!envExample.includes('RAZORPAY_PLAN_PRO='), 'Stale RAZORPAY_PLAN_PRO must be replaced');
    assert.ok(!envExample.includes('\nTEXTLOCAL_SENDER='), 'Stale TEXTLOCAL_SENDER must be replaced');
  });
});
