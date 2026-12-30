import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Check,
  Copy,
  Database,
  FileCheck2,
  Globe,
  KeyRound,
  Layers,
  Mail,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';
import type { AppView } from '../lib/types';

interface TrustCenterPageProps {
  onNavigateHome: () => void;
  onNavigateLogin?: () => void;
  onNavigateSignup?: () => void;
  onNavigatePublic?: (view: AppView) => void;
}

const OFFICIAL_FOUNDER_STATEMENT =
  'Kunal Sagar is the Founder, CEO, and Owner of VARKYRO. This profile is centrally managed and cannot be edited by public visitors.';

const OFFICIAL_PARTNER_DESC =
  'Kuer Company is an official project partner of VARKYRO. Under the project relationship, Kuer Company purchased the VARKYRO domain under its company name. Kunal Sagar remains the Founder and Owner of the VARKYRO product and brand.';

// Official founder social links — preserved character-for-character as supplied.
const FOUNDER_SOCIAL_LINKS = {
  instagram:
    'https://www.instagram.com/varkyro.c?utm_source=qr&hvrq=Nnpza2l5bnNrdHdp',
  x: 'https://x.com/varkyroT',
  linkedin:
    'https://www.linkedin.com/in/kunal-sagar-428358457?utm_source=share_via&utm_content=profile&utm_medium=member_android',
} as const;

type TrustSectionId =
  | 'all'
  | 'security'
  | 'privacy'
  | 'infrastructure'
  | 'delivery'
  | 'compliance'
  | 'disclosure'
  | 'abuse'
  | 'contact'
  | 'legal';

const SECTION_TABS: Array<{ id: TrustSectionId; label: string }> = [
  { id: 'all', label: 'All Sections' },
  { id: 'security', label: 'Security' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'delivery', label: 'Delivery' },
  { id: 'compliance', label: 'Compliance' },
  { id: 'disclosure', label: 'Disclosure' },
  { id: 'abuse', label: 'Abuse' },
  { id: 'contact', label: 'Contact' },
  { id: 'legal', label: 'Legal' },
];

