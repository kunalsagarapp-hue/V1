import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FolderTree,
  Inbox,
  Lock,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Tag,
  Zap,
} from 'lucide-react';
import { SpotlightCard } from './SpotlightCard';

interface FeatureCardItem {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  icon: React.ReactNode;
  tags: string[];
  visualMetric: string;
  visualDetail: string;
}

const EMAIL_FEATURES: FeatureCardItem[] = [
  {
    id: 'smart-inbox',
    title: 'Smart Inbox',
    subtitle: 'Noise-Free Triage Engine',
    description: 'Intelligent prioritization categorizes critical operational updates, transactional receipts, and team threads without distracting junk.',
    icon: <Inbox className="w-5 h-5 text-white" />,
    tags: ['Zero-Noise', 'Rule-Based', 'Unified Streams'],
    visualMetric: '0.01% Spam',
    visualDetail: 'Automated Bayesian + DNSBL filtering keeps your primary workspace immaculate.',
  },
  {
    id: 'advanced-search',
    title: 'Advanced Search',
    subtitle: 'Sub-10ms Indexed Queries',
    description: 'Instant full-text search across subject, recipient, body, and attachment metadata with rich boolean operators and regex filters.',
    icon: <Search className="w-5 h-5 text-white" />,
    tags: ['Full-Text Index', 'Regex Filtering', 'Instant Results'],
    visualMetric: '< 8ms Query',
    visualDetail: 'Search 100,000+ archived threads in real-time without server timeouts.',
  },
  {
    id: 'secure-communication',
    title: 'Secure Communication',
    subtitle: 'Authenticated Domain Signing',
    description: 'Per-domain 2048-bit RSA DKIM signing with AES-256-GCM encrypted key storage, SPF/DMARC guidance, and TLS transport when configured.',
    icon: <ShieldCheck className="w-5 h-5 text-white" />,
    tags: ['TLS', 'DKIM RSA-2048', 'SPF & DMARC'],
    visualMetric: 'AES-256-GCM',
    visualDetail: 'DKIM private keys are encrypted at rest before storage.',
  },
  {
    id: 'file-sharing',
    title: 'File Sharing',
    subtitle: 'Encrypted Streaming Attachments',
    description: 'Transfer large documents, code archives, and media securely with chunked resumable uploads and automatic zero-day malware scanning.',
    icon: <Share2 className="w-5 h-5 text-white" />,
    tags: ['Up to 100MB', 'Malware Scan', 'Direct CDN Links'],
    visualMetric: 'Chunked AES',
    visualDetail: 'Attachments streamed via edge CDN with time-limited expirable access tokens.',
  },
  {
    id: 'organization-tools',
    title: 'Organization Tools',
    subtitle: 'Custom Labels & Multi-Domain',
    description: 'Automate thread labeling, nested folder hierarchies, custom color badges, and fast keyboard navigation designed for power users.',
    icon: <FolderTree className="w-5 h-5 text-white" />,
    tags: ['Custom Labels', 'Vim Shortcuts', 'Nested Folders'],
    visualMetric: 'Multi-Tenant',
    visualDetail: 'Organize personal and team aliases across unlimited verified custom domains.',
  },
  {
    id: 'productivity-features',
    title: 'Productivity Features',
    subtitle: 'High-Velocity Dispatch Engine',
    description: 'Scheduled sends, 10-second undo dispatch, WhatsApp Cloud alerts, reusable response templates, and automated webhook triggers across Node.js, Python, Java, and Go.',
    icon: <Zap className="w-5 h-5 text-white" />,
    tags: ['Scheduled Send', 'Undo Send', 'Snooze Engine'],
    visualMetric: '10s Undo',
    visualDetail: 'Recall accidental sends, schedule international time zones, and snooze threads.',
  },
];

export const EmailFeaturesSection: React.FC = () => {
  const [activeFeatureId, setActiveFeatureId] = useState<string>(EMAIL_FEATURES[0].id);

  return (
    <section id="features" className="relative py-24 px-4 sm:px-6 border-t border-white/10 bg-black overflow-hidden">
      {/* Background Radial Glow */}
      <div
        className="pointer-events-none absolute right-1/4 top-1/2 -translate-y-1/2 w-[600px] h-[400px] rounded-full opacity-20 blur-3xl"
        style={{
          background: 'radial-gradient(circle, rgba(255,255,255,0.12) 0%, transparent 70%)',
        }}
      />

      <div className="relative max-w-7xl mx-auto">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-white/15 bg-white/5 text-xs text-zinc-300 mb-4 backdrop-blur-md">
            <Sparkles className="w-3.5 h-3.5 text-zinc-200" />
            <span>Built for Modern Workflows</span>
          </div>
          <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            Engineered for Pure Productivity
          </h2>
          <p className="mt-4 text-base text-zinc-400 leading-relaxed">
            Every feature has been meticulously crafted to remove friction, enhance security, and give your team complete mastery over daily communication.
          </p>
        </div>

        {/* 6 Premium Feature Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {EMAIL_FEATURES.map((feat) => {
            const isSelected = feat.id === activeFeatureId;
            return (
              <SpotlightCard
                key={feat.id}
                isActive={isSelected}
                onClick={() => setActiveFeatureId(feat.id)}
                className="p-6 flex flex-col justify-between h-full transition-all cursor-pointer group"
              >
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <span className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white shrink-0 group-hover:scale-105 transition-transform">
                      {feat.icon}
                    </span>
                    <span className="text-xs font-mono font-medium px-2 py-0.5 rounded-md bg-white/8 text-zinc-300 border border-white/10">
                      {feat.visualMetric}
                    </span>
                  </div>

                  <h3 className="text-lg font-semibold text-white tracking-tight">{feat.title}</h3>
                  <p className="text-xs font-mono text-zinc-400 mt-0.5">{feat.subtitle}</p>
                  <p className="mt-3 text-sm text-zinc-400 leading-relaxed">
                    {feat.description}
                  </p>
                </div>

                <div className="pt-5 mt-5 border-t border-white/8 space-y-3">
                  <p className="text-[11px] text-zinc-400 leading-normal">
                    {feat.visualDetail}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {feat.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-[10px] font-mono px-2 py-0.5 rounded bg-black/60 border border-white/10 text-zinc-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      </div>
    </section>
  );
};
