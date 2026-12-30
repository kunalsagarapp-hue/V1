import crypto from 'node:crypto';
import { persistentStore, persistStoreSoon } from '../store.ts';

export type WorkflowCategory =
  | 'drip'
  | 'behavioral'
  | 'scheduled'
  | 'event'
  | 'journey'
  | 'lifecycle'
  | 'followup';

export type WorkflowStatus = 'draft' | 'active' | 'paused' | 'archived';

export interface WorkflowStep {
  id: string;
  type: 'send_email' | 'delay' | 'if_else' | 'ab_split' | 'webhook' | 'add_suppression' | 'tag_contact';
  label: string;
  config: Record<string, unknown>;
}

export interface AutomationWorkflowRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  category: WorkflowCategory;
  status: WorkflowStatus;
  triggerType: string;
  triggerConfig: Record<string, unknown>;
  steps: WorkflowStep[];
  abTest?: { enabled: boolean; splitPctA: number; variantASubject: string; variantBSubject: string } | null;
  segmentFilter: { segment?: string; tag?: string };
  respectSuppressions: boolean;
  stats: {
    enrolled: number;
    executed: number;
    skippedSuppressed: number;
    conversions: number;
    failures: number;
  };
  version?: number;
  versionHistory?: Array<{
    version: number;
    name: string;
    steps: WorkflowStep[];
    abTest?: { enabled: boolean; splitPctA: number; variantASubject: string; variantBSubject: string } | null;
    updatedAtIso: string;
  }>;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AutomationExecutionLogRecord {
  id: string;
  ownerId: string;
  workflowId: string;
  recipient: string | null;
  mode: 'live' | 'test' | 'dry_run';
  status: 'completed' | 'skipped_suppressed' | 'failed' | 'paused';
  variant: 'A' | 'B' | null;
  stepResults: Array<{ stepId: string; label: string; type: string; outcome: string }>;
  conversionRecorded: boolean;
  errorMessage?: string;
  executedAtIso: string;
}

export const AUTOMATION_TEMPLATES: Array<{
  id: string;
  name: string;
  category: WorkflowCategory;
  description: string;
  triggerType: string;
  steps: WorkflowStep[];
}> = [
  {
    id: 'tpl_onboarding_drip',
    name: '3-Step Onboarding Drip',
    category: 'drip',
    description: 'Welcomes new users, checks first API call after 24h, and sends a setup follow-up if inactive.',
    triggerType: 'user.signed_up',
    steps: [
      { id: 's1', type: 'send_email', label: 'Welcome email', config: { subject: 'Welcome to Varkyro' } },
      { id: 's2', type: 'delay', label: 'Wait 24 hours', config: { hours: 24 } },
      { id: 's3', type: 'if_else', label: 'First API call completed?', config: { condition: 'has_api_activity' } },
      { id: 's4', type: 'send_email', label: 'Quickstart guide follow-up', config: { subject: 'Send your first email in 2 minutes' } },
    ],
  },
  {
    id: 'tpl_bounce_guard',
    name: 'Automatic Bounce Suppression Guard',
    category: 'event',
    description: 'Automatically adds hard-bounced addresses to the workspace suppression list and fires a webhook alert.',
    triggerType: 'email.bounced',
    steps: [
      { id: 's1', type: 'add_suppression', label: 'Suppress hard-bounced recipient', config: { reason: 'hard_bounce' } },
      { id: 's2', type: 'webhook', label: 'Notify ops webhook', config: { event: 'email.bounced.suppressed' } },
    ],
  },
  {
    id: 'tpl_ab_subject',
    name: 'A/B Subject Line Test Campaign',
    category: 'scheduled',
    description: 'Splits eligible contacts deterministically across Variant A and Variant B to measure conversion rate.',
    triggerType: 'schedule.cron',
    steps: [
      { id: 's1', type: 'ab_split', label: '50/50 Subject Split', config: { splitPctA: 50 } },
      { id: 's2', type: 'send_email', label: 'Dispatch variant email', config: { useAbSubject: true } },
    ],
  },
  {
    id: 'tpl_winback_journey',
    name: 'Customer Lifecycle Re-Engagement',
    category: 'lifecycle',
    description: 'Re-engages inactive customers with conditional branching and suppression safety.',
    triggerType: 'contact.inactive_30d',
    steps: [
      { id: 's1', type: 'send_email', label: 'Check-in note', config: { subject: 'Need help with your sending setup?' } },
      { id: 's2', type: 'delay', label: 'Wait 72 hours', config: { hours: 72 } },
      { id: 's3', type: 'tag_contact', label: 'Tag lifecycle stage', config: { tag: 'reengagement_attempted' } },
    ],
  },
];

export function listWorkflows(ownerId: string): AutomationWorkflowRecord[] {
  return persistentStore.automationWorkflows
    .filter((w) => w.ownerId === ownerId)
    .sort((a, b) => String(b.updatedAtIso).localeCompare(String(a.updatedAtIso))) as unknown as AutomationWorkflowRecord[];
}

