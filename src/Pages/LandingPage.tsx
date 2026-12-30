import React, { Suspense, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Ban,
  Bell,
  Check,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  Database,
  FileText,
  Globe,
  HardDriveDownload,
  KeyRound,
  Layers,
  Lock,
  Mail,
  MonitorCheck,
  Send,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Timer,
  Users,
  Webhook,
  Workflow,
  Zap,
} from 'lucide-react';
import { Navbar } from '../Components/Navbar';
import { HeroVarkyroShowcase } from '../Components/HeroVarkyroShowcase';
import { EmailWorkspaceHeroPreview } from '../Components/EmailWorkspaceHeroPreview';
import { EmailTrustedIntegrationsSection } from '../Components/EmailTrustedIntegrationsSection';
import { EmailTrustScaleSection } from '../Components/EmailTrustScaleSection';
import { EmailFeaturesSection } from '../Components/EmailFeaturesSection';
import { SpotlightCard } from '../Components/SpotlightCard';
import { CodeShowcase } from '../Components/CodeShowcase';
import { VideoExplainerSection } from '../Components/VideoExplainerSection';
import { TechPartnersSection } from '../Components/TechPartnersSection';
import { AboutMovingCards } from '../Components/AboutMovingCards';
import { LiveActivityChart } from '../Components/LiveActivityChart';
import { ResendReferenceShowcase } from '../Components/ResendReferenceShowcase';
import { LandingFaqAndCtaAdditions } from '../Components/LandingFaqAndCtaAdditions';
import { PartnerMarks } from '../Assets/partnerMarks';
import { MMD_MODULES, SERVICE_SHOWCASE_ITEMS } from '../Assets/brandConfig';
import { VarkyroMark, VarkyroWordmark } from '../Logo';
import { fetchWebhookEvents, simulateSandboxSend, submitEnterpriseInquiry } from '../lib/apiClient';
import { fadeUpVariant, staggerContainerVariant, VARKYRO_EASE } from '../Animations/motionVariants';
import type { AppView, BillingCycle, WebhookEventRecord } from '../lib/types';
import { PricingPage } from './PricingPage';
import { DevelopTemplatesComponent } from '../Components/DevelopTemplatesComponent';

interface LandingPageProps {
  onNavigateLogin: () => void;
  onNavigateSignup: () => void;
  onNavigateAccount: () => void;
  onEnterWorkspace: () => void;
  onSelectPlan?: (planSlug: string, cycle: BillingCycle) => void;
  onNavigatePublic?: (view: AppView) => void;
  isSignedIn: boolean;
}

