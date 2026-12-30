-- 012_enterprise_intelligence_automation_agents.sql
-- Additive, backward-compatible migration for Varkyro Enterprise Power-Up.
-- Preserves all existing tables, customer records, and UUID profiles.id identity model.
-- Never drops, resets, or modifies existing customer data.

-- 1. Automation Workflows & Execution Logs
CREATE TABLE IF NOT EXISTS public.automation_workflows (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'lifecycle'
    CHECK (category IN ('drip', 'behavioral', 'scheduled', 'event', 'journey', 'lifecycle', 'followup')),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  trigger_type TEXT NOT NULL DEFAULT 'event',
  trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  ab_test JSONB,
  segment_filter JSONB NOT NULL DEFAULT '{}'::jsonb,
  respect_suppressions BOOLEAN NOT NULL DEFAULT true,
  stats JSONB NOT NULL DEFAULT '{"enrolled":0,"executed":0,"skippedSuppressed":0,"conversions":0,"failures":0}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_workflows_owner_status
  ON public.automation_workflows (owner_id, status, updated_at DESC);

ALTER TABLE public.automation_workflows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_workflows_owner_select" ON public.automation_workflows;
CREATE POLICY "automation_workflows_owner_select"
  ON public.automation_workflows FOR SELECT
  USING (auth.uid() = owner_id);

DROP POLICY IF EXISTS "automation_workflows_owner_insert" ON public.automation_workflows;
CREATE POLICY "automation_workflows_owner_insert"
  ON public.automation_workflows FOR INSERT
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "automation_workflows_owner_update" ON public.automation_workflows;
CREATE POLICY "automation_workflows_owner_update"
  ON public.automation_workflows FOR UPDATE
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.automation_execution_logs (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  workflow_id TEXT NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  recipient TEXT,
  mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('live', 'test', 'dry_run')),
  status TEXT NOT NULL CHECK (status IN ('completed', 'skipped_suppressed', 'failed', 'paused')),
  variant TEXT,
  step_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  conversion_recorded BOOLEAN NOT NULL DEFAULT false,
  error_message TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_exec_logs_workflow
  ON public.automation_execution_logs (owner_id, workflow_id, executed_at DESC);

ALTER TABLE public.automation_execution_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "automation_exec_logs_owner_select" ON public.automation_execution_logs;
CREATE POLICY "automation_exec_logs_owner_select"
  ON public.automation_execution_logs FOR SELECT
  USING (auth.uid() = owner_id);

-- 2. AI Email Intelligence Analysis History
CREATE TABLE IF NOT EXISTS public.email_intelligence_reports (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL DEFAULT '',
  from_domain TEXT,
  deliverability_score INTEGER NOT NULL CHECK (deliverability_score BETWEEN 0 AND 100),
  spam_risk_score INTEGER NOT NULL CHECK (spam_risk_score BETWEEN 0 AND 100),
  bounce_risk_score INTEGER NOT NULL CHECK (bounce_risk_score BETWEEN 0 AND 100),
  content_quality_score INTEGER NOT NULL CHECK (content_quality_score BETWEEN 0 AND 100),
  evidence_level TEXT NOT NULL DEFAULT 'calculated'
    CHECK (evidence_level IN ('estimated', 'calculated', 'provider_confirmed')),
  findings JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommendations JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_intel_owner_created
  ON public.email_intelligence_reports (owner_id, created_at DESC);

ALTER TABLE public.email_intelligence_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "email_intel_owner_select" ON public.email_intelligence_reports;
CREATE POLICY "email_intel_owner_select"
  ON public.email_intelligence_reports FOR SELECT
  USING (auth.uid() = owner_id);

-- 3. Security Incidents & Intelligence Alerts
CREATE TABLE IF NOT EXISTS public.security_incidents (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'investigating', 'mitigated', 'resolved')),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  source_ip TEXT,
  affected_resource TEXT,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  timeline JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_incidents_owner_status
  ON public.security_incidents (owner_id, status, severity, created_at DESC);

ALTER TABLE public.security_incidents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "security_incidents_owner_select" ON public.security_incidents;
CREATE POLICY "security_incidents_owner_select"
  ON public.security_incidents FOR SELECT
  USING (auth.uid() = owner_id);

-- 4. Inbound Routing & Threat Rules
CREATE TABLE IF NOT EXISTS public.inbound_rules (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 100,
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  action TEXT NOT NULL CHECK (action IN ('deliver_inbox', 'quarantine', 'tag_category', 'route_folder', 'forward_webhook', 'reject')),
  action_target TEXT,
  match_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inbound_rules_owner_priority
  ON public.inbound_rules (owner_id, enabled, priority ASC);

ALTER TABLE public.inbound_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inbound_rules_owner_select" ON public.inbound_rules;
CREATE POLICY "inbound_rules_owner_select"
  ON public.inbound_rules FOR SELECT
  USING (auth.uid() = owner_id);

-- 5. Enterprise Organization Branding, Onboarding & Support Tickets
CREATE TABLE IF NOT EXISTS public.organization_branding (
  owner_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  brand_name TEXT NOT NULL DEFAULT 'Varkyro',
  logo_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#09090B',
  custom_dashboard_domain TEXT,
  white_label_enabled BOOLEAN NOT NULL DEFAULT false,
  support_email TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.organization_branding ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_branding_owner_select" ON public.organization_branding;
CREATE POLICY "org_branding_owner_select"
  ON public.organization_branding FOR SELECT
  USING (auth.uid() = owner_id);

CREATE TABLE IF NOT EXISTS public.support_tickets (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_owner_status
  ON public.support_tickets (owner_id, status, updated_at DESC);

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "support_tickets_owner_select" ON public.support_tickets;
CREATE POLICY "support_tickets_owner_select"
  ON public.support_tickets FOR SELECT
  USING (auth.uid() = owner_id);

-- 6. AI Agent Workforce, Tasks, Approval Gates & Audit Trail
CREATE TABLE IF NOT EXISTS public.ai_agents (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  specialty TEXT NOT NULL,
  capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'working', 'awaiting_approval', 'paused')),
  autonomy_tier TEXT NOT NULL DEFAULT 'internal_safe' CHECK (autonomy_tier IN ('read_only', 'internal_safe')),
  is_system BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_agents_deny_anon" ON public.ai_agents;
CREATE POLICY "ai_agents_deny_anon"
  ON public.ai_agents FOR ALL
  USING (false);

CREATE TABLE IF NOT EXISTS public.ai_agent_tasks (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  delegated_by_agent_id TEXT,
  title TEXT NOT NULL,
  objective TEXT NOT NULL,
  action_category TEXT NOT NULL DEFAULT 'internal_analysis',
  requires_approval BOOLEAN NOT NULL DEFAULT false,
  approval_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (approval_status IN ('not_required', 'pending', 'approved', 'rejected')),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'in_progress', 'awaiting_approval', 'completed', 'rejected', 'failed')),
  result_summary TEXT,
  findings JSONB NOT NULL DEFAULT '{}'::jsonb,
  conflict_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_by TEXT NOT NULL,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_tasks_status
  ON public.ai_agent_tasks (status, approval_status, created_at DESC);

ALTER TABLE public.ai_agent_tasks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_agent_tasks_deny_anon" ON public.ai_agent_tasks;
CREATE POLICY "ai_agent_tasks_deny_anon"
  ON public.ai_agent_tasks FOR ALL
  USING (false);

CREATE TABLE IF NOT EXISTS public.ai_agent_audit_logs (
  id TEXT PRIMARY KEY,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL,
  task_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL,
  requires_approval BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_audit_created
  ON public.ai_agent_audit_logs (created_at DESC);

ALTER TABLE public.ai_agent_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ai_agent_audit_deny_anon" ON public.ai_agent_audit_logs;
CREATE POLICY "ai_agent_audit_deny_anon"
  ON public.ai_agent_audit_logs FOR ALL
  USING (false);

-- 7. SRE Service-Level Objectives (SLO) & Recovery Verification Logs
CREATE TABLE IF NOT EXISTS public.sre_slos (
  id TEXT PRIMARY KEY,
  service_name TEXT NOT NULL,
  metric_name TEXT NOT NULL,
  target_pct NUMERIC(6,3) NOT NULL DEFAULT 99.900,
  window_days INTEGER NOT NULL DEFAULT 30,
  current_pct NUMERIC(6,3),
  status TEXT NOT NULL DEFAULT 'no_data' CHECK (status IN ('healthy', 'at_risk', 'breached', 'no_data')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.sre_slos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sre_slos_deny_anon" ON public.sre_slos;
CREATE POLICY "sre_slos_deny_anon"
  ON public.sre_slos FOR ALL
  USING (false);

-- 8. Multi-Channel Push Subscriptions & Unified Dispatch Log
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id TEXT PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint_url TEXT NOT NULL,
  channel_label TEXT NOT NULL DEFAULT 'web_push',
  opted_in BOOLEAN NOT NULL DEFAULT true,
  consent_source TEXT NOT NULL DEFAULT 'dashboard',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "push_subscriptions_owner_select" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_owner_select"
  ON public.push_subscriptions FOR SELECT
  USING (auth.uid() = owner_id);