export function listWorkflowExecutionLogs(
  ownerId: string,
  workflowId?: string,
  limit = 50
): AutomationExecutionLogRecord[] {
  return persistentStore.automationExecutionLogs
    .filter((l) => l.ownerId === ownerId && (!workflowId || l.workflowId === workflowId))
    .slice(0, Math.max(1, Math.min(limit, 200))) as unknown as AutomationExecutionLogRecord[];
}

export function createWorkflow(params: {
  ownerId: string;
  name: string;
  description?: string;
  category?: WorkflowCategory;
  triggerType?: string;
  triggerConfig?: Record<string, unknown>;
  steps?: WorkflowStep[];
  abTest?: { enabled: boolean; splitPctA: number; variantASubject: string; variantBSubject: string } | null;
  segmentFilter?: { segment?: string; tag?: string };
  respectSuppressions?: boolean;
}): AutomationWorkflowRecord {
  const nowIso = new Date().toISOString();
  const validCategories = new Set<WorkflowCategory>([
    'drip', 'behavioral', 'scheduled', 'event', 'journey', 'lifecycle', 'followup',
  ]);
  const category = params.category && validCategories.has(params.category) ? params.category : 'lifecycle';
  const workflow: AutomationWorkflowRecord = {
    id: `wf_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    name: params.name.trim(),
    description: (params.description || '').trim(),
    category,
    status: 'draft',
    triggerType: (params.triggerType || 'event').trim(),
    triggerConfig: params.triggerConfig || {},
    steps: Array.isArray(params.steps) && params.steps.length > 0
      ? params.steps
      : [
          { id: 's1', type: 'send_email', label: 'Primary email step', config: { subject: params.name.trim() } },
        ],
    abTest: params.abTest || null,
    segmentFilter: params.segmentFilter || {},
    respectSuppressions: params.respectSuppressions !== false,
    version: 1,
    versionHistory: [],
    stats: { enrolled: 0, executed: 0, skippedSuppressed: 0, conversions: 0, failures: 0 },
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.automationWorkflows.unshift(workflow as unknown as Record<string, unknown>);
  persistStoreSoon();
  return workflow;
}

export function updateWorkflow(params: {
  ownerId: string;
  workflowId: string;
  name?: string;
  description?: string;
  steps?: WorkflowStep[];
  abTest?: { enabled: boolean; splitPctA: number; variantASubject: string; variantBSubject: string } | null;
  segmentFilter?: { segment?: string; tag?: string };
  respectSuppressions?: boolean;
}): AutomationWorkflowRecord | null {
  const wf = persistentStore.automationWorkflows.find(
    (w) => w.ownerId === params.ownerId && w.id === params.workflowId
  ) as unknown as AutomationWorkflowRecord | undefined;
  if (!wf) return null;

  const currentVersion = wf.version ?? 1;
  const history = Array.isArray(wf.versionHistory) ? [...wf.versionHistory] : [];
  history.unshift({
    version: currentVersion,
    name: wf.name,
    steps: JSON.parse(JSON.stringify(wf.steps)) as WorkflowStep[],
    abTest: wf.abTest ? JSON.parse(JSON.stringify(wf.abTest)) : null,
    updatedAtIso: wf.updatedAtIso,
  });
  wf.versionHistory = history.slice(0, 20);
  wf.version = currentVersion + 1;

  if (typeof params.name === 'string' && params.name.trim()) wf.name = params.name.trim().slice(0, 140);
  if (typeof params.description === 'string') wf.description = params.description.trim().slice(0, 500);
  if (Array.isArray(params.steps) && params.steps.length > 0) wf.steps = params.steps;
  if (params.abTest !== undefined) wf.abTest = params.abTest;
  if (params.segmentFilter && typeof params.segmentFilter === 'object') wf.segmentFilter = params.segmentFilter;
  if (typeof params.respectSuppressions === 'boolean') wf.respectSuppressions = params.respectSuppressions;
  wf.updatedAtIso = new Date().toISOString();
  persistStoreSoon();
  return wf;
}

export function updateWorkflowStatus(
  ownerId: string,
  workflowId: string,
  status: WorkflowStatus
): AutomationWorkflowRecord | null {
  const found = persistentStore.automationWorkflows.find(
    (w) => w.ownerId === ownerId && w.id === workflowId
  ) as unknown as AutomationWorkflowRecord | undefined;
  if (!found) return null;
  found.status = status;
  found.updatedAtIso = new Date().toISOString();
  persistStoreSoon();
  return found;
}

export function deleteWorkflow(ownerId: string, workflowId: string): boolean {
  const idx = persistentStore.automationWorkflows.findIndex(
    (w) => w.ownerId === ownerId && w.id === workflowId
  );
  if (idx === -1) return false;
  persistentStore.automationWorkflows.splice(idx, 1);
  persistStoreSoon();
  return true;
}

export function evaluateSegmentMatchCount(ownerId: string, segmentFilter?: { segment?: string; tag?: string }): number {
  const contacts = persistentStore.contacts.filter((c) => c.ownerId === ownerId);
  if (!segmentFilter?.segment && !segmentFilter?.tag) return contacts.length;
  return contacts.filter((c) => {
    const cRec = c as unknown as { segment?: string; tags?: string[] };
    const segMatch = !segmentFilter.segment || cRec.segment === segmentFilter.segment;
    const tagMatch = !segmentFilter.tag || (Array.isArray(cRec.tags) && cRec.tags.includes(segmentFilter.tag));
    return segMatch && tagMatch;
  }).length;
}

export function executeWorkflowTestRun(params: {
  ownerId: string;
  workflowId: string;
  recipient?: string;
  mode?: 'test' | 'dry_run';
  recordConversion?: boolean;
}): { ok: boolean; error?: string; log?: AutomationExecutionLogRecord; workflow?: AutomationWorkflowRecord } {
  const wf = persistentStore.automationWorkflows.find(
    (w) => w.ownerId === params.ownerId && w.id === params.workflowId
  ) as unknown as AutomationWorkflowRecord | undefined;
  if (!wf) return { ok: false, error: 'Workflow not found.' };

  const recipient = (params.recipient || '').trim().toLowerCase() || null;
  const mode = params.mode === 'dry_run' ? 'dry_run' : 'test';
  const nowIso = new Date().toISOString();

  const isSuppressed =
    wf.respectSuppressions &&
    recipient !== null &&
    persistentStore.suppressions.some(
      (s) => s.ownerId === params.ownerId && s.email.toLowerCase() === recipient
    );

  let variant: 'A' | 'B' | null = null;
  if (wf.abTest?.enabled) {
    const seed = `${wf.id}:${recipient || 'sample'}`;
    const bucket = crypto.createHash('sha256').update(seed).digest()[0] % 100;
    variant = bucket < Math.max(1, Math.min(99, wf.abTest.splitPctA || 50)) ? 'A' : 'B';
  }

  wf.stats.enrolled += 1;

  if (isSuppressed) {
    wf.stats.skippedSuppressed += 1;
    wf.updatedAtIso = nowIso;
    const log: AutomationExecutionLogRecord = {
      id: `wflog_${crypto.randomUUID().slice(0, 12)}`,
      ownerId: params.ownerId,
      workflowId: wf.id,
      recipient,
      mode,
      status: 'skipped_suppressed',
      variant,
      stepResults: [{ stepId: 'guard', label: 'Suppression safety check', type: 'guard', outcome: 'skipped_suppressed_recipient' }],
      conversionRecorded: false,
      executedAtIso: nowIso,
    };
    persistentStore.automationExecutionLogs.unshift(log as unknown as Record<string, unknown>);
    persistStoreSoon();
    return { ok: true, log, workflow: wf };
  }

  const stepResults = wf.steps.map((step) => {
    if (step.type === 'ab_split') {
      return { stepId: step.id, label: step.label, type: step.type, outcome: `assigned_variant_${variant || 'A'}` };
    }
    if (step.type === 'delay') {
      return { stepId: step.id, label: step.label, type: step.type, outcome: `scheduled_wait_simulated_${mode}` };
    }
    if (step.type === 'send_email') {
      return { stepId: step.id, label: step.label, type: step.type, outcome: `validated_dry_run_no_external_send` };
    }
    return { stepId: step.id, label: step.label, type: step.type, outcome: `evaluated_${mode}` };
  });

  wf.stats.executed += 1;
  const conversionRecorded = Boolean(params.recordConversion);
  if (conversionRecorded) wf.stats.conversions += 1;
  wf.updatedAtIso = nowIso;

  const log: AutomationExecutionLogRecord = {
    id: `wflog_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    workflowId: wf.id,
    recipient,
    mode,
    status: 'completed',
    variant,
    stepResults,
    conversionRecorded,
    executedAtIso: nowIso,
  };
  persistentStore.automationExecutionLogs.unshift(log as unknown as Record<string, unknown>);
  if (persistentStore.automationExecutionLogs.length > 500) {
    persistentStore.automationExecutionLogs.length = 500;
  }
  persistStoreSoon();
  return { ok: true, log, workflow: wf };
}

export function replayWorkflowRun(params: {
  ownerId: string;
  workflowId: string;
  logId: string;
}): { ok: boolean; error?: string; log?: AutomationExecutionLogRecord; workflow?: AutomationWorkflowRecord } {
  const prev = persistentStore.automationExecutionLogs.find(
    (l) => l.ownerId === params.ownerId && l.workflowId === params.workflowId && l.id === params.logId
  ) as unknown as AutomationExecutionLogRecord | undefined;
  if (!prev) return { ok: false, error: 'Workflow execution log not found.' };

  return executeWorkflowTestRun({
    ownerId: params.ownerId,
    workflowId: params.workflowId,
    recipient: prev.recipient || undefined,
    mode: prev.mode === 'dry_run' ? 'dry_run' : 'test',
    recordConversion: false,
  });
}
