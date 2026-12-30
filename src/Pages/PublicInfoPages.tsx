import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  Code2,
  Cookie,
  Database,
  ExternalLink,
  FileText,
  Globe,
  HardDriveDownload,
  Inbox,
  KeyRound,
  Layers,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  RefreshCw,
  Scale,
  Send,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
  Users,
  Webhook,
  Workflow,
  X,
} from 'lucide-react';
import { Navbar } from '../Components/Navbar';
import { VarkyroWordmark } from '../Logo';
import { PricingPage } from './PricingPage';
import { submitEnterpriseInquiry, submitPublicUnsubscribe } from '../lib/apiClient';
import type { AppView, BillingCycle } from '../lib/types';

export interface PublicInfoPagesProps {
  view: AppView;
  isSignedIn: boolean;
  onNavigatePublic: (view: AppView) => void;
  onNavigateLogin: () => void;
  onNavigateSignup: () => void;
  onNavigateAccount?: () => void;
  onEnterWorkspace: () => void;
  onSelectPlan?: (planSlug: string, cycle: BillingCycle) => void;
}

const LEGAL_OWNER_NOTICE =
  'Published by VARKYRO, founded and owned by Kunal Sagar (Uttar Pradesh, India). For legal, privacy, or grievance inquiries contact sales@varkyro.com.';

// Official founder social links — preserved character-for-character as supplied.
const FOUNDER_SOCIAL_LINKS = {
  instagram:
    'https://www.instagram.com/varkyro.c?utm_source=qr&hvrq=Nnpza2l5bnNrdHdp',
  x: 'https://x.com/varkyroT',
  linkedin:
    'https://www.linkedin.com/in/kunal-sagar-428358457?utm_source=share_via&utm_content=profile&utm_medium=member_android',
} as const;

const PAGE_META: Partial<Record<AppView, { title: string; description: string }>> = {
  features: {
    title: 'Features — VARKYRO Email Platform',
    description:
      'Explore implemented VARKYRO features: transactional email, campaigns, domain verification, templates, analytics, API keys, webhooks, mailboxes, automations, and team workspaces.',
  },
  integrations: {
    title: 'Integrations & SDKs — VARKYRO',
    description:
      'Connect VARKYRO via SMTP, REST API v1, signed webhooks, direct Google and GitHub OAuth, multi-provider email routing, S3-compatible storage, and official SDKs.',
  },
  'trust-scale': {
    title: 'Trust & Scale — VARKYRO Architecture',
    description:
      'Learn about VARKYRO infrastructure architecture, durable queue processing, PostgreSQL persistence, tenant isolation, backups, and monitoring.',
  },
  pricing: {
    title: 'Pricing — VARKYRO Email Platform',
    description:
      'Compare VARKYRO Free and paid plans, usage limits, billing periods, and Razorpay checkout flows enforced by backend subscription guards.',
  },
  security: {
    title: 'Security — VARKYRO Architecture & Controls',
    description:
      'Review VARKYRO security controls: Argon2id password hashing, HttpOnly rotating sessions, CSRF double-submit guards, webhook signatures, rate limiting, and attachment scanning.',
  },
  services: {
    title: 'Services — VARKYRO Email Platform',
    description:
      'VARKYRO services covering transactional email delivery, custom domain mailboxes, DNS & domain health audits, OTP authentication, WhatsApp messaging, and developer SDKs.',
  },
  about: {
    title: 'About VARKYRO — Company & Vision',
    description:
      'About VARKYRO, founded by Kunal Sagar in Uttar Pradesh, India, delivering unified email, domain, authentication, and messaging infrastructure.',
  },
  founder: {
    title: 'Kunal Sagar — Founder & CEO of VARKYRO',
    description:
      'Official founder profile for Kunal Sagar, Founder & CEO of VARKYRO, with verified social media links and platform contact details.',
  },
  privacy: {
    title: 'Privacy Policy — VARKYRO',
    description: 'How VARKYRO collects, stores, isolates, exports, and deletes workspace data.',
  },
  terms: {
    title: 'Terms of Service — VARKYRO',
    description: 'Terms governing use of the VARKYRO Email Platform, APIs, and integrations.',
  },
  cookies: {
    title: 'Cookie & Session Storage Policy — VARKYRO',
    description:
      'Details on VARKYRO essential HttpOnly session cookies, rotating refresh cookies, double-submit CSRF cookie, and OAuth nonce cookies.',
  },
  'acceptable-use': {
    title: 'Acceptable Use Policy — VARKYRO',
    description:
      'Rules prohibiting spam, phishing, spoofing, unconsented bulk messaging, and abuse on the VARKYRO Email Platform.',
  },
  contact: {
    title: 'Contact — VARKYRO',
    description: 'Contact VARKYRO for infrastructure inquiries, security disclosures, abuse reports, or support.',
  },
  help: {
    title: 'Help & Documentation — VARKYRO',
    description:
      'Developer quick-start guide, authentication overview, API v1 endpoints, SDK directory, and troubleshooting documentation for VARKYRO.',
  },
  unsubscribe: {
    title: 'Unsubscribe — VARKYRO',
    description: 'Manage your email preferences and unsubscribe from messages dispatched via VARKYRO.',
  },
  'not-found': {
    title: 'Page Not Found (404) — VARKYRO',
    description: 'The requested VARKYRO route could not be found.',
  },
};

