import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Calendar,
  Check,
  ChevronRight,
  Code2,
  Copy,
  FileCode2,
  Globe,
  Layers,
  LayoutGrid,
  Mail,
  Paperclip,
  Send,
  Shield,
  ShieldCheck,
  Terminal,
  Webhook,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import {
  GoLogoIcon,
  NextJsLogoIcon,
  NodeJsLogoIcon,
  PythonLogoIcon,
  RestApiLogoIcon,
} from '../Assets/techIcons';
import { VARKYRO_EASE } from '../Animations/motionVariants';
import type { AppView } from '../lib/types';

interface ResendReferenceShowcaseProps {
  onGetStarted: () => void;
  onOpenDocs: () => void;
  onNavigatePublic?: (view: AppView) => void;
  isSignedIn: boolean;
}

type LogTabId = 'log_details' | 'email_events' | 'webhook_endpoints';
type EndpointCardId = 'schedule' | 'batch' | 'attachment';
type CodeLangId = 'node' | 'python' | 'go' | 'curl';

const CODE_SNIPPETS: Record<
  EndpointCardId,
  Record<CodeLangId, { lines: string[]; highlightLine: number }>
> = {
  schedule: {
    node: {
      lines: [
        "import { Varkyro } from 'varkyro';",
        '',
        "const varkyro = new Varkyro('vk_live_xxxxxxxxx');",
        '',
        'await varkyro.emails.send({',
        "  from: 'Varkyro <auth@varkyro.com>',",
        "  to: ['delivered@varkyro.dev'],",
        "  subject: 'hello world',",
        "  html: '<p>it works!</p>',",
        "  scheduledAt: 'in 1 min',",
        '});',
      ],
      highlightLine: 9,
    },
    python: {
      lines: [
        'import varkyro',
        '',
        "varkyro.api_key = 'vk_live_xxxxxxxxx'",
        '',
        'varkyro.Emails.send({',
        "  'from': 'Varkyro <auth@varkyro.com>',",
        "  'to': ['delivered@varkyro.dev'],",
        "  'subject': 'hello world',",
        "  'html': '<p>it works!</p>',",
        "  'scheduled_at': 'in 1 min',",
        '})',
      ],
      highlightLine: 9,
    },
    go: {
      lines: [
        'client := varkyro.NewClient("vk_live_xxxxxxxxx")',
        '',
        'params := &varkyro.SendEmailRequest{',
        '  From:        "Varkyro <auth@varkyro.com>",',
        '  To:          []string{"delivered@varkyro.dev"},',
        '  Subject:     "hello world",',
        '  Html:        "<p>it works!</p>",',
        '  ScheduledAt: "in 1 min",',
        '}',
        '',
        'sent, err := client.Emails.Send(params)',
      ],
      highlightLine: 7,
    },
    curl: {
      lines: [
        "curl -X POST 'https://varkyro.com/api/v1/emails' \\",
        "  -H 'Authorization: Bearer vk_live_xxxxxxxxx' \\",
        "  -H 'Content-Type: application/json' \\",
        "  -d '{",
        '    "from": "Varkyro <auth@varkyro.com>",',
        '    "to": ["delivered@varkyro.dev"],',
        '    "subject": "hello world",',
        '    "html": "<p>it works!</p>",',
        '    "scheduledAt": "in 1 min"',
        "  }'",
      ],
      highlightLine: 8,
    },
  },
  batch: {
    node: {
      lines: [
        "import { Varkyro } from 'varkyro';",
        '',
        "const varkyro = new Varkyro('vk_live_xxxxxxxxx');",
        '',
        'await varkyro.batch.send([',
        "  { from: 'ops@varkyro.com', to: ['a@acme.io'], subject: 'Receipt' },",
        "  { from: 'ops@varkyro.com', to: ['b@acme.io'], subject: 'Digest' },",
        ']);',
      ],
      highlightLine: 4,
    },
    python: {
      lines: [
        'import varkyro',
        '',
        "varkyro.api_key = 'vk_live_xxxxxxxxx'",
        '',
        'varkyro.Batch.send([',
        "  {'from': 'ops@varkyro.com', 'to': ['a@acme.io'], 'subject': 'Receipt'},",
        "  {'from': 'ops@varkyro.com', 'to': ['b@acme.io'], 'subject': 'Digest'},",
        '])',
      ],
      highlightLine: 4,
    },
    go: {
      lines: [
        'client := varkyro.NewClient("vk_live_xxxxxxxxx")',
        '',
        'batch := []*varkyro.SendEmailRequest{',
        '  {From: "ops@varkyro.com", To: []string{"a@acme.io"}, Subject: "Receipt"},',
        '  {From: "ops@varkyro.com", To: []string{"b@acme.io"}, Subject: "Digest"},',
        '}',
        'sent, err := client.Batch.Send(batch)',
      ],
      highlightLine: 6,
    },
    curl: {
      lines: [
        "curl -X POST 'https://varkyro.com/api/v1/emails/batch' \\",
        "  -H 'Authorization: Bearer vk_live_xxxxxxxxx' \\",
        "  -H 'Content-Type: application/json' \\",
        '  -d \'[{"from":"ops@varkyro.com","to":["a@acme.io"],"subject":"Receipt"}]\'',
      ],
      highlightLine: 0,
    },
  },
  attachment: {
    node: {
      lines: [
        "import { Varkyro } from 'varkyro';",
        '',
        "const varkyro = new Varkyro('vk_live_xxxxxxxxx');",
        '',
        'await varkyro.emails.send({',
        "  from: 'billing@varkyro.com',",
        "  to: ['finance@acme.io'],",
        "  subject: 'Monthly Invoice',",
        '  attachments: [{',
        "    filename: 'invoice-2026-12.pdf',",
        "    path: 'https://cdn.varkyro.com/docs/invoice.pdf',",
        '  }],',
        '});',
      ],
      highlightLine: 8,
    },
    python: {
      lines: [
        'import varkyro',
        '',
        "varkyro.api_key = 'vk_live_xxxxxxxxx'",
        '',
        'varkyro.Emails.send({',
        "  'from': 'billing@varkyro.com',",
        "  'to': ['finance@acme.io'],",
        "  'subject': 'Monthly Invoice',",
        "  'attachments': [{'filename': 'invoice.pdf', 'content': b64_pdf}],",
        '})',
      ],
      highlightLine: 8,
    },
    go: {
      lines: [
        'client := varkyro.NewClient("vk_live_xxxxxxxxx")',
        '',
        'params := &varkyro.SendEmailRequest{',
        '  From: "billing@varkyro.com",',
        '  To:   []string{"finance@acme.io"},',
        '  Attachments: []*varkyro.Attachment{{',
        '    Filename: "invoice.pdf", Content: pdfBytes,',
        '  }},',
        '}',
      ],
      highlightLine: 5,
    },
    curl: {
      lines: [
        "curl -X POST 'https://varkyro.com/api/v1/emails' \\",
        "  -H 'Authorization: Bearer vk_live_xxxxxxxxx' \\",
        "  -H 'Content-Type: application/json' \\",
        "  -d '{",
        '    "from": "billing@varkyro.com",',
        '    "to": ["finance@acme.io"],',
        '    "subject": "Monthly Invoice",',
        '    "attachments": [{"filename": "invoice.pdf", "path": "..."}]',
        "  }'",
      ],
      highlightLine: 7,
    },
  },
};

