import React from 'react';
import { Cpu, Layers, ShieldCheck, Zap } from 'lucide-react';
import { VarkyroMark } from '../Logo';

interface AboutCardItem {
  id: string;
  label: string;
  title: string;
  description: string;
  highlight: string;
  icon: React.ReactNode;
}

const ABOUT_CARDS: AboutCardItem[] = [
  {
    id: 'what-is-varkyro',
    label: '01 · Identity',
    title: 'What Varkyro Is',
    description:
      'Varkyro is a global black-and-white SaaS infrastructure platform designed for engineering teams demanding speed, reliability, and architectural clarity.',
    highlight: 'Global Developer Infrastructure',
    icon: <VarkyroMark size={18} variant="dark" />,
  },
  {
    id: 'mmd-core-platform',
    label: '02 · Architecture',
    title: 'MMD Core Platform',
    description:
      'MMD Core serves as the unified control plane and orchestration engine routing every domain check, queue job, transactional email, and verification event.',
    highlight: 'Central Orchestration Layer',
    icon: <Cpu className="w-4 h-4 text-white" />,
  },
  {
    id: 'available-services',
    label: '03 · Capabilities',
    title: '18 Integrated Services',
    description:
      'Email Engine, WhatsApp Cloud, OTP Auth, Domains, Domain Health, API Platform, Analytics, Automation, Workspaces, Webhooks, Templates, Monitoring, and Admin Console.',
    highlight: 'Full SaaS Suite',
    icon: <Layers className="w-4 h-4 text-white" />,
  },
  {
    id: 'platform-benefits',
    label: '04 · Advantages',
    title: 'Platform Benefits',
    description:
      'Sub-second regional execution, strict per-user tenant isolation, zero vendor lock-in with SQL/JSON backups, and portable Render + Cloudflare Pages hosting.',
    highlight: 'SQL Portable · Zero Lock-In',
    icon: <ShieldCheck className="w-4 h-4 text-white" />,
  },
  {
    id: 'security-model',
    label: '05 · Security',
    title: 'Zero-Trust Isolation',
    description:
      'Every authenticated workspace signs in smoothly inside the browser and strictly isolates domains, keys, logs, templates, storage, and webhooks by owner UID.',
    highlight: 'Strict Per-User Vault',
    icon: <Zap className="w-4 h-4 text-white" />,
  },
];

export const AboutMovingCards: React.FC = () => {
  const cards = [...ABOUT_CARDS, ...ABOUT_CARDS];

  return (
    <section id="about" className="py-24 border-t border-white/10 overflow-x-clip bg-black">
      <div className="max-w-5xl mx-auto px-6 text-center mb-12">
        <p className="text-xs font-mono uppercase tracking-widest text-zinc-500">About Varkyro</p>
        <h2 className="mt-3 font-serif text-[clamp(2.2rem,4.5vw,3.35rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
          Built around MMD Core from day one
        </h2>
        <p className="mt-4 text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto">
          Explore what Varkyro is, how MMD Core orchestrates every workload, the integrated services included, and why teams standardize on one clean platform.
        </p>
      </div>

      {/* GPU-accelerated pure CSS marquee for smooth zero-stutter scrolling */}
      <div className="relative w-full overflow-hidden py-4 group">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-14 sm:w-32 bg-gradient-to-r from-black to-transparent z-10" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-14 sm:w-32 bg-gradient-to-l from-black to-transparent z-10" />

        <div className="varkyro-marquee-track-slow group-hover:[animation-play-state:paused] flex items-stretch gap-5 w-max px-4">
          {cards.map((card, idx) => (
            <article
              key={`${card.id}-${idx}`}
              className="w-[290px] sm:w-[340px] shrink-0 rounded-2xl border border-white/12 bg-[#08080B] hover:bg-[#121216] hover:border-white/35 hover:-translate-y-1.5 hover:shadow-[0_24px_60px_rgba(0,0,0,0.9)] p-6 flex flex-col justify-between gap-6 transition-all duration-200 gpu-smooth"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-zinc-500">{card.label}</span>
                  <div className="w-9 h-9 rounded-xl border border-white/15 bg-black flex items-center justify-center">
                    {card.icon}
                  </div>
                </div>
                <h3 className="text-lg font-semibold text-white">{card.title}</h3>
                <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                  {card.description}
                </p>
              </div>

              <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs font-mono text-zinc-300">
                <span>{card.highlight}</span>
                <span className="text-zinc-500">Varkyro</span>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
};