export const PublicInfoPages: React.FC<PublicInfoPagesProps> = ({
  view,
  isSignedIn,
  onNavigatePublic,
  onNavigateLogin,
  onNavigateSignup,
  onNavigateAccount,
  onEnterWorkspace,
  onSelectPlan,
}) => {
  const [portraitOpen, setPortraitOpen] = useState(false);
  const [portraitImgError, setPortraitImgError] = useState(false);

  // Hosted unsubscribe state
  const [unsubEmail, setUnsubEmail] = useState('');
  const [unsubContactId, setUnsubContactId] = useState('');
  const [unsubSubmitting, setUnsubSubmitting] = useState(false);
  const [unsubStatus, setUnsubStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [unsubMessage, setUnsubMessage] = useState('');

  // Contact form state
  const [contactEmail, setContactEmail] = useState('');
  const [contactWebsite, setContactWebsite] = useState('');
  const [contactVolume, setContactVolume] = useState('Under 100k / mo');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactStatus, setContactStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [contactMessage, setContactMessage] = useState('');

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    const meta = PAGE_META[view];
    if (!meta) return;
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) {
      descEl.setAttribute('content', meta.description);
    }
  }, [view]);

  useEffect(() => {
    if (view !== 'unsubscribe') return;
    try {
      const params = new URLSearchParams(window.location.search);
      const qEmail = params.get('email') || '';
      const qContact = params.get('contact') || params.get('contactId') || '';
      if (qEmail) setUnsubEmail(qEmail);
      if (qContact) setUnsubContactId(qContact);
    } catch {
      // ignore query parsing errors
    }
  }, [view]);

  const handleUnsubscribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unsubEmail.trim() && !unsubContactId.trim()) {
      setUnsubStatus('error');
      setUnsubMessage('Please provide an email address or contact ID.');
      return;
    }
    setUnsubSubmitting(true);
    setUnsubStatus('idle');
    setUnsubMessage('');
    try {
      const res = await submitPublicUnsubscribe({
        email: unsubEmail.trim() || undefined,
        contactId: unsubContactId.trim() || undefined,
      });
      setUnsubStatus('success');
      setUnsubMessage(
        res.message || 'Your address has been unsubscribed and added to the suppression list.'
      );
    } catch (err) {
      setUnsubStatus('error');
      setUnsubMessage(
        err instanceof Error ? err.message : 'Unable to process unsubscribe request.'
      );
    } finally {
      setUnsubSubmitting(false);
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactEmail.trim()) {
      setContactStatus('error');
      setContactMessage('Please enter a valid work email address.');
      return;
    }
    setContactSubmitting(true);
    setContactStatus('idle');
    setContactMessage('');
    try {
      await submitEnterpriseInquiry({
        email: contactEmail.trim(),
        website: contactWebsite.trim(),
        volume: contactVolume,
      });
      setContactStatus('success');
      setContactMessage('Your inquiry has been logged. Our team will follow up at the email provided.');
      setContactEmail('');
      setContactWebsite('');
    } catch (err) {
      setContactStatus('error');
      setContactMessage(
        err instanceof Error
          ? err.message
          : 'Unable to submit inquiry right now. You may email ks9739116@gmail.com directly.'
      );
    } finally {
      setContactSubmitting(false);
    }
  };

  const footerLink = (target: AppView, label: string, highlight?: boolean) => (
    <a
      href={target === 'landing' ? '/' : `/${target}`}
      onClick={(e) => {
        e.preventDefault();
        onNavigatePublic(target);
      }}
      className={`text-xs transition-colors whitespace-nowrap ${
        highlight
          ? 'text-emerald-400 hover:text-emerald-300 font-medium'
          : view === target
          ? 'text-white font-medium'
          : 'text-zinc-400 hover:text-white'
      }`}
    >
      {label}
    </a>
  );

  return (
    <div className="min-h-screen bg-[#040405] text-white flex flex-col selection:bg-white selection:text-black">
      <Navbar
        onNavigateLogin={onNavigateLogin}
        onNavigateSignup={onNavigateSignup}
        onNavigateAccount={onNavigateAccount}
        onEnterWorkspace={onEnterWorkspace}
        onNavigatePublic={onNavigatePublic}
        activeView={view}
        isSignedIn={isSignedIn}
      />

      {view === 'pricing' ? (
        <main className="flex-1 w-full bg-black">
          <PricingPage
            mode="landing"
            onSelectPlanUnauthenticated={(planSlug, cycle) => {
              if (onSelectPlan) {
                onSelectPlan(planSlug, cycle);
              } else {
                onNavigateSignup();
              }
            }}
            onContactEnterprise={() => onNavigatePublic('contact')}
          />
        </main>
      ) : (
        <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-6 py-12 sm:py-16">
          {view === 'features' && (
            <section className="space-y-12">
              <div className="space-y-4 max-w-3xl">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">
                  Implemented Platform Capabilities
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white">
                  Everything You Need to Send, Receive, and Verify Email
                </h1>
                <p className="text-base text-zinc-400 leading-relaxed">
                  Every feature listed below maps to an implemented backend route and dashboard workflow
                  inside VARKYRO. External delivery requires your own valid provider or SMTP credentials.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[
                  {
                    icon: <Send className="w-5 h-5 text-red-400" />,
                    title: 'Transactional Email',
                    desc: 'Single and batch email dispatch via REST API v1 with idempotency keys, suppression checks, multi-provider routing, and honest sandbox/live status reporting.',
                  },
                  {
                    icon: <Mail className="w-5 h-5 text-red-400" />,
                    title: 'Email Campaigns & Broadcasts',
                    desc: 'Contact audience management, broadcast drafts, scheduled dispatch, signed one-click unsubscribe links, and bounce/complaint suppression.',
                  },
                  {
                    icon: <Globe className="w-5 h-5 text-red-400" />,
                    title: 'Domain Management',
                    desc: 'Register custom sending and receiving domains, generate SPF/DKIM/DMARC/MX DNS records, and verify ownership with multi-resolver propagation checks.',
                  },
                  {
                    icon: <Activity className="w-5 h-5 text-red-400" />,
                    title: 'Email & Domain Verification',
                    desc: 'Account email verification tokens, single-use OTP verification, RDAP expiry lookups, STARTTLS/X.509 certificate checks, and SPF/DKIM/DMARC health scoring.',
                  },
                  {
                    icon: <FileText className="w-5 h-5 text-red-400" />,
                    title: 'Email Templates',
                    desc: 'Create, edit, preview, and reuse transactional and notification templates isolated to your workspace.',
                  },
                  {
                    icon: <Layers className="w-5 h-5 text-red-400" />,
                    title: 'Email Analytics & Logs',
                    desc: 'Request logs, delivery status tracking, provider failover telemetry, webhook delivery history, and CSV/JSON export.',
                  },
                  {
                    icon: <KeyRound className="w-5 h-5 text-red-400" />,
                    title: 'API Access & Scoped Keys',
                    desc: 'Generate SHA-256 hashed vk_live_ and vk_test_ API keys with full or sending-only permissions and optional domain scoping.',
                  },
                  {
                    icon: <Webhook className="w-5 h-5 text-red-400" />,
                    title: 'Webhooks',
                    desc: 'Outbound webhooks signed with HMAC-SHA256, SSRF-protected target validation, and official signature verification for inbound provider webhooks.',
                  },
                  {
                    icon: <Inbox className="w-5 h-5 text-red-400" />,
                    title: 'Custom Domain Mailboxes',
                    desc: 'Hosted inbox provisioning with aliases, forwarding, bulk actions, Trash recovery, scheduled sending, IMAP access, and signed 10MB attachments.',
                  },
                  {
                    icon: <Workflow className="w-5 h-5 text-red-400" />,
                    title: 'Automation Workflows',
                    desc: 'Event-driven rules, workflow version history, A/B splits, suppression guards, and durable retry queues.',
                  },
                  {
                    icon: <Users className="w-5 h-5 text-red-400" />,
                    title: 'Team & Workspace Isolation',
                    desc: 'Workspace RBAC members, per-owner resource scoping, active device session management, and admin session revocation.',
                  },
                  {
                    icon: <ShieldCheck className="w-5 h-5 text-red-400" />,
                    title: 'Native Auth & 2FA',
                    desc: 'VARKYRO-owned authentication with Argon2id passwords, HttpOnly rotating cookies, TOTP 2FA with backup codes, Email OTP, and direct Google/GitHub OAuth.',
                  },
                ].map((feat) => (
                  <div
                    key={feat.title}
                    className="rounded-2xl border border-white/10 bg-[#0A0A0D] p-6 space-y-3 hover:border-white/20 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-xl border border-red-500/20 bg-red-500/10 flex items-center justify-center">
                      {feat.icon}
                    </div>
                    <h2 className="text-base font-semibold text-white">{feat.title}</h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">{feat.desc}</p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={isSignedIn ? onEnterWorkspace : onNavigateSignup}
                  className="px-5 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{isSignedIn ? 'Open Workspace' : 'Create Free Account'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('integrations')}
                  className="px-5 py-2.5 rounded-lg border border-white/15 bg-[#0A0A0D] text-xs text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  View Integrations &amp; SDKs
                </button>
              </div>
            </section>
          )}

          {view === 'integrations' && (
            <section className="space-y-12">
              <div className="space-y-4 max-w-3xl">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">
                  Integrations &amp; Developer Ecosystem
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white">
                  Connect Your Stack Through Open Standards
                </h1>
                <p className="text-base text-zinc-400 leading-relaxed">
                  VARKYRO distinguishes clearly between built-in capabilities, integrations requiring
                  external credentials, and planned ecosystem connectors.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[
                  {
                    name: 'Self-Hosted SMTP & Relay',
                    status: 'Implemented (requires SMTP_HOST)',
                    statusColor: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
                    desc: 'Supports self-hosted Postfix or standard SMTP submission as the primary route with TLS, SPF/DKIM/DMARC guidance, and inbound SMTP listener support.',
                  },
                  {
                    name: 'REST API v1',
                    status: 'Live',
                    statusColor: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
                    desc: 'JSON endpoints under /api/v1/* with Bearer API keys (vk_live_ / vk_test_), HttpOnly cookie sessions, idempotency keys, and rate limiting.',
                  },
                  {
                    name: 'Webhooks (Outbound & Inbound)',
                    status: 'Live',
                    statusColor: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
                    desc: 'HMAC-SHA256 outbound signatures, Svix verification for Resend, HMAC verification for Mailgun/SendGrid, Meta X-Hub-Signature-256, and Twilio X-Twilio-Signature.',
                  },
                  {
                    name: 'Google OAuth 2.0 (Direct)',
                    status: 'Implemented (requires Google credentials)',
                    statusColor: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
                    desc: 'Direct backend authorization-code flow with PKCE S256, HttpOnly nonce cookie, CSRF state validation, and verified-email account linking. Zero Firebase dependency.',
                  },
                  {
                    name: 'GitHub OAuth (Direct)',
                    status: 'Implemented (requires GitHub credentials)',
                    statusColor: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
                    desc: 'Direct backend GitHub OAuth flow with browser-bound CSRF state/nonce verification and verified-email-only linking.',
                  },
                  {
                    name: 'Email Delivery Providers',
                    status: 'Implemented (requires provider keys)',
                    statusColor: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
                    desc: 'Routing adapters for SMTP, Resend, Brevo, Amazon SES v2 (SigV4), SendGrid, Mailgun, Postmark, and ZeptoMail with daily quota tracking and safe failover.',
                  },
                  {
                    name: 'Object Storage (S3-Compatible)',
                    status: 'Implemented (requires S3 env vars)',
                    statusColor: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
                    desc: 'S3-compatible PUT/GET attachment storage with retries and abort timeouts, plus local disk fallback in development and ClamAV scanning.',
                  },
                  {
                    name: 'Razorpay Billing',
                    status: 'Implemented (requires Razorpay keys)',
                    statusColor: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
                    desc: 'Server-verified checkout orders, HMAC payment and webhook signature verification, duplicate event idempotency, cancellations, and refund workflows.',
                  },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="rounded-2xl border border-white/10 bg-[#0A0A0D] p-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-base font-semibold text-white">{item.name}</h2>
                      <span
                        className={`text-[11px] font-mono px-2.5 py-0.5 rounded-full border ${item.statusColor}`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0A0A0D] p-6 sm:p-8 space-y-4">
                <h2 className="text-xl font-semibold text-white">Developer SDKs in Repository</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  SDK packages included in <span className="font-mono text-zinc-200">sdks/</span>:
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {[
                    { name: 'Node.js', status: 'Tests in CI' },
                    { name: 'JavaScript', status: 'Tests in CI' },
                    { name: 'Python', status: 'Tests in CI' },
                    { name: 'Go', status: 'Source included' },
                    { name: 'PHP', status: 'Source included' },
                    { name: 'Ruby', status: 'Source included' },
                  ].map((sdk) => (
                    <div
                      key={sdk.name}
                      className="rounded-xl border border-white/10 bg-black p-3.5 text-center space-y-1"
                    >
                      <p className="text-sm font-semibold text-white">{sdk.name}</p>
                      <p className="text-[11px] font-mono text-zinc-500">{sdk.status}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-zinc-500">
                  Planned integrations not yet live (such as native Slack, Zapier, and managed DNS auto-push
                  connectors) are not marked as active.
                </p>
              </div>
            </section>
          )}

          {view === 'trust-scale' && (
            <section className="space-y-12">
              <div className="space-y-4 max-w-3xl">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">
                  Architecture &amp; Reliability
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white">
                  Built for Predictable Delivery &amp; Honest Reliability
                </h1>
                <p className="text-base text-zinc-400 leading-relaxed">
                  VARKYRO publishes architecture facts without invented uptime percentages,
                  unverified latency claims, or fabricated throughput benchmarks.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[
                  {
                    icon: <Server className="w-5 h-5 text-red-400" />,
                    title: 'Infrastructure Architecture',
                    desc: 'Express/TypeScript API backend (Node.js 22 / Bun 1.4.5) deployed on Render (render.yaml with /api/health checks), decoupled from the Cloudflare Pages static React + Vite frontend.',
                  },
                  {
                    icon: <RefreshCw className="w-5 h-5 text-red-400" />,
                    title: 'Durable Queue Processing',
                    desc: 'PostgreSQL-backed background job queue supports scheduled email dispatch, retry backoff, dead-letter handling, and idempotent auth mail retry ticks.',
                  },
                  {
                    icon: <Database className="w-5 h-5 text-red-400" />,
                    title: 'Database Architecture',
                    desc: '21 strictly ordered SQL migrations (001–021) cover workspaces, auth sessions, domains, mailboxes, billing, Database Cloud, queues, and security hardening. Production enforces REQUIRE_SUPABASE=true.',
                  },
                  {
                    icon: <Shield className="w-5 h-5 text-red-400" />,
                    title: 'Tenant & Data Isolation',
                    desc: 'Every private table uses owner_id scoping and PostgreSQL Row Level Security policies. API routes enforce server-side session ownership checks before reading or modifying data.',
                  },
                  {
                    icon: <HardDriveDownload className="w-5 h-5 text-red-400" />,
                    title: 'Backup & Recovery',
                    desc: 'Includes scripts/backup-restore.ts, account JSON export (/api/v1/account/export), and documented migration/rollback runbooks in docs/.',
                  },
                  {
                    icon: <Activity className="w-5 h-5 text-red-400" />,
                    title: 'Health & Monitoring',
                    desc: 'Exposes /api/health and /api/health/ready readiness checks, structured request logs, provider quota alerts, and admin-only diagnostics (/api/v1/monitoring/diagnostics).',
                  },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="rounded-2xl border border-white/10 bg-[#0A0A0D] p-6 space-y-3"
                  >
                    <div className="w-10 h-10 rounded-xl border border-red-500/20 bg-red-500/10 flex items-center justify-center">
                      {card.icon}
                    </div>
                    <h2 className="text-base font-semibold text-white">{card.title}</h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">{card.desc}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-zinc-400 leading-relaxed">
                  For ownership transparency, partner disclosures, and compliance status, visit the public
                  Trust Center.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('trust')}
                  className="px-4 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium hover:bg-emerald-500/25 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Open Trust Center
                </button>
              </div>
            </section>
          )}

          {view === 'founder' && (
            <article className="space-y-12" itemScope itemType="https://schema.org/Person">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                <div className="lg:col-span-5">
                  <button
                    type="button"
                    onClick={() => setPortraitOpen(true)}
                    className="group relative block w-full overflow-hidden rounded-2xl border border-white/15 bg-[#08080A] text-left cursor-pointer"
                    aria-label="Inspect full portrait of Kunal Sagar"
                  >
                    {portraitImgError ? (
                      <div className="aspect-[4/5] w-full flex flex-col items-center justify-center bg-gradient-to-b from-zinc-900 to-[#08080A] px-6 text-center">
                        <div className="w-24 h-24 rounded-full border border-white/20 bg-white/5 flex items-center justify-center text-3xl font-serif text-white tracking-tight">
                          KS
                        </div>
                        <p className="mt-4 text-sm font-medium text-white">Kunal Sagar</p>
                        <p className="mt-1 text-xs font-mono text-zinc-400">
                          Founder &amp; CEO · VARKYRO
                        </p>
                      </div>
                    ) : (
                      <img
                        src="/assets/aistudio/file_000000002b089211b7246a1ae790d992_1fa9a87c.png"
                        alt="Kunal Sagar — Founder & CEO of VARKYRO"
                        onError={() => setPortraitImgError(true)}
                        className="w-full h-auto block object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    )}
                    <div className="px-4 py-3 border-t border-white/10 bg-[#0C0C0F] flex items-center justify-between text-xs text-zinc-300">
                      <span className="font-mono">Kunal Sagar · Founder &amp; CEO</span>
                      <span className="text-zinc-500">Preview</span>
                    </div>
                  </button>
                </div>

                <div className="lg:col-span-7 space-y-6">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-xs font-mono text-emerald-300">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Official Founder Profile</span>
                  </div>

                  <div>
                    <h1
                      className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white"
                      itemProp="name"
                    >
                      Kunal Sagar
                    </h1>
                    <p className="text-base sm:text-lg text-zinc-300 mt-2" itemProp="jobTitle">
                      Founder &amp; CEO, VARKYRO
                    </p>
                  </div>

                  <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
                    Kunal Sagar is the Founder, CEO, and Owner of VARKYRO. Only verified ownership and
                    official contact information supplied by the founder is published here.
                  </p>

                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
                      <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                        Role
                      </dt>
                      <dd className="text-sm font-medium text-white mt-1">Founder &amp; CEO</dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
                      <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                        Location
                      </dt>
                      <dd
                        className="text-sm font-medium text-white mt-1 inline-flex items-center gap-1.5"
                        itemProp="homeLocation"
                      >
                        <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                        <span>India, Uttar Pradesh</span>
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
                      <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                        Website
                      </dt>
                      <dd className="text-sm font-medium text-white mt-1">
                        <a
                          href="https://varkyro.com"
                          itemProp="url"
                          className="inline-flex items-center gap-1.5 hover:underline"
                        >
                          <Globe className="w-3.5 h-3.5 text-zinc-400" />
                          <span>www.varkyro.com</span>
                          <ExternalLink className="w-3 h-3 text-zinc-500" />
                        </a>
                      </dd>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-[#08080A] p-4">
                      <dt className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                        Direct Contact
                      </dt>
                      <dd className="text-sm font-medium text-white mt-1">
                        <a
                          href="mailto:ks9739116@gmail.com"
                          itemProp="email"
                          className="inline-flex items-center gap-1.5 hover:underline break-all"
                        >
                          <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span>ks9739116@gmail.com</span>
                        </a>
                      </dd>
                    </div>
                  </dl>

                  {/* Official Social Links — exact URLs preserved character-for-character */}
                  <div className="space-y-2.5">
                    <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">
                      Official Social Profiles
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      <a
                        href={FOUNDER_SOCIAL_LINKS.instagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-zinc-200 transition-colors"
                      >
                        <span>Instagram</span>
                        <ExternalLink className="w-3 h-3 text-zinc-500" />
                      </a>
                      <a
                        href={FOUNDER_SOCIAL_LINKS.x}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-zinc-200 transition-colors"
                      >
                        <span>X</span>
                        <ExternalLink className="w-3 h-3 text-zinc-500" />
                      </a>
                      <a
                        href={FOUNDER_SOCIAL_LINKS.linkedin}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs text-zinc-200 transition-colors"
                      >
                        <span>LinkedIn</span>
                        <ExternalLink className="w-3 h-3 text-zinc-500" />
                      </a>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigatePublic('trust')}
                      className="px-4 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>View Trust Center</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePublic('about')}
                      className="px-4 py-2.5 rounded-lg border border-white/15 bg-[#08080A] text-xs font-medium text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      About VARKYRO
                    </button>
                  </div>
                </div>
              </div>
            </article>
          )}

          {view === 'about' && (
            <section className="space-y-10" itemScope itemType="https://schema.org/Organization">
              <div className="space-y-4 max-w-3xl">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">
                  About VARKYRO
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white">
                  Developer-Owned Email &amp; Communication Infrastructure
                </h1>
                <p className="text-base text-zinc-400 leading-relaxed" itemProp="description">
                  Founded by Kunal Sagar in Uttar Pradesh, India, VARKYRO (
                  <span itemProp="url">www.varkyro.com</span>) unifies transactional email delivery,
                  custom domain mailboxes, DNS verification, domain health diagnostics, native
                  authentication, and multi-language SDKs under one isolated control plane.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-2">
                  <p className="text-xs font-mono text-zinc-500">LEADERSHIP</p>
                  <p className="text-lg font-semibold text-white">Kunal Sagar</p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Founder &amp; CEO of VARKYRO · India, Uttar Pradesh.
                  </p>
                  <a
                    href="/founder"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigatePublic('founder');
                    }}
                    className="inline-flex items-center gap-1 text-xs text-white hover:underline pt-1"
                  >
                    <span>View Founder Profile</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-2">
                  <p className="text-xs font-mono text-zinc-500">OWNERSHIP &amp; PARTNERS</p>
                  <p className="text-lg font-semibold text-white">Transparent Disclosure</p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Kuer Company is an official project partner. Partner roles and CO Team separation
                    are documented publicly in our Trust Center.
                  </p>
                  <a
                    href="/trust"
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigatePublic('trust');
                    }}
                    className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline pt-1"
                  >
                    <span>Open Trust Center</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                </div>

                <div className="rounded-xl border border-white/10 bg-[#08080A] p-5 space-y-2">
                  <p className="text-xs font-mono text-zinc-500">AUTHENTICATION</p>
                  <p className="text-lg font-semibold text-white">VARKYRO Native Auth</p>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Self-owned authentication with Argon2id hashing, HttpOnly rotating sessions, and
                    direct Google/GitHub OAuth — zero Firebase Auth or Supabase Auth dependency.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                <figure className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden flex flex-col">
                  <div className="w-full aspect-[1312/1199] bg-zinc-900/80 overflow-hidden">
                    <img
                      src="/assets/aistudio/file_000000002b089211b7246a1ae790d992_1fa9a87c.png"
                      alt="Kunal Sagar — Founder & CEO of VARKYRO"
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <figcaption className="p-4 border-t border-white/10">
                    <p className="text-xs font-mono text-zinc-500">FOUNDER &amp; OWNER</p>
                    <p className="text-sm font-semibold text-white mt-1">Kunal Sagar</p>
                    <p className="text-xs text-zinc-400 mt-0.5">Founder &amp; CEO · VARKYRO</p>
                  </figcaption>
                </figure>

                <figure className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden flex flex-col">
                  <div className="w-full aspect-[1080/641] bg-zinc-900/80 overflow-hidden">
                    <img
                      src="/assets/aistudio/Screenshot_20261223-221732_2_546cae03.jpg"
                      alt="Kuer Company — Official Project Partner"
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <figcaption className="p-4 border-t border-white/10">
                    <p className="text-xs font-mono text-zinc-500">COMPANY</p>
                    <p className="text-sm font-semibold text-white mt-1">Kuer Company</p>
                    <p className="text-xs text-zinc-400 mt-0.5">Official Project Partner · United States</p>
                  </figcaption>
                </figure>

                <figure className="rounded-xl border border-white/10 bg-[#08080A] overflow-hidden flex flex-col">
                  <div className="w-full aspect-[1080/665] bg-zinc-900/80 overflow-hidden">
                    <img
                      src="/assets/aistudio/Screenshot_20261223-221918_2_1d4fcbf3.jpg"
                      alt="CO Team — Partner-company team associated with Kuer Company"
                      className="w-full h-full object-cover object-center"
                    />
                  </div>
                  <figcaption className="p-4 border-t border-white/10">
                    <p className="text-xs font-mono text-zinc-500">TEAM</p>
                    <p className="text-sm font-semibold text-white mt-1">CO Team</p>
                    <p className="text-xs text-zinc-400 mt-0.5">Partner-company team (not VARKYRO employees)</p>
                  </figcaption>
                </figure>
              </div>
            </section>
          )}

          {view === 'services' && (
            <section className="space-y-10">
              <div className="space-y-3 max-w-3xl">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">
                  Platform Capabilities
                </p>
                <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-white">
                  VARKYRO Services &amp; Developer SDKs
                </h1>
                <p className="text-base text-zinc-400 leading-relaxed">
                  Backend-enforced communication infrastructure with honest credential reporting and
                  per-workspace isolation across every supported channel.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {[
                  {
                    icon: <Mail className="w-5 h-5 text-red-400" />,
                    title: 'Email Delivery Engine',
                    desc: 'Dispatch transactional emails via SMTP, Resend, Brevo, SES, SendGrid, Mailgun, Postmark, or ZeptoMail (or labeled Sandbox mode when keys are unset) with suppression checking and request logs.',
                  },
                  {
                    icon: <Inbox className="w-5 h-5 text-red-400" />,
                    title: 'Custom Domain Mailboxes',
                    desc: 'Hosted mailbox provisioning with aliases, forwarding, IMAP access, Trash recovery, scheduled sending, and ClamAV-aware 10MB signed attachments.',
                  },
                  {
                    icon: <Globe className="w-5 h-5 text-red-400" />,
                    title: 'Domain & DNS Management',
                    desc: 'DNS record CRUD (A, AAAA, CNAME, MX, TXT, CAA, SRV), guided DKIM/SPF/DMARC verification, and multi-resolver propagation checks.',
                  },
                  {
                    icon: <Activity className="w-5 h-5 text-red-400" />,
                    title: 'Domain Health, TLS & RDAP',
                    desc: 'SPF/DKIM/DMARC/MX/STARTTLS scoring, X.509 certificate inspection, RDAP registrar expiry lookups, and downloadable JSON/CSV reports.',
                  },
                  {
                    icon: <MessageSquare className="w-5 h-5 text-red-400" />,
                    title: 'WhatsApp & SMS Messaging',
                    desc: 'Meta Cloud API and multi-provider adapters with opt-in consent registries, webhook signature checks, and sandbox separation.',
                  },
                  {
                    icon: <Code2 className="w-5 h-5 text-red-400" />,
                    title: 'Developer SDKs & Multi-Region Routing',
                    desc: 'Node.js, JavaScript, Python, Go, PHP, and Ruby SDK sources in sdks/ plus REST API v1 and regional routing controls.',
                  },
                ].map((svc) => (
                  <div
                    key={svc.title}
                    className="rounded-2xl border border-white/10 bg-[#08080A] p-6 space-y-3"
                  >
                    <div className="w-10 h-10 rounded-xl border border-red-500/20 bg-red-500/10 flex items-center justify-center">
                      {svc.icon}
                    </div>
                    <h2 className="text-lg font-semibold text-white">{svc.title}</h2>
                    <p className="text-sm text-zinc-400 leading-relaxed">{svc.desc}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(view === 'privacy' ||
            view === 'terms' ||
            view === 'cookies' ||
            view === 'acceptable-use' ||
            view === 'security') && (
            <article className="space-y-8 max-w-3xl">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/15 bg-[#08080A] text-xs font-mono text-zinc-300">
                  {view === 'privacy' && <Shield className="w-3.5 h-3.5" />}
                  {view === 'terms' && <Scale className="w-3.5 h-3.5" />}
                  {view === 'cookies' && <Cookie className="w-3.5 h-3.5" />}
                  {view === 'acceptable-use' && <Ban className="w-3.5 h-3.5" />}
                  {view === 'security' && <Lock className="w-3.5 h-3.5" />}
                  <span className="uppercase">{view.replace('-', ' ')}</span>
                </div>
                <h1 className="font-serif text-4xl font-normal tracking-tight text-white">
                  {view === 'privacy'
                    ? 'Privacy Policy'
                    : view === 'terms'
                    ? 'Terms of Service'
                    : view === 'cookies'
                    ? 'Cookie & Session Storage Policy'
                    : view === 'acceptable-use'
                    ? 'Acceptable Use Policy'
                    : 'Security Architecture & Responsible Disclosure'}
                </h1>
                <p className="text-xs font-mono text-zinc-500">
                  Operator: VARKYRO · Founder &amp; CEO: Kunal Sagar · Contact: ks9739116@gmail.com
                </p>
              </div>

              {view !== 'security' && (
                <div className="rounded-xl border border-white/15 bg-white/5 p-4 text-xs text-zinc-300 leading-relaxed">
                  {LEGAL_OWNER_NOTICE}
                </div>
              )}

              {view === 'privacy' && (
                <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">1. Data We Process</h2>
                    <p className="text-zinc-400">
                      VARKYRO processes workspace account identifiers (email, display name, UID),
                      sending domains and DNS records, transactional email metadata (never plaintext
                      API keys), hosted mailbox data, billing references, and workspace-isolated audit logs.
                    </p>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      2. Persistence &amp; Isolation
                    </h2>
                    <p className="text-zinc-400">
                      Production data persists in configured PostgreSQL (Supabase used strictly as a
                      database service, not an authentication provider) with owner_id row boundaries
                      and optional S3-compatible attachment storage.
                    </p>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      3. Export, Account Deletion &amp; Unsubscribe
                    </h2>
                    <p className="text-zinc-400">
                      Users may export account data (<span className="font-mono text-zinc-200">GET /api/v1/account/export</span>)
                      and delete/anonymize their workspace (retaining only legally required billing
                      records) from Account Settings. Recipients may suppress future emails at{' '}
                      <a
                        href="/unsubscribe"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigatePublic('unsubscribe');
                        }}
                        className="text-white underline"
                      >
                        /unsubscribe
                      </a>
                      .
                    </p>
                  </section>
                </div>
              )}

              {view === 'terms' && (
                <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">1. Platform Usage</h2>
                    <p className="text-zinc-400">
                      VARKYRO provides APIs and tools for transactional email, OTP authentication,
                      verified custom domain mailboxes, and consented notifications. Spam, phishing,
                      spoofing, and unconsented bulk messaging are strictly prohibited.
                    </p>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      2. External Provider Credentials &amp; Billing
                    </h2>
                    <p className="text-zinc-400">
                      Live email delivery, OAuth login, and Razorpay billing require valid external
                      credentials. Sandbox payment modes must never be used to grant production access.
                    </p>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">3. Inquiries</h2>
                    <p className="text-zinc-400">
                      Direct legal or support questions to{' '}
                      <a href="mailto:ks9739116@gmail.com" className="text-white underline">
                        ks9739116@gmail.com
                      </a>
                      .
                    </p>
                  </section>
                </div>
              )}

              {view === 'acceptable-use' && (
                <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">Prohibited Activities</h2>
                    <ul className="list-disc pl-5 space-y-1.5 text-zinc-400">
                      <li>Unsolicited bulk email (spam) or emailing purchased/scraped contact lists.</li>
                      <li>Phishing, credential harvesting, impersonation, or deceptive sender headers.</li>
                      <li>Sending malware, infected attachments, or attempting to bypass scanning.</li>
                      <li>Attempting unauthorized access, SSRF, CSRF, brute-force, or cross-tenant reads.</li>
                      <li>Dispatches to WhatsApp or SMS recipients without verifiable opt-in consent.</li>
                    </ul>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">Enforcement &amp; Abuse Reports</h2>
                    <p className="text-zinc-400">
                      Accounts violating this policy may be throttled, suspended, or have sessions and
                      API keys revoked. Report suspected abuse to{' '}
                      <a href="mailto:ks9739116@gmail.com" className="text-white underline">
                        ks9739116@gmail.com
                      </a>
                      .
                    </p>
                  </section>
                </div>
              )}

              {view === 'cookies' && (
                <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      1. HttpOnly Session &amp; Refresh Cookies
                    </h2>
                    <p className="text-zinc-400">
                      VARKYRO issues <span className="font-mono text-zinc-200">HttpOnly</span> cookies
                      (<span className="font-mono text-zinc-200">varkyro_session</span> for short-lived
                      access and <span className="font-mono text-zinc-200">varkyro_refresh</span> scoped
                      to <span className="font-mono text-zinc-200">/api/v1/auth</span> for rotation with
                      reuse detection). On HTTPS, cookies use{' '}
                      <span className="font-mono text-zinc-200">Secure; SameSite=None; Partitioned</span>;
                      on local HTTP development, <span className="font-mono text-zinc-200">SameSite=Lax</span>.
                      Raw session tokens are never stored in browser{' '}
                      <span className="font-mono text-zinc-200">localStorage</span> or{' '}
                      <span className="font-mono text-zinc-200">sessionStorage</span>.
                    </p>
                  </section>
                  <section className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      2. Double-Submit CSRF &amp; OAuth State Cookies
                    </h2>
                    <p className="text-zinc-400">
                      A non-HttpOnly <span className="font-mono text-zinc-200">varkyro_csrf</span> cookie
                      backs double-submit <span className="font-mono text-zinc-200">X-CSRF-Token</span>{' '}
                      checks alongside Origin/Referer verification on state-changing requests. During
                      Google/GitHub OAuth login, a short-lived{' '}
                      <span className="font-mono text-zinc-200">varkyro_oauth_nonce</span> cookie protects
                      callback state. No advertising or third-party tracking cookies are issued.
                    </p>
                  </section>
                </div>
              )}

              {view === 'security' && (
                <div className="space-y-6 text-sm text-zinc-300 leading-relaxed">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      {
                        title: 'Argon2id & Native Auth',
                        detail:
                          'New passwords use Argon2id hashing via @node-rs/argon2; legacy scrypt hashes verify safely and upgrade automatically after login. Reset tokens are single-use, hashed, and expiring.',
                      },
                      {
                        title: 'HttpOnly Rotating Sessions',
                        detail:
                          'Only SHA-256 session and refresh hashes persist in storage. Refresh rotation detects token reuse and revokes the entire token family automatically.',
                      },
                      {
                        title: 'CSRF, XSS & Strict CSP',
                        detail:
                          'Cookie-authenticated mutations enforce Origin/Referer allowlists and X-CSRF-Token double-submit checks. Email previews run in sandbox="" iframes with sanitized HTML and strict CSP.',
                      },
                      {
                        title: 'API Keys & Signed Webhooks',
                        detail:
                          'vk_live_/vk_test_ keys store SHA-256 digests only. Outbound webhooks sign with HMAC-SHA256; inbound Resend (Svix), Mailgun, SendGrid, Meta, and Twilio verify official signatures.',
                      },
                      {
                        title: 'Rate Limiting & SSRF Guards',
                        detail:
                          'Login, OTP, password reset, and public inquiry routes enforce rate limits. Webhook registration/delivery block private, loopback, and link-local hosts.',
                      },
                      {
                        title: 'Attachment Scanning',
                        detail:
                          'EICAR detection runs on uploads; ClamAV scanning fails closed (quarantine) when unavailable in production environments.',
                      },
                    ].map((sec) => (
                      <div
                        key={sec.title}
                        className="rounded-xl border border-white/10 bg-[#08080A] p-4 space-y-1.5"
                      >
                        <div className="flex items-center gap-2 text-white font-medium text-sm">
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                          <span>{sec.title}</span>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed">{sec.detail}</p>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#08080A] p-4 flex items-start gap-2.5 text-xs text-zinc-400">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <p>
                      No formal SOC 2 Type II, ISO 27001, or HIPAA certifications are claimed. Report
                      security vulnerabilities responsibly to{' '}
                      <a href="mailto:ks9739116@gmail.com" className="text-white underline">
                        ks9739116@gmail.com
                      </a>
                      .
                    </p>
                  </div>
                </div>
              )}
            </article>
          )}

          {view === 'contact' && (
            <section className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-5">
                <p className="text-xs font-mono uppercase tracking-widest text-red-400">Contact</p>
                <h1 className="font-serif text-4xl text-white">Reach VARKYRO</h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Send infrastructure inquiries, partnership questions, security disclosures, or
                  support requests.
                </p>
                <div className="space-y-3 text-xs text-zinc-300">
                  <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-4 space-y-1">
                    <p className="font-mono text-zinc-500">Direct Email</p>
                    <a href="mailto:ks9739116@gmail.com" className="text-white hover:underline">
                      ks9739116@gmail.com
                    </a>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-4 space-y-1">
                    <p className="font-mono text-zinc-500">Location</p>
                    <p className="text-zinc-200">Uttar Pradesh, India</p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-4 space-y-1">
                    <p className="font-mono text-zinc-500">Security &amp; Abuse</p>
                    <p className="text-zinc-400">
                      See our{' '}
                      <a
                        href="/trust"
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigatePublic('trust');
                        }}
                        className="text-emerald-400 hover:underline"
                      >
                        Trust Center
                      </a>{' '}
                      for responsible disclosure and abuse reporting details.
                    </p>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-white/12 bg-[#0A0A0D] p-6 sm:p-8">
                <form onSubmit={handleContactSubmit} className="space-y-4">
                  <h2 className="text-lg font-semibold text-white">Submit an Inquiry</h2>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Work Email</label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="w-full h-10 px-3.5 rounded-lg border border-white/15 bg-black text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/45"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">Website (optional)</label>
                    <input
                      type="text"
                      value={contactWebsite}
                      onChange={(e) => setContactWebsite(e.target.value)}
                      placeholder="https://example.com"
                      className="w-full h-10 px-3.5 rounded-lg border border-white/15 bg-black text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/45"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">
                      Estimated Monthly Volume
                    </label>
                    <select
                      value={contactVolume}
                      onChange={(e) => setContactVolume(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-lg border border-white/15 bg-black text-sm text-white focus:outline-none focus:border-white/45"
                    >
                      <option value="Under 100k / mo">Under 100k / mo</option>
                      <option value="100k - 1M / mo">100k - 1M / mo</option>
                      <option value="1M - 10M / mo">1M - 10M / mo</option>
                      <option value="10M+ / mo">10M+ / mo</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={contactSubmitting}
                    className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {contactSubmitting ? 'Submitting...' : 'Send Inquiry'}
                  </button>
                  {contactStatus === 'success' && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                      {contactMessage}
                    </div>
                  )}
                  {contactStatus === 'error' && (
                    <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                      {contactMessage}
                    </div>
                  )}
                </form>
              </div>
            </section>
          )}

          {view === 'help' && (
            <section className="space-y-10 max-w-4xl">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/15 bg-[#0A0A0D] text-xs font-mono text-zinc-300">
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Help &amp; Documentation</span>
                </div>
                <h1 className="font-serif text-4xl sm:text-5xl text-white">
                  Getting Started with VARKYRO
                </h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Quick-start guidance matching the implemented REST API v1, native authentication,
                  and repository documentation under <span className="font-mono text-zinc-200">docs/</span>.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[
                  {
                    title: '1. Create an Account & Verify Email',
                    detail:
                      'Register at /signup using email/password (Argon2id hashed) or direct Google/GitHub OAuth when configured. Sessions use HttpOnly cookies with automatic rotation.',
                  },
                  {
                    title: '2. Add & Verify a Sending Domain',
                    detail:
                      'Open Dashboard → Domains to add your domain and publish SPF, DKIM, DMARC, and MX records. Use Domain Health to confirm DNS propagation and TLS.',
                  },
                  {
                    title: '3. Create a Scoped API Key',
                    detail:
                      'Open Dashboard → API Keys to create a vk_live_ or vk_test_ token (displayed once). Pass Authorization: Bearer <key> on server-to-server calls.',
                  },
                  {
                    title: '4. Configure Mail Transport',
                    detail:
                      'Set SMTP_HOST/PORT/USER/PASS (or Resend/Brevo/SES/SendGrid/Mailgun/Postmark/ZeptoMail keys) on the backend. Unconfigured transports run honestly in sandbox mode.',
                  },
                ].map((step) => (
                  <div
                    key={step.title}
                    className="rounded-xl border border-white/10 bg-[#0A0A0D] p-5 space-y-2"
                  >
                    <h2 className="text-sm font-semibold text-white">{step.title}</h2>
                    <p className="text-xs text-zinc-400 leading-relaxed">{step.detail}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0A0A0D] p-6 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Terminal className="w-4 h-4 text-red-400" />
                  <span>Quick API Example</span>
                </div>
                <pre className="rounded-xl border border-white/10 bg-black p-4 text-xs font-mono text-zinc-300 overflow-x-auto">
{`curl -X POST https://your-api-domain/api/v1/emails \\
  -H "Authorization: Bearer vk_live_your_api_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "from": "noreply@yourdomain.com",
    "to": ["recipient@example.com"],
    "subject": "Welcome to VARKYRO",
    "html": "<p>Hello from your verified domain.</p>"
  }'`}
                </pre>
                <div className="flex flex-wrap gap-3 text-xs">
                  <span className="font-mono text-zinc-500">Key health routes:</span>
                  <code className="text-zinc-300">GET /api/health</code>
                  <code className="text-zinc-300">GET /api/health/ready</code>
                  <code className="text-zinc-300">POST /api/v1/auth/refresh</code>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onNavigatePublic('integrations')}
                  className="px-4 py-2 rounded-lg border border-white/15 bg-[#0A0A0D] text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Integrations &amp; SDKs
                </button>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('security')}
                  className="px-4 py-2 rounded-lg border border-white/15 bg-[#0A0A0D] text-xs text-zinc-200 hover:bg-white/10 cursor-pointer"
                >
                  Security Controls
                </button>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('contact')}
                  className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
                >
                  Contact Support
                </button>
              </div>
            </section>
          )}

          {view === 'unsubscribe' && (
            <section className="max-w-lg mx-auto rounded-2xl border border-white/12 bg-[#08080A] p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <div className="w-10 h-10 rounded-xl border border-white/15 bg-[#0C0C0F] flex items-center justify-center">
                  <FileText className="w-5 h-5 text-white" />
                </div>
                <h1 className="font-serif text-3xl text-white">Manage Email Preferences</h1>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Enter your email address or contact ID to unsubscribe from future promotional or
                  broadcast messages sent via VARKYRO.
                </p>
              </div>

              <form onSubmit={handleUnsubscribeSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Email Address</label>
                  <input
                    type="email"
                    value={unsubEmail}
                    onChange={(e) => setUnsubEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3.5 rounded-lg border border-white/15 bg-black text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/45"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Contact ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={unsubContactId}
                    onChange={(e) => setUnsubContactId(e.target.value)}
                    placeholder="cnt_..."
                    className="w-full h-10 px-3.5 rounded-lg border border-white/15 bg-black text-sm font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/45"
                  />
                </div>

                <button
                  type="submit"
                  disabled={unsubSubmitting}
                  className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {unsubSubmitting ? 'Processing...' : 'Confirm Unsubscribe'}
                </button>
              </form>

              {unsubStatus === 'success' && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-300">
                  {unsubMessage}
                </div>
              )}
              {unsubStatus === 'error' && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-300">
                  {unsubMessage}
                </div>
              )}
            </section>
          )}

          {view === 'not-found' && (
            <section className="max-w-xl mx-auto text-center py-12 space-y-6">
              <p className="text-xs font-mono uppercase tracking-widest text-red-400">HTTP 404</p>
              <h1 className="font-serif text-4xl sm:text-5xl text-white">Page Not Found</h1>
              <p className="text-sm text-zinc-400">
                The requested VARKYRO route does not exist or has moved.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigatePublic('landing')}
                  className="px-5 py-2.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
                >
                  Back to Home
                </button>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('trust')}
                  className="px-4 py-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                >
                  Trust Center
                </button>
                <button
                  type="button"
                  onClick={() => onNavigatePublic('help')}
                  className="px-4 py-2.5 rounded-lg border border-white/15 bg-[#08080A] text-xs text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Help &amp; Docs
                </button>
              </div>
            </section>
          )}
        </main>
      )}

      {/* Shared Footer */}
      <footer className="border-t border-white/10 py-10 px-6 bg-black text-zinc-500">
        <div className="max-w-7xl mx-auto flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <VarkyroWordmark variant="dark" size="sm" />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {footerLink('features', 'Features')}
              {footerLink('integrations', 'Integrations')}
              {footerLink('trust-scale', 'Trust & Scale')}
              {footerLink('pricing', 'Pricing')}
              {footerLink('services', 'Services')}
              {footerLink('about', 'About')}
              {footerLink('founder', 'Founder')}
              {footerLink('trust', 'Trust Center', true)}
              {footerLink('security', 'Security')}
              {footerLink('privacy', 'Privacy')}
              {footerLink('terms', 'Terms')}
              {footerLink('acceptable-use', 'Acceptable Use')}
              {footerLink('cookies', 'Cookies')}
              {footerLink('contact', 'Contact')}
              {footerLink('help', 'Help / Docs')}
              {footerLink('unsubscribe', 'Unsubscribe')}
            </div>
          </div>
          <p className="text-xs text-zinc-500 border-t border-white/10 pt-5">
            © 2026 VARKYRO · Founder &amp; CEO: Kunal Sagar · India, Uttar Pradesh · www.varkyro.com
          </p>
        </div>
      </footer>

      {portraitOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPortraitOpen(false)}
        >
          <div
            className="relative max-w-md w-full rounded-2xl border border-white/20 bg-[#08080A] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <span className="text-xs font-mono text-white">Kunal Sagar — Founder &amp; CEO</span>
              <button
                type="button"
                onClick={() => setPortraitOpen(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close portrait preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {portraitImgError ? (
              <div className="aspect-square w-full flex flex-col items-center justify-center bg-gradient-to-b from-zinc-900 to-[#08080A] p-8 text-center">
                <div className="w-28 h-28 rounded-full border border-white/20 bg-white/5 flex items-center justify-center text-4xl font-serif text-white tracking-tight">
                  KS
                </div>
                <p className="mt-4 text-base font-medium text-white">Kunal Sagar</p>
                <p className="mt-1 text-xs font-mono text-zinc-400">Founder &amp; CEO · VARKYRO</p>
              </div>
            ) : (
              <img
                src="/assets/aistudio/file_000000002b089211b7246a1ae790d992_1fa9a87c.png"
                alt="Kunal Sagar — VARKYRO Founder Portrait"
                onError={() => setPortraitImgError(true)}
                className="w-full h-auto block object-cover"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