const STACK_LOGOS: Array<{ label: string; glyph: React.ReactNode }> = [
  { label: 'Node.js', glyph: <span className="font-mono text-xs font-bold tracking-tight">JS</span> },
  { label: 'Next.js', glyph: <span className="font-sans text-xl font-semibold leading-none">N</span> },
  { label: 'Nuxt', glyph: <span className="font-sans text-base font-bold leading-none">▲▲</span> },
  { label: 'Varkyro', glyph: <VarkyroMark size={20} variant="dark" className="opacity-70 group-hover:opacity-100 transition-opacity" /> },
  { label: 'Python', glyph: <PythonLogoIcon size={22} className="grayscale opacity-70 group-hover:opacity-100 group-hover:grayscale-0 transition-all" /> },
  { label: 'Ruby', glyph: <span className="font-serif text-lg leading-none">◆</span> },
  { label: 'PHP', glyph: <span className="font-serif italic text-sm font-bold">php</span> },
  { label: 'Laravel', glyph: <Layers className="w-5 h-5" /> },
  { label: 'Serverless', glyph: <span className="font-sans text-lg font-bold leading-none">⚡</span> },
  { label: 'Bun', glyph: <span className="w-5 h-5 rounded-full border-2 border-current inline-block" /> },
  { label: 'Go', glyph: <GoLogoIcon size={24} className="grayscale opacity-70 group-hover:opacity-100 group-hover:grayscale-0 transition-all" /> },
  { label: 'Java', glyph: <span className="font-serif text-base font-semibold">Jv</span> },
  { label: 'Elixir', glyph: <span className="text-lg leading-none">💧</span> },
  { label: 'Rust', glyph: <span className="font-serif text-base font-bold tracking-tight">Rs</span> },
  { label: 'Lambda', glyph: <span className="font-serif text-xl leading-none">λ</span> },
  { label: 'Express', glyph: <NodeJsLogoIcon size={20} className="grayscale opacity-70 group-hover:opacity-100 group-hover:grayscale-0 transition-all" /> },
  { label: 'Cloud', glyph: <Globe className="w-5 h-5" /> },
  { label: 'REST', glyph: <RestApiLogoIcon size={20} className="opacity-75 group-hover:opacity-100 transition-opacity" /> },
  { label: 'Webhooks', glyph: <Webhook className="w-5 h-5" /> },
  { label: 'Django', glyph: <span className="font-serif text-base font-bold">dj</span> },
  { label: 'Next Edge', glyph: <NextJsLogoIcon size={20} className="grayscale opacity-70 group-hover:opacity-100 transition-all" /> },
  { label: 'Astro', glyph: <span className="font-sans text-lg font-semibold leading-none">A</span> },
  { label: 'CLI', glyph: <Terminal className="w-5 h-5" /> },
  { label: 'SDK', glyph: <FileCode2 className="w-5 h-5" /> },
];

