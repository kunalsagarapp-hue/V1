import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  CheckCircle2,
  Code2,
  Cpu,
  Globe,
  KeyRound,
  LayoutDashboard,
  Mail,
  Network,
  ShieldCheck,
  Terminal,
  Webhook,
  Workflow,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { VARKYRO_EASE } from '../Animations/motionVariants';

interface VideoExplainerSectionProps {
  variant: 'overview' | 'ecosystem';
}

interface MetricPill {
  label: string;
  value: string;
  hint: string;
}

interface StageScene {
  id: string;
  code: string;
  topicTag: string;
  title: string;
  subtitle: string;
  metricValue: string;
  codeTitle: string;
  codeLines: string[];
  metrics: MetricPill[];
  telemetryLine: string;
  steps: string[];
  icon: React.ReactNode;
}

const OVERVIEW_SCENES: StageScene[] = [
  {
    id: 'dashboard',
    code: '01',
    topicTag: 'Dashboard',
    title: 'Unified MMD Workspace Console',
    subtitle:
      'Orchestrate domains, transactional emails, OTP codes, DNS zones, and regional edge clusters from one high-density workspace.',
    metricValue: '17 / 17 Active',
    codeTitle: 'workspace-core.ts',
    codeLines: [
      "import { Varkyro } from '@varkyro/mmd';",
      'const varkyro = new Varkyro(process.env.VARKYRO_KEY);',
      'const state = await varkyro.mmd.dashboard.inspect({',
      "  workspace: 'varkyro.com',",
      "  region: 'ap-northeast-1',",
      '});',
    ],
    metrics: [
      { label: 'ACTIVE MODULES', value: '17 / 17', hint: 'Operational' },
      { label: 'CORE LATENCY', value: '11ms', hint: 'p95 Edge' },
      { label: 'TENANT VAULT', value: 'Strict', hint: 'Owner UID' },
    ],
    telemetryLine: 'GET /api/v1/mmd/overview -> 200 OK · workspace:isolated',
    steps: ['Per-User Isolation', 'Live Module Health', 'Global Region Control'],
    icon: <LayoutDashboard className="w-4 h-4" />,
  },
  {
    id: 'email-engine',
    code: '02',
    topicTag: 'Email Engine',
    title: 'Transactional Email Engine',
    subtitle:
      'Deliver critical product emails globally with reusable React templates, searchable logs, bounce suppression, and live delivery status.',
    metricValue: '99.8%',
    codeTitle: 'send-transactional.ts',
    codeLines: [
      'const delivery = await varkyro.mmd.email.send({',
      "  from: 'core@varkyro.com',",
      "  to: 'ops@acme.io',",
      "  template: 'workspace-provisioned',",
      "  tags: ['onboarding', 'priority'],",
      '});',
    ],
    metrics: [
      { label: 'DELIVERABILITY', value: '99.8%', hint: 'Verified IP' },
      { label: 'DISPATCH TIME', value: '14ms', hint: 'Median' },
      { label: 'DKIM + SPF', value: 'PASS', hint: 'Aligned' },
    ],
    telemetryLine: 'POST /api/v1/mmd/email/send -> 200 OK · dkim:pass · 14ms',
    steps: ['React Templates', 'Live Email Logs', 'Bounce Suppression'],
    icon: <Mail className="w-4 h-4" />,
  },
  {
    id: 'otp-auth',
    code: '03',
    topicTag: 'OTP Authentication',
    title: 'Sub-Second OTP Verification',
    subtitle:
      'Issue and validate 6-digit authentication codes over email, SMS, or TOTP with constant-time verification and replay protection.',
    metricValue: '0.6s',
    codeTitle: 'otp-challenge.ts',
    codeLines: [
      'const challenge = await varkyro.mmd.otp.issue({',
      "  recipient: 'security@acme.io',",
      "  channel: 'email',",
      '  ttlSeconds: 300,',
      '});',
      '// constant-time HMAC verification enabled',
    ],
    metrics: [
      { label: 'MEDIAN ARRIVAL', value: '0.6s', hint: 'Global Edge' },
      { label: 'EXPIRY TTL', value: '300s', hint: 'Enforced' },
      { label: 'REPLAY GUARD', value: 'Active', hint: 'Single-use' },
    ],
    telemetryLine: 'POST /api/v1/mmd/otp/issue -> code:issued · ttl:300s',
    steps: ['6-Digit Issuance', 'Timing-Safe Verify', 'Expiry Lockout'],
    icon: <KeyRound className="w-4 h-4" />,
  },
  {
    id: 'domain-verification',
    code: '04',
    topicTag: 'Domain Verification',
    title: 'Automated Domain Onboarding',
    subtitle:
      'Add custom sending and inbound receiving domains with multi-region routing and automated verification timer validation.',
    metricValue: 'Verified',
    codeTitle: 'domain-verify.ts',
    codeLines: [
      'const result = await varkyro.mmd.domains.verify({',
      "  domain: 'mail.varkyro.com',",
      "  region: 'us-east-1',",
      '  enableSending: true,',
      '  enableReceiving: true,',
      '});',
    ],
    metrics: [
      { label: 'REGIONS', value: '4 Edge', hint: 'Multi-zone' },
      { label: 'PROPAGATION', value: '0.8s', hint: 'Live check' },
      { label: 'ROUTING', value: 'Dual', hint: 'Send + MX' },
    ],
    telemetryLine: 'POST /api/v1/mmd/domains/verify -> domain:verified · mx:active',
    steps: ['Custom Domains', 'Verification Timer', 'Inbound & Outbound'],
    icon: <Globe className="w-4 h-4" />,
  },
  {
    id: 'dns-management',
    code: '05',
    topicTag: 'DNS Management',
    title: 'TXT, CNAME, DKIM & DMARC Control',
    subtitle:
      'Inspect and validate every DKIM, SPF, A, DMARC, and MX zone record in real time to prevent spoofing and maximize inbox placement.',
    metricValue: '5 / 5 Passed',
    codeTitle: 'dns-records.json',
    codeLines: [
      '{',
      '  "domain": "varkyro.com",',
      '  "records": ["DKIM:TXT", "SPF:CNAME", "A:Edge", "DMARC:TXT", "MX:10"],',
      '  "status": "Verified"',
      '}',
    ],
    metrics: [
      { label: 'DNS RECORDS', value: '5 / 5', hint: 'Validated' },
      { label: 'DMARC POLICY', value: 'Strict', hint: 'Spoof guard' },
      { label: 'ZONE WATCH', value: '24 / 7', hint: 'Continuous' },
    ],
    telemetryLine: 'dns.lookup("varkyro.com") -> TXT · CNAME · A · DMARC · MX passed',
    steps: ['DKIM Key Rotation', 'SPF Alignment', 'DNSBL Reputation'],
    icon: <Network className="w-4 h-4" />,
  },
];

