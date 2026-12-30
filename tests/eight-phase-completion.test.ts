import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { persistentStore, resetStoreForTest } from '../server/store.ts';
import {
  createWorkflow,
  executeWorkflowTestRun,
  replayWorkflowRun,
  updateWorkflow,
} from '../server/services/automationEngine.ts';
import {
  getUnifiedCommunicationHistory,
  getUnifiedControlCenterSnapshot,
} from '../server/services/enterpriseHub.ts';
import { RESTRICTED_ACTION_CATEGORIES, getAgentWorkforceSnapshot } from '../server/services/aiAgentWorkforce.ts';

describe('Varkyro 8-Phase Completion Verification Suite', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('Phase 1: preserves homepage additions with zero Resend UI copy and no dead #pricing link in FAQ/CTA additions', () => {
    const landing = fs.readFileSync(path.resolve('src/Pages/LandingPage.tsx'), 'utf8');
    const showcase = fs.readFileSync(path.resolve('src/Components/ResendReferenceShowcase.tsx'), 'utf8');
    const faq = fs.readFileSync(path.resolve('src/Components/LandingFaqAndCtaAdditions.tsx'), 'utf8');

    assert.ok(landing.includes('<ResendReferenceShowcase'));
    assert.ok(landing.includes('<LandingFaqAndCtaAdditions'));
    assert.ok(!faq.includes('href="#pricing"'));
    assert.ok(!/\bresend\.com\b/i.test(showcase));
    assert.ok(!/\bElliot DeNolf\b/i.test(showcase));
    assert.ok(!/\bSan Francisco\b/i.test(faq));
    assert.ok(faq.includes('Varkyro Email API'));
  });

  it('Phase 3: includes additive magicLinks collection and keeps workspaceSettings optional fields typed safely', () => {
    assert.ok(Array.isArray(persistentStore.magicLinks));
    persistentStore.workspaceSettings['tenant-a'] = {
      ownerId: 'tenant-a',
      workspaceName: 'Tenant A',
      mfaEnforced: true,
      unsubscribeTitle: 'Unsubscribe',
      unsubscribeSubtitle: 'Manage preferences',
      unsubscribeShowTopics: true,
      customProviderConfig: { activeEmailAdapter: 'auto' },
      ipAllowlist: ['203.0.113.10', '198.51.100.0/24'],
      retentionDays: 180,
      updatedAtIso: new Date().toISOString(),
    };
    assert.equal(persistentStore.workspaceSettings['tenant-a'].retentionDays, 180);
    assert.equal(persistentStore.workspaceSettings['tenant-a'].ipAllowlist?.length, 2);
  });

  it('Phase 5: tracks workflow version history on update and enforces tenant isolation on replay', () => {
    const wf = createWorkflow({
      ownerId: 'tenant-a',
      name: 'Welcome Sequence v1',
      category: 'drip',
      respectSuppressions: true,
    });
    assert.equal(wf.version, 1);
    assert.equal(wf.versionHistory?.length, 0);

    const updated = updateWorkflow({
      ownerId: 'tenant-a',
      workflowId: wf.id,
      name: 'Welcome Sequence v2',
      steps: [
        { id: 's1', type: 'send_email', label: 'Welcome', config: { subject: 'Hi there' } },
        { id: 's2', type: 'delay', label: 'Wait 12h', config: { hours: 12 } },
      ],
    });
    assert.ok(updated);
    assert.equal(updated.version, 2);
    assert.equal(updated.versionHistory?.length, 1);
    assert.equal(updated.versionHistory?.[0].name, 'Welcome Sequence v1');

    // Run once, replay by owner succeeds, replay by other tenant fails
    const run = executeWorkflowTestRun({
      ownerId: 'tenant-a',
      workflowId: wf.id,
      recipient: 'alice@example.com',
      mode: 'dry_run',
    });
    assert.equal(run.ok, true);
    assert.ok(run.log?.id);

    const crossTenantReplay = replayWorkflowRun({
      ownerId: 'tenant-b',
      workflowId: wf.id,
      logId: run.log.id,
    });
    assert.equal(crossTenantReplay.ok, false);

    const ownerReplay = replayWorkflowRun({
      ownerId: 'tenant-a',
      workflowId: wf.id,
      logId: run.log.id,
    });
    assert.equal(ownerReplay.ok, true);
    assert.equal(ownerReplay.log?.status, 'completed');
  });

  it('Phase 5: returns unified multi-channel communication history with masked recipients and owner isolation', () => {
    const nowIso = new Date().toISOString();
    persistentStore.emailRecords.push({
      id: 'eml_a1',
      ownerId: 'tenant-a',
      direction: 'sending',
      fromAddress: 'ops@varkyro.com',
      toAddress: 'alice@example.com',
      subject: 'Invoice Ready',
      status: 'Sent',
      provider: 'resend',
      region: 'us-east-1',
      latencyMs: 42,
      createdAtIso: nowIso,
    });
    persistentStore.emailRecords.push({
      id: 'eml_b1',
      ownerId: 'tenant-b',
      direction: 'sending',
      fromAddress: 'ops@other.com',
      toAddress: 'bob@other.com',
      subject: 'Secret Other Tenant Email',
      status: 'Sent',
      provider: 'brevo',
      region: 'eu-west-1',
      latencyMs: 55,
      createdAtIso: nowIso,
    });
    persistentStore.smsMessages.push({
      id: 'sms_a1',
      ownerId: 'tenant-a',
      provider: 'twilio',
      toPhone: '+919876543210',
      bodyPreview: 'Your code is ***',
      purpose: 'otp',
      status: 'queued',
      attempts: 1,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    });

    const allA = getUnifiedCommunicationHistory({ ownerId: 'tenant-a' });
    assert.equal(allA.total, 2);
    assert.ok(allA.items.every((item) => item.id !== 'eml_b1'));
    const emailItem = allA.items.find((i) => i.id === 'eml_a1');
    assert.equal(emailItem?.maskedRecipient, 'al***@example.com');
    const smsItem = allA.items.find((i) => i.id === 'sms_a1');
    assert.equal(smsItem?.maskedRecipient, '+91***10');

    const onlySms = getUnifiedCommunicationHistory({ ownerId: 'tenant-a', channel: 'sms' });
    assert.equal(onlySms.total, 1);
    assert.equal(onlySms.items[0].channel, 'sms');
  });

  it('Phase 6: ships Node, JS, Python, Go, PHP, and Ruby SDK files with honest catalog statuses', () => {
    const expectedFiles = [
      'sdks/node/package.json',
      'sdks/javascript/package.json',
      'sdks/python/pyproject.toml',
      'sdks/go/client.go',
      'sdks/php/composer.json',
      'sdks/php/src/VarkyroClient.php',
      'sdks/php/src/WebhookVerifier.php',
      'sdks/php/tests/VarkyroClientTest.php',
      'sdks/ruby/varkyro.gemspec',
      'sdks/ruby/lib/varkyro.rb',
      'sdks/ruby/lib/varkyro/webhook_verifier.rb',
      'sdks/ruby/test/varkyro_test.rb',
    ];
    for (const relPath of expectedFiles) {
      assert.ok(fs.existsSync(path.resolve(relPath)), `Missing SDK artifact: ${relPath}`);
    }

    const snap = getUnifiedControlCenterSnapshot('tenant-a', false);
    assert.equal(snap.developerPlatform.sdks.length, 6);
    const php = snap.developerPlatform.sdks.find((s) => s.path === 'sdks/php');
    const ruby = snap.developerPlatform.sdks.find((s) => s.path === 'sdks/ruby');
    assert.equal(php?.status, 'implemented_runtime_missing');
    assert.equal(ruby?.status, 'implemented_runtime_missing');
  });

  it('Phase 7: retains 14 specialist AI agents and all 9 mandatory human approval gate categories', () => {
    assert.equal(RESTRICTED_ACTION_CATEGORIES.size, 9);
    const wf = getAgentWorkforceSnapshot('tenant-a', false);
    assert.ok(wf.agents.length >= 14);
  });

  it('Phase 8: server.ts exposes batch email, OTP audit, magic-link, workflow version/replay, and channel history endpoints', () => {
    const srv = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    assert.ok(srv.includes("app.post('/api/v1/emails/batch'"));
    assert.ok(srv.includes("app.get('/api/v1/mmd/otp/audit'"));
    assert.ok(srv.includes("app.post('/api/v1/mmd/otp/magic-link'"));
    assert.ok(srv.includes("app.post('/api/v1/mmd/otp/magic-link/verify'"));
    assert.ok(srv.includes("app.put('/api/v1/workflows/:id'"));
    assert.ok(srv.includes("app.post('/api/v1/workflows/:id/replay/:logId'"));
    assert.ok(srv.includes("app.get('/api/v1/channels/history'"));
    assert.ok(srv.includes('REQUIRE_SUPABASE'));
  });
});
