import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { VarkyroMark } from '../Logo';
import type { AppView } from '../lib/types';

interface LandingFaqAndCtaAdditionsProps {
  onGetStarted: () => void;
  onNavigatePublic?: (view: AppView) => void;
  isSignedIn: boolean;
}

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: 'What is the Varkyro Email API?',
    a: 'Varkyro Email API is a unified transactional and operational messaging interface powered by MMD Core, supporting single sends, batch dispatches, scheduling, attachments, and signed webhooks.',
  },
  {
    q: 'How do I authenticate requests?',
    a: 'Pass a SHA-256 hashed API key in the Authorization header as Bearer vk_live_... with either sending_access or full_access scope. Keys can be rotated or revoked anytime from your workspace.',
  },
  {
    q: 'Which languages and frameworks are supported?',
    a: 'Varkyro ships official Node.js/TypeScript, JavaScript, and Python SDKs, plus standard REST and SMTP integrations compatible with Go, Java, Ruby, PHP, Rust, and serverless runtimes.',
  },
  {
    q: 'Can I build my emails with React?',
    a: 'Yes. Author responsive transactional email templates directly inside your workflow with HTML-escaped variable interpolation, live previews, and test-mode dispatches.',
  },
  {
    q: 'Should I use the API or SMTP?',
    a: 'Use the REST API for new applications requiring batching, scheduling, webhooks, and lower overhead. Use SMTP when integrating legacy tools, CMS plugins, or frameworks expecting standard SMTP credentials.',
  },
  {
    q: 'Are there rate limits?',
    a: 'Yes. Per-IP and workspace-level rate limits protect sender reputation and API availability, returning standard HTTP 429 responses when bursts exceed configured quotas.',
  },
  {
    q: 'How do I avoid sending the same email twice?',
    a: 'Pass an idempotency key with every send request. Varkyro tracks persisted idempotency keys across background workers so safe retries never deliver duplicate messages.',
  },
  {
    q: 'Is there a free plan?',
    a: 'Yes. Start in sandbox mode with free test emails, domain verification tools, and developer API access before upgrading to production volume tiers.',
  },
];

