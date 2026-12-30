import React, { useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Globe,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { VARKYRO_EASE } from '../Animations/motionVariants';
import { VarkyroMark } from '../Logo';

type PreviewTab = 'emails' | 'domains' | 'health' | 'metrics';

export const EmailWorkspaceHeroPreview: React.FC = () => {
  const [activeTab, setActiveTab] = useState<PreviewTab>('emails');

  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const smoothX = useSpring(pointerX, { stiffness: 140, damping: 20 });
  const smoothY = useSpring(pointerY, { stiffness: 140, damping: 20 });

  const rotateY = useTransform(smoothX, [-1, 1], [-6, 6]);
  const rotateX = useTransform(smoothY, [-1, 1], [5, -5]);
  const floatY = useTransform(smoothY, [-1, 1], [-4, 4]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    const ny = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 2 - 1;
    pointerX.set(nx);
    pointerY.set(ny);
  };

  const handleMouseLeave = () => {
    pointerX.set(0);
    pointerY.set(0);
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full max-w-2xl mx-auto select-none"
      style={{ perspective: 1200 }}
    >
      {/* Background radial glow */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[340px] rounded-full opacity-40 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.03) 50%, rgba(0,0,0,0) 75%)',
        }}
      />

      {/* Top Floating Badge */}
      <motion.div
        style={{ y: floatY }}
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: VARKYRO_EASE }}
        className="absolute -top-6 -left-4 sm:-left-6 z-30 hidden sm:flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-white/20 bg-[#0A0A0E]/90 backdrop-blur-xl shadow-[0_16px_40px_rgba(0,0,0,0.8)]"
      >
        <span className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </span>
        <div className="text-left text-xs">
          <p className="font-semibold text-white">Live DNS &amp; DKIM Verification</p>
          <p className="text-[11px] text-zinc-400">Authoritative TXT / SPF / DMARC checks</p>
        </div>
      </motion.div>

      {/* Bottom Floating Badge */}
      <motion.div
        style={{ y: floatY }}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.15, ease: VARKYRO_EASE }}
        className="absolute -bottom-6 -right-3 sm:-right-6 z-30 hidden sm:flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-white/20 bg-[#0A0A0E]/90 backdrop-blur-xl shadow-[0_16px_40px_rgba(0,0,0,0.8)]"
      >
        <span className="w-7 h-7 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-white shrink-0">
          <Zap className="w-4 h-4 text-emerald-400" />
        </span>
        <div className="text-left text-xs">
          <p className="font-semibold text-white">MMD Core Orchestration</p>
          <p className="text-[11px] text-zinc-400">Email · WhatsApp · OTP · Domain Health</p>
        </div>
      </motion.div>

      {/* 3D Developer Dashboard Window */}
      <motion.div
        style={{ rotateX, rotateY }}
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.65, ease: VARKYRO_EASE }}
        className="relative z-10 rounded-2xl border border-white/20 bg-gradient-to-b from-[#111116] via-[#09090D] to-[#040406] shadow-[0_32px_90px_rgba(0,0,0,0.95)] overflow-hidden text-left"
      >
        {/* Window Title Bar */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#0B0B0F]/90 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <VarkyroMark size={16} variant="dark" />
            <span className="text-xs font-mono text-zinc-300">varkyro.com · MMD Workspace</span>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-[11px] font-mono text-zinc-300">
            <Lock className="w-3 h-3 text-emerald-400" />
            <span>SHA-256 · TLS 1.3</span>
          </span>
        </div>

        {/* Workspace Split */}
        <div className="grid grid-cols-12 min-h-[340px]">
          {/* Sidebar */}
          <div className="col-span-4 sm:col-span-3 border-r border-white/10 p-3 space-y-1 bg-[#070709]/80 text-xs">
            {(
              [
                { id: 'emails', label: 'Emails', icon: <Mail className="w-3.5 h-3.5" /> },
                { id: 'domains', label: 'Domains', icon: <Globe className="w-3.5 h-3.5" /> },
                { id: 'health', label: 'Health', icon: <Activity className="w-3.5 h-3.5" /> },
                { id: 'metrics', label: 'Metrics', icon: <BarChart3 className="w-3.5 h-3.5" /> },
              ] as Array<{ id: PreviewTab; label: string; icon: React.ReactNode }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-white text-zinc-950 font-medium'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}

            <div className="pt-3 mt-3 border-t border-white/10 space-y-1 text-zinc-500">
              <div className="flex items-center gap-2 px-2.5 py-1 text-[11px]">
                <KeyRound className="w-3 h-3" />
                <span>API keys</span>
              </div>
              <div className="flex items-center gap-2 px-2.5 py-1 text-[11px]">
                <Terminal className="w-3 h-3" />
                <span>Webhooks</span>
              </div>
            </div>
          </div>

          {/* Main Interactive Pane */}
          <div className="col-span-8 sm:col-span-9 p-4 sm:p-5 flex flex-col justify-between bg-[#09090C]">
            {activeTab === 'emails' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div>
                    <p className="text-xs font-semibold text-white">Transactional Emails</p>
                    <p className="text-[11px] font-mono text-zinc-400">
                      POST /api/v1/emails · Bearer vk_live_...
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                    Active API
                  </span>
                </div>

                <div className="rounded-xl border border-white/10 bg-black/70 p-3.5 font-mono text-[11px] text-zinc-300 space-y-1 overflow-x-auto">
                  <p className="text-zinc-500">// Dispatch transactional OTP or alert</p>
                  <p>
                    <span className="text-white">from:</span> &apos;auth@varkyro.com&apos;,
                  </p>
                  <p>
                    <span className="text-white">to:</span> &apos;developer@company.in&apos;,
                  </p>
                  <p>
                    <span className="text-white">subject:</span> &apos;Login Verification Code&apos;,
                  </p>
                  <p>
                    <span className="text-emerald-400">status:</span> &apos;Delivered · 200 OK&apos;
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-white/10 bg-white/5 p-3">
                    <p className="text-[10px] font-mono text-zinc-400">OUTBOUND ADAPTER</p>
                    <p className="text-white font-medium mt-1">Resend / Brevo / SMTP</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/5 p-3">
                    <p className="text-[10px] font-mono text-zinc-400">SANDBOX MODE</p>
                    <p className="text-white font-medium mt-1">1,000 free test emails</p>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'domains' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div>
                    <p className="text-xs font-semibold text-white">Domain DNS Verification</p>
                    <p className="text-[11px] font-mono text-zinc-400">mail.yourapp.com</p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    Verified
                  </span>
                </div>

                <div className="rounded-xl border border-white/10 divide-y divide-white/10 bg-black/60 text-xs font-mono">
                  {[
                    { type: 'TXT', name: 'varkyro._domainkey', state: 'Verified' },
                    { type: 'TXT', name: '@ (v=spf1 ...)', state: 'Verified' },
                    { type: 'TXT', name: '_dmarc', state: 'Aligned' },
                  ].map((rec) => (
                    <div
                      key={rec.name}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-zinc-400">{rec.type}</span>
                      <span className="text-zinc-200 truncate">{rec.name}</span>
                      <span className="text-emerald-400 text-[11px]">{rec.state}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'health' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div>
                    <p className="text-xs font-semibold text-white">Domain Health &amp; Deliverability</p>
                    <p className="text-[11px] font-mono text-zinc-400">
                      POST /api/v1/domain-health/scan
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 tabular-nums">
                    95/100 · Optimal
                  </span>
                </div>

                <div className="rounded-xl border border-white/10 divide-y divide-white/10 bg-black/60 text-xs font-mono">
                  {[
                    { check: 'SPF + DKIM 2048-bit', weight: '50/50', state: 'pass' },
                    { check: 'DMARC & MX Priority', weight: '35/35', state: 'pass' },
                    { check: 'Edge + STARTTLS Check', weight: '10/15', state: 'warning' },
                  ].map((row) => (
                    <div
                      key={row.check}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-zinc-200 truncate">{row.check}</span>
                      <span
                        className={
                          row.state === 'pass'
                            ? 'text-emerald-400 text-[11px] tabular-nums'
                            : 'text-amber-300 text-[11px] tabular-nums'
                        }
                      >
                        {row.weight} · {row.state}
                      </span>
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-zinc-400">
                  Live authoritative DNS audit &amp; remediation guidance (no guaranteed inbox placement claims).
                </p>
              </div>
            )}

            {activeTab === 'metrics' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <p className="text-xs font-semibold text-white">Workspace Deliverability</p>
                  <span className="text-[11px] font-mono text-zinc-400">INR Plans · GST ready</span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  {[
                    { k: 'DELIVERABILITY', v: 'Real-time audit' },
                    { k: 'KEY STORAGE', v: 'SHA-256 digest' },
                    { k: 'WEBHOOKS', v: 'HMAC-SHA256' },
                    { k: 'STARTER TIER', v: '₹299 / mo (5k)' },
                  ].map((box) => (
                    <div
                      key={box.k}
                      className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-1"
                    >
                      <p className="text-[10px] font-mono text-zinc-400">{box.k}</p>
                      <p className="text-sm font-semibold text-white">{box.v}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px] font-mono text-zinc-500">
              <span>Click tabs above to inspect MMD architecture</span>
              <span className="text-zinc-300">varkyro.com</span>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