const ECOSYSTEM_SCENES: StageScene[] = [
  {
    id: 'api-platform',
    code: '01',
    topicTag: 'API Platform',
    title: 'Scoped REST API & Multi-SDK Gateway',
    subtitle:
      'Provision scoped bearer tokens and dispatch payloads cleanly across Node.js, Next.js, Express, Python, Go, and REST.',
    metricValue: '9ms Edge',
    codeTitle: 'rest-dispatch.sh',
    codeLines: [
      'curl -X POST https://varkyro.com/api/v1/mmd/email/send \\',
      '  -H "Authorization: Bearer vk_live_984a2f..." \\',
      '  -H "Content-Type: application/json" \\',
      '  -d \'{"to":"ops@acme.io","subject":"MMD Active"}\'',
    ],
    metrics: [
      { label: 'AUTH MODEL', value: 'Scoped', hint: 'Bearer API Keys' },
      { label: 'TRANSPORT', value: 'HTTPS', hint: 'TLS Supported' },
      { label: 'SDK RUNTIMES', value: '3', hint: 'Node, JS, Python' },
    ],
    telemetryLine: 'POST /api/v1/mmd/email/send -> bearer:vk_live · HTTP 200',
    steps: ['Scoped API Keys', 'Idempotent Retries', 'Typed SDK Clients'],
    icon: <Code2 className="w-4 h-4" />,
  },
  {
    id: 'analytics',
    code: '02',
    topicTag: 'Analytics',
    title: 'Real-Time Telemetry & Audit Exports',
    subtitle:
      'Track delivery latency curves, open engagement, OTP verification conversion, and export structured SQL or JSON compliance logs.',
    metricValue: '74.2M / mo',
    codeTitle: 'analytics-query.ts',
    codeLines: [
      'const metrics = await varkyro.mmd.analytics.query({',
      "  window: '30d',",
      "  series: ['deliveries', 'otp', 'dns', 'api_latency'],",
      "  format: 'sql_and_json',",
      '});',
    ],
    metrics: [
      { label: 'THROUGHPUT', value: '74.2M', hint: 'Requests/mo' },
      { label: 'BOUNCE RATE', value: '0.12%', hint: 'Optimal' },
      { label: 'EXPORT', value: 'SQL+JSON', hint: 'Portable' },
    ],
    telemetryLine: 'GET /api/v1/monitoring/diagnostics -> p95:14ms · errors:0.01%',
    steps: ['Live Throughput', 'Queue Diagnostics', 'One-Click Backups'],
    icon: <Activity className="w-4 h-4" />,
  },
  {
    id: 'automation',
    code: '03',
    topicTag: 'Automation',
    title: 'Event Pipelines, Queues & Webhooks',
    subtitle:
      'Trigger HMAC-SHA256 signed webhooks and background retry queues automatically on domain verification, OTP expiry, or bounces.',
    metricValue: 'HMAC-256',
    codeTitle: 'automation-flow.ts',
    codeLines: [
      'await varkyro.mmd.automations.create({',
      "  trigger: 'domain.verified',",
      "  action: 'dispatch_webhook',",
      "  endpoint: 'https://varkyro.com/api/v1/mmd/webhooks/dispatch',",
      '  retryPolicy: { attempts: 5, backoff: "exponential" },',
      '});',
    ],
    metrics: [
      { label: 'SIGNATURES', value: 'HMAC-256', hint: 'Verified' },
      { label: 'JOB QUEUE', value: 'Retry', hint: 'Auto-recover' },
      { label: 'SSRF GUARD', value: 'Strict', hint: 'HTTPS only' },
    ],
    telemetryLine: 'POST /api/v1/mmd/webhooks/dispatch -> sig:v1 · HTTP 200',
    steps: ['Background Queue', 'Failed Job Recovery', 'Signed Webhooks'],
    icon: <Workflow className="w-4 h-4" />,
  },
  {
    id: 'mmd-orchestration',
    code: '04',
    topicTag: 'MMD Core Orchestration',
    title: 'Split-Cloud Supabase & Node Fabric',
    subtitle:
      'Deploy the Vite SPA on Cloudflare Pages and Express API on Render backed by Supabase PostgreSQL with zero lock-in.',
    metricValue: 'Zero Lock-In',
    codeTitle: 'mmd-topology.json',
    codeLines: [
      '{',
      '  "orchestrator": "MMD Core v1",',
      '  "frontend": "Cloudflare Pages SPA (https://varkyro.com)",',
      '  "backend": "Render Node/Bun Express API",',
      '  "database": "Supabase PostgreSQL + Self-Host Ready"',
      '}',
    ],
    metrics: [
      { label: 'FRONTEND', value: 'CF Pages', hint: 'Global Edge CDN' },
      { label: 'BACKEND', value: 'Express', hint: 'Render API' },
      { label: 'DATABASE', value: 'Postgres', hint: 'Supabase RLS' },
    ],
    telemetryLine: 'GET /api/health -> { status: "ok", engine: "mmd-core-v1" }',
    steps: ['Cloudflare Pages SPA', 'Render API', 'Admin Console'],
    icon: <ShieldCheck className="w-4 h-4" />,
  },
];

