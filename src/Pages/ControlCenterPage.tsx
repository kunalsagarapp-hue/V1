import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  Inbox,
  Play,
  RefreshCw,
  Shield,
  Terminal,
  Trash2,
  Users,
  Workflow,
  AlertTriangle,
} from 'lucide-react';
import {
  analyzeEmailWithAi,
  assignAgentTaskApi,
  createAgentApi,
  createInboundRuleApi,
  createSecurityIncidentApi,
  createSupportTicketApi,
  createWorkflowApi,
  decideAgentApprovalApi,
  deleteInboundRuleApi,
  deleteWorkflowApi,
  downloadAnalyticsCsvApi,
  fetchAgentWorkforceApi,
  fetchControlCenterSnapshot,
  fetchEnterpriseAnalyticsApi,
  fetchInboundRulesApi,
  fetchIntelligenceHistory,
  fetchOrganizationBrandingApi,
  fetchSecurityIntelligenceApi,
  fetchSupportTicketsApi,
  fetchWorkflowsApi,
  runApiPlaygroundRequest,
  searchInboundIntelligenceApi,
  testRunWorkflowApi,
  updateOrganizationBrandingApi,
  updateSecurityIncidentApi,
  updateWorkflowStatusApi,
} from '../lib/apiClient';
import type { UserSession } from '../lib/types';

type ControlTab =
  | 'overview'
  | 'intelligence'
  | 'automations'
  | 'inbound'
  | 'security'
  | 'agents'
  | 'analytics'
  | 'enterprise'
  | 'dev-sre';

interface ControlCenterPageProps {
  session: UserSession;
}

