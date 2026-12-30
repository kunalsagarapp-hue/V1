import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import { persistentStore, resetStoreForTest } from '../server/store.ts';
import {
  analyzeEmailIntelligence,
  classifyInboundEmail,
  createInboundRule,
  deleteInboundRule,
  listInboundRulesForOwner,
} from '../server/services/aiEmailIntelligence.ts';
import {
  AUTOMATION_TEMPLATES,
  createWorkflow,
  executeWorkflowTestRun,
  listWorkflowExecutionLogs,
  updateWorkflowStatus,
} from '../server/services/automationEngine.ts';
import {
  createSecurityIncident,
  evaluateSecurityIntelligence,
  updateSecurityIncidentStatus,
} from '../server/services/securityIntelligence.ts';
import {
  RESTRICTED_ACTION_CATEGORIES,
  assignAgentTask,
  createSpecialistAgent,
  decideAgentApproval,
  getAgentWorkforceSnapshot,
} from '../server/services/aiAgentWorkforce.ts';
import {
  createSupportTicket,
  exportAnalyticsCsv,
  getEnterpriseAnalytics,
  getMultiChannelStatus,
  getUnifiedControlCenterSnapshot,
  updateOrganizationBranding,
} from '../server/services/enterpriseHub.ts';

describe('Varkyro Ultimate Power-Up Enterprise Suite', () => {
  beforeEach(() => {
    resetStoreForTest();
  });

  it('validates migration 012 is additive, uses UUID profiles(id) FKs, and enables RLS on all tables', () => {
    const sqlPath = path.resolve('supabase/migrations/012_enterprise_intelligence_automation_agents.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.automation_workflows'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.automation_execution_logs'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.email_intelligence_reports'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.security_incidents'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.inbound_rules'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.organization_branding'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.support_tickets'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.ai_agents'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.ai_agent_tasks'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.ai_agent_audit_logs'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.sre_slos'));
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.push_subscriptions'));
    assert.ok(sql.includes('REFERENCES public.profiles(id)'));
    assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
    assert.ok(!/\bDROP TABLE\b/i.test(sql));
  });

  it('scores clean vs spammy/suppressed emails honestly and never claims unverified inbox delivery', () => {
    persistentStore.suppressions.push({
      id: 'sup_1',
      ownerId: 'owner-a',
      email: 'blocked@example.com',
      reason: 'hard_bounce',
      createdAtIso: new Date().toISOString(),
    });

    const clean = analyzeEmailIntelligence({
      ownerId: 'owner-a',
      subject: 'Your invoice receipt for December',
      fromAddress: 'billing@varkyro.com',
      recipientEmail: 'customer@example.com',
      text: 'Thank you for your payment. You can view your receipt in your account portal. Unsubscribe anytime.',
    });
    const risky = analyzeEmailIntelligence({
      ownerId: 'owner-a',
      subject: 'ACT NOW!!! FREE MONEY GUARANTEED WINNER!!!',
      fromAddress: 'promo@unknown.test',
      recipientEmail: 'blocked@example.com',
      text: 'Click here immediately http://bit.ly/free-cash to claim your prize and double your income!',
    });

    assert.ok(clean.deliverabilityScore > risky.deliverabilityScore);
    assert.ok(risky.spamRiskScore > clean.spamRiskScore);
    assert.ok(risky.bounceRiskScore >= 80);
    assert.equal(risky.findings.recipientSuppressed, true);
    assert.ok(risky.spamTriggers.length >= 3);
    assert.ok(clean.inboxPlacementNote.toLowerCase().includes('never claims inbox delivery'));
  });

  it('classifies inbound phishing vs billing emails and enforces owner isolation on inbound rules', () => {
    const phish = classifyInboundEmail({
      fromAddress: 'security@evil.test',
      subject: 'Urgent wire - verify account now',
      textBody: 'Reset your bank password at http://tinyurl.com/abc',
      spf: 'fail',
      dmarc: 'fail',
    });
    assert.equal(phish.category, 'spam_suspicious');
    assert.equal(phish.quarantineRecommended, true);
    assert.equal(phish.confidence, 'provider_confirmed');

    const billing = classifyInboundEmail({
      fromAddress: 'invoices@stripe.com',
      subject: 'Your monthly subscription invoice',
      textBody: 'Attached is your payment receipt.',
    });
    assert.equal(billing.category, 'billing');

    const rule = createInboundRule({
      ownerId: 'owner-a',
      name: 'Quarantine suspicious',
      conditions: { fromContains: 'evil.test' },
      action: 'quarantine',
    });
    assert.equal(listInboundRulesForOwner('owner-a').length, 1);
    assert.equal(listInboundRulesForOwner('owner-b').length, 0);
    assert.equal(deleteInboundRule('owner-b', String(rule.id)), false);
    assert.equal(deleteInboundRule('owner-a', String(rule.id)), true);
  });

  it('manages automation workflows, A/B splits, suppression guards, and execution logs', () => {
    assert.ok(AUTOMATION_TEMPLATES.length >= 4);
    persistentStore.suppressions.push({
      id: 'sup_wf',
      ownerId: 'owner-a',
      email: 'optout@example.com',
      reason: 'manual_unsubscribe',
      createdAtIso: new Date().toISOString(),
    });

    const wf = createWorkflow({
      ownerId: 'owner-a',
      name: 'Onboarding Flow',
      category: 'drip',
      triggerType: 'user.signed_up',
      abTest: {
        enabled: true,
        splitPctA: 50,
        variantASubject: 'Welcome A',
        variantBSubject: 'Welcome B',
      },
      steps: AUTOMATION_TEMPLATES[0].steps,
    });
    assert.equal(updateWorkflowStatus('owner-a', wf.id, 'active')?.status, 'active');

    const skipped = executeWorkflowTestRun({
      ownerId: 'owner-a',
      workflowId: wf.id,
      recipient: 'optout@example.com',
      mode: 'dry_run',
    });
    assert.equal(skipped.ok, true);
    assert.equal(skipped.log?.status, 'skipped_suppressed');

    const ran = executeWorkflowTestRun({
      ownerId: 'owner-a',
      workflowId: wf.id,
      recipient: 'newuser@example.com',
      mode: 'test',
      recordConversion: true,
    });
    assert.equal(ran.ok, true);
    assert.equal(ran.log?.status, 'completed');
    assert.ok(ran.log?.variant === 'A' || ran.log?.variant === 'B');
    assert.equal(ran.workflow?.stats.conversions, 1);
    assert.equal(listWorkflowExecutionLogs('owner-a', wf.id).length, 2);
  });

  it('evaluates security intelligence posture and tracks tenant-scoped incidents', () => {
    const inc = createSecurityIncident({
      ownerId: 'owner-a',
      category: 'abuse_spike',
      severity: 'high',
      title: 'Burst sending detected',
      detail: 'Traffic jumped 5x above baseline',
      actor: 'sec@varkyro.com',
    });
    const snapA = evaluateSecurityIntelligence('owner-a', false);
    const snapB = evaluateSecurityIntelligence('owner-b', false);
    assert.equal(snapA.metrics.openIncidents, 1);
    assert.equal(snapB.metrics.openIncidents, 0);

    const resolved = updateSecurityIncidentStatus({
      incidentId: inc.id,
      ownerId: 'owner-a',
      isAdmin: false,
      status: 'resolved',
      actor: 'sec@varkyro.com',
    });
    assert.equal(resolved?.status, 'resolved');
    assert.equal(resolved?.timeline.length, 2);
  });

  it('enforces 14 specialist agents, mandatory approval gates on restricted actions, conflict detection, and audit trail', () => {
    const initial = getAgentWorkforceSnapshot('owner-a', true);
    assert.equal(initial.agents.length, 14);
    assert.equal(RESTRICTED_ACTION_CATEGORIES.size, 9);

    const custom = createSpecialistAgent({
      ownerId: 'owner-a',
      actor: 'admin@varkyro.com',
      name: 'DMARC Alignment Specialist',
      department: 'Deliverability',
      specialty: 'DMARC aggregate report review',
    });
    assert.ok(custom.id.startsWith('agt_'));

    const internal = assignAgentTask({
      ownerId: 'owner-a',
      isAdmin: true,
      actor: 'admin@varkyro.com',
      agentId: 'agt_database',
      title: 'Check database durability',
      objective: 'Verify Supabase connectivity',
      actionCategory: 'internal_analysis',
    });
    assert.equal(internal.task?.requiresApproval, false);
    assert.equal(internal.task?.status, 'completed');

    const gated = assignAgentTask({
      ownerId: 'owner-a',
      isAdmin: true,
      actor: 'admin@varkyro.com',
      agentId: 'agt_sre',
      title: 'Deploy production release',
      objective: 'Promote build to production',
      actionCategory: 'deploy_production',
    });
    assert.equal(gated.task?.requiresApproval, true);
    assert.equal(gated.task?.approvalStatus, 'pending');
    assert.equal(gated.task?.status, 'awaiting_approval');
    assert.ok(gated.task!.conflictFlags.length >= 1, 'Expected conflict flag when DB is non-durable during deploy');

    const approved = decideAgentApproval({
      ownerId: 'owner-a',
      isAdmin: true,
      actor: 'admin@varkyro.com',
      taskId: gated.task!.id,
      decision: 'approved',
    });
    assert.equal(approved.task?.approvalStatus, 'approved');
    assert.equal(approved.task?.status, 'completed');

    const after = getAgentWorkforceSnapshot('owner-a', true);
    assert.ok(after.auditLogs.length >= 4);
  });

  it('aggregates enterprise BI analytics, CSV export, safe branding validation, tickets, multi-channel status, and unified snapshot', () => {
    const branding = updateOrganizationBranding({
      ownerId: 'owner-a',
      brandName: 'Acme Mail Ops',
      logoUrl: 'javascript:alert(1)',
      primaryColor: '#111111',
      whiteLabelEnabled: true,
    });
    assert.equal(branding.brandName, 'Acme Mail Ops');
    assert.equal(branding.logoUrl, null, 'Non-HTTPS logo URL must be rejected');

    createSupportTicket({
      ownerId: 'owner-a',
      actorEmail: 'ops@acme.test',
      subject: 'Dedicated IP request',
      priority: 'high',
      message: 'Please provision a dedicated IP in us-east-1.',
    });

    const analytics = getEnterpriseAnalytics({ ownerId: 'owner-a' });
    assert.equal(analytics.cost.evidenceLevel, 'estimated');
    assert.equal(analytics.revenue.evidenceLevel, 'provider_confirmed');
    const csv = exportAnalyticsCsv('owner-a');
    assert.ok(csv.includes('"metric","value","evidence_level"'));

    const channels = getMultiChannelStatus('owner-a');
    assert.equal(channels.channels.length, 4);

    const unified = getUnifiedControlCenterSnapshot('owner-a', true);
    assert.equal(unified.summary.openTickets, 1);
    assert.equal(unified.onboardingSteps.length, 5);
    assert.equal(unified.agents.count, 14);
    assert.equal(unified.developerPlatform.sdks.length, 6);
  });
});
