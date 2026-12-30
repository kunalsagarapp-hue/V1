import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import { resetStoreForTest, persistentStore } from '../server/store.ts';
import { dispatchEmailWithIntelligentRouting } from '../server/routing/sendingRouter.ts';
import { triggerSystemAutoEmail, checkAndTriggerQuotaAlerts } from '../server/services/autoEmailEngine.ts';
import { deleteAndAnonymizeUserAccount, registerEmailPasswordUser } from '../server/services/authService.ts';

describe('Varkyro Production Hardening Regression Suite (Failover, Quota Alerts, Full Deletion)', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('handles provider failover safely and triggers admin alerts when all providers fail', async () => {
    const ownerId = 'uid_failover_test';
    // Simulate all senders failing
    const result = await dispatchEmailWithIntelligentRouting({
      ownerId,
      payload: {
        ownerId,
        from: 'alerts@varkyro.com',
        to: 'recipient@example.com',
        subject: 'Failover Test',
        text: 'Testing failover',
      },
      sendFn: async () => ({
        dispatched: false,
        configured: true,
        providerId: 'resend',
        providerName: 'Resend',
        status: 'Failed',
        errorClass: 'provider_5xx',
        latencyMs: 15,
        message: 'Simulated upstream 500 error',
      }),
    });

    assert.equal(result.dispatched, false);
    assert.equal(result.errorClass, 'provider_5xx');

    // Verify admin failure notification was queued / created
    const adminNotifs = persistentStore.systemEmailNotifications.filter(
      (n) => n.eventType === 'admin_all_providers_failed'
    );
    assert.ok(adminNotifs.length > 0);
  });

  it('triggers quota warnings and deduplicated daily quota alerts', async () => {
    const ownerId = 'uid_quota_test';
    await checkAndTriggerQuotaAlerts({
      ownerId,
      recipientEmail: 'user@example.com',
      planName: 'Starter',
      emailsUsed: 1000,
      emailsLimit: 1000,
      periodStartIso: new Date().toISOString(),
    });

    const notifications = persistentStore.systemEmailNotifications.filter(
      (n) => n.ownerId === ownerId
    );
    assert.ok(notifications.some((n) => n.eventType === 'quota_exhausted_100'));
    assert.ok(notifications.some((n) => n.eventType === 'admin_quota_hit'));

    // Second call on same day should be deduplicated (no duplicate notification added)
    const countBefore = persistentStore.systemEmailNotifications.length;
    await checkAndTriggerQuotaAlerts({
      ownerId,
      recipientEmail: 'user@example.com',
      planName: 'Starter',
      emailsUsed: 1000,
      emailsLimit: 1000,
      periodStartIso: new Date().toISOString(),
    });
    assert.equal(persistentStore.systemEmailNotifications.length, countBefore);
  });

  it('completely removes or anonymizes user data across store collections and file storage on account deletion', async () => {
    const email = 'delete-me@example.com';
    const reg = registerEmailPasswordUser({
      email,
      password: 'ValidPassword123!',
      displayName: 'To Be Deleted',
      workspaceName: 'DeleteCorp',
    });
    assert.ok(reg.ok && reg.user);
    const uid = reg.user.uid;

    // Add sample user records
    persistentStore.contacts.push({
      id: 'con_1',
      ownerId: uid,
      email: 'lead@example.com',
      firstName: 'Lead',
      lastName: 'One',
      subscribed: true,
      segments: [],
      properties: {},
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistentStore.templates.push({
      id: 'tpl_1',
      ownerId: uid,
      name: 'Welcome',
      slug: 'welcome',
      subject: 'Welcome',
      bodyPreview: 'Hi',
      html: '<p>Hi</p>',
      variables: [],
      category: 'transactional',
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    persistentStore.workspaceSubscriptions[uid] = {
      id: 'sub_del',
      ownerId: uid,
      planSlug: 'growth',
      planName: 'Growth',
      billingCycle: 'monthly',
      status: 'active',
      emailsLimit: 50000,
      emailsUsed: 1500,
      dailyLimit: null,
      sandboxUsedToday: 0,
      sandboxUsageDate: '2026-12-23',
      sandboxOnly: false,
      domainsLimit: 5,
      currentPeriodStartIso: new Date().toISOString(),
      currentPeriodEndIso: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
      updatedAtIso: new Date().toISOString(),
    };

    // Execute account deletion
    const delResult = deleteAndAnonymizeUserAccount(uid);
    assert.equal(delResult.deleted, true);

    // Verify user data is purged
    assert.equal(persistentStore.contacts.some((c) => c.ownerId === uid), false);
    assert.equal(persistentStore.templates.some((t) => t.ownerId === uid), false);
    assert.equal(persistentStore.authUsers[uid].email.includes('redacted.invalid'), true);
    assert.equal(persistentStore.workspaceSubscriptions[uid].status, 'canceled');
    assert.equal(persistentStore.workspaceSubscriptions[uid].planSlug, 'free');
  });
});