export const ControlCenterPage: React.FC<ControlCenterPageProps> = ({ session }) => {
  const [tab, setTab] = useState<ControlTab>('overview');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [snapshot, setSnapshot] = useState<any>(null);
  const [intelHistory, setIntelHistory] = useState<any>(null);
  const [intelResult, setIntelResult] = useState<any>(null);
  const [intelForm, setIntelForm] = useState({
    subject: 'Welcome to your Varkyro workspace',
    fromAddress: 'hello@varkyro.com',
    recipientEmail: 'customer@example.com',
    text: 'Thanks for getting started. Use our API docs to verify your domain and send your first email. Unsubscribe anytime.',
  });

  const [workflowsData, setWorkflowsData] = useState<any>({ workflows: [], templates: [], executionLogs: [] });
  const [newWfName, setNewWfName] = useState('');
  const [newWfCategory, setNewWfCategory] = useState('drip');
  const [newWfTrigger, setNewWfTrigger] = useState('user.signed_up');
  const [wfTestRecipient, setWfTestRecipient] = useState('test@example.com');

  const [inboundRules, setInboundRules] = useState<any[]>([]);
  const [inboundResults, setInboundResults] = useState<any[]>([]);
  const [inboundQuery, setInboundQuery] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleAction, setRuleAction] = useState<'deliver_inbox' | 'quarantine' | 'tag_category' | 'route_folder' | 'forward_webhook' | 'reject'>('quarantine');
  const [ruleFromContains, setRuleFromContains] = useState('');

  const [securityData, setSecurityData] = useState<any>(null);
  const [incidentTitle, setIncidentTitle] = useState('');
  const [incidentDetail, setIncidentDetail] = useState('');
  const [incidentSeverity, setIncidentSeverity] = useState('medium');

  const [agentsData, setAgentsData] = useState<any>({ agents: [], tasks: [], pendingApprovals: [], conflicts: [], auditLogs: [], restrictedCategories: [] });
  const [selectedAgentId, setSelectedAgentId] = useState('agt_deliverability');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState('internal_analysis');
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentSpecialty, setNewAgentSpecialty] = useState('');

  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [branding, setBranding] = useState<any>({ brandName: 'Varkyro', primaryColor: '#09090B', customDashboardDomain: '', supportEmail: '', whiteLabelEnabled: false });
  const [tickets, setTickets] = useState<any[]>([]);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');

  const [pgMethod, setPgMethod] = useState<'GET' | 'POST'>('GET');
  const [pgPath, setPgPath] = useState('/api/health');
  const [pgBody, setPgBody] = useState('');
  const [pgResponse, setPgResponse] = useState<{ status: number; traceId: string | null; body: string } | null>(null);

  const mountedRef = useRef(true);
  const inboundInitialRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const flash = useCallback((msg: string, isError = false) => {
    if (!mountedRef.current) return;
    if (isError) {
      setErrorMsg(msg);
      setNotice('');
    } else {
      setNotice(msg);
      setErrorMsg('');
    }
  }, []);

  const runAction = useCallback(
    async (fn: () => Promise<void>, fallbackMsg = 'Action failed.') => {
      try {
        await fn();
      } catch (err) {
        flash(err instanceof Error ? err.message : fallbackMsg, true);
      }
    },
    [flash]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [snap, intel, wfs, rules, inSearch, sec, agts, anl, brd, tkts] = await Promise.all([
        fetchControlCenterSnapshot(),
        fetchIntelligenceHistory(),
        fetchWorkflowsApi(),
        fetchInboundRulesApi(),
        searchInboundIntelligenceApi(),
        fetchSecurityIntelligenceApi(),
        fetchAgentWorkforceApi(),
        fetchEnterpriseAnalyticsApi(),
        fetchOrganizationBrandingApi(),
        fetchSupportTicketsApi(),
      ]);
      if (!mountedRef.current) return;
      setSnapshot(snap);
      setIntelHistory(intel);
      setWorkflowsData(wfs);
      setInboundRules(rules.rules || []);
      setInboundResults(inSearch.results || []);
      setSecurityData(sec);
      setAgentsData(agts);
      setAnalyticsData(anl);
      setBranding(brd.branding || {});
      setTickets(tkts.tickets || []);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to load control center.', true);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [flash]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (inboundInitialRef.current) {
      inboundInitialRef.current = false;
      return;
    }
    if (tab !== 'inbound') return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchInboundIntelligenceApi(inboundQuery)
        .then((r) => {
          if (!cancelled && mountedRef.current) {
            setInboundResults(r.results || []);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            flash(err instanceof Error ? err.message : 'Inbound search failed.', true);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [inboundQuery, tab, flash]);

  const handleAnalyzeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await analyzeEmailWithAi(intelForm);
      setIntelResult(res.report);
      const hist = await fetchIntelligenceHistory();
      setIntelHistory(hist);
      flash('Email intelligence analysis completed.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Analysis failed.', true);
    }
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWfName.trim()) return;
    try {
      await createWorkflowApi({
        name: newWfName.trim(),
        category: newWfCategory,
        triggerType: newWfTrigger,
        respectSuppressions: true,
        abTest: { enabled: true, splitPctA: 50, variantASubject: `${newWfName.trim()} — A`, variantBSubject: `${newWfName.trim()} — B` },
      });
      setNewWfName('');
      setWorkflowsData(await fetchWorkflowsApi());
      flash('Automation workflow created.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to create workflow.', true);
    }
  };

  const handleUseTemplate = async (tpl: any) => {
    try {
      await createWorkflowApi({
        name: tpl.name,
        category: tpl.category,
        description: tpl.description,
        triggerType: tpl.triggerType,
        steps: tpl.steps,
        respectSuppressions: true,
      });
      setWorkflowsData(await fetchWorkflowsApi());
      flash(`Created workflow from template "${tpl.name}".`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Template clone failed.', true);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await downloadAnalyticsCsvApi();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'varkyro-analytics.csv';
      a.click();
      URL.revokeObjectURL(url);
      flash('Analytics CSV exported.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'CSV export failed.', true);
    }
  };

  const tabs: Array<{ id: ControlTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'intelligence', label: 'AI Intelligence', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'automations', label: 'Automations', icon: <Workflow className="w-3.5 h-3.5" /> },
    { id: 'inbound', label: 'Inbound Intelligence', icon: <Inbox className="w-3.5 h-3.5" /> },
    { id: 'security', label: 'Security & Incidents', icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'agents', label: 'AI Agents', icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'analytics', label: 'Analytics & BI', icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'enterprise', label: 'Enterprise & Channels', icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'dev-sre', label: 'Developer & SRE', icon: <Terminal className="w-3.5 h-3.5" /> },
  ];

  const cardClass = 'rounded-xl border border-white/10 bg-[#08080A] p-4';
  const inputClass =
    'w-full h-9 px-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40';
  const primaryBtn =
    'h-9 px-3.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50';
  const ghostBtn =
    'h-9 px-3 rounded-lg border border-white/15 bg-[#0D0D10] text-xs font-medium text-zinc-200 hover:bg-white/10 hover:text-white transition-colors inline-flex items-center gap-1.5 cursor-pointer';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-zinc-400">
            <Cpu className="w-3.5 h-3.5" />
            <span>Unified Control Center</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-white">
            Varkyro Global Operations &amp; Intelligence
          </h1>
        </div>
        <button type="button" onClick={() => void loadAll()} disabled={loading} className={ghostBtn}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live State</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tab === item.id
                ? 'bg-white text-zinc-950'
                : 'bg-[#0D0D10] border border-white/10 text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'overview' && snapshot && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Verified Domains</p>
              <p className="mt-1.5 text-xl font-semibold text-white font-mono">
                {snapshot.summary.domainsVerified} / {snapshot.summary.domainsTotal}
              </p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Security Posture</p>
              <p className="mt-1.5 text-xl font-semibold text-white font-mono capitalize">
                {snapshot.summary.securityPosture} ({snapshot.summary.securityRiskScore}/100)
              </p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">AI Workforce / Pending</p>
              <p className="mt-1.5 text-xl font-semibold text-white font-mono">
                {snapshot.summary.agentsCount} / {snapshot.summary.pendingAgentApprovals}
              </p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Database State</p>
              <p className="mt-2 text-sm font-semibold text-white font-mono">
                {snapshot.summary.databaseDurable ? 'PostgreSQL Durable' : snapshot.summary.databaseState}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className={cardClass}>
              <h2 className="text-sm font-semibold text-white mb-3">Guided Onboarding Checklist</h2>
              <div className="space-y-2">
                {(snapshot.onboardingSteps || []).map((step: any) => (
                  <div key={step.id} className="flex items-center justify-between text-xs border border-white/10 rounded-lg px-3 py-2 bg-[#0C0C0F]">
                    <span className="text-zinc-200">{step.label}</span>
                    <span className={step.completed ? 'text-emerald-400 font-mono inline-flex items-center gap-1' : 'text-zinc-500 font-mono'}>
                      {step.completed && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {step.completed ? 'Done' : 'Pending'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className={cardClass}>
              <h2 className="text-sm font-semibold text-white mb-3">Multi-Channel Readiness</h2>
              <div className="space-y-2">
                {(snapshot.channels?.channels || []).map((ch: any) => (
                  <div key={ch.channel} className="flex items-center justify-between text-xs border border-white/10 rounded-lg px-3 py-2 bg-[#0C0C0F]">
                    <div>
                      <p className="text-white font-medium capitalize">{ch.channel}</p>
                      <p className="text-zinc-400 text-[11px]">{ch.note}</p>
                    </div>
                    <span className={`font-mono text-[11px] ${ch.configured ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {ch.configured ? 'Configured' : 'Setup Needed'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'intelligence' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleAnalyzeEmail} className={`${cardClass} space-y-3`}>
            <h2 className="text-sm font-semibold text-white">AI Email Deliverability &amp; Spam Analyzer</h2>
            <input className={inputClass} value={intelForm.subject} onChange={(e) => setIntelForm({ ...intelForm, subject: e.target.value })} placeholder="Subject line" />
            <div className="grid grid-cols-2 gap-2.5">
              <input className={inputClass} value={intelForm.fromAddress} onChange={(e) => setIntelForm({ ...intelForm, fromAddress: e.target.value })} placeholder="From address" />
              <input className={inputClass} value={intelForm.recipientEmail} onChange={(e) => setIntelForm({ ...intelForm, recipientEmail: e.target.value })} placeholder="Recipient email" />
            </div>
            <textarea
              className="w-full h-28 p-3 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              value={intelForm.text}
              onChange={(e) => setIntelForm({ ...intelForm, text: e.target.value })}
              placeholder="Email body text..."
            />
            <button type="submit" className={primaryBtn}>Analyze Content &amp; Auth Risk</button>
            {intelHistory?.sendWindow && (
              <p className="text-[11px] text-zinc-400 font-mono">
                Optimal window ({intelHistory.sendWindow.evidenceLevel}): {intelHistory.sendWindow.windowUtc}
              </p>
            )}
          </form>

          <div className={`${cardClass} space-y-3`}>
            <h2 className="text-sm font-semibold text-white">Latest Analysis Report</h2>
            {intelResult ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3">
                    <p className="text-zinc-400">Deliverability Score</p>
                    <p className="text-lg font-mono text-white mt-0.5">{intelResult.deliverabilityScore}/100</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3">
                    <p className="text-zinc-400">Spam / Bounce Risk</p>
                    <p className="text-lg font-mono text-white mt-0.5">{intelResult.spamRiskScore} / {intelResult.bounceRiskScore}</p>
                  </div>
                </div>
                <p className="text-zinc-400 text-[11px]">{intelResult.inboxPlacementNote}</p>
                <div>
                  <p className="text-zinc-300 font-medium mb-1">Recommendations</p>
                  <ul className="space-y-1 text-zinc-400 list-disc pl-4">
                    {(intelResult.recommendations || []).map((r: string, i: number) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
                {intelResult.subjectSuggestions?.length > 0 && (
                  <p className="text-zinc-300">
                    Suggested subject: <span className="font-mono text-white">{intelResult.subjectSuggestions[0]}</span>
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-400">Run an analysis to inspect deliverability score, spam triggers, bounce risk, and subject recommendations.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'automations' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <form onSubmit={handleCreateWorkflow} className={`${cardClass} space-y-3`}>
              <h2 className="text-sm font-semibold text-white">Create Workflow</h2>
              <input className={inputClass} value={newWfName} onChange={(e) => setNewWfName(e.target.value)} placeholder="Workflow name" required />
              <select className={inputClass} value={newWfCategory} onChange={(e) => setNewWfCategory(e.target.value)}>
                <option value="drip">Drip Campaign</option>
                <option value="behavioral">Behavioral Trigger</option>
                <option value="scheduled">Scheduled Campaign</option>
                <option value="event">Event Automation</option>
                <option value="lifecycle">Customer Lifecycle</option>
              </select>
              <input className={inputClass} value={newWfTrigger} onChange={(e) => setNewWfTrigger(e.target.value)} placeholder="Trigger event (e.g. user.signed_up)" />
              <button type="submit" className={primaryBtn}>Create Workflow</button>
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <p className="text-[11px] font-mono text-zinc-400 uppercase">Templates</p>
                {(workflowsData.templates || []).map((tpl: any) => (
                  <button key={tpl.id} type="button" onClick={() => void handleUseTemplate(tpl)} className="w-full text-left px-2.5 py-2 rounded-lg bg-[#0C0C0F] border border-white/10 hover:bg-white/10 text-xs text-zinc-200 cursor-pointer">
                    {tpl.name}
                  </button>
                ))}
              </div>
            </form>

            <div className={`lg:col-span-2 ${cardClass} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Workflows ({workflowsData.workflows?.length || 0})</h2>
                <input className="h-8 px-2.5 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white w-48" value={wfTestRecipient} onChange={(e) => setWfTestRecipient(e.target.value)} placeholder="Test recipient email" />
              </div>
              <div className="space-y-2.5">
                {(workflowsData.workflows || []).map((wf: any) => (
                  <div key={wf.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-white">{wf.name} <span className="ml-2 font-mono text-[11px] text-zinc-400">{wf.status}</span></p>
                      <p className="text-[11px] text-zinc-400 font-mono">
                        trigger: {wf.triggerType} · executed: {wf.stats?.executed || 0} · suppressed skipped: {wf.stats?.skippedSuppressed || 0} · conversions: {wf.stats?.conversions || 0}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            const r = await testRunWorkflowApi(wf.id, { recipient: wfTestRecipient, mode: 'dry_run' });
                            if (!mountedRef.current) return;
                            setWorkflowsData(await fetchWorkflowsApi());
                            flash(`Dry-run completed (${r.log?.status}${r.log?.variant ? `, variant ${r.log.variant}` : ''}).`);
                          }, 'Workflow dry-run failed.')
                        }
                        className={ghostBtn}
                      >
                        <Play className="w-3 h-3" /> Test
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await updateWorkflowStatusApi(wf.id, wf.status === 'active' ? 'paused' : 'active');
                            if (!mountedRef.current) return;
                            setWorkflowsData(await fetchWorkflowsApi());
                            flash(`Workflow ${wf.status === 'active' ? 'paused' : 'activated'}.`);
                          }, 'Failed to update workflow status.')
                        }
                        className={ghostBtn}
                      >
                        {wf.status === 'active' ? 'Pause' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(async () => {
                            await deleteWorkflowApi(wf.id);
                            if (!mountedRef.current) return;
                            setWorkflowsData(await fetchWorkflowsApi());
                            flash('Workflow deleted.');
                          }, 'Failed to delete workflow.')
                        }
                        className="p-2 text-zinc-400 hover:text-white cursor-pointer"
                        aria-label="Delete workflow"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
                {(workflowsData.workflows || []).length === 0 && (
                  <p className="text-xs text-zinc-400">No workflows yet. Create one or pick a template.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'inbound' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!ruleName.trim()) return;
              void runAction(async () => {
                await createInboundRuleApi({
                  name: ruleName.trim(),
                  conditions: ruleFromContains.trim() ? { fromContains: ruleFromContains.trim() } : {},
                  action: ruleAction,
                });
                if (!mountedRef.current) return;
                setRuleName('');
                setRuleFromContains('');
                setInboundRules((await fetchInboundRulesApi()).rules || []);
                flash('Inbound rule saved.');
              }, 'Failed to save inbound rule.');
            }}
            className={`${cardClass} space-y-3`}
          >
            <h2 className="text-sm font-semibold text-white">Create Inbound Rule</h2>
            <input className={inputClass} value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Rule name" required />
            <input className={inputClass} value={ruleFromContains} onChange={(e) => setRuleFromContains(e.target.value)} placeholder="Sender contains (optional)" />
            <select className={inputClass} value={ruleAction} onChange={(e) => setRuleAction(e.target.value as any)}>
              <option value="quarantine">Quarantine</option>
              <option value="deliver_inbox">Deliver to Inbox</option>
              <option value="tag_category">Tag Category</option>
              <option value="route_folder">Route Folder</option>
              <option value="reject">Reject</option>
            </select>
            <button type="submit" className={primaryBtn}>Add Rule</button>
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              {inboundRules.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs bg-[#0C0C0F] border border-white/10 rounded-lg px-2.5 py-2">
                  <div>
                    <p className="text-white">{r.name}</p>
                    <p className="text-[11px] font-mono text-zinc-400">{r.action}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void runAction(async () => {
                        await deleteInboundRuleApi(r.id);
                        if (!mountedRef.current) return;
                        setInboundRules((await fetchInboundRulesApi()).rules || []);
                        flash('Inbound rule deleted.');
                      }, 'Failed to delete inbound rule.')
                    }
                    className="text-zinc-400 hover:text-white cursor-pointer"
                    aria-label="Delete inbound rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </form>

          <div className={`lg:col-span-2 ${cardClass} space-y-3`}>
            <div className="flex gap-2">
              <input className={inputClass} value={inboundQuery} onChange={(e) => setInboundQuery(e.target.value)} placeholder="Search inbound emails by sender, subject, or category..." />
              <button
                type="button"
                onClick={() =>
                  void runAction(async () => {
                    const r = await searchInboundIntelligenceApi(inboundQuery);
                    if (mountedRef.current) {
                      setInboundResults(r.results || []);
                    }
                  }, 'Inbound search failed.')
                }
                className={ghostBtn}
              >
                Search
              </button>
            </div>
            <div className="space-y-2">
              {inboundResults.map((item) => (
                <div key={item.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 text-xs flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="text-white font-medium">{item.subject}</p>
                    <p className="text-zinc-400 font-mono">{item.fromAddress} · category: {item.classification?.category}</p>
                  </div>
                  <span className="font-mono text-zinc-300">phishing risk: {item.classification?.phishingRiskScore}/100</span>
                </div>
              ))}
              {inboundResults.length === 0 && (
                <p className="text-xs text-zinc-400">No inbound messages match this filter yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'security' && securityData && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!incidentTitle.trim()) return;
              void runAction(async () => {
                await createSecurityIncidentApi({
                  title: incidentTitle.trim(),
                  detail: incidentDetail.trim(),
                  severity: incidentSeverity,
                  category: 'manual',
                });
                if (!mountedRef.current) return;
                setIncidentTitle('');
                setIncidentDetail('');
                setSecurityData(await fetchSecurityIntelligenceApi());
                flash('Security incident opened.');
              }, 'Failed to open security incident.');
            }}
            className={`${cardClass} space-y-3`}
          >
            <h2 className="text-sm font-semibold text-white">Open Security Incident</h2>
            <input className={inputClass} value={incidentTitle} onChange={(e) => setIncidentTitle(e.target.value)} placeholder="Incident title" required />
            <select className={inputClass} value={incidentSeverity} onChange={(e) => setIncidentSeverity(e.target.value)}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            <textarea className="w-full h-20 p-2.5 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white" value={incidentDetail} onChange={(e) => setIncidentDetail(e.target.value)} placeholder="Evidence / notes..." />
            <button type="submit" className={primaryBtn}>Log Incident</button>
          </form>

          <div className={`lg:col-span-2 ${cardClass} space-y-3`}>
            <h2 className="text-sm font-semibold text-white">Security Posture: <span className="capitalize font-mono">{securityData.overallPosture} ({securityData.riskScore}/100)</span></h2>
            {(securityData.alerts || []).map((a: any) => (
              <div key={a.id} className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-200 flex gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium">{a.message}</p>
                  <p className="text-amber-300/80 text-[11px]">{a.recommendation}</p>
                </div>
              </div>
            ))}
            <div className="space-y-2 pt-2">
              {(securityData.incidents || []).map((inc: any) => (
                <div key={inc.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="text-white font-medium">{inc.title} <span className="ml-2 font-mono text-[11px] text-zinc-400">{inc.severity} · {inc.status}</span></p>
                    <p className="text-zinc-400 text-[11px]">{inc.detail}</p>
                  </div>
                  {inc.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(async () => {
                          await updateSecurityIncidentApi(inc.id, 'resolved');
                          if (!mountedRef.current) return;
                          setSecurityData(await fetchSecurityIntelligenceApi());
                          flash('Security incident resolved.');
                        }, 'Failed to resolve security incident.')
                      }
                      className={ghostBtn}
                    >
                      Resolve
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'agents' && (
        <div className="space-y-5">
          {agentsData.conflicts?.length > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              {agentsData.conflicts.map((c: string, i: number) => <p key={i}>{c}</p>)}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className={`${cardClass} space-y-4`}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!taskTitle.trim()) return;
                  void runAction(async () => {
                    const res = await assignAgentTaskApi({
                      agentId: selectedAgentId,
                      title: taskTitle.trim(),
                      objective: taskTitle.trim(),
                      actionCategory: taskCategory,
                    });
                    if (!mountedRef.current) return;
                    setTaskTitle('');
                    setAgentsData(await fetchAgentWorkforceApi());
                    flash(res.task?.requiresApproval ? 'Task held at mandatory approval gate.' : 'Agent investigation completed.');
                  }, 'Failed to assign agent task.');
                }}
                className="space-y-2.5"
              >
                <h2 className="text-sm font-semibold text-white">Assign Agent Task</h2>
                <select className={inputClass} value={selectedAgentId} onChange={(e) => setSelectedAgentId(e.target.value)}>
                  {(agentsData.agents || []).map((a: any) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.department})</option>
                  ))}
                </select>
                <input className={inputClass} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Task objective" required />
                <select className={inputClass} value={taskCategory} onChange={(e) => setTaskCategory(e.target.value)}>
                  <option value="internal_analysis">Internal Analysis (Autonomous)</option>
                  <option value="internal_recommendation">Internal Recommendation (Autonomous)</option>
                  <option value="deploy_production">Deploy Production (Approval Required)</option>
                  <option value="sensitive_prod_setting">Change Prod Setting (Approval Required)</option>
                  <option value="external_communication">Send External Comms (Approval Required)</option>
                  <option value="spend_money">Spend Money (Approval Required)</option>
                  <option value="destructive_data">Destructive Data Change (Approval Required)</option>
                </select>
                <button type="submit" className={primaryBtn}>Assign Task</button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newAgentName.trim() || !newAgentSpecialty.trim()) return;
                  void runAction(async () => {
                    await createAgentApi({ name: newAgentName.trim(), department: 'Custom', specialty: newAgentSpecialty.trim() });
                    if (!mountedRef.current) return;
                    setNewAgentName('');
                    setNewAgentSpecialty('');
                    setAgentsData(await fetchAgentWorkforceApi());
                    flash('Specialist agent created.');
                  }, 'Failed to create specialist agent.');
                }}
                className="pt-3 border-t border-white/10 space-y-2.5"
              >
                <h3 className="text-xs font-semibold text-zinc-200">Create Custom Specialist</h3>
                <input className={inputClass} value={newAgentName} onChange={(e) => setNewAgentName(e.target.value)} placeholder="Agent name" />
                <input className={inputClass} value={newAgentSpecialty} onChange={(e) => setNewAgentSpecialty(e.target.value)} placeholder="Specialty" />
                <button type="submit" className={ghostBtn}>Add Specialist</button>
              </form>
            </div>

            <div className={`lg:col-span-2 ${cardClass} space-y-3`}>
              <h2 className="text-sm font-semibold text-white">
                Tasks &amp; Approval Queue ({agentsData.pendingApprovals?.length || 0} pending approval)
              </h2>
              <div className="space-y-2 max-h-[420px] overflow-y-auto">
                {(agentsData.tasks || []).map((t: any) => (
                  <div key={t.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-white font-medium">{t.title}</span>
                      <span className="font-mono text-[11px] text-zinc-400">{t.actionCategory} · {t.status}</span>
                    </div>
                    <p className="text-zinc-400 text-[11px]">{t.resultSummary}</p>
                    {t.approvalStatus === 'pending' && session.isAdmin && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await decideAgentApprovalApi(t.id, 'approved');
                              if (!mountedRef.current) return;
                              setAgentsData(await fetchAgentWorkforceApi());
                              flash('Agent action approved.');
                            }, 'Failed to approve agent action.')
                          }
                          className={primaryBtn}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(async () => {
                              await decideAgentApprovalApi(t.id, 'rejected');
                              if (!mountedRef.current) return;
                              setAgentsData(await fetchAgentWorkforceApi());
                              flash('Agent action rejected.');
                            }, 'Failed to reject agent action.')
                          }
                          className={ghostBtn}
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {(agentsData.tasks || []).length === 0 && (
                  <p className="text-xs text-zinc-400">All 14 specialist agents are idle and ready for internal investigations or approval-gated requests.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'analytics' && analyticsData && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Enterprise Analytics &amp; Evidence Transparency</h2>
            <button type="button" onClick={() => void handleExportCsv()} className={ghostBtn}>
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Total Emails ({analyticsData.email.evidenceLevel})</p>
              <p className="mt-1.5 text-xl font-mono text-white">{analyticsData.email.totalSent}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Captured Revenue ({analyticsData.revenue.evidenceLevel})</p>
              <p className="mt-1.5 text-xl font-mono text-white">₹{(analyticsData.revenue.totalRevenueMinor / 100).toFixed(2)}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Est. Cost ({analyticsData.cost.evidenceLevel})</p>
              <p className="mt-1.5 text-xl font-mono text-white">₹{analyticsData.cost.estimatedSendingCostInr.toFixed(2)}</p>
            </div>
            <div className={cardClass}>
              <p className="text-xs text-zinc-400">Workflow Conversions ({analyticsData.growth.evidenceLevel})</p>
              <p className="mt-1.5 text-xl font-mono text-white">{analyticsData.growth.workflowConversions}</p>
            </div>
          </div>
        </div>
      )}

      {tab === 'enterprise' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAction(async () => {
                const r = await updateOrganizationBrandingApi(branding);
                if (!mountedRef.current) return;
                setBranding(r.branding);
                flash('Organization white-label branding updated.');
              }, 'Failed to update branding.');
            }}
            className={`${cardClass} space-y-3`}
          >
            <h2 className="text-sm font-semibold text-white">White-Label Organization Branding</h2>
            <input className={inputClass} value={branding.brandName || ''} onChange={(e) => setBranding({ ...branding, brandName: e.target.value })} placeholder="Brand name" />
            <input className={inputClass} value={branding.customDashboardDomain || ''} onChange={(e) => setBranding({ ...branding, customDashboardDomain: e.target.value })} placeholder="Custom dashboard domain" />
            <input className={inputClass} value={branding.supportEmail || ''} onChange={(e) => setBranding({ ...branding, supportEmail: e.target.value })} placeholder="Support email" />
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input type="checkbox" checked={Boolean(branding.whiteLabelEnabled)} onChange={(e) => setBranding({ ...branding, whiteLabelEnabled: e.target.checked })} />
              Enable white-label mode
            </label>
            <button type="submit" className={primaryBtn}>Save Branding</button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!ticketSubject.trim() || !ticketMessage.trim()) return;
              void runAction(async () => {
                await createSupportTicketApi({ subject: ticketSubject.trim(), message: ticketMessage.trim(), priority: 'normal' });
                if (!mountedRef.current) return;
                setTicketSubject('');
                setTicketMessage('');
                setTickets((await fetchSupportTicketsApi()).tickets || []);
                flash('Support ticket created.');
              }, 'Failed to submit support ticket.');
            }}
            className={`${cardClass} space-y-3`}
          >
            <h2 className="text-sm font-semibold text-white">Support Tickets ({tickets.length})</h2>
            <input className={inputClass} value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Ticket subject" required />
            <textarea className="w-full h-20 p-2.5 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white" value={ticketMessage} onChange={(e) => setTicketMessage(e.target.value)} placeholder="Describe your request..." required />
            <button type="submit" className={primaryBtn}>Submit Ticket</button>
            <div className="space-y-1.5 pt-2">
              {tickets.slice(0, 5).map((t) => (
                <div key={t.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] px-3 py-2 text-xs flex justify-between">
                  <span className="text-white truncate">{t.subject}</span>
                  <span className="font-mono text-zinc-400">{t.status}</span>
                </div>
              ))}
            </div>
          </form>
        </div>
      )}

      {tab === 'dev-sre' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className={`${cardClass} space-y-3`}>
            <h2 className="text-sm font-semibold text-white">Interactive API Playground</h2>
            <div className="flex gap-2">
              <select className="h-9 px-2.5 rounded-lg bg-[#0D0D10] border border-white/15 text-xs text-white font-mono" value={pgMethod} onChange={(e) => setPgMethod(e.target.value as 'GET' | 'POST')}>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
              <input className={`${inputClass} font-mono`} value={pgPath} onChange={(e) => setPgPath(e.target.value)} />
              <button
                type="button"
                onClick={() =>
                  void runAction(async () => {
                    const res = await runApiPlaygroundRequest(pgMethod, pgPath, pgBody);
                    if (mountedRef.current) {
                      setPgResponse(res);
                    }
                  }, 'API playground request failed.')
                }
                className={primaryBtn}
              >
                Send
              </button>
            </div>
            {pgMethod === 'POST' && (
              <textarea className="w-full h-24 p-2.5 rounded-lg bg-[#0D0D10] border border-white/15 text-xs font-mono text-white" value={pgBody} onChange={(e) => setPgBody(e.target.value)} placeholder='{"subject":"Hello"}' />
            )}
            {pgResponse && (
              <div className="rounded-lg border border-white/10 bg-[#0C0C0F] p-3 text-xs font-mono space-y-1">
                <p className="text-white">HTTP {pgResponse.status} {pgResponse.traceId ? `· trace: ${pgResponse.traceId}` : ''}</p>
                <pre className="text-zinc-300 overflow-x-auto max-h-52 whitespace-pre-wrap">{pgResponse.body.slice(0, 1200)}</pre>
              </div>
            )}
          </div>

          <div className={`${cardClass} space-y-3`}>
            <h2 className="text-sm font-semibold text-white">SRE SLOs &amp; Global Regions</h2>
            <div className="space-y-2">
              {(snapshot?.sre?.slos || []).map((slo: any) => (
                <div key={slo.id} className="rounded-lg border border-white/10 bg-[#0C0C0F] px-3 py-2 text-xs flex justify-between font-mono">
                  <span className="text-zinc-200">{slo.service} · {slo.metric}</span>
                  <span className="text-zinc-300">{slo.status}</span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-zinc-400">{snapshot?.sre?.deploymentHonestyNote}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(snapshot?.sre?.regions || []).map((r: any) => (
                <div key={r.code} className="rounded-lg border border-white/10 bg-[#0C0C0F] p-2.5 text-[11px]">
                  <p className="text-white font-mono">{r.code} ({r.residencyZone})</p>
                  <p className="text-zinc-400">{r.name}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