const MODULE_ICONS: Record<string, React.ReactNode> = {
  email: <Mail className="w-4 h-4" />,
  otp: <KeyRound className="w-4 h-4" />,
  domain: <Globe className="w-4 h-4" />,
  'domain-health': <Activity className="w-4 h-4" />,
  dns: <Shield className="w-4 h-4" />,
  api: <Database className="w-4 h-4" />,
  analytics: <Activity className="w-4 h-4" />,
  automation: <Workflow className="w-4 h-4" />,
  saas: <Layers className="w-4 h-4" />,
  security: <ShieldCheck className="w-4 h-4" />,
  devtools: <Terminal className="w-4 h-4" />,
  webhooks: <Webhook className="w-4 h-4" />,
  templates: <FileText className="w-4 h-4" />,
  notifications: <Bell className="w-4 h-4" />,
  monitoring: <MonitorCheck className="w-4 h-4" />,
  audit: <ClipboardList className="w-4 h-4" />,
  backup: <HardDriveDownload className="w-4 h-4" />,
  admin: <SlidersHorizontal className="w-4 h-4" />,
};

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateLogin,
  onNavigateSignup,
  onNavigateAccount,
  onEnterWorkspace,
  onSelectPlan,
  onNavigatePublic,
  isSignedIn,
}) => {
  const [selectedModuleIndex, setSelectedModuleIndex] = useState(0);
  const [selectedShowcaseId, setSelectedShowcaseId] = useState<string>(SERVICE_SHOWCASE_ITEMS[0].id);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [controlTab, setControlTab] = useState<'analytics' | 'visibility' | 'domains'>('analytics');
  const [emailFeedMode, setEmailFeedMode] = useState<'sending' | 'receiving'>('sending');
  const [templateTab, setTemplateTab] = useState<'welcome' | 'otp' | 'digest'>('welcome');

  const [testLogs, setTestLogs] = useState([
    { id: 'pending', status: 'Ready', target: 'Click Send to call /api/v1/mmd/sandbox/test-send' },
  ]);

  const [inquiryEmail, setInquiryEmail] = useState('');
  const [inquiryWebsite, setInquiryWebsite] = useState('');
  const [inquiryVolume, setInquiryVolume] = useState('100k - 1M / mo');
  const [inquirySent, setInquirySent] = useState(false);

  const [webhookFeed, setWebhookFeed] = useState<WebhookEventRecord[]>([]);
  const [webhookFeedLoading, setWebhookFeedLoading] = useState(false);
  const [webhookFeedError, setWebhookFeedError] = useState(false);

  useEffect(() => {
    if (!isSignedIn) {
      setWebhookFeed([]);
      setWebhookFeedLoading(false);
      setWebhookFeedError(false);
      return;
    }
    let active = true;
    setWebhookFeedLoading(true);
    setWebhookFeedError(false);
    void fetchWebhookEvents(3)
      .then((rows) => {
        if (!active) return;
        setWebhookFeed(rows);
      })
      .catch(() => {
        if (!active) return;
        setWebhookFeedError(true);
      })
      .finally(() => {
        if (active) setWebhookFeedLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isSignedIn]);

  const activeModule = MMD_MODULES[selectedModuleIndex];

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText('npx @varkyro/mmd init');
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText('https://varkyro.com/mcp');
      setCopiedMcp(true);
      window.setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleSimulateSend = async () => {
    try {
      const result = await simulateSandboxSend('delivered@varkyro.dev');
      setTestLogs((prev) => [
        { id: result.id, status: result.status, target: result.target },
        ...prev.filter((l) => l.id !== 'pending').slice(0, 4),
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sandbox request failed.';
      setTestLogs((prev) => [
        { id: 'error', status: 'ERROR', target: message },
        ...prev.filter((l) => l.id !== 'pending').slice(0, 4),
      ]);
    }
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryEmail.trim()) return;
    await submitEnterpriseInquiry({
      email: inquiryEmail.trim(),
      website: inquiryWebsite.trim(),
      volume: inquiryVolume,
    });
    setInquirySent(true);
    window.setTimeout(() => setInquirySent(false), 3200);
    setInquiryEmail('');
    setInquiryWebsite('');
  };

  return (
    <div id="top" className="min-h-screen bg-black text-white selection:bg-white selection:text-black">
      <Navbar
        onNavigateLogin={onNavigateLogin}
        onNavigateSignup={onNavigateSignup}
        onNavigateAccount={onNavigateAccount}
        onEnterWorkspace={onEnterWorkspace}
        onNavigatePublic={onNavigatePublic}
        activeView="landing"
        isSignedIn={isSignedIn}
      />

      {/* Hero Section — Left Content & Right 3D Email Workspace Preview */}
      <section className="relative pt-10 sm:pt-16 pb-20 sm:pb-24 px-4 sm:px-6 overflow-hidden">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[600px]"
          style={{
            background:
              'radial-gradient(ellipse 70% 50% at 50% 5%, rgba(255,255,255,0.09), transparent 75%)',
          }}
        />

        <div className="relative max-w-7xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            {/* Left Column: Headline, Description & CTAs */}
            <motion.div
              initial={{ opacity: 0, x: -16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, ease: VARKYRO_EASE }}
              className="lg:col-span-6 text-left space-y-6"
            >
              <HeroVarkyroShowcase activeIndex={selectedModuleIndex} />

              <h1 className="font-serif text-[clamp(2.75rem,5.5vw,4.75rem)] leading-[0.98] tracking-[-0.03em] font-normal text-white text-balance">
                Next-generation email infrastructure for modern teams
              </h1>

              <p className="text-base sm:text-lg text-zinc-400 max-w-xl leading-relaxed">
                Varkyro Email Portal is a unified email and messaging platform with verified
                sending domains, per-domain DKIM/SPF checks, webhook verification, and optional
                PostgreSQL durability.
              </p>

              {/* CTAs */}
              <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3.5">
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.02, y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={isSignedIn ? onEnterWorkspace : onNavigateSignup}
                  className="px-7 py-3.5 rounded-xl border border-white/30 bg-gradient-to-r from-[#0C0C0F] via-[#1D1D24] to-[#0C0C0F] hover:border-white/65 hover:from-[#18181E] hover:to-[#18181E] text-white text-sm font-medium transition-all duration-200 inline-flex items-center justify-center gap-2 shadow-[0_12px_45px_rgba(255,255,255,0.08)] cursor-pointer"
                >
                  <span>{isSignedIn ? 'Open Workspace' : 'Get Started Free'}</span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>

                {!isSignedIn ? (
                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={onNavigateLogin}
                    className="px-6 py-3.5 rounded-xl border border-white/16 bg-[#070709] hover:border-white/40 hover:bg-[#111115] text-sm font-medium text-zinc-200 hover:text-white transition-all cursor-pointer text-center"
                  >
                    Log In
                  </motion.button>
                ) : (
                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="px-6 py-3.5 rounded-xl border border-white/16 bg-[#070709] hover:border-white/40 hover:bg-[#111115] text-sm font-medium text-zinc-200 hover:text-white transition-all cursor-pointer text-center"
                  >
                    Explore Features
                  </motion.button>
                )}
              </div>

              {/* Fast CLI Prompt & Trust Badges */}
              <div className="pt-2 flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="px-3.5 py-1.5 rounded-lg border border-white/10 bg-black/60 font-mono text-xs text-zinc-400 hover:text-white transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  {copiedCmd ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span className="text-zinc-200">Copied setup prompt</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-zinc-500" />
                      <span>npx @varkyro/mmd init</span>
                    </>
                  )}
                </button>

                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>TLS 1.3 · 2048-bit DKIM · Argon2id Auth</span>
                </div>
              </div>
            </motion.div>

            {/* Right Column: 3D Email Workspace Preview */}
            <motion.div
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 0.1, ease: VARKYRO_EASE }}
              className="lg:col-span-6 w-full"
            >
              <EmailWorkspaceHeroPreview />
            </motion.div>
          </div>
        </div>
      </section>

      {/* Trusted Integration Section (GitHub, Google Services, Productivity) */}
      <EmailTrustedIntegrationsSection />

      {/* Trust & Scale Section (Enterprise Statistics, Infrastructure, Delivery, Privacy) */}
      <EmailTrustScaleSection />

      {/* Feature Section (Smart Inbox, Search, Secure Comm, File Sharing, Org Tools, Productivity) */}
      <EmailFeaturesSection />

      {/* Interactive Product Demonstration — Section One */}
      <VideoExplainerSection variant="overview" />

      {/* Enterprise Trust Section */}
      <section className="py-20 px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto text-center">
          <p className="text-sm text-zinc-400 max-w-md mx-auto mb-12">
            Built around open email authentication standards and verifiable webhook protocols.
          </p>
          <PartnerMarks />
          <div className="mt-12">
            <a
              href="#mmd-core"
              className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-white transition-colors"
            >
              <span>Explore all 18 services</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* Official Technology Ecosystem */}
      <TechPartnersSection />

      {/* Complete 18-Service MMD Core Grid */}
      <section id="mmd-core" className="section-defer py-24 px-4 sm:px-6 border-t border-white/10">
        <div className="max-w-7xl mx-auto">
          <motion.div
            variants={fadeUpVariant}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-80px' }}
            className="text-center max-w-2xl mx-auto mb-14"
          >
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              MMD Core Orchestration
            </h2>
            <p className="mt-4 text-base text-zinc-400 leading-relaxed">
              Eighteen integrated platform services unified under one orchestration plane, authentication vault, and portable architecture.
            </p>
          </motion.div>

          {/* 18 Animated Glass Service Cards (Symmetric across mobile, tablet, desktop) */}
          <motion.div
            variants={staggerContainerVariant}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-60px' }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mb-10"
          >
            {SERVICE_SHOWCASE_ITEMS.map((item, idx) => {
              const isActive = item.id === selectedShowcaseId;
              const moduleIndex = MMD_MODULES.findIndex((m) => m.id === item.moduleKey);
              const isAdminFinal = idx === SERVICE_SHOWCASE_ITEMS.length - 1;
              return (
                <SpotlightCard
                  key={item.id}
                  translucent
                  isActive={isActive}
                  onClick={() => {
                    setSelectedShowcaseId(item.id);
                    if (moduleIndex >= 0) {
                      setSelectedModuleIndex(moduleIndex);
                    }
                  }}
                  className={`p-5 h-full gpu-smooth ${
                    isAdminFinal ? 'xl:col-span-3' : ''
                  }`}
                >
                  <div
                    className={`flex h-full justify-between gap-4 ${
                      isAdminFinal
                        ? 'flex-col xl:flex-row xl:items-center'
                        : 'flex-col'
                    }`}
                  >
                    <div className={isAdminFinal ? 'xl:max-w-2xl' : ''}>
                      <div className="flex items-center justify-between mb-3.5 gap-3">
                        <span className="w-9 h-9 rounded-xl bg-white/10 border border-white/12 flex items-center justify-center text-white shrink-0">
                          {MODULE_ICONS[item.iconKey] || <VarkyroMark size={16} variant="dark" />}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-300">
                          {item.metric}
                        </span>
                      </div>

                      <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                      <p className="text-[11px] text-zinc-500 mt-0.5">{item.subtitle}</p>
                      <p className="text-xs text-zinc-400 leading-relaxed mt-2.5">
                        {item.description}
                      </p>
                    </div>

                    <div
                      className={`flex items-center justify-between text-[11px] ${
                        isAdminFinal
                          ? 'pt-3 xl:pt-0 border-t xl:border-t-0 border-white/8 xl:gap-4 shrink-0'
                          : 'pt-3 border-t border-white/8'
                      }`}
                    >
                      <span className="font-mono text-zinc-400 truncate">
                        {item.tags.join(' · ')}
                      </span>
                      <ArrowRight
                        className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                          isActive ? 'text-white translate-x-0.5' : 'text-zinc-500'
                        }`}
                      />
                    </div>
                  </div>
                </SpotlightCard>
              );
            })}
          </motion.div>

          {/* Active MMD Engine Inspector Strip */}
          <SpotlightCard className="p-6 sm:p-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-7 space-y-3">
                <p className="text-xs font-mono text-zinc-500">ACTIVE MMD LAYER</p>
                <h3 className="text-xl font-semibold text-white">
                  {activeModule.name} · <span className="font-mono text-zinc-300">{activeModule.endpoint}</span>
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed max-w-xl">
                  {activeModule.summary}
                </p>
              </div>

              <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center justify-between gap-4 rounded-xl bg-black border border-white/10 p-4">
                <div>
                  <p className="text-xs text-zinc-500">{activeModule.metricLabel}</p>
                  <p className="text-2xl font-semibold text-white tabular-nums mt-0.5">
                    {activeModule.metricValue}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={isSignedIn ? onEnterWorkspace : onNavigateSignup}
                  className="px-5 py-2.5 rounded-xl bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>Open {activeModule.name}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </SpotlightCard>
        </div>
      </section>

      {/* Integrate tonight — Reference 195501 */}
      <section id="sdk" className="section-defer py-24 px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto text-center">
          <motion.div
            whileHover={{ scale: 1.05 }}
            className="w-16 h-16 mx-auto mb-7 rounded-2xl border border-white/15 bg-gradient-to-b from-[#17171B] to-[#08080A] flex items-center justify-center shadow-[0_12px_40px_rgba(0,0,0,0.75)]"
          >
            <Code2 className="w-7 h-7 text-white" />
          </motion.div>

          <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            Integrate tonight
          </h2>
          <p className="mt-4 mb-12 text-base text-zinc-400 max-w-xl mx-auto">
            A simple, elegant interface so you can start dispatching workloads in minutes across Node.js, Next.js, Python, Java, Go, and REST.
          </p>
          <CodeShowcase />
        </div>
      </section>

      {/* First-class developer experience — Reference 195524 & 195527 */}
      <section className="py-24 px-6 border-t border-white/10">
        <div className="max-w-6xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              First-class developer experience
            </h2>
            <p className="mt-4 text-base text-zinc-400">
              Built by engineers for engineers. Simulate API calls safely in test mode and subscribe to modular webhooks.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* Test Mode Card */}
            <SpotlightCard className="p-6 sm:p-8">
              <div className="flex flex-col justify-between h-full">
                <div>
                  <div className="flex items-center justify-between gap-4 p-3 rounded-xl bg-black border border-white/10 mb-5">
                    <span className="text-xs sm:text-sm font-mono text-zinc-300 truncate">
                      delivered@varkyro.dev
                    </span>
                    <button
                      type="button"
                      onClick={handleSimulateSend}
                      className="px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-medium hover:bg-zinc-200 transition-colors inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  </div>

                  <div className="space-y-2.5 font-mono text-xs mb-8">
                    {testLogs.map((log, i) => (
                      <motion.div
                        key={`${log.id}-${i}`}
                        initial={{ opacity: 0, x: -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.25 }}
                        className="flex items-center justify-between py-1.5 border-b border-white/5 text-zinc-400"
                      >
                        <span className="text-zinc-200">{log.status}:</span>
                        <span className="truncate mx-3">{`{ "id": "${log.id}..." }`}</span>
                        <span className="text-zinc-500 hidden sm:inline">{log.target}</span>
                      </motion.div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-semibold text-white">Test mode</h3>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                    Simulate events and experiment with the MMD API without risking real customer traffic.
                  </p>
                </div>
              </div>
            </SpotlightCard>

            {/* Modular Webhooks Card */}
            <SpotlightCard className="p-6 sm:p-8">
              <div className="flex flex-col justify-between h-full">
                <div className="space-y-4 mb-8">
                  {isSignedIn ? (
                    webhookFeedLoading ? (
                      <div className="space-y-3">
                        {[0, 1, 2].map((idx) => (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-black border border-white/10 h-12 animate-pulse"
                          />
                        ))}
                      </div>
                    ) : webhookFeedError ? (
                      <div className="p-4 rounded-xl bg-black border border-red-500/25 text-xs text-red-300">
                        Unable to load live webhook telemetry right now.
                      </div>
                    ) : webhookFeed.length === 0 ? (
                      <div className="p-5 rounded-xl bg-black border border-white/10 text-xs text-zinc-400">
                        No webhook events recorded in your workspace yet. Dispatch an email or ping a webhook endpoint to inspect live signed telemetry here.
                      </div>
                    ) : (
                      webhookFeed.slice(0, 3).map((evt) => (
                        <div
                          key={evt.id}
                          className="p-3.5 rounded-xl bg-black border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md border font-medium ${
                                evt.statusCode >= 200 && evt.statusCode < 300
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                                  : 'bg-red-500/15 text-red-300 border-red-500/25'
                              }`}
                            >
                              {evt.eventType}
                            </span>
                            <span className="font-mono text-zinc-200">
                              {evt.maskedRecipient}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-zinc-500 tabular-nums">
                            <span className="hidden sm:inline">
                              {evt.provider} · HTTP {evt.statusCode}
                            </span>
                            <span>
                              {new Date(evt.timestampIso).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                          </div>
                        </div>
                      ))
                    )
                  ) : (
                    [
                      {
                        badge: 'Delivered',
                        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
                        time: '07:55:25',
                        recipient: 'an***@acme.io',
                        meta: 'ap-northeast-1 · 14ms',
                      },
                      {
                        badge: 'Webhook 200 OK',
                        badgeClass: 'bg-white/10 text-zinc-200 border-white/20',
                        time: '07:55:11',
                        recipient: 'op***@varkyro.dev',
                        meta: 'HMAC-SHA256 · Signed',
                      },
                      {
                        badge: 'Bounced',
                        badgeClass: 'bg-red-500/15 text-red-300 border-red-500/25',
                        time: '07:54:52',
                        recipient: 'le***@kinetix.co',
                        meta: 'Hard bounce · suppressed',
                      },
                    ].map((evt) => (
                      <div
                        key={evt.time}
                        className="p-3.5 rounded-xl bg-black border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className={`px-2 py-0.5 rounded-md border font-medium ${evt.badgeClass}`}>
                            {evt.badge}
                          </span>
                          <span className="font-mono text-zinc-200">{evt.recipient}</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono text-zinc-500 tabular-nums">
                          <span className="hidden sm:inline">{evt.meta}</span>
                          <span>{evt.time}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div>
                  <div className="flex items-center gap-2 text-white mb-2">
                    <Webhook className="w-4 h-4 text-zinc-300" />
                    <h3 className="text-lg font-semibold">Modular webhooks</h3>
                  </div>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    Receive real-time signed notifications directly to your server every time an event is delivered, verified, or bounced.
                  </p>
                </div>
              </div>
            </SpotlightCard>
          </div>
        </div>
      </section>

      {/* Develop Templates & Audience Management — Reference 195542 - 195551 */}
      <section className="py-24 px-6 border-t border-white/10">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
          {/* Interactive Template Preview */}
          <SpotlightCard className="p-6 sm:p-8">
            <DevelopTemplatesComponent
              onGetStarted={isSignedIn ? onEnterWorkspace : onNavigateSignup}
            />
          </SpotlightCard>

          {/* Audience & SaaS Contact Management */}
          <SpotlightCard className="p-6 sm:p-8">
            <div className="flex flex-col justify-between h-full">
              <div>
                <div className="rounded-xl border border-white/10 bg-black p-5 mb-6 space-y-5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white">
                        <Users className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-[11px] text-zinc-500">Audience</p>
                        <p className="text-sm font-semibold text-white">Workspace Subscribers</p>
                      </div>
                    </div>
                    <span className="text-xs font-mono text-zinc-400">Active</span>
                  </div>

                  <div className="grid grid-cols-3 gap-4 pt-3 border-t border-white/8">
                    <div>
                      <p className="text-[11px] text-zinc-500">ALL CONTACTS</p>
                      <p className="text-xl font-semibold text-white tabular-nums mt-1">1,034</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-500">UNSUBSCRIBED</p>
                      <p className="text-xl font-semibold text-white tabular-nums mt-1">5</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-zinc-500">GROWTH</p>
                      <p className="text-xl font-semibold text-emerald-400 tabular-nums mt-1">+18.4%</p>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-lg font-semibold text-white">Go beyond editing</h3>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Group and manage your contacts, team roles, and workspace permissions with straightforward analytics and exportable reports.
                </p>
              </div>
            </div>
          </SpotlightCard>
        </div>
      </section>

      {/* Latency & Deliverability */}
      <section id="deliverability" className="section-defer py-24 px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-16">
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              Built for systems that can&apos;t wait
            </h2>
            <p className="mt-4 text-base text-zinc-400">
              Login codes and domain verifications that resolve before users switch tabs. Varkyro edge regions deliver critical workloads in sub-seconds.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 max-w-3xl mx-auto text-center pb-20 border-b border-white/10">
            {[
              { region: 'North America', metric: '0.6s' },
              { region: 'Europe West', metric: '1.2s' },
              { region: 'Asia Pacific', metric: '2.3s' },
              { region: 'Global Edge', metric: '5.2s' },
            ].map((item) => (
              <div key={item.region}>
                <p className="text-xs text-zinc-400 mb-2">{item.region}</p>
                <p className="text-4xl sm:text-5xl font-light tracking-tight text-white tabular-nums">
                  {item.metric}
                </p>
              </div>
            ))}
          </div>

          {/* Domain & Deliverability Grid */}
          <div className="pt-20">
            <h3 className="font-serif text-3xl sm:text-4xl text-white mb-12 text-balance">
              Reach humans, not spam folders
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[
                {
                  icon: <Ban className="w-4 h-4" />,
                  title: 'Proactive blocklist tracking',
                  desc: 'Detect domain reputation shifts across global DNSBLs with automated remediation workflows.',
                },
                {
                  icon: <Timer className="w-4 h-4" />,
                  title: 'Faster time to inbox',
                  desc: 'Dispatch from the edge region closest to your users across Americas, Europe, and Asia.',
                },
                {
                  icon: <Shield className="w-4 h-4" />,
                  title: 'Verify DNS records',
                  desc: 'Authenticate every sending domain with automated DKIM, SPF, A, and DMARC checks.',
                },
                {
                  icon: <ShieldCheck className="w-4 h-4" />,
                  title: 'Prevent spoofing with DMARC',
                  desc: 'Avoid impersonation by enforcing DMARC alignment policies on every outbound payload.',
                },
                {
                  icon: <Globe className="w-4 h-4" />,
                  title: 'IP and domain monitoring',
                  desc: 'Continuously watch DNS zone records and alert before propagation regressions occur.',
                },
                {
                  icon: <Lock className="w-4 h-4" />,
                  title: 'Strict tenant isolation',
                  desc: 'Every authenticated workspace accesses strictly its own keys, domains, OTPs, and logs.',
                },
              ].map((feat) => (
                <SpotlightCard key={feat.title} className="p-6">
                  <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white mb-4">
                    {feat.icon}
                  </div>
                  <h4 className="text-base font-semibold text-white">{feat.title}</h4>
                  <p className="mt-2 text-sm text-zinc-400 leading-relaxed">{feat.desc}</p>
                </SpotlightCard>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Everything in your control — Reference 195600 & 195601 */}
      <section id="control" className="section-defer py-24 px-6 border-t border-white/10">
        <div className="max-w-5xl mx-auto">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              Everything in your control
            </h2>
            <p className="mt-4 text-base text-zinc-400">
              All the features you need to manage your workloads, troubleshoot with detailed logs, and protect your domain reputation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-8">
            {[
              { id: 'analytics' as const, label: 'Intuitive analytics' },
              { id: 'visibility' as const, label: 'Full visibility' },
              { id: 'domains' as const, label: 'Domain authentication' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setControlTab(tab.id)}
                className={`p-4 rounded-xl border text-left text-sm font-medium transition-colors cursor-pointer ${
                  controlTab === tab.id
                    ? 'bg-[#141418] border-white/35 text-white'
                    : 'bg-[#08080A] border-white/10 text-zinc-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <SpotlightCard className="p-6 sm:p-8">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
              <div className="p-4 rounded-xl border border-white/10 bg-black">
                <p className="text-xs text-zinc-500">DELIVERABILITY</p>
                <p className="text-xl font-semibold text-white mt-1 tabular-nums">
                  {controlTab === 'analytics'
                    ? '99.4%'
                    : controlTab === 'visibility'
                    ? '29,486'
                    : '100%'}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-white/10 bg-black">
                <p className="text-xs text-zinc-500">REPUTATION</p>
                <p className="text-xl font-semibold text-white mt-1">Optimal</p>
              </div>
              <div className="p-4 rounded-xl border border-white/10 bg-black">
                <p className="text-xs text-zinc-500">
                  {controlTab === 'domains' ? 'DNS RECORDS' : 'LATENCY'}
                </p>
                <p className="text-xl font-semibold text-white mt-1 tabular-nums">
                  {controlTab === 'domains' ? 'DKIM · SPF · DMARC' : '14ms'}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <LiveActivityChart />

              <div className="lg:col-span-5 rounded-xl border border-white/8 bg-black p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-white">Emails Stream</span>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-zinc-900 border border-white/10">
                    <button
                      type="button"
                      onClick={() => setEmailFeedMode('sending')}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        emailFeedMode === 'sending' ? 'bg-zinc-700 text-white' : 'text-zinc-500'
                      }`}
                    >
                      Sending
                    </button>
                    <button
                      type="button"
                      onClick={() => setEmailFeedMode('receiving')}
                      className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                        emailFeedMode === 'receiving' ? 'bg-zinc-700 text-white' : 'text-zinc-500'
                      }`}
                    >
                      Receiving
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-white/8 text-xs">
                  {(emailFeedMode === 'sending'
                    ? [
                        { addr: 'anna@acme.io', state: 'Delivered', time: '0.6s' },
                        { addr: 'liam@northstar.dev', state: 'Opened', time: '1.2s' },
                        { addr: 'emma@kinetix.co', state: 'Delivered', time: '0.9s' },
                      ]
                    : [
                        { addr: 'support@workeron.com', state: 'Routed', time: '0.4s' },
                        { addr: 'billing@vantage.app', state: 'Indexed', time: '0.7s' },
                        { addr: 'ops@monolith.io', state: 'Webhook', time: '0.8s' },
                      ]
                  ).map((row) => (
                    <div key={row.addr} className="py-2.5 flex items-center justify-between">
                      <span className="font-mono text-zinc-200 truncate">{row.addr}</span>
                      <span className="text-zinc-400 tabular-nums shrink-0">{row.state} · {row.time}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Varkyro API Log Details Preview — matching reference dark log inspection frame */}
            <div className="mt-6 rounded-2xl border border-white/12 bg-[#040406] overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.85)]">
              <div className="grid grid-cols-1 md:grid-cols-12">
                {/* Compact left workspace sidebar */}
                <div className="hidden md:flex md:col-span-3 lg:col-span-2 flex-col justify-between border-r border-white/10 bg-[#070709] p-3.5 text-[11px]">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                        <VarkyroMark size={13} variant="dark" />
                        <span>Varkyro</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded border border-white/12 bg-white/5 text-[9px] font-mono text-zinc-300">
                        Pro
                      </span>
                    </div>
                    <div className="space-y-1 text-zinc-500">
                      {[
                        { label: 'Emails', active: false },
                        { label: 'Broadcasts', active: false },
                        { label: 'Audience', active: false },
                        { label: 'Metrics', active: false },
                        { label: 'Domains', active: false },
                        { label: 'Logs', active: true },
                        { label: 'API Keys', active: false },
                        { label: 'Webhooks', active: false },
                        { label: 'Settings', active: false },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className={`px-2 py-1 rounded-md font-medium ${
                            item.active
                              ? 'bg-white/10 text-white border border-white/10'
                              : 'text-zinc-500'
                          }`}
                        >
                          {item.label}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="pt-3 mt-3 border-t border-white/8 text-[10px] font-mono text-zinc-500 truncate px-1">
                    ops@varkyro.com
                  </div>
                </div>

                {/* Main log inspection pane */}
                <div className="md:col-span-9 lg:col-span-10 p-4 sm:p-5 text-left space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-3">
                      <span className="w-8 h-8 rounded-lg border border-emerald-500/30 bg-emerald-500/10 flex items-center justify-center text-emerald-400 shrink-0">
                        <Terminal className="w-4 h-4" />
                      </span>
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                          Log Details
                        </p>
                        <p className="text-sm font-mono font-semibold text-white">
                          POST /api/v1/emails
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/15 text-[11px] font-mono text-emerald-300 tabular-nums">
                      HTTP 200
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono">
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase">Endpoint</p>
                      <p className="text-zinc-200 mt-0.5 truncate">/api/v1/emails</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase">Method</p>
                      <p className="text-zinc-200 mt-0.5">POST</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase">Status</p>
                      <p className="text-emerald-400 mt-0.5 tabular-nums">200 OK</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase">User-Agent</p>
                      <p className="text-zinc-200 mt-0.5 truncate">varkyro-node/1.0</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11px] font-mono">
                    <div className="rounded-xl border border-white/10 bg-black p-3 overflow-x-auto">
                      <p className="text-[10px] text-zinc-500 mb-1.5 font-sans font-medium">
                        Response Body
                      </p>
                      <pre className="text-zinc-300 leading-relaxed whitespace-pre">
{`{
  "id": "msg_vk_01J9A4C7E82B",
  "status": "queued",
  "traceId": "req_8f2a9c10d4"
}`}
                      </pre>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-black p-3 overflow-x-auto">
                      <p className="text-[10px] text-zinc-500 mb-1.5 font-sans font-medium">
                        Request Body
                      </p>
                      <pre className="text-zinc-300 leading-relaxed whitespace-pre">
{`{
  "from": "Varkyro <auth@varkyro.com>",
  "to": ["delivered@varkyro.dev"],
  "subject": "Verification Code"
}`}
                      </pre>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>
        </div>
      </section>

      {/* Connect your agent / MCP — Reference 195556 */}
      <section className="py-24 px-6 border-t border-white/10">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            Full control through MMD Gateway
          </h2>
          <p className="mt-4 text-base text-zinc-400 max-w-xl mx-auto">
            Connect any automated service or MCP client to Varkyro and manage domains, OTP flows, and logs programmatically.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={isSignedIn ? onEnterWorkspace : onNavigateSignup}
              className="px-5 py-2.5 rounded-xl border border-white/20 bg-[#0D0D10] hover:bg-white hover:text-zinc-950 text-white text-xs font-medium transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <span>Connect your service</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCopyMcp}
              className="px-4 py-2.5 rounded-xl border border-white/12 bg-black text-xs font-mono text-zinc-300 hover:text-white inline-flex items-center gap-2 cursor-pointer"
            >
              <span>https://varkyro.com/mcp</span>
              {copiedMcp ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-zinc-500" />
              )}
            </button>
          </div>

          <SpotlightCard className="mt-10 p-6 text-left">
            <div className="flex items-center gap-2 mb-6">
              <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
              <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
              <span className="w-2.5 h-2.5 rounded-full bg-zinc-700" />
            </div>
            <div className="flex items-center gap-3 text-sm font-mono text-zinc-300 mb-6">
              <Terminal className="w-4 h-4 text-zinc-400" />
              <span>Varkyro MMD Agent CLI</span>
            </div>
            <div className="rounded-xl border border-white/10 bg-black px-4 py-3 flex items-center justify-between font-mono text-xs text-zinc-300">
              <span>$ varkyro mmd verify --domain workeron.com --issue-otp</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            </div>
          </SpotlightCard>
        </div>
      </section>

      {/* Autoplay Ecosystem Video Presentation (Section 2 — Domains, Email, OTP, API, Analytics, Automation, MMD Core) */}
      <VideoExplainerSection variant="ecosystem" />

      {/* About Section — Horizontal Moving Animated Cards */}
      <AboutMovingCards />

      {/* Additive Recreation of All 18 Reference Visual Sections (Pure Varkyro Branding) */}
      <ResendReferenceShowcase
        onGetStarted={isSignedIn ? onEnterWorkspace : onNavigateSignup}
        onOpenDocs={() => {
          document.getElementById('sdk')?.scrollIntoView({ behavior: 'smooth' });
        }}
        onNavigatePublic={onNavigatePublic}
        isSignedIn={isSignedIn}
      />

      {/* Dynamic Pricing & Razorpay Billing Showcase */}
      <Suspense fallback={<div className="py-24 px-6 border-t border-white/10 min-h-[540px] bg-black" />}>
        <PricingPage
          mode="landing"
          onSelectPlanUnauthenticated={(planSlug, cycle) => {
            if (onSelectPlan) {
              onSelectPlan(planSlug, cycle);
            } else {
              onNavigateSignup();
            }
          }}
          onContactEnterprise={() => {
            document.getElementById('enterprise-contact')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      </Suspense>

      {/* Beyond Expectations & Enterprise Contact — Reference 195604 & 194050 */}
      <section id="enterprise-contact" className="section-defer py-24 px-6 border-t border-white/10">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-6 space-y-6">
            <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.25rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
              Beyond expectations
            </h2>
            <p className="text-base text-zinc-400 leading-relaxed">
              Varkyro drives developer reliability across global teams migrating from fragmented legacy providers into unified MMD orchestration.
            </p>

            <div className="space-y-4 pt-2">
              <SpotlightCard className="p-5">
                <p className="text-sm text-zinc-200 leading-relaxed">
                  &ldquo;Moving our transactional emails, domain verification, and OTP codes into Varkyro MMD Core cut delivery latency in half.&rdquo;
                </p>
                <p className="mt-3 text-xs text-zinc-500">Elena Rostova · CTO at Kinetix</p>
              </SpotlightCard>
              <SpotlightCard className="p-5">
                <p className="text-sm text-zinc-200 leading-relaxed">
                  &ldquo;Clean APIs, deterministic webhook events, and migration-ready data schemas without vendor lock-in.&rdquo;
                </p>
                <p className="mt-3 text-xs text-zinc-500">Marcus Chen · Principal Infra at Vantage</p>
              </SpotlightCard>
            </div>
          </div>

          <div className="lg:col-span-6">
            <SpotlightCard className="p-6 sm:p-8">
              <form onSubmit={handleInquirySubmit} className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold text-white">Speak with Infrastructure</h3>
                  <p className="text-xs text-zinc-400 mt-1">
                    Planning dedicated IPs or custom MMD Core server migration? Reach our engineering team.
                  </p>
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Your email address</label>
                  <input
                    type="email"
                    value={inquiryEmail}
                    onChange={(e) => setInquiryEmail(e.target.value)}
                    placeholder="Enter your email"
                    required
                    className="w-full h-10 px-3.5 rounded-lg bg-black border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/40"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Your website</label>
                  <input
                    type="text"
                    value={inquiryWebsite}
                    onChange={(e) => setInquiryWebsite(e.target.value)}
                    placeholder="Enter your website URL"
                    className="w-full h-10 px-3.5 rounded-lg bg-black border border-white/12 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/40"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">
                    Estimated monthly workload volume
                  </label>
                  <select
                    value={inquiryVolume}
                    onChange={(e) => setInquiryVolume(e.target.value)}
                    className="w-full h-10 px-3.5 rounded-lg bg-black border border-white/12 text-sm text-white focus:outline-none focus:border-white/40"
                  >
                    <option value="Under 100k / mo">Under 100k / mo</option>
                    <option value="100k - 1M / mo">100k - 1M / mo</option>
                    <option value="1M - 10M / mo">1M - 10M / mo</option>
                    <option value="10M+ / mo">10M+ / mo</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {inquirySent ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-700" />
                      <span>Request logged</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Submit request</span>
                    </>
                  )}
                </button>
              </form>
            </SpotlightCard>
          </div>
        </div>
      </section>

      {/* Final Editorial CTA — Reference 195606 */}
      <section className="py-28 px-6 border-t border-white/10 text-center">
        <div className="max-w-3xl mx-auto">
          <div
            className="w-16 h-16 mx-auto mb-8 rounded-[18px] border border-white/20 bg-gradient-to-b from-[#1A1A20] via-[#0B0B0E] to-[#050507] flex items-center justify-center shadow-[0_20px_60px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.22)]"
          >
            <VarkyroMark size={30} variant="dark" />
          </div>
          <h2 className="font-serif text-[clamp(2.75rem,6vw,4.5rem)] leading-[1.03] tracking-[-0.02em] text-white text-balance">
            Infrastructure reimagined. Available today.
          </h2>
          <div className="mt-9">
            <button
              type="button"
              onClick={isSignedIn ? onEnterWorkspace : onNavigateSignup}
              className="px-8 py-3.5 rounded-xl border border-white/25 bg-[#0D0D10] hover:bg-white hover:text-zinc-950 text-white text-sm font-medium transition-colors inline-flex items-center gap-2 cursor-pointer"
            >
              <span>{isSignedIn ? 'Enter Workspace' : 'Get started'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Additive FAQ Accordion, Start Sending Card & Extended Directory */}
      <LandingFaqAndCtaAdditions
        onGetStarted={isSignedIn ? onEnterWorkspace : onNavigateSignup}
        onNavigatePublic={onNavigatePublic}
        isSignedIn={isSignedIn}
      />

      {/* Quiet Footer — Reference 195609 / 195610 */}
      <footer className="border-t border-white/10 py-16 px-6 bg-black">
        <div className="max-w-6xl mx-auto grid grid-cols-2 md:grid-cols-5 gap-10">
          <div className="col-span-2 md:col-span-2 space-y-4">
            <VarkyroWordmark variant="dark" size="md" />
            <p className="text-xs text-zinc-500 max-w-xs leading-relaxed">
              Varkyro Global Orchestration Platform powered by MMD Core.
            </p>
            <p className="text-xs text-zinc-500">
              © 2026 Varkyro · Founder &amp; Owner: Kunal Sagar · India, Uttar Pradesh
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold text-white mb-3">MMD Core</p>
            <a
              href="/features"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('features');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Features
            </a>
            <a
              href="/integrations"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('integrations');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Integrations
            </a>
            <a
              href="/trust-scale"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('trust-scale');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Trust &amp; Scale
            </a>
            <a
              href="/services"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('services');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Services &amp; SDKs
            </a>
            <a
              href="/help"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('help');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Help &amp; Docs
            </a>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold text-white mb-3">Company &amp; Legal</p>
            <a
              href="/about"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('about');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              About Varkyro
            </a>
            <a
              href="/trust"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('trust');
                }
              }}
              className="block text-emerald-400 hover:text-emerald-300 font-semibold"
            >
              Trust Center
            </a>
            <a
              href="/founder"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('founder');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Founder (Kunal Sagar)
            </a>
            <a
              href="/privacy"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('privacy');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Privacy Policy
            </a>
            <a
              href="/terms"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('terms');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Terms of Service
            </a>
            <a
              href="/acceptable-use"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('acceptable-use');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Acceptable Use
            </a>
            <a
              href="/cookies"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('cookies');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Cookie Policy
            </a>
            <a
              href="/security"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('security');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Security
            </a>
            <a
              href="/contact"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('contact');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Contact
            </a>
            <a
              href="/unsubscribe"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('unsubscribe');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Unsubscribe
            </a>
            <a href="/sitemap.xml" className="block text-zinc-400 hover:text-white">Sitemap.xml</a>
          </div>

          <div className="space-y-2.5 text-xs">
            <p className="font-semibold text-white mb-3">Account</p>
            <button
              type="button"
              onClick={onNavigateLogin}
              className="block text-zinc-400 hover:text-white cursor-pointer"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={onNavigateSignup}
              className="block text-zinc-400 hover:text-white cursor-pointer"
            >
              Register
            </button>
            <button
              type="button"
              onClick={isSignedIn ? onNavigateAccount : onNavigateLogin}
              className="block text-zinc-400 hover:text-white cursor-pointer"
            >
              Account
            </button>
            <a
              href="/pricing"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('pricing');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              Pricing
            </a>
            <a
              href="/help"
              onClick={(e) => {
                if (onNavigatePublic) {
                  e.preventDefault();
                  onNavigatePublic('help');
                }
              }}
              className="block text-zinc-400 hover:text-white"
            >
              SDK Docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