export const ResendReferenceShowcase: React.FC<ResendReferenceShowcaseProps> = ({
  onGetStarted,
  onOpenDocs,
  onNavigatePublic,
  isSignedIn,
}) => {
  const [activeLogTab, setActiveLogTab] = useState<LogTabId>('log_details');
  const [activeEndpoint, setActiveEndpoint] = useState<EndpointCardId>('schedule');
  const [activeLang, setActiveLang] = useState<CodeLangId>('node');
  const [copiedCode, setCopiedCode] = useState(false);

  const currentSnippet = CODE_SNIPPETS[activeEndpoint][activeLang];

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(currentSnippet.lines.join('\n'));
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="bg-black text-white">
      {/* 1. Reference 001507 — Email API that just works (3D Beveled Emblem + Editorial Serif Hero) */}
      <section className="relative py-24 sm:py-28 px-5 sm:px-6 border-t border-white/10 overflow-hidden text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2 w-[340px] h-[220px] rounded-full blur-3xl opacity-35"
          style={{
            background:
              'radial-gradient(circle, rgba(234,179,8,0.22) 0%, rgba(255,255,255,0.06) 45%, transparent 75%)',
          }}
        />

        <div className="relative z-10 max-w-2xl mx-auto">
          {/* 3D Beveled Dark Squircle Emblem */}
          <motion.div
            whileHover={{ scale: 1.04, y: -2 }}
            transition={{ duration: 0.25, ease: VARKYRO_EASE }}
            className="w-28 h-28 sm:w-32 sm:h-32 mx-auto mb-10 rounded-[28px] border border-amber-400/25 bg-gradient-to-b from-[#1F1F23] via-[#0B0B0D] to-[#040405] flex items-center justify-center shadow-[0_28px_80px_rgba(0,0,0,0.92),inset_0_1px_1px_rgba(255,255,255,0.22),inset_0_-12px_28px_rgba(234,179,8,0.09)] relative"
          >
            <div className="absolute inset-2.5 rounded-[20px] border border-white/10 pointer-events-none" />
            <ChevronRight
              className="w-16 h-16 sm:w-20 sm:h-20 text-zinc-200 drop-shadow-[0_6px_18px_rgba(234,179,8,0.32)]"
              strokeWidth={2.4}
              aria-hidden="true"
            />
          </motion.div>

          <h2 className="font-serif text-[clamp(2.6rem,6vw,4.5rem)] leading-[1.03] tracking-[-0.02em] text-white text-balance">
            Email API that <span className="italic font-normal text-zinc-100">just</span> works
          </h2>
          <p className="mt-5 text-base sm:text-lg text-zinc-400 max-w-md mx-auto leading-relaxed">
            Quickly integrate email into your application with a powerful and easy-to-use REST API.
          </p>

          <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              type="button"
              onClick={onGetStarted}
              className="px-7 py-3.5 rounded-2xl border border-white/20 bg-gradient-to-b from-[#1A1A1F] to-[#0C0C0F] hover:border-white/45 text-white text-sm font-medium inline-flex items-center gap-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.7)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{isSignedIn ? 'Open workspace' : 'Get started'}</span>
              <ChevronRight className="w-4 h-4 text-zinc-400" />
            </button>
            <button
              type="button"
              onClick={onOpenDocs}
              className="px-5 py-3 text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Documentation</span>
              <ChevronRight className="w-4 h-4 text-zinc-500" />
            </button>
          </div>
        </div>
      </section>

      {/* 2. Reference 001512 — Log details / Email events / Webhook endpoints + Interactive Dark Dashboard */}
      <section className="py-20 sm:py-24 px-5 sm:px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto">
          <div className="max-w-2xl mx-auto text-center sm:text-left mb-10">
            <p className="text-base sm:text-lg text-zinc-400 leading-relaxed">
              Inspect every header, event, and payload body. Collect and analyze real-time data on API traffic. Fix critical issues before they impact your application.
            </p>
          </div>

          {/* 3 Interactive Stacked Selector Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-7">
            {(
              [
                {
                  id: 'log_details' as const,
                  title: 'Log details',
                  icon: <Layers className="w-5 h-5" />,
                },
                {
                  id: 'email_events' as const,
                  title: 'Email events',
                  icon: <Mail className="w-5 h-5" />,
                },
                {
                  id: 'webhook_endpoints' as const,
                  title: 'Webhook endpoints',
                  icon: <Webhook className="w-5 h-5" />,
                },
              ] as const
            ).map((item) => {
              const active = activeLogTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveLogTab(item.id)}
                  className={`w-full rounded-2xl border p-4 sm:p-5 flex items-center gap-4 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-emerald-500/40 bg-gradient-to-b from-[#111614] to-[#080A09] shadow-[0_0_28px_rgba(16,185,129,0.12)]'
                      : 'border-white/10 bg-[#070709] hover:border-white/25'
                  }`}
                >
                  <span
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                      active
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-400'
                        : 'border-white/12 bg-white/[0.04] text-zinc-300'
                    }`}
                  >
                    {item.icon}
                  </span>
                  <span className="text-sm sm:text-base font-medium text-white">
                    {item.title}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Detailed Dark Varkyro Pro Dashboard Mockup */}
          <div className="rounded-2xl border border-white/14 bg-[#050507] overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.9)]">
            <div className="grid grid-cols-1 md:grid-cols-12 min-h-[340px]">
              {/* Sidebar */}
              <div className="hidden md:flex md:col-span-3 lg:col-span-2 flex-col justify-between border-r border-white/10 bg-[#08080A] p-4 text-[11px]">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                      <VarkyroMark size={14} variant="dark" />
                      <span>Varkyro</span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white/8 border border-white/12 text-[9px] font-mono text-zinc-300">
                      Pro
                    </span>
                  </div>
                  <div className="space-y-1 text-zinc-500">
                    {[
                      { label: 'Emails', active: activeLogTab === 'email_events' },
                      { label: 'Broadcasts', active: false },
                      { label: 'Audience', active: false },
                      { label: 'Metrics', active: false },
                      { label: 'Domains', active: false },
                      { label: 'Logs', active: activeLogTab === 'log_details' },
                      { label: 'API Keys', active: false },
                      { label: 'Webhooks', active: activeLogTab === 'webhook_endpoints' },
                      { label: 'Settings', active: false },
                    ].map((nav) => (
                      <div
                        key={nav.label}
                        className={`px-2.5 py-1.5 rounded-lg font-medium ${
                          nav.active
                            ? 'bg-white/10 text-white border border-white/10'
                            : 'text-zinc-500'
                        }`}
                      >
                        {nav.label}
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-[10px] font-mono text-zinc-500 truncate pt-3 border-t border-white/8">
                  you@domain.com
                </p>
              </div>

              {/* Dynamic Content Pane */}
              <div className="md:col-span-9 lg:col-span-10 p-5 sm:p-6 text-left space-y-5">
                {activeLogTab === 'log_details' && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-xl border border-emerald-500/35 bg-emerald-500/10 flex items-center justify-center text-emerald-400 shrink-0">
                          <Layers className="w-4 h-4" />
                        </span>
                        <div>
                          <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                            Log
                          </p>
                          <p className="text-sm sm:text-base font-mono font-semibold text-white">
                            POST /api/v1/emails
                          </p>
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 text-[11px] font-mono text-emerald-300 tabular-nums">
                        200
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs font-mono">
                      <div>
                        <p className="text-[10px] text-zinc-500 uppercase">Endpoint</p>
                        <p className="text-zinc-200 mt-1 truncate">/emails</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 uppercase">Date</p>
                        <p className="text-zinc-200 mt-1 tabular-nums">4m ago</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 uppercase">Status</p>
                        <p className="text-emerald-400 mt-1 tabular-nums">200</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 uppercase">Method</p>
                        <p className="text-zinc-200 mt-1">POST</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-zinc-500 uppercase">User-Agent</p>
                        <p className="text-zinc-200 mt-1 truncate">varkyro-node:1.0.0</p>
                      </div>
                    </div>

                    <div className="space-y-3 font-mono text-[11px] sm:text-xs">
                      <div className="rounded-xl border border-white/10 bg-black p-4 overflow-x-auto">
                        <p className="text-[11px] font-sans font-medium text-zinc-400 mb-2">
                          Response Body
                        </p>
                        <pre className="text-zinc-300 leading-relaxed whitespace-pre">
{`{
  "id": "104600e7-172c-4662-ae8f-ac51ac074960"
}`}
                        </pre>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-black p-4 overflow-x-auto">
                        <p className="text-[11px] font-sans font-medium text-zinc-400 mb-2">
                          Request Body
                        </p>
                        <pre className="text-zinc-300 leading-relaxed whitespace-pre">
{`{
  "to": ["delivered@varkyro.dev"],
  "from": "Varkyro <notifications@varkyro.com>",
  "html": "<!DOCTYPE html><html><body><p>Welcome to Varkyro.</p></body></html>"
}`}
                        </pre>
                      </div>
                    </div>
                  </>
                )}

                {activeLogTab === 'email_events' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-4">
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                          Message Lifecycle
                        </p>
                        <p className="text-sm sm:text-base font-semibold text-white">
                          Real-Time Email Events
                        </p>
                      </div>
                      <span className="text-xs font-mono text-emerald-400">TLS 1.3 · DKIM Pass</span>
                    </div>
                    <div className="divide-y divide-white/8 text-xs font-mono">
                      {[
                        { stage: 'Queued', detail: 'msg_104600e7 accepted into outbound worker', time: '00:00.01s' },
                        { stage: 'Sent', detail: 'Handshaked with recipient MX via STARTTLS', time: '00:00.38s' },
                        { stage: 'Delivered', detail: 'SMTP 250 2.0.0 OK · SPF & DKIM aligned', time: '00:00.62s' },
                        { stage: 'Opened', detail: 'First open event verified via webhook', time: '00:04.10s' },
                      ].map((row) => (
                        <div key={row.stage} className="py-3.5 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="text-white font-semibold">{row.stage}</span>
                            <span className="text-zinc-400 ml-3">{row.detail}</span>
                          </div>
                          <span className="text-zinc-500 tabular-nums">{row.time}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeLogTab === 'webhook_endpoints' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                          Signed Webhook Delivery
                        </p>
                        <p className="text-sm sm:text-base font-mono text-white">
                          https://api.yourapp.com/webhooks/varkyro
                        </p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 text-[11px] font-mono text-emerald-300">
                        Active · HMAC-SHA256
                      </span>
                    </div>
                    <div className="divide-y divide-white/8 text-xs font-mono">
                      {[
                        { evt: 'email.delivered', status: '200 OK', ms: '84ms' },
                        { evt: 'email.sent', status: '200 OK', ms: '71ms' },
                        { evt: 'domain.verified', status: '200 OK', ms: '96ms' },
                      ].map((item) => (
                        <div key={item.evt} className="py-3.5 flex items-center justify-between gap-3">
                          <span className="text-zinc-200">{item.evt}</span>
                          <div className="flex items-center gap-4 tabular-nums">
                            <span className="text-zinc-500">{item.ms}</span>
                            <span className="text-emerald-400">{item.status}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. References 001528, 001532, 001534 — Extensible: An API endpoint for any use case */}
      <section className="relative py-24 px-5 sm:px-6 border-t border-white/10 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.45) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div className="relative z-10 max-w-4xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="inline-flex items-center gap-2 text-xs text-zinc-300 mb-4">
              <LayoutGrid className="w-4 h-4 text-zinc-400" />
              <span>Extensible</span>
            </div>
            <h2 className="font-serif text-[clamp(2.4rem,5.4vw,4rem)] leading-[1.06] tracking-[-0.02em] text-white text-balance">
              An API endpoint for any use case
            </h2>
            <p className="mt-4 text-base text-zinc-400 max-w-xl mx-auto leading-relaxed">
              Do more with your emails using flexible API endpoints. Send attachments, schedule using natural language, or trigger batch emails with ease.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
              <button
                type="button"
                onClick={onOpenDocs}
                className="px-6 py-3 rounded-2xl border border-white/20 bg-gradient-to-b from-[#1A1A1F] to-[#0C0C0F] hover:border-white/45 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>See API Docs</span>
                <ChevronRight className="w-4 h-4 text-zinc-400" />
              </button>
              <button
                type="button"
                onClick={onGetStarted}
                className="px-5 py-2.5 text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Get API key</span>
                <ChevronRight className="w-4 h-4 text-zinc-500" />
              </button>
            </div>
          </div>

          {/* Interactive Endpoint Cards (001532) */}
          <div className="space-y-3.5 mb-6">
            {(
              [
                {
                  id: 'schedule' as const,
                  title: 'Schedule email',
                  method: 'POST',
                  desc: 'Send emails at a specific time without additional complexity.',
                  icon: <Calendar className="w-5 h-5" />,
                },
                {
                  id: 'batch' as const,
                  title: 'Batch emails',
                  method: 'POST',
                  desc: 'Trigger up to 100 personalized transactional messages in one atomic API call.',
                  icon: <Layers className="w-5 h-5" />,
                },
                {
                  id: 'attachment' as const,
                  title: 'Send attachment',
                  method: 'POST',
                  desc: 'Include PDF invoices, receipts, and encrypted assets securely via URL or base64.',
                  icon: <Paperclip className="w-5 h-5" />,
                },
              ] as const
            ).map((card) => {
              const selected = activeEndpoint === card.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setActiveEndpoint(card.id)}
                  className={`w-full rounded-2xl border p-5 sm:p-6 text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-sky-400/50 bg-[#070B10] shadow-[0_0_32px_rgba(56,189,248,0.12)]'
                      : 'border-white/12 bg-[#070709] hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0">
                      <span
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                          selected
                            ? 'border-sky-400/50 bg-sky-400/12 text-sky-300'
                            : 'border-white/14 bg-white/[0.04] text-zinc-200'
                        }`}
                      >
                        {card.icon}
                      </span>
                      <span className="text-base sm:text-lg font-semibold text-white">
                        {card.title}
                      </span>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full border text-[11px] font-mono shrink-0 ${
                        selected
                          ? 'border-sky-400/45 bg-sky-400/10 text-sky-300'
                          : 'border-white/12 bg-white/[0.04] text-zinc-400'
                      }`}
                    >
                      {card.method}
                    </span>
                  </div>
                  {selected && (
                    <p className="mt-4 text-sm text-zinc-400 leading-relaxed pl-0 sm:pl-15">
                      {card.desc}
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Interactive Code Window with Blue Highlighted Line (001534) */}
          <div className="rounded-2xl border border-white/14 bg-[#050507] overflow-hidden shadow-[0_28px_80px_rgba(0,0,0,0.9)]">
            <div className="flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5 border-b border-white/10 bg-[#0A0A0D]">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full border border-white/25" />
                <span className="w-2.5 h-2.5 rounded-full border border-white/25" />
                <span className="w-2.5 h-2.5 rounded-full border border-white/25" />
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Select SDK language"
                  value={activeLang}
                  onChange={(e) => setActiveLang(e.target.value as CodeLangId)}
                  className="bg-transparent text-xs font-medium text-zinc-200 focus:outline-none cursor-pointer pr-1"
                >
                  <option value="node" className="bg-zinc-950 text-white">Node.js</option>
                  <option value="python" className="bg-zinc-950 text-white">Python</option>
                  <option value="go" className="bg-zinc-950 text-white">Go</option>
                  <option value="curl" className="bg-zinc-950 text-white">cURL</option>
                </select>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  aria-label="Copy code snippet"
                  className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="py-4 font-mono text-xs sm:text-[13px] leading-6 overflow-x-auto text-left">
              {currentSnippet.lines.map((line, idx) => {
                const isHighlighted = idx === currentSnippet.highlightLine;
                return (
                  <div
                    key={`${activeEndpoint}-${activeLang}-${idx}`}
                    className={`px-4 sm:px-5 whitespace-pre ${
                      isHighlighted
                        ? 'bg-sky-500/15 border-l-2 border-sky-400 text-sky-100'
                        : 'border-l-2 border-transparent text-zinc-300'
                    }`}
                  >
                    {line || ' '}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Reference 001539 — Developer-First: Send emails with your favorite stack */}
      <section className="relative py-24 px-5 sm:px-6 border-t border-white/10 overflow-hidden text-center">
        <div className="max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 text-xs text-zinc-300 mb-4">
            <Code2 className="w-4 h-4 text-zinc-400" />
            <span>Developer-First</span>
          </div>
          <h2 className="font-serif text-[clamp(2.4rem,5.4vw,4rem)] leading-[1.06] tracking-[-0.02em] text-white text-balance">
            Send emails with your favorite stack
          </h2>
          <p className="mt-4 text-base text-zinc-400 max-w-lg mx-auto leading-relaxed">
            A simple, elegant interface so you can start sending emails in minutes. It fits right into your code with SDKs for your favorite programming languages.
          </p>

          <div className="mt-14 grid grid-cols-4 sm:grid-cols-6 gap-y-8 gap-x-4 max-w-2xl mx-auto items-center justify-items-center">
            {STACK_LOGOS.map((item) => (
              <div
                key={item.label}
                title={item.label}
                aria-label={item.label}
                className="group w-12 h-12 rounded-xl flex items-center justify-center text-zinc-500 hover:text-white transition-colors"
              >
                {item.glyph}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Reference 001542 — Developer Testimonial Quote */}
      <section className="py-24 px-5 sm:px-6 border-t border-white/10 text-center">
        <div className="max-w-2xl mx-auto">
          <div className="w-16 h-16 mx-auto mb-9 rounded-full border border-white/14 bg-gradient-to-b from-[#17171B] to-[#08080A] flex items-center justify-center shadow-[0_14px_40px_rgba(0,0,0,0.85)]">
            <VarkyroMark size={24} variant="dark" />
          </div>
          <blockquote className="text-xl sm:text-2xl leading-[1.45] tracking-[-0.01em] text-zinc-100 font-normal text-balance">
            &ldquo;Transitioning into production with Varkyro was a breeze due to its straightforward API and effortless setup. Varkyro is the developer-centric email API that is actually a joy to work with.&rdquo;
          </blockquote>
          <div className="mt-9 inline-flex items-center gap-3.5 text-left">
            <div className="w-11 h-11 rounded-full border border-white/20 bg-gradient-to-br from-zinc-700 via-zinc-800 to-zinc-950 flex items-center justify-center text-sm font-semibold text-white shrink-0">
              AM
            </div>
            <div>
              <p className="text-sm font-medium text-white">Aarav Mehta</p>
              <p className="text-xs text-zinc-500">Founder &amp; CTO, Northstar Cloud</p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. References 001546, 001549, 001551, 001553 — Reliable: The API that you can trust */}
      <section className="py-24 px-5 sm:px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <div className="inline-flex items-center gap-2 text-xs text-zinc-300 mb-4">
              <Shield className="w-4 h-4 text-zinc-400" />
              <span>Reliable</span>
            </div>
            <h2 className="font-serif text-[clamp(2.4rem,5.4vw,4rem)] leading-[1.06] tracking-[-0.02em] text-white text-balance">
              The API that you can trust
            </h2>
            <p className="mt-4 text-base text-zinc-400 max-w-lg mx-auto leading-relaxed">
              The support that your business needs. The reliability that your team needs. The security that your mission-critical application needs.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-white">
                <Activity className="w-4 h-4 text-zinc-400" />
                <h3 className="text-xl font-medium text-white">99.9% uptime</h3>
              </div>
              <p className="text-sm text-zinc-400 leading-relaxed">
                APIs that are built from the ground up to be highly available, reliable, and scalable.
              </p>
              <button
                type="button"
                onClick={() => document.getElementById('control')?.scrollIntoView({ behavior: 'smooth' })}
                className="px-4 py-2 rounded-full border border-white/15 bg-[#0D0D10] hover:border-white/35 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>View status</span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-white">
                <ShieldCheck className="w-4 h-4 text-zinc-400" />
                <h3 className="text-xl font-medium text-white">Secure &amp; compliant</h3>
              </div>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Committed to the security and privacy of customer data with strict tenant isolation, TLS 1.3, and 2048-bit DKIM.
              </p>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('security')}
                className="px-4 py-2 rounded-full border border-white/15 bg-[#0D0D10] hover:border-white/35 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>Visit security</span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 text-white">
                <Send className="w-4 h-4 text-zinc-400" />
                <h3 className="text-xl font-medium text-white">Premium support</h3>
              </div>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Get the help you need, whenever you need it, with response SLAs and dedicated engineering channels.
              </p>
              <button
                type="button"
                onClick={() =>
                  document.getElementById('enterprise-contact')?.scrollIntoView({ behavior: 'smooth' })
                }
                className="px-4 py-2 rounded-full border border-white/15 bg-[#0D0D10] hover:border-white/35 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <span>See enterprise</span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
