import crypto from 'node:crypto';
import { persistentStore, persistStoreSoon } from '../store.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { getDatabaseMonitoringSnapshot } from '../db/supabaseClient.ts';
import { getDistributedQueueStatus } from '../workers/distributedQueue.ts';
import { evaluateSecurityIntelligence } from './securityIntelligence.ts';
import { selectBestProviderIntelligence } from './aiEmailIntelligence.ts';

export type RestrictedActionCategory =
  | 'spend_money'
  | 'external_communication'
  | 'publish_public'
  | 'sensitive_prod_setting'
  | 'deploy_production'
  | 'destructive_data'
  | 'sensitive_permission'
  | 'financial_transaction'
  | 'contractual_commitment';

export type AgentActionCategory = 'internal_analysis' | 'internal_recommendation' | RestrictedActionCategory;

export const RESTRICTED_ACTION_CATEGORIES = new Set<string>([
  'spend_money',
  'external_communication',
  'publish_public',
  'sensitive_prod_setting',
  'deploy_production',
  'destructive_data',
  'sensitive_permission',
  'financial_transaction',
  'contractual_commitment',
]);

export interface AiAgentRecord {
  id: string;
  ownerId: string | null;
  name: string;
  department: string;
  specialty: string;
  capabilities: string[];
  status: 'idle' | 'working' | 'awaiting_approval' | 'paused';
  autonomyTier: 'read_only' | 'internal_safe';
  isSystem: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AiAgentTaskRecord {
  id: string;
  ownerId: string | null;
  agentId: string;
  delegatedByAgentId?: string | null;
  title: string;
  objective: string;
  actionCategory: AgentActionCategory;
  requiresApproval: boolean;
  approvalStatus: 'not_required' | 'pending' | 'approved' | 'rejected';
  status: 'queued' | 'in_progress' | 'awaiting_approval' | 'completed' | 'rejected' | 'failed';
  resultSummary?: string;
  findings: Record<string, unknown>;
  conflictFlags: string[];
  requestedBy: string;
  approvedBy?: string | null;
  approvedAtIso?: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AiAgentAuditEntry {
  id: string;
  ownerId: string | null;
  agentId: string;
  taskId?: string | null;
  actor: string;
  action: string;
  detail: string;
  requiresApproval: boolean;
  createdAtIso: string;
}

const DEFAULT_SPECIALIST_AGENTS: Array<{
  id: string;
  name: string;
  department: string;
  specialty: string;
  capabilities: string[];
}> = [
  { id: 'agt_email_infra', name: 'Email Infrastructure Engineer', department: 'Infrastructure', specialty: 'SMTP, DKIM, routing, IP pools, and queue throughput', capabilities: ['smtp_audit', 'dkim_check', 'routing_analysis'] },
  { id: 'agt_deliverability', name: 'Deliverability Optimizer', department: 'Deliverability', specialty: 'SPF/DKIM/DMARC/MTA-STS hygiene, bounce and complaint reduction', capabilities: ['dns_audit', 'reputation_analysis', 'content_scoring'] },
  { id: 'agt_database', name: 'Database Architect', department: 'Data', specialty: 'PostgreSQL/Supabase durability, migrations, indexes, and RLS', capabilities: ['db_health', 'migration_check', 'schema_audit'] },
  { id: 'agt_security_ops', name: 'Security Operations Specialist', department: 'Security', specialty: 'Abuse anomalies, auth failures, tenant isolation, and secret hygiene', capabilities: ['security_posture', 'incident_triage', 'rbac_check'] },
  { id: 'agt_sre', name: 'SRE & Reliability Engineer', department: 'Operations', specialty: 'SLOs, latency percentiles, worker locks, backups, and recovery', capabilities: ['slo_check', 'latency_audit', 'backup_check'] },
  { id: 'agt_billing', name: 'Billing & Payments Analyst', department: 'Finance', specialty: 'Subscriptions, invoices, Razorpay webhook integrity, and plan usage', capabilities: ['billing_audit', 'revenue_summary'] },
  { id: 'agt_support', name: 'Customer Support Coordinator', department: 'Customer Experience', specialty: 'Ticket triage, onboarding guidance, and domain verification help', capabilities: ['ticket_triage', 'onboarding_check'] },
  { id: 'agt_fraud', name: 'Fraud & Abuse Investigator', department: 'Trust & Safety', specialty: 'Sending spikes, OTP brute force, phishing signals, and quarantines', capabilities: ['abuse_scan', 'phishing_check'] },
  { id: 'agt_performance', name: 'Performance Optimizer', department: 'Engineering', specialty: 'p50/p95/p99 latency, queue backlog, and provider speed ranking', capabilities: ['latency_profiling', 'provider_benchmark'] },
  { id: 'agt_incident', name: 'Incident Response Commander', department: 'Operations', specialty: 'Open incident timelines, escalation coordination, and postmortems', capabilities: ['incident_summary', 'timeline_review'] },
  { id: 'agt_api_sdk', name: 'API & SDK Engineer', department: 'Developer Experience', specialty: 'API errors, webhook retries, request logs, and SDK parity', capabilities: ['api_error_scan', 'webhook_audit'] },
  { id: 'agt_cost', name: 'Infrastructure Cost Optimizer', department: 'Finance', specialty: 'Provider cost tier ranking and volume utilization efficiency', capabilities: ['cost_analysis', 'provider_efficiency'] },
  { id: 'agt_analytics', name: 'Analytics & Reporting Specialist', department: 'BI', specialty: 'Delivery/bounce trends, cohort growth, and executive digests', capabilities: ['kpi_digest', 'trend_analysis'] },
  { id: 'agt_compliance', name: 'Compliance Monitor', department: 'Governance', specialty: 'Consent records, suppression enforcement, residency rules, and audit trails', capabilities: ['consent_check', 'residency_audit'] },
];

function appendAgentAudit(entry: Omit<AiAgentAuditEntry, 'id' | 'createdAtIso'>): void {
  const row: AiAgentAuditEntry = {
    ...entry,
    id: `agtaud_${crypto.randomUUID().slice(0, 12)}`,
    createdAtIso: new Date().toISOString(),
  };
  persistentStore.aiAgentAuditLogs.unshift(row as unknown as Record<string, unknown>);
  if (persistentStore.aiAgentAuditLogs.length > 500) {
    persistentStore.aiAgentAuditLogs.length = 500;
  }
}

export function ensureSystemAgentsSeeded(): AiAgentRecord[] {
  const nowIso = new Date().toISOString();
  let changed = false;
  for (const spec of DEFAULT_SPECIALIST_AGENTS) {
    if (!persistentStore.aiAgents.some((a) => a.id === spec.id)) {
      const record: AiAgentRecord = {
        id: spec.id,
        ownerId: null,
        name: spec.name,
        department: spec.department,
        specialty: spec.specialty,
        capabilities: spec.capabilities,
        status: 'idle',
        autonomyTier: 'internal_safe',
        isSystem: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      persistentStore.aiAgents.push(record as unknown as Record<string, unknown>);
      changed = true;
    }
  }
  if (changed) persistStoreSoon();
  return persistentStore.aiAgents as unknown as AiAgentRecord[];
}

export function listAgents(ownerId: string, isAdmin = false): AiAgentRecord[] {
  ensureSystemAgentsSeeded();
  return (persistentStore.aiAgents as unknown as AiAgentRecord[]).filter(
    (a) => a.isSystem || isAdmin || a.ownerId === ownerId
  );
}

export function createSpecialistAgent(params: {
  ownerId: string;
  actor: string;
  name: string;
  department: string;
  specialty: string;
  capabilities?: string[];
}): AiAgentRecord {
  ensureSystemAgentsSeeded();
  const nowIso = new Date().toISOString();
  const agent: AiAgentRecord = {
    id: `agt_${crypto.randomUUID().slice(0, 10)}`,
    ownerId: params.ownerId,
    name: params.name.trim(),
    department: params.department.trim() || 'Operations',
    specialty: params.specialty.trim(),
    capabilities: Array.isArray(params.capabilities) && params.capabilities.length > 0
      ? params.capabilities.map((c) => String(c).trim()).filter(Boolean)
      : ['internal_analysis'],
    status: 'idle',
    autonomyTier: 'internal_safe',
    isSystem: false,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
  persistentStore.aiAgents.push(agent as unknown as Record<string, unknown>);
  appendAgentAudit({
    ownerId: params.ownerId,
    agentId: agent.id,
    actor: params.actor,
    action: 'agent.created',
    detail: `Created specialist agent "${agent.name}" in ${agent.department}`,
    requiresApproval: false,
  });
  persistStoreSoon();
  return agent;
}

function runInternalInvestigation(agent: AiAgentRecord, ownerId: string, isAdmin: boolean): {
  summary: string;
  findings: Record<string, unknown>;
} {
  const obs = getObservabilitySnapshot();
  const db = getDatabaseMonitoringSnapshot();
  const queue = getDistributedQueueStatus();
  const sec = evaluateSecurityIntelligence(ownerId, isAdmin);
  const prov = selectBestProviderIntelligence(ownerId);

  const domains = persistentStore.domains.filter((d) => isAdmin || d.ownerId === ownerId);
  const verifiedDomains = domains.filter((d) => d.status === 'verified').length;
  const openTickets = persistentStore.supportTickets.filter(
    (t) => (isAdmin || t.ownerId === ownerId) && t.status !== 'resolved' && t.status !== 'closed'
  ).length;
  const suppressions = persistentStore.suppressions.filter((s) => isAdmin || s.ownerId === ownerId).length;
  const payments = persistentStore.billingPaymentsStore.filter((p) => isAdmin || p.ownerId === ownerId);

  switch (agent.id) {
    case 'agt_database':
      return {
        summary: `Database durability check: ${db.durable ? 'durable PostgreSQL connected' : `state=${db.state} (live Postgres credentials required for durability)`}.`,
        findings: { state: db.state, durable: db.durable, latencyMs: db.latencyMs },
      };
    case 'agt_security_ops':
    case 'agt_fraud':
      return {
        summary: `Security posture is ${sec.overallPosture} (risk ${sec.riskScore}/100) with ${sec.alerts.length} active alert(s) and ${sec.metrics.openIncidents} open incident(s).`,
        findings: { posture: sec.overallPosture, riskScore: sec.riskScore, metrics: sec.metrics },
      };
    case 'agt_deliverability':
      return {
        summary: `${verifiedDomains}/${domains.length} registered domain(s) verified; bounce rate ${sec.metrics.bounceRatePct}%.`,
        findings: { totalDomains: domains.length, verifiedDomains, bounceRatePct: sec.metrics.bounceRatePct },
      };
    case 'agt_sre':
    case 'agt_performance':
      return {
        summary: `Observed p50=${obs.latencyMs.p50}ms, p95=${obs.latencyMs.p95}ms, p99=${obs.latencyMs.p99}ms across ${obs.totalRequestsObserved} tracked request(s).`,
        findings: { latencyMs: obs.latencyMs, requestsTotal: obs.totalRequestsObserved, queue },
      };
    case 'agt_email_infra':
    case 'agt_cost':
      return {
        summary: `Top email provider candidate: ${prov.providerId} (${prov.evidenceLevel}). Queue mode: ${queue.mode}.`,
        findings: { recommendedProvider: prov.providerId, evidenceLevel: prov.evidenceLevel, queueMode: queue.mode },
      };
    case 'agt_billing':
      return {
        summary: `Recorded ${payments.length} billing payment(s) across scoped workspace.`,
        findings: { paymentCount: payments.length },
      };
    case 'agt_support':
      return {
        summary: `${openTickets} open support ticket(s) awaiting resolution.`,
        findings: { openTickets },
      };
    case 'agt_compliance':
      return {
        summary: `Compliance guard active with ${suppressions} suppression record(s) and audited consent checks.`,
        findings: { suppressions, rbacEnforced: sec.controls.rbacEnforced },
      };
    default:
      return {
        summary: `Completed read-only operational check across ${domains.length} domain(s), ${obs.totalRequestsObserved} request(s), and security posture ${sec.overallPosture}.`,
        findings: { domains: domains.length, requestsTotal: obs.totalRequestsObserved, securityPosture: sec.overallPosture },
      };
  }
}

export function detectCrossAgentConflicts(tasks: AiAgentTaskRecord[]): string[] {
  const conflicts: string[] = [];
  const hasHighRiskSec = tasks.some(
    (t) =>
      (t.agentId === 'agt_security_ops' || t.agentId === 'agt_fraud') &&
      Number((t.findings as { riskScore?: number }).riskScore ?? 0) >= 60
  );
  const hasScaleUpRequest = tasks.some(
    (t) => /scale|increase volume|bulk|campaign/i.test(`${t.title} ${t.objective}`)
  );
  if (hasHighRiskSec && hasScaleUpRequest) {
    conflicts.push(
      'CONFLICT: Security/Fraud flagged elevated risk (>=60) while another task proposes scaling sending volume. Human review recommended.'
    );
  }
  const hasNonDurableDb = tasks.some(
    (t) => t.agentId === 'agt_database' && (t.findings as { durable?: boolean }).durable === false
  );
  const hasProdDeploy = tasks.some((t) => t.actionCategory === 'deploy_production');
  if (hasNonDurableDb && hasProdDeploy) {
    conflicts.push(
      'CONFLICT: Database agent reports non-durable DB connectivity while a deployment task is queued. Connect Supabase before deploying.'
    );
  }
  return conflicts;
}

export function assignAgentTask(params: {
  ownerId: string;
  isAdmin: boolean;
  actor: string;
  agentId: string;
  title: string;
  objective: string;
  actionCategory?: AgentActionCategory;
  delegatedByAgentId?: string;
}): { ok: boolean; error?: string; task?: AiAgentTaskRecord } {
  ensureSystemAgentsSeeded();
  const agent = listAgents(params.ownerId, params.isAdmin).find((a) => a.id === params.agentId);
  if (!agent) return { ok: false, error: 'Agent not found.' };

  const category: AgentActionCategory = params.actionCategory || 'internal_analysis';
  const requiresApproval = RESTRICTED_ACTION_CATEGORIES.has(category);
  const nowIso = new Date().toISOString();

  const task: AiAgentTaskRecord = {
    id: `agttsk_${crypto.randomUUID().slice(0, 12)}`,
    ownerId: params.ownerId,
    agentId: agent.id,
    delegatedByAgentId: params.delegatedByAgentId || null,
    title: params.title.trim(),
    objective: params.objective.trim(),
    actionCategory: category,
    requiresApproval,
    approvalStatus: requiresApproval ? 'pending' : 'not_required',
    status: requiresApproval ? 'awaiting_approval' : 'completed',
    findings: {},
    conflictFlags: [],
    requestedBy: params.actor,
    approvedBy: null,
    approvedAtIso: null,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  if (requiresApproval) {
    agent.status = 'awaiting_approval';
    agent.updatedAtIso = nowIso;
    task.resultSummary = `Paused at mandatory approval gate (${category}). Explicit human approval is required before execution.`;
    appendAgentAudit({
      ownerId: params.ownerId,
      agentId: agent.id,
      taskId: task.id,
      actor: params.actor,
      action: 'task.approval_required',
      detail: `Blocked restricted action "${category}" for task "${task.title}" pending human approval.`,
      requiresApproval: true,
    });
  } else {
    const result = runInternalInvestigation(agent, params.ownerId, params.isAdmin);
    task.resultSummary = result.summary;
    task.findings = result.findings;
    agent.status = 'idle';
    agent.updatedAtIso = nowIso;
    appendAgentAudit({
      ownerId: params.ownerId,
      agentId: agent.id,
      taskId: task.id,
      actor: params.actor,
      action: 'task.completed_internal',
      detail: `${agent.name} completed "${task.title}": ${result.summary}`,
      requiresApproval: false,
    });
  }

  persistentStore.aiAgentTasks.unshift(task as unknown as Record<string, unknown>);
  if (persistentStore.aiAgentTasks.length > 500) {
    persistentStore.aiAgentTasks.length = 500;
  }

  // Recompute conflict flags against recent tasks
  const recent = persistentStore.aiAgentTasks.slice(0, 20) as unknown as AiAgentTaskRecord[];
  task.conflictFlags = detectCrossAgentConflicts(recent);
  persistStoreSoon();
  return { ok: true, task };
}

export function decideAgentApproval(params: {
  ownerId: string;
  isAdmin: boolean;
  actor: string;
  taskId: string;
  decision: 'approved' | 'rejected';
  note?: string;
}): { ok: boolean; error?: string; task?: AiAgentTaskRecord } {
  const task = persistentStore.aiAgentTasks.find(
    (t) => t.id === params.taskId && (params.isAdmin || t.ownerId === params.ownerId)
  ) as unknown as AiAgentTaskRecord | undefined;
  if (!task) return { ok: false, error: 'Agent task not found.' };
  if (!task.requiresApproval || task.approvalStatus !== 'pending') {
    return { ok: false, error: 'Task is not pending approval.' };
  }

  const nowIso = new Date().toISOString();
  task.approvalStatus = params.decision;
  task.status = params.decision === 'approved' ? 'completed' : 'rejected';
  task.approvedBy = params.actor;
  task.approvedAtIso = nowIso;
  task.updatedAtIso = nowIso;
  task.resultSummary =
    params.decision === 'approved'
      ? `Approved by ${params.actor}. Safe execution recorded (note: external live actions remain manual until live provider credentials/approval are invoked).${params.note ? ` Note: ${params.note}` : ''}`
      : `Rejected by ${params.actor}.${params.note ? ` Reason: ${params.note}` : ''}`;

  const agent = persistentStore.aiAgents.find((a) => a.id === task.agentId) as unknown as AiAgentRecord | undefined;
  if (agent) {
    agent.status = 'idle';
    agent.updatedAtIso = nowIso;
  }

  appendAgentAudit({
    ownerId: task.ownerId,
    agentId: task.agentId,
    taskId: task.id,
    actor: params.actor,
    action: params.decision === 'approved' ? 'task.approved' : 'task.rejected',
    detail: `${params.actor} ${params.decision} "${task.title}" (${task.actionCategory}).`,
    requiresApproval: true,
  });

  persistStoreSoon();
  return { ok: true, task };
}

export function getAgentWorkforceSnapshot(ownerId: string, isAdmin = false) {
  const agents = listAgents(ownerId, isAdmin);
  const tasks = (persistentStore.aiAgentTasks as unknown as AiAgentTaskRecord[])
    .filter((t) => isAdmin || t.ownerId === ownerId)
    .slice(0, 60);
  const auditLogs = (persistentStore.aiAgentAuditLogs as unknown as AiAgentAuditEntry[])
    .filter((l) => isAdmin || l.ownerId === ownerId)
    .slice(0, 60);
  const pendingApprovals = tasks.filter((t) => t.approvalStatus === 'pending');
  const conflicts = detectCrossAgentConflicts(tasks);

  return {
    agents,
    tasks,
    pendingApprovals,
    conflicts,
    auditLogs,
    restrictedCategories: Array.from(RESTRICTED_ACTION_CATEGORIES),
  };
}