export const VideoExplainerSection: React.FC<VideoExplainerSectionProps> = ({ variant }) => {
  const scenes = variant === 'overview' ? OVERVIEW_SCENES : ECOSYSTEM_SCENES;
  const [activeIndex, setActiveIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isHovered || prefersReduced) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setActiveIndex((prev) => (prev + 1) % scenes.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [isHovered, scenes.length]);

  const current = scenes[activeIndex];

  return (
    <section
      id={variant === 'overview' ? 'product-walkthrough' : 'ecosystem-walkthrough'}
      className="py-20 sm:py-24 px-4 sm:px-6 border-t border-white/10 bg-black"
    >
      <div className="max-w-7xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
          <p className="text-xs font-mono uppercase tracking-widest text-zinc-500">
            {variant === 'overview'
              ? 'Interactive Product Demonstration · Section One'
              : 'Interactive Architecture Demonstration · Section Two'}
          </p>
          <h2 className="mt-3 font-serif text-[clamp(2rem,4.2vw,3.3rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            {variant === 'overview'
              ? 'Inside the Varkyro product workspace'
              : 'Built to automate, observe, and scale'}
          </h2>
          <p className="mt-3 text-sm sm:text-base text-zinc-400">
            {variant === 'overview'
              ? 'Continuous autoplay demonstration across Dashboard, Email Engine, OTP Authentication, Domain Verification, and DNS Management. Hover to inspect.'
              : 'Continuous autoplay walkthrough across API Platform, Analytics, Automation pipelines, and MMD Core orchestration. Hover to inspect.'}
          </p>
        </div>

        {/* Full-Width Interactive Autoplay Card (Zero Play/Pause buttons; Hover pauses progression) */}
        <div
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className="rounded-3xl border border-white/15 bg-[#060608] overflow-hidden shadow-[0_32px_100px_rgba(0,0,0,0.9)]"
        >
          {/* Timeline progress strip */}
          <div className="h-[2px] w-full bg-white/10 overflow-hidden">
            <motion.div
              key={`${variant}-${activeIndex}-${isHovered ? 'paused' : 'running'}`}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: isHovered ? 0.45 : 1 }}
              transition={{
                duration: isHovered ? 0.3 : 4.2,
                ease: 'linear',
              }}
              style={{ transformOrigin: 'left center' }}
              className="h-full bg-white"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Left Stage Selector */}
            <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/10 p-4 sm:p-6 flex flex-col justify-between gap-4 bg-[#08080B]">
              <div className="space-y-2">
                {scenes.map((scene, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={scene.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onFocus={() => setActiveIndex(idx)}
                      onClick={() => setActiveIndex(idx)}
                      className={`w-full text-left px-3.5 sm:px-4 py-3 rounded-xl border transition-all duration-200 flex items-center justify-between gap-3 cursor-pointer ${
                        active
                          ? 'bg-[#121217] border-white/35 text-white shadow-[0_8px_24px_rgba(0,0,0,0.45)]'
                          : 'bg-transparent border-transparent text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              active ? 'text-white' : 'text-zinc-600'
                            }`}
                          >
                            {scene.code}
                          </span>
                          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 truncate">
                            {scene.topicTag}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm font-medium truncate mt-0.5">{scene.title}</p>
                      </div>
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0 tabular-nums">
                        {scene.metricValue}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-white/8 flex items-center justify-between text-[11px] font-mono text-zinc-500">
                <span>MMD CORE TIMELINE</span>
                <span className={isHovered ? 'text-zinc-300' : 'text-emerald-400'}>
                  {isHovered ? 'INSPECTING' : 'AUTOPLAY ACTIVE'}
                </span>
              </div>
            </div>

            {/* Right Animated Dashboard + Live Code + Metrics Viewport */}
            <div className="lg:col-span-8 p-5 sm:p-8 lg:p-9 relative overflow-hidden flex flex-col justify-between min-h-[430px] bg-black">
              <div
                className="pointer-events-none absolute inset-0 opacity-45"
                style={{
                  background:
                    'radial-gradient(ellipse 70% 55% at 80% 18%, rgba(255,255,255,0.085), transparent 70%)',
                }}
              />

              <AnimatePresence mode="wait">
                <motion.div
                  key={current.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.28, ease: VARKYRO_EASE }}
                  className="relative z-10 flex flex-col justify-between h-full gap-5"
                >
                  {/* Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl border border-white/15 bg-[#0D0D11] flex items-center justify-center text-white shrink-0">
                        {current.icon}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-mono text-zinc-500 uppercase tracking-wider truncate">
                          Stage {current.code} · {current.topicTag}
                        </p>
                        <h3 className="text-base sm:text-xl font-semibold text-white truncate">
                          {current.title}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 border border-white/12 bg-[#0B0B0F] px-3 py-1.5 rounded-lg shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{current.metricValue}</span>
                    </div>
                  </div>

                  {/* Live Code + Operational Metrics Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-7 rounded-2xl border border-white/12 bg-[#08080B] overflow-hidden flex flex-col">
                      <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between bg-[#0B0B0F]">
                        <div className="flex items-center gap-2 min-w-0">
                          <Terminal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className="text-[11px] font-mono text-zinc-300 truncate">
                            {current.codeTitle}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-zinc-500 uppercase shrink-0">
                          SDK / REST
                        </span>
                      </div>
                      <pre className="p-4 text-[11px] sm:text-xs font-mono leading-relaxed text-zinc-200 overflow-x-auto flex-1">
                        <code>{current.codeLines.join('\n')}</code>
                      </pre>
                    </div>

                    <div className="md:col-span-5 flex flex-col gap-2.5">
                      {current.metrics.map((m) => (
                        <div
                          key={m.label}
                          className="flex-1 rounded-xl border border-white/12 bg-[#09090D] px-4 py-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-mono text-zinc-500 tracking-wider truncate">
                              {m.label}
                            </p>
                            <p className="text-base sm:text-lg font-semibold text-white tabular-nums mt-0.5">
                              {m.value}
                            </p>
                          </div>
                          <span className="text-[11px] font-mono text-zinc-400 shrink-0">{m.hint}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Animated Signal Flow & Steps */}
                  <div className="rounded-2xl border border-white/10 bg-[#08080A] p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="w-7 h-7 rounded-lg bg-white text-zinc-950 flex items-center justify-center">
                          <VarkyroMark size={15} variant="light" />
                        </div>
                        <span className="text-xs font-medium text-white">MMD Core Orchestrator</span>
                      </div>

                      <div className="flex-1 h-px bg-white/12 relative mx-2 overflow-hidden">
                        <motion.div
                          animate={{ x: ['-40%', '140%'] }}
                          transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                          className="absolute top-0 h-[2px] w-14 bg-white"
                        />
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-300 shrink-0">
                        <Cpu className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Synced</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {current.steps.map((stepLabel, sIdx) => (
                        <motion.div
                          key={stepLabel}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: 0.05 * sIdx, duration: 0.22 }}
                          className="rounded-lg border border-white/10 bg-black px-3 py-2 text-xs text-zinc-300 flex items-center gap-2"
                        >
                          <Webhook className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                          <span className="truncate">{stepLabel}</span>
                        </motion.div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-white/8 bg-black px-3.5 py-2 font-mono text-[11px] text-zinc-400 truncate">
                      $ {current.telemetryLine}
                    </div>
                  </div>

                  <p className="text-sm text-zinc-400 leading-relaxed">{current.subtitle}</p>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