export const TrustCenterPage: React.FC<TrustCenterPageProps> = ({
  onNavigateHome,
  onNavigateLogin,
  onNavigateSignup,
  onNavigatePublic,
}) => {
  const [activeTab, setActiveTab] = useState<TrustSectionId>('all');
  const [copiedLink, setCopiedLink] = useState(false);

  // Separate image states so each photograph stays strictly in its own slot
  const [founderImgFailed, setFounderImgFailed] = useState(false);
  const [partnerImgFailed, setPartnerImgFailed] = useState(false);
  const [teamImgFailed, setTeamImgFailed] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'VARKYRO Trust Center — Ownership, Partner Transparency & Security';
    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') || '';
    if (metaDesc) {
      metaDesc.setAttribute(
        'content',
        'Public VARKYRO Trust Center detailing product ownership (Kunal Sagar), official project partner (Kuer Company), partner CO Team separation, implemented security controls, privacy, compliance posture, and responsible disclosure.'
      );
    }
    return () => {
      document.title = prevTitle;
      if (metaDesc && prevDesc) metaDesc.setAttribute('content', prevDesc);
    };
  }, []);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/trust`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const showSection = (id: Exclude<TrustSectionId, 'all'>) =>
    activeTab === 'all' || activeTab === id;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 antialiased selection:bg-slate-900 selection:text-white">
      {/* Top Bar */}
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={onNavigateHome}
            className="inline-flex items-center gap-2.5 text-slate-950 hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20 rounded-md cursor-pointer"
            aria-label="Return to VARKYRO Home"
          >
            <VarkyroMark size={24} variant="light" />
            <span className="font-semibold text-base tracking-tight">VARKYRO</span>
          </button>

          <nav
            aria-label="Trust Center sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a href="#about" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              About
            </a>
            <a href="#founder" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              Founder
            </a>
            <a href="#partner" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              Partner
            </a>
            <a href="#team" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              CO Team
            </a>
            <a
              href="#documentation"
              onClick={() => setActiveTab('security')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              aria-label="Copy Trust Center link"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              )}
              <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
            </button>
            {onNavigateLogin && (
              <button
                type="button"
                onClick={onNavigateLogin}
                className="px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
              >
                Login
              </button>
            )}
            {onNavigateSignup && (
              <button
                type="button"
                onClick={onNavigateSignup}
                className="px-4 py-2 text-xs font-semibold bg-slate-950 text-white hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                Create Account
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 sm:px-8 py-14 sm:py-20 space-y-20">
        {/* 1. Overview Hero */}
        <section id="overview" aria-labelledby="trust-overview-heading" className="space-y-10">
          <div className="max-w-3xl space-y-5">
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to VARKYRO</span>
            </button>

            <p className="text-xs font-medium tracking-wide text-slate-500">
              Governance &amp; Transparency
            </p>
            <h1
              id="trust-overview-heading"
              className="font-serif text-[clamp(2.5rem,5vw,4rem)] leading-[1.06] tracking-[-0.025em] text-slate-950 text-balance"
            >
              Trust Center
            </h1>
            <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Factual public records covering VARKYRO product ownership, official project partner
              structure, partner-company team separation, implemented security controls, and
              disclosure channels. Third-party details awaiting confirmation are marked explicitly
              rather than estimated.
            </p>
          </div>

          {/* Executive Summary Strip */}
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="bg-white px-6 py-5 space-y-1 transition-colors duration-200 hover:bg-slate-50/70">
              <dt className="text-[11px] font-medium tracking-wide text-slate-500">
                Product &amp; Brand
              </dt>
              <dd className="text-base font-semibold text-slate-950">VARKYRO</dd>
              <dd className="text-xs text-slate-500">Email infrastructure platform</dd>
            </div>
            <div className="bg-white px-6 py-5 space-y-1 transition-colors duration-200 hover:bg-slate-50/70">
              <dt className="text-[11px] font-medium tracking-wide text-slate-500">
                Founder &amp; Owner
              </dt>
              <dd className="text-base font-semibold text-slate-950">Kunal Sagar</dd>
              <dd className="text-xs text-slate-500">Founder &amp; CEO</dd>
            </div>
            <div className="bg-white px-6 py-5 space-y-1 transition-colors duration-200 hover:bg-slate-50/70">
              <dt className="text-[11px] font-medium tracking-wide text-slate-500">
                Official Project Partner
              </dt>
              <dd className="text-base font-semibold text-slate-950">Kuer Company</dd>
              <dd className="text-xs text-slate-500">United States of America</dd>
            </div>
            <div className="bg-white px-6 py-5 space-y-1 transition-colors duration-200 hover:bg-slate-50/70">
              <dt className="text-[11px] font-medium tracking-wide text-slate-500">
                Partner-Company Team
              </dt>
              <dd className="text-base font-semibold text-slate-950">CO Team</dd>
              <dd className="text-xs text-slate-500">Separated from VARKYRO staff</dd>
            </div>
          </dl>
        </section>

        {/* About VARKYRO — Executive Summary */}
        <section
          id="about"
          aria-labelledby="trust-about-heading"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all duration-200 hover:border-slate-300"
        >
          <div className="px-7 py-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/40">
            <div>
              <p className="text-xs font-medium tracking-wide text-slate-500">
                About VARKYRO
              </p>
              <h2
                id="trust-about-heading"
                className="mt-1 font-serif text-2xl sm:text-3xl tracking-[-0.02em] text-slate-950 text-balance"
              >
                Unified Email Infrastructure Built for Production
              </h2>
            </div>
            <span className="text-xs text-slate-500">Founded in Uttar Pradesh, India</span>
          </div>

          <div className="p-7 sm:p-9 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4 text-sm text-slate-600 leading-relaxed max-w-[65ch]">
              <p>
                VARKYRO is an independent email, authentication, domain verification, and workflow
                platform founded and owned by <strong className="text-slate-900">Kunal Sagar</strong>.
                It is engineered as a unified production system combining transactional email APIs,
                OTP authentication, signed webhooks, DKIM/SPF/DMARC verification, and campaign
                automation under one dashboard and domain.
              </p>
              <p>
                To keep operations reliable and auditable, VARKYRO runs as a single-service
                Railway deployment backed solely by Supabase PostgreSQL across migrations{' '}
                <code className="font-mono text-xs text-slate-900">001–021</code>. Third-party providers
                and optional integrations remain explicitly disabled until configured by the
                operator.
              </p>
              <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-900">Runtime Model</p>
                  <p className="text-slate-500 mt-0.5">Unified Railway service + Bun runtime</p>
                </div>
                <div className="border-t border-slate-200 pt-3">
                  <p className="font-semibold text-slate-900">Primary Database</p>
                  <p className="text-slate-500 mt-0.5">Supabase PostgreSQL · Migrations 001–021</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
              <div className="border-t border-slate-200 pt-3.5 flex items-start gap-3 transition-transform duration-200 hover:translate-x-0.5">
                <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">Unified Architecture</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Frontend, API, webhooks, connectors, and worker in one Railway service.
                  </p>
                </div>
              </div>
              <div className="border-t border-slate-200 pt-3.5 flex items-start gap-3 transition-transform duration-200 hover:translate-x-0.5">
                <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                  <Globe className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">Transparent Identity</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    Clear separation between VARKYRO, Founder, Kuer Company, and CO Team.
                  </p>
                </div>
              </div>
              <div className="border-t border-slate-200 pt-3.5 flex items-start gap-3 transition-transform duration-200 hover:translate-x-0.5">
                <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-slate-900">Production Accountability</p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    No fabricated certifications, uptime guarantees, or placeholder metrics.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Leadership & Partner Structure */}
        <div className="space-y-12">
          <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
                Identity &amp; Ownership
              </p>
              <h2 className="mt-1 font-serif text-3xl tracking-[-0.02em] text-slate-950">
                Leadership, Partner &amp; Team Records
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              Read-only public records managed centrally
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-stretch">
            {/* Founder & Owner */}
            <section
              id="founder"
              aria-labelledby="founder-profile-heading"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_14px_32px_-20px_rgba(15,23,42,0.18)]"
            >
              <div>
                <div className="px-7 py-5 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/40">
                  <span className="text-xs font-semibold tracking-wide text-slate-900">
                    Founder &amp; Owner Profile
                  </span>
                  <span className="text-xs text-slate-500">Product Authority</span>
                </div>

                <div className="p-7 space-y-6">
                  <div className="flex flex-col sm:flex-row gap-6 items-start">
                    {/* Founder photograph slot ONLY */}
                    <div className="shrink-0 w-full sm:w-44 aspect-[1312/1199] rounded-md overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
                      {founderImgFailed ? (
                        <div
                          className="w-full h-full flex flex-col items-center justify-center px-3 text-center"
                          role="img"
                          aria-label="Founder photograph unavailable"
                        >
                          <span className="w-12 h-12 rounded-md border border-slate-300 bg-white flex items-center justify-center text-base font-semibold text-slate-700">
                            KS
                          </span>
                          <p className="mt-2.5 text-xs font-medium text-slate-700">
                            Kunal Sagar
                          </p>
                        </div>
                      ) : (
                        <img
                          src="/assets/aistudio/file_000000002b089211b7246a1ae790d992_1fa9a87c.png"
                          alt="Kunal Sagar, Founder and CEO of VARKYRO"
                          onError={() => setFounderImgFailed(true)}
                          className="w-full h-full object-cover object-center"
                        />
                      )}
                    </div>

                    <div className="space-y-3 min-w-0">
                      <div>
                        <h3
                          id="founder-profile-heading"
                          className="text-2xl font-semibold tracking-tight text-slate-950"
                        >
                          Kunal Sagar
                        </h3>
                        <p className="text-sm font-medium text-slate-600 mt-0.5">
                          Founder &amp; CEO
                        </p>
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Founder and Owner of VARKYRO, according to supplied founder information.
                      </p>

                      {/* Official founder social links preserved character-for-character */}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href={FOUNDER_SOCIAL_LINKS.instagram}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Kunal Sagar / VARKYRO on Instagram"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:border-slate-900 hover:text-slate-950 text-xs font-medium text-slate-700 transition-colors"
                        >
                          <span>Instagram</span>
                          <ArrowUpRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        </a>
                        <a
                          href={FOUNDER_SOCIAL_LINKS.x}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Kunal Sagar / VARKYRO on X"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:border-slate-900 hover:text-slate-950 text-xs font-medium text-slate-700 transition-colors"
                        >
                          <span>X</span>
                          <ArrowUpRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        </a>
                        <a
                          href={FOUNDER_SOCIAL_LINKS.linkedin}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Kunal Sagar on LinkedIn"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 bg-white hover:border-slate-900 hover:text-slate-950 text-xs font-medium text-slate-700 transition-colors"
                        >
                          <span>LinkedIn</span>
                          <ArrowUpRight className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="pt-5 border-t border-slate-200 space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-500">
                      Official Ownership Statement
                    </p>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {OFFICIAL_FOUNDER_STATEMENT}
                    </p>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Authorized, read-only record. No fabricated awards, credentials, or
                      third-party verification badges are displayed.
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-7 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span>Role: Founder &amp; CEO</span>
                <span className="font-medium text-slate-900">Ownership: VARKYRO</span>
              </div>
            </section>

            {/* Official Project Partner */}
            <section
              id="partner"
              aria-labelledby="partner-profile-heading"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_14px_32px_-20px_rgba(15,23,42,0.18)]"
            >
              <div>
                <div className="px-7 py-5 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/40">
                  <span className="text-xs font-semibold tracking-wide text-slate-900">
                    Official Project Partner
                  </span>
                  <span className="text-xs text-slate-500">Not VARKYRO owner</span>
                </div>

                <div className="p-7 space-y-6">
                  <div className="flex flex-col sm:flex-row gap-6 items-start">
                    {/* Partner company photograph slot ONLY */}
                    <div className="shrink-0 w-full sm:w-44 aspect-[1080/641] rounded-md overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
                      {partnerImgFailed ? (
                        <div
                          className="w-full h-full flex flex-col items-center justify-center px-3 text-center"
                          role="img"
                          aria-label="Kuer Company photograph unavailable"
                        >
                          <p className="text-xs font-semibold text-slate-700">Kuer Company</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">Project Partner</p>
                        </div>
                      ) : (
                        <img
                          src="/assets/aistudio/Screenshot_20261223-221732_2_546cae03.jpg"
                          alt="Kuer Company, Official Project Partner"
                          onError={() => setPartnerImgFailed(true)}
                          className="w-full h-full object-cover object-center"
                        />
                      )}
                    </div>

                    <div className="space-y-2.5 min-w-0 flex-1">
                      <div>
                        <h3
                          id="partner-profile-heading"
                          className="text-2xl font-semibold tracking-tight text-slate-950"
                        >
                          Kuer Company
                        </h3>
                        <p className="text-sm font-medium text-slate-600 mt-0.5">
                          Official Project Partner
                        </p>
                      </div>

                      <dl className="pt-1 divide-y divide-slate-100 text-xs">
                        <div className="py-1.5 flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">Country</dt>
                          <dd className="text-slate-900 font-medium text-right">
                            United States of America
                          </dd>
                        </div>
                        <div className="py-1.5 flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">City</dt>
                          <dd className="text-slate-500 text-right">Pending confirmation</dd>
                        </div>
                        <div className="py-1.5 flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">Established</dt>
                          <dd className="text-slate-500 text-right">
                            Pending confirmation (partial &ldquo;199&rdquo; supplied)
                          </dd>
                        </div>
                        <div className="py-1.5 flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">Employee count</dt>
                          <dd className="text-slate-600 text-right">
                            Approx. 240 (unverified estimate)
                          </dd>
                        </div>
                        <div className="py-1.5 flex justify-between gap-3">
                          <dt className="text-slate-500 shrink-0">Official website</dt>
                          <dd className="text-slate-500 text-right">Pending confirmation</dd>
                        </div>
                      </dl>
                    </div>
                  </div>

                  <div className="pt-5 border-t border-slate-200 space-y-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-1">
                      <p className="text-xs font-semibold text-slate-900">
                        Domain Registration &amp; Administration Relationship
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Kuer Company is an official project partner and purchased the VARKYRO domain
                        under its company name. Kuer Company is not represented as the owner or
                        co-founder of VARKYRO unless established by a separate legal agreement.
                      </p>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {OFFICIAL_PARTNER_DESC}
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-7 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span>Details partially pending confirmation</span>
                <span className="font-medium text-slate-900">United States</span>
              </div>
            </section>
          </div>

          {/* 3. CO Team */}
          <section
            id="team"
            aria-labelledby="co-team-heading"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden transition-all duration-200 hover:border-slate-300 hover:shadow-[0_14px_32px_-20px_rgba(15,23,42,0.14)]"
          >
            <div className="px-7 py-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/40">
              <div>
                <p className="text-xs font-medium tracking-wide text-slate-500">
                  Partner-Company Team
                </p>
                <h3
                  id="co-team-heading"
                  className="text-xl font-semibold tracking-tight text-slate-950 mt-0.5"
                >
                  CO Team
                </h3>
              </div>
              <p className="text-xs text-slate-500">
                Associated with Kuer Company · Not current VARKYRO employees
              </p>
            </div>

            <div className="p-7 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* CO Team photograph slot ONLY */}
              <div className="lg:col-span-7 w-full aspect-[1080/665] rounded-md overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
                {teamImgFailed ? (
                  <div
                    className="w-full h-full flex flex-col items-center justify-center px-6 py-12 text-center"
                    role="img"
                    aria-label="CO Team photograph unavailable"
                  >
                    <p className="text-sm font-semibold text-slate-700">
                      Partner team photograph unavailable
                    </p>
                    <p className="mt-1 text-xs text-slate-500 max-w-md font-mono">
                      /assets/aistudio/Screenshot_20261223-221918_2_1d4fcbf3.jpg
                    </p>
                  </div>
                ) : (
                  <img
                    src="/assets/aistudio/Screenshot_20261223-221918_2_1d4fcbf3.jpg"
                    alt="CO Team, partner-company team associated with Kuer Company"
                    onError={() => setTeamImgFailed(true)}
                    className="w-full h-full object-cover object-center"
                  />
                )}
              </div>

              <div className="lg:col-span-5 divide-y divide-slate-200">
                <div className="pb-5 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-900">
                    Relationship Context
                  </h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    According to founder-supplied information, the CO Team previously worked with
                    the founder&apos;s company and subsequently moved to the official project
                    partner, Kuer Company.
                  </p>
                </div>
                <div className="py-5 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-900">
                    Publication &amp; Privacy Notice
                  </h4>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    The CO Team is clearly separated from VARKYRO&apos;s own employment records.
                    Individual names and titles are omitted until explicitly supplied and confirmed.
                    Publication of any identifiable team photograph requires partner-company
                    permission.
                  </p>
                </div>
                <div className="pt-5">
                  <p className="text-xs text-slate-500">
                    Caption: CO Team — partner-company team (not current VARKYRO employees).
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* 4. Implemented Technical Controls Overview */}
        <section aria-label="Implemented platform capabilities" className="space-y-6">
          <div className="border-b border-slate-200 pb-4">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">
              Engineering Architecture
            </p>
            <h2 className="mt-1 font-serif text-3xl tracking-[-0.02em] text-slate-950">
              Verified Platform Controls
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="bg-white p-6 space-y-3 transition-colors duration-200 hover:bg-slate-50/70">
              <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center">
                <KeyRound className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-slate-950">Auth &amp; Cryptography</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Scrypt password hashing, TOTP 2FA with backup codes, Email OTP, and per-domain
                2048-bit RSA DKIM keys encrypted with AES-256-GCM.
              </p>
            </div>
            <div className="bg-white p-6 space-y-3 transition-colors duration-200 hover:bg-slate-50/70">
              <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center">
                <Server className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-slate-950">Multi-Provider Dispatch</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Self-hosted SMTP primary route with adapter support for Resend, Brevo, SES,
                SendGrid, Mailgun, Postmark, and SparkPost when configured.
              </p>
            </div>
            <div className="bg-white p-6 space-y-3 transition-colors duration-200 hover:bg-slate-50/70">
              <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center">
                <Database className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-slate-950">Durable Persistence</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                PostgreSQL/Supabase schema across migrations{' '}
                <span className="font-mono text-slate-900">001–021</span> with startup hydration,
                tenant-scoped ownership checks, and export/deletion endpoints.
              </p>
            </div>
            <div className="bg-white p-6 space-y-3 transition-colors duration-200 hover:bg-slate-50/70">
              <div className="w-9 h-9 rounded-md border border-slate-200 bg-slate-50 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-slate-950">Verification &amp; Guardrails</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Svix signature and timestamp checks for Resend webhooks, Twilio, Meta, Mailgun,
                and SendGrid verification, CSRF origin checks, and rate limiting.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Detailed Documentation & Policies */}
        <section id="documentation" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div
            role="tablist"
            aria-label="Filter Trust Center documentation"
            className="flex items-center gap-6 px-7 border-b border-slate-200 overflow-x-auto"
          >
            {SECTION_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-4 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-slate-950 text-slate-950 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="p-7 sm:p-9 divide-y divide-slate-200">
            {/* Security */}
            {showSection('security') && (
              <section id="security" aria-labelledby="sec-heading" className="pb-9 first:pt-0 pt-9 space-y-5">
                <div className="max-w-3xl space-y-1.5">
                  <h2 id="sec-heading" className="text-lg font-semibold text-slate-950">
                    Security Controls (Implemented in Codebase)
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Only controls verified in the actual VARKYRO source code are listed below. Some
                    runtime protections require corresponding environment variables in production.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">Authentication &amp; Passwords</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Native scrypt password hashing with per-user salts, account lockout after
                      repeated failed login attempts, RFC 6238 TOTP 2FA, single-use backup codes, and
                      optional Email OTP sign-in.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">Authorization &amp; Sessions</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Workspace-scoped session tokens with remote revocation, role checks (owner,
                      admin, developer, viewer), scoped bearer API keys, and CSRF origin/referer
                      enforcement on unsafe cookie-authenticated requests.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">Webhook &amp; Payment Verification</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Provider webhook verification including Svix (Resend) with 300s timestamp
                      tolerance, Twilio HMAC-SHA1, Meta X-Hub-Signature-256, Mailgun HMAC-SHA256,
                      SendGrid, Postmark, and Razorpay HMAC webhook/payment verification.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="font-semibold text-slate-900">Attachment Scanning &amp; Rate Limits</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Extension, MIME, magic-byte (PE/ELF/Mach-O), and EICAR heuristics, plus ClamAV{' '}
                      <code className="font-mono text-slate-900">zINSTREAM</code> integration that
                      fails closed in production when scanning is required and unavailable. Rate
                      limiting applies per IP, API key, inquiry endpoint, and OTP cooldowns.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Privacy */}
            {showSection('privacy') && (
              <section id="privacy" aria-labelledby="priv-heading" className="pb-9 first:pt-0 pt-9 space-y-5">
                <h2 id="priv-heading" className="text-lg font-semibold text-slate-950">
                  Privacy &amp; Data Protection
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">Data Export</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Authenticated users can export their workspace data via{' '}
                      <code className="font-mono text-slate-900">/api/v1/account/export</code>.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">Account Deletion &amp; Retention</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Account deletion removes or anonymizes user profile, contacts, templates,
                      broadcasts, automations, and file records while canceling active subscriptions
                      and preserving legally required billing records.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">Third-Party Processors</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      External processors are active only when configured by the operator: Supabase
                      (database), configured email/SMS/WhatsApp relays, Razorpay (billing), S3/R2
                      (object storage), and OAuth providers (Google/GitHub).
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Infrastructure */}
            {showSection('infrastructure') && (
              <section id="infrastructure" aria-labelledby="infra-heading" className="pb-9 first:pt-0 pt-9 space-y-5">
                <h2 id="infra-heading" className="text-lg font-semibold text-slate-950">
                  Infrastructure &amp; Operations
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">Unified Runtime &amp; Database</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Single-service Railway deployment serving the web application, REST API,
                      plugin connector engine, webhooks, and background worker from one runtime.
                      Relational PostgreSQL/Supabase schema spans additive migrations{' '}
                      <code className="font-mono text-slate-900">001</code>–
                      <code className="font-mono text-slate-900">021</code> with paginated startup
                      hydration and <code className="font-mono text-slate-900">REQUIRE_SUPABASE=true</code>{' '}
                      fail-closed durability.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <h3 className="text-sm font-semibold text-slate-900">Storage, Monitoring &amp; Recovery</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      S3/R2 compatible object storage client with request timeouts and transient retry
                      backoff. Includes health and readiness endpoints (
                      <code className="font-mono text-slate-900">/api/health</code>,{' '}
                      <code className="font-mono text-slate-900">/api/health/ready</code>) and backup
                      runbooks in <code className="font-mono text-slate-900">docs/</code>.
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Delivery */}
            {showSection('delivery') && (
              <section id="delivery" aria-labelledby="deliv-heading" className="pb-9 first:pt-0 pt-9 space-y-3">
                <h2 id="deliv-heading" className="text-lg font-semibold text-slate-950">
                  Email Delivery &amp; Reliability
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                  Without external SMTP or provider API keys configured, outbound dispatches stay
                  unconfigured rather than claiming live delivery. When configured, VARKYRO enforces
                  sender-domain verification, suppression checks, per-domain 2048-bit RSA DKIM
                  signing, SPF/DMARC DNS guidance, and queued failover retries.
                </p>
              </section>
            )}

            {/* Compliance */}
            {showSection('compliance') && (
              <section id="compliance" aria-labelledby="comp-heading" className="pb-9 first:pt-0 pt-9 space-y-3">
                <h2 id="comp-heading" className="text-lg font-semibold text-slate-950">
                  Compliance &amp; Certifications
                </h2>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-5 py-4 space-y-2 max-w-3xl">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-md border border-slate-200 bg-white flex items-center justify-center shrink-0 mt-0.5">
                      <FileCheck2 className="w-4 h-4 text-slate-800" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-sm text-slate-800 leading-relaxed">
                        <strong className="text-slate-950">Current Status:</strong> VARKYRO does{' '}
                        <strong>not</strong> currently claim formal SOC 2 Type II, ISO 27001, or GDPR
                        certification, nor a contractually audited 99.99% uptime SLA.
                      </p>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Applicable data-protection and anti-spam laws represent legal obligations rather
                        than third-party certifications. Formal audit attestations will only be
                        published if independently completed with verifiable evidence.
                      </p>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Responsible Disclosure */}
            {showSection('disclosure') && (
              <section id="disclosure" aria-labelledby="disc-heading" className="pb-9 first:pt-0 pt-9 space-y-3">
                <h2 id="disc-heading" className="text-lg font-semibold text-slate-950">
                  Responsible Disclosure
                </h2>
                <div className="max-w-3xl space-y-3 text-sm text-slate-600 leading-relaxed">
                  <p>
                    If you discover a security vulnerability, privacy issue, or account-compromise
                    risk, please avoid accessing other users&apos; data and submit a private report
                    containing:
                  </p>
                  <ul className="list-disc list-inside space-y-1 text-xs text-slate-700">
                    <li>Affected URL, API endpoint, or component.</li>
                    <li>Step-by-step reproduction instructions and minimal proof of concept.</li>
                    <li>Potential security or privacy impact.</li>
                  </ul>
                  <p className="text-xs text-slate-600 pt-2 border-t border-slate-100">
                    Dedicated security mailbox configuration is pending operator confirmation in
                    production. See <code className="font-mono text-slate-900">SECURITY.md</code> or
                    contact the operator through the verified address listed below.
                  </p>
                </div>
              </section>
            )}

            {/* Abuse */}
            {showSection('abuse') && (
              <section id="abuse" aria-labelledby="abuse-heading" className="pb-9 first:pt-0 pt-9 space-y-3">
                <h2 id="abuse-heading" className="text-lg font-semibold text-slate-950">
                  Abuse, Spam &amp; Phishing Reporting
                </h2>
                <div className="max-w-3xl space-y-2 text-sm text-slate-600 leading-relaxed">
                  <p>
                    To report spam, phishing, malware, unauthorized sending, or privacy complaints,
                    include the full original email headers, sending timestamp, recipient address,
                    and a brief description of the issue.
                  </p>
                  <p className="text-xs text-slate-500">
                    Abuse and phishing reports may be submitted through the configured operator
                    contact channels below. Verified mailbox routing for dedicated abuse desks
                    should be configured via DNS/MX before public launch.
                  </p>
                </div>
              </section>
            )}

            {/* Contact */}
            {showSection('contact') && (
              <section id="contact" aria-labelledby="contact-heading" className="pb-9 first:pt-0 pt-9 space-y-4">
                <h2 id="contact-heading" className="text-lg font-semibold text-slate-950">
                  Contact &amp; Support
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-slate-900">
                      <Mail className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
                      <p className="text-sm font-semibold">Sales &amp; Platform Inquiries</p>
                    </div>
                    <p className="text-xs font-mono text-slate-800">sales@varkyro.com</p>
                    <p className="text-[11px] text-slate-500">Enterprise onboarding &amp; commercial support</p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-slate-900">
                      <Server className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
                      <p className="text-sm font-semibold">System Sender Address</p>
                    </div>
                    <p className="text-xs font-mono text-slate-800">auth@varkyro.com</p>
                    <p className="text-[11px] text-slate-500">Default SYSTEM_FROM_EMAIL</p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1.5">
                    <div className="flex items-center gap-2 text-slate-900">
                      <ShieldCheck className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
                      <p className="text-sm font-semibold">Security, Abuse &amp; Privacy</p>
                    </div>
                    <p className="text-xs font-mono text-slate-800">sales@varkyro.com</p>
                    <p className="text-[11px] text-slate-500">Use subject prefix [SECURITY] or [ABUSE]</p>
                  </div>
                </div>
              </section>
            )}

            {/* Legal Identity Separation */}
            {showSection('legal') && (
              <section id="legal" aria-labelledby="legal-heading" className="first:pt-0 pt-9 space-y-5">
                <h2 id="legal-heading" className="text-lg font-semibold text-slate-950">
                  Transparency &amp; Legal Identity Separation
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="border-t border-slate-200 pt-4 space-y-1">
                    <p className="text-sm font-semibold text-slate-900">A. VARKYRO</p>
                    <p className="text-xs text-slate-600">The email platform product and brand.</p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1">
                    <p className="text-sm font-semibold text-slate-900">B. Kunal Sagar</p>
                    <p className="text-xs text-slate-600">
                      Founder &amp; Owner of VARKYRO (Founder &amp; CEO).
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1">
                    <p className="text-sm font-semibold text-slate-900">C. Kuer Company</p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Official Project Partner (United States). Purchased the VARKYRO domain under
                      its company name. Not listed as owner or co-founder.
                    </p>
                  </div>
                  <div className="border-t border-slate-200 pt-4 space-y-1">
                    <p className="text-sm font-semibold text-slate-900">D. CO Team</p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Partner-company team, previously collaborated with the founder&apos;s company
                      and subsequently moved to Kuer Company. Not current VARKYRO employees.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-6 pt-3 text-xs font-medium text-slate-700">
                  <button
                    type="button"
                    onClick={() => onNavigatePublic?.('privacy')}
                    className="hover:text-slate-950 underline underline-offset-4 cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePublic?.('terms')}
                    className="hover:text-slate-950 underline underline-offset-4 cursor-pointer"
                  >
                    Terms of Service
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePublic?.('security')}
                    className="hover:text-slate-950 underline underline-offset-4 cursor-pointer"
                  >
                    Security Overview
                  </button>
                </div>
              </section>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-10 px-5 sm:px-8 mt-16 text-xs text-slate-600">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <VarkyroMark size={18} variant="light" />
            <span>© 2026 VARKYRO · Founder &amp; Owner: Kunal Sagar</span>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-slate-600">
            <button
              type="button"
              onClick={onNavigateHome}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Home
            </button>
            <a href="#founder" className="hover:text-slate-950 transition-colors">
              Founder
            </a>
            <a href="#partner" className="hover:text-slate-950 transition-colors">
              Partner
            </a>
            <a href="#team" className="hover:text-slate-950 transition-colors">
              CO Team
            </a>
            <a
              href="#documentation"
              onClick={() => setActiveTab('security')}
              className="hover:text-slate-950 transition-colors"
            >
              Security
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