export const LandingFaqAndCtaAdditions: React.FC<LandingFaqAndCtaAdditionsProps> = ({
  onGetStarted,
  onNavigatePublic,
  isSignedIn,
}) => {
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  return (
    <div className="bg-black text-white">
      {/* Reference 001553, 001555, 001556 — Frequently asked questions */}
      <section id="faq" className="py-24 px-5 sm:px-6 border-t border-white/10">
        <div className="max-w-3xl mx-auto">
          <h2 className="font-serif text-[clamp(2.2rem,5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white mb-10 text-balance">
            Frequently asked questions
          </h2>

          <div className="space-y-3">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openIdx === idx;
              return (
                <div
                  key={item.q}
                  className={`rounded-2xl border transition-colors ${
                    isOpen
                      ? 'border-white/25 bg-[#0C0C10]'
                      : 'border-white/12 bg-[#070709] hover:border-white/22'
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIdx(isOpen ? null : idx)}
                    className="w-full px-5 py-4 sm:py-5 flex items-center gap-3.5 text-left cursor-pointer"
                  >
                    <ChevronRight
                      className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-90 text-white' : ''
                      }`}
                    />
                    <span className="text-sm sm:text-base font-medium text-white">
                      {item.q}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 pl-12 text-sm text-zinc-400 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Reference 001601 — Start sending this morning */}
      <section className="py-24 sm:py-28 px-5 sm:px-6 border-t border-white/10 text-center">
        <div className="max-w-2xl mx-auto">
          <div className="w-20 h-20 mx-auto mb-9 rounded-[22px] border border-white/20 bg-gradient-to-b from-[#1D1D22] via-[#0B0B0D] to-[#050507] flex items-center justify-center shadow-[0_24px_70px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.22)]">
            <VarkyroMark size={38} variant="dark" />
          </div>

          <h2 className="font-serif text-[clamp(2.5rem,6vw,4.35rem)] leading-[1.05] tracking-[-0.02em] bg-gradient-to-b from-white via-zinc-200 to-zinc-400 bg-clip-text text-transparent text-balance">
            Start sending this morning
          </h2>
          <p className="mt-5 text-base text-zinc-400 max-w-md mx-auto leading-relaxed">
            Varkyro delivers mission-critical emails for modern engineering and product teams.
          </p>

          <div className="mt-9">
            <button
              type="button"
              onClick={onGetStarted}
              className="px-7 py-3.5 rounded-2xl border border-white/20 bg-gradient-to-b from-[#1A1A1F] to-[#0C0C0F] hover:border-white/45 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {isSignedIn ? 'Open Workspace' : 'Sign up for free'}
            </button>
          </div>
        </div>
      </section>

      {/* References 001604, 001605, 001607, 001609 — Extended Varkyro Directory & Status */}
      <section className="py-16 px-5 sm:px-6 border-t border-white/10 bg-[#020203]">
        <div className="max-w-6xl mx-auto space-y-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-8 border-b border-white/10">
            <div className="space-y-4">
              <p className="text-xs text-zinc-400 leading-relaxed">
                Varkyro Global Infrastructure · Uttar Pradesh, India
                <br />
                varkyro.com
              </p>
              <div className="flex items-center gap-2.5">
                {[
                  { label: 'X', text: '𝕏', href: '#top' },
                  { label: 'GitHub', text: 'GH', href: '#sdk' },
                  { label: 'LinkedIn', text: 'in', href: '#enterprise-contact' },
                  { label: 'YouTube', text: '▶', href: '#product-walkthrough' },
                ].map((social) => (
                  <a
                    key={social.label}
                    href={social.href}
                    aria-label={social.label}
                    className="w-9 h-9 rounded-full border border-white/14 bg-[#0B0B0E] hover:border-white/35 text-xs font-medium text-zinc-300 hover:text-white flex items-center justify-center transition-colors"
                  >
                    {social.text}
                  </a>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => document.getElementById('control')?.scrollIntoView({ behavior: 'smooth' })}
              className="self-start sm:self-center inline-flex items-center gap-2.5 px-4 py-2 rounded-full border border-white/14 bg-[#0A0A0D] hover:border-white/30 text-xs text-zinc-200 transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
              <span>All systems operational</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-8 text-xs">
            <div className="space-y-2.5">
              <p className="font-semibold text-white mb-3">Features</p>
              <a href="#features" className="block text-zinc-400 hover:text-white">Automations</a>
              <a href="#mmd-core" className="block text-zinc-400 hover:text-white">Audiences</a>
              <a href="#mmd-core" className="block text-zinc-400 hover:text-white">Broadcasts</a>
              <a href="#mmd-core" className="block text-zinc-400 hover:text-white">Inbound</a>
              <a href="#mmd-core" className="block text-zinc-400 hover:text-white">Inboxes</a>
              <a href="#mmd-core" className="block text-zinc-400 hover:text-white">Templates</a>
              <a href="#sdk" className="block text-zinc-400 hover:text-white">Webhooks</a>
              <a href="#deliverability" className="block text-zinc-400 hover:text-white">Dedicated IPs</a>
            </div>

            <div className="space-y-2.5">
              <p className="font-semibold text-white mb-3">Resources</p>
              <a href="#sdk" className="block text-zinc-400 hover:text-white">Changelog</a>
              <button
                type="button"
                onClick={onGetStarted}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                Pricing
              </button>
              <a href="#enterprise-contact" className="block text-zinc-400 hover:text-white">Enterprise</a>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('security')}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                Security
              </button>
              <a href="#deliverability" className="block text-zinc-400 hover:text-white">Deliverability</a>
              <a href="#faq" className="block text-zinc-400 hover:text-white">FAQ</a>
            </div>

            <div className="space-y-2.5">
              <p className="font-semibold text-white mb-3">Company</p>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('about')}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                About
              </button>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('founder')}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                Founder
              </button>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('services')}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                Services
              </button>
              <a href="#trust-scale" className="block text-zinc-400 hover:text-white">Customers</a>
              <a href="#about" className="block text-zinc-400 hover:text-white">Philosophy</a>
            </div>

            <div className="space-y-2.5">
              <p className="font-semibold text-white mb-3">Help</p>
              <a href="#enterprise-contact" className="block text-zinc-400 hover:text-white">Support</a>
              <a href="#control" className="block text-zinc-400 hover:text-white">Status</a>
              <a href="#sdk" className="block text-zinc-400 hover:text-white">Migrate</a>
              <a href="#faq" className="block text-zinc-400 hover:text-white">Knowledge base</a>
              <button
                type="button"
                onClick={() => onNavigatePublic?.('privacy')}
                className="block text-zinc-400 hover:text-white cursor-pointer"
              >
                Legal policies
              </button>
            </div>

            <div className="space-y-2.5">
              <p className="font-semibold text-white mb-3">Community</p>
              <a href="#integrations" className="block text-zinc-400 hover:text-white">Ecosystem</a>
              <a href="#sdk" className="block text-zinc-400 hover:text-white">SDKs</a>
              <a href="#partners" className="block text-zinc-400 hover:text-white">Open standards</a>
              <a href="#top" className="block text-zinc-400 hover:text-white">Brand</a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
