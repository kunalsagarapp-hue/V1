import React, { useState } from 'react';
import { Lock, RefreshCw, Shield, Terminal } from 'lucide-react';
import {
  GitHubLogoIcon,
  GoogleLogoIcon,
  LinearLogoIcon,
  NotionLogoIcon,
  SlackLogoIcon,
  StripeLogoIcon,
} from '../Assets/techIcons';
import { SpotlightCard } from './SpotlightCard';
import { VarkyroMark } from '../Logo';

interface IntegrationItem {
  id: string;
  name: string;
  category: string;
  description: string;
  status: 'OAuth Optional' | 'Webhook Ready' | 'External API';
  icon: React.ReactNode;
  syncRate: string;
  endpoint: string;
}

const INTEGRATIONS: IntegrationItem[] = [
  {
    id: 'github',
    name: 'GitHub OAuth & Events',
    category: 'Developer Platform',
    description:
      'Optional GitHub OAuth sign-in when configured with your own OAuth app credentials, plus webhook-based workflow notifications.',
    status: 'OAuth Optional',
    icon: <GitHubLogoIcon size={22} className="text-white" />,
    syncRate: 'Signed Webhooks',
    endpoint: 'github.com (credentials required)',
  },
  {
    id: 'google',
    name: 'Google OAuth Sign-In',
    category: 'Identity',
    description:
      'Optional Google OAuth 2.0 with PKCE S256 when configured with your own Client ID, Client Secret, and redirect URI.',
    status: 'OAuth Optional',
    icon: <GoogleLogoIcon size={22} />,
    syncRate: 'PKCE S256',
    endpoint: 'accounts.google.com (credentials required)',
  },
  {
    id: 'slack',
    name: 'Slack Incoming Webhooks',
    category: 'Productivity',
    description:
      'Forward VARKYRO delivery or alert events into Slack channels using signed outbound webhook endpoints.',
    status: 'Webhook Ready',
    icon: <SlackLogoIcon size={22} />,
    syncRate: 'Outbound HTTP',
    endpoint: 'Configure target URL in Webhooks',
  },
  {
    id: 'linear',
    name: 'Linear Issue Tracking',
    category: 'Productivity',
    description:
      'Connect outbound webhooks or REST API calls to create issues from operational notifications.',
    status: 'Webhook Ready',
    icon: <LinearLogoIcon size={22} className="text-white" />,
    syncRate: 'Outbound HTTP',
    endpoint: 'Configure target URL in Webhooks',
  },
  {
    id: 'notion',
    name: 'Notion Export Workflows',
    category: 'Productivity',
    description:
      'Archive workspace exports or webhook notifications into external knowledge bases via your own automation scripts.',
    status: 'External API',
    icon: <NotionLogoIcon size={22} className="text-white" />,
    syncRate: 'REST / JSON Export',
    endpoint: 'Use /api/v1/account/export',
  },
  {
    id: 'stripe',
    name: 'Billing Webhook Automation',
    category: 'Financial Ledger',
    description:
      'Trigger transactional receipt emails from verified billing webhooks. Native billing in VARKYRO uses Razorpay when configured.',
    status: 'Webhook Ready',
    icon: <StripeLogoIcon size={22} />,
    syncRate: 'HMAC Verified',
    endpoint: 'Configure webhook secret in Settings',
  },
];

export const EmailTrustedIntegrationsSection: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>(INTEGRATIONS[0].id);
  const selectedItem = INTEGRATIONS.find((i) => i.id === selectedId) || INTEGRATIONS[0];

  return (
    <section
      id="integrations"
      className="relative py-24 px-4 sm:px-6 border-t border-white/10 overflow-hidden bg-black"
    >
      <div className="relative max-w-7xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <p className="text-xs font-medium text-zinc-400 mb-3 tracking-wide">
            Ecosystem &amp; Webhooks
          </p>
          <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            Configurable Integrations
          </h2>
          <p className="mt-4 text-base text-zinc-400 leading-relaxed">
            External services remain disabled until you supply your own credentials or webhook
            endpoints. No connection status is faked.
          </p>
        </div>

        <div className="mb-14 rounded-2xl border border-white/10 bg-[#0A0A0E] p-6 sm:p-8">
          <div className="flex flex-col lg:flex-row items-stretch justify-between gap-8">
            <div className="w-full lg:w-6/12 space-y-3">
              <p className="text-xs font-medium text-zinc-400">Available Integration Modes</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
                {INTEGRATIONS.map((item) => {
                  const isCurrent = item.id === selectedId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-3 ${
                        isCurrent
                          ? 'border-white/40 bg-white/10'
                          : 'border-white/10 bg-black/60 hover:border-white/25 hover:bg-white/5'
                      }`}
                    >
                      <div className="w-8 h-8 rounded-lg bg-white/8 border border-white/10 flex items-center justify-center shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {item.name.split(' ')[0]}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">{item.status}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="w-full lg:w-6/12 rounded-xl border border-white/15 bg-black/80 p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white text-zinc-950 flex items-center justify-center shrink-0">
                    <VarkyroMark size={20} variant="light" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {selectedItem.name}
                    </h3>
                    <p className="text-xs text-zinc-400">{selectedItem.category}</p>
                  </div>
                </div>
                <span className="text-xs text-zinc-300 whitespace-nowrap shrink-0">
                  {selectedItem.status}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-white/5">
                  <span className="text-zinc-400">Integration Method</span>
                  <span className="text-zinc-200">{selectedItem.syncRate}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-white/5">
                  <span className="text-zinc-400">Default State</span>
                  <span className="text-zinc-300">Requires operator configuration</span>
                </div>
                <p className="pt-2 text-xs text-zinc-400 leading-relaxed">
                  {selectedItem.description}
                </p>
              </div>

              <div className="rounded-lg bg-[#0C0C10] border border-white/10 px-3 py-2 text-xs font-mono text-zinc-400 truncate">
                {selectedItem.endpoint}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: <Lock className="w-4 h-4 text-zinc-200" aria-hidden="true" />,
              title: 'OAuth When Configured',
              desc: 'Google and GitHub OAuth stay disabled until explicit Client ID, Client Secret, and callback URI values are provided.',
            },
            {
              icon: <RefreshCw className="w-4 h-4 text-zinc-200" aria-hidden="true" />,
              title: 'Signed Webhooks',
              desc: 'Outbound webhooks carry HMAC signatures and inbound provider webhooks enforce official signature verification.',
            },
            {
              icon: <Shield className="w-4 h-4 text-zinc-200" aria-hidden="true" />,
              title: 'DKIM & SPF Verification',
              desc: 'Custom sending domains require DNS verification and receive unique 2048-bit RSA DKIM keys.',
            },
            {
              icon: <Terminal className="w-4 h-4 text-zinc-200" aria-hidden="true" />,
              title: 'Multi-Language SDKs',
              desc: 'Includes Node.js, JavaScript, and Python SDK clients with verified request and webhook signature helpers.',
            },
          ].map((card, idx) => (
            <SpotlightCard key={idx} className="p-5">
              <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center text-white mb-3">
                {card.icon}
              </div>
              <h3 className="text-sm font-semibold text-white">{card.title}</h3>
              <p className="mt-2 text-xs text-zinc-400 leading-relaxed">{card.desc}</p>
            </SpotlightCard>
          ))}
        </div>
      </div>
    </section>
  );
};
