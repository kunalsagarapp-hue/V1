import React from 'react';
import {
  ExpressLogoIcon,
  GitHubLogoIcon,
  GoLogoIcon,
  GoogleLogoIcon,
  NextJsLogoIcon,
  NodeJsLogoIcon,
  PostgreSqlLogoIcon,
  PythonLogoIcon,
  RestApiLogoIcon,
  SupabaseLogoIcon,
} from '../Assets/techIcons';

interface TechPartnerItem {
  id: string;
  name: string;
  category: string;
  detail: string;
  icon: React.ReactNode;
}

const PARTNERS_ROW: TechPartnerItem[] = [
  {
    id: 'google',
    name: 'Google',
    category: 'Identity',
    detail: 'OAuth 2.0 SSO',
    icon: <GoogleLogoIcon size={22} />,
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'Developer Auth',
    detail: 'Repo & SSO Flow',
    icon: <GitHubLogoIcon size={22} className="text-white" />,
  },
  {
    id: 'supabase',
    name: 'Supabase',
    category: 'Primary Backend',
    detail: 'Auth & RLS Store',
    icon: <SupabaseLogoIcon size={22} />,
  },
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    category: 'Relational Core',
    detail: 'Portable SQL DDL',
    icon: <PostgreSqlLogoIcon size={22} />,
  },
  {
    id: 'nodejs',
    name: 'Node.js',
    category: 'Runtime',
    detail: 'v22 LTS Engine',
    icon: <NodeJsLogoIcon size={22} />,
  },
  {
    id: 'nextjs',
    name: 'Next.js',
    category: 'Frontend SDK',
    detail: 'App Router Ready',
    icon: <NextJsLogoIcon size={22} />,
  },
  {
    id: 'express',
    name: 'Express',
    category: 'API Server',
    detail: 'Render Production API',
    icon: <ExpressLogoIcon size={22} className="text-white" />,
  },
  {
    id: 'python',
    name: 'Python',
    category: 'Backend SDK',
    detail: 'Async MMD Client',
    icon: <PythonLogoIcon size={22} />,
  },
  {
    id: 'go',
    name: 'Go',
    category: 'Systems SDK',
    detail: 'Zero-Alloc Client',
    icon: <GoLogoIcon size={22} />,
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare Pages',
    category: 'Edge Frontend',
    detail: 'Global SPA Hosting',
    icon: <RestApiLogoIcon size={22} />,
  },
];

export const TechPartnersSection: React.FC = () => {
  const track = [...PARTNERS_ROW, ...PARTNERS_ROW];

  return (
    <section id="partners" className="py-20 border-t border-white/10 overflow-x-clip bg-black">
      <div className="max-w-6xl mx-auto px-6 mb-10 text-center">
        <p className="text-xs font-mono tracking-widest uppercase text-zinc-500">
          Technology Ecosystem
        </p>
        <h2 className="mt-3 font-serif text-[clamp(2rem,4vw,3.1rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
          Powered by battle-tested cloud standards
        </h2>
        <p className="mt-3 text-sm text-zinc-400 max-w-xl mx-auto">
          Native support across authentication, relational persistence, high-throughput API servers, typed SDKs, and Render + Cloudflare Pages deployments.
        </p>
      </div>

      {/* GPU-accelerated pure CSS marquee for smooth 60fps mobile scrolling */}
      <div className="relative w-full overflow-hidden py-4 group">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-14 sm:w-32 bg-gradient-to-r from-black to-transparent z-10" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-14 sm:w-32 bg-gradient-to-l from-black to-transparent z-10" />

        <div className="varkyro-marquee-track group-hover:[animation-play-state:paused] flex items-stretch gap-4 w-max px-4">
          {track.map((item, idx) => (
            <div
              key={`${item.id}-${idx}`}
              className="w-[216px] sm:w-[228px] shrink-0 rounded-2xl border border-white/12 bg-[#08080A] hover:bg-[#111116] hover:border-white/30 hover:-translate-y-1 p-4 transition-all duration-200 gpu-smooth"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="w-10 h-10 rounded-xl border border-white/12 bg-black flex items-center justify-center">
                  {item.icon}
                </div>
                <span className="text-[11px] font-mono text-zinc-500">{item.category}</span>
              </div>
              <p className="text-sm font-semibold text-white">{item.name}</p>
              <p className="text-xs font-mono text-zinc-400 mt-1">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
