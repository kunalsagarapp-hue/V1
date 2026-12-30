import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  Copy,
  Check,
  Code2,
  Eye,
  ShieldAlert,
  ArrowUpRight,
  Mail,
} from 'lucide-react';
import { VarkyroMark } from '../Logo';

interface DevelopTemplatesComponentProps {
  onGetStarted: () => void;
}

export const DevelopTemplatesComponent: React.FC<DevelopTemplatesComponentProps> = ({
  onGetStarted,
}) => {
  const [activeTab, setActiveTab] = useState<'welcome' | 'otp' | 'digest'>('welcome');
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [copiedCode, setCopiedCode] = useState(false);

  const snippets = {
    welcome: `import { Html, Text, Button } from '@varkyro/react';

export default function WelcomeEmail({ firstName }: { firstName: string }) {
  return (
    <Html>
      <Text>Welcome to Varkyro, {firstName}!</Text>
      <Text>Sample data: Workspace ready on MMD Core.</Text>
      <Button href="https://varkyro.com/docs">Verify Domain</Button>
    </Html>
  );
}`,
    otp: `import { Html, Text, CodeBox } from '@varkyro/react';

export default function OtpEmail({ code }: { code: string }) {
  return (
    <Html>
      <Text>Sample data: Your authentication code</Text>
      <CodeBox code="482916" expiresIn="4m 58s" />
      <Text>Requested from San Francisco, US (IP: 192.0.2.1)</Text>
    </Html>
  );
}`,
    digest: `import { Html, Text, StatGrid, BarChart } from '@varkyro/react';

export default function WeeklyDigest({ stats }: { stats: any }) {
  return (
    <Html>
      <Text>Sample data: Weekly MMD Core Digest</Text>
      <StatGrid sent="142,840" delivered="99.8%" bounced="0.2%" />
      <BarChart days={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']} />
    </Html>
  );
}`,
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(snippets[activeTab]);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col justify-between h-full min-h-[460px]">
      <div>
        {/* Top Bar: Tabs & Preview/Code Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3 mb-5">
          <div className="flex items-center gap-1.5 overflow-x-auto text-xs font-mono">
            {(['welcome', 'otp', 'digest'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setActiveTab(t)}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                  activeTab === t
                    ? 'bg-white/12 text-white border border-white/15'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {t === 'welcome'
                  ? 'user-welcome.tsx'
                  : t === 'otp'
                  ? 'auth-otp.tsx'
                  : 'weekly-digest.tsx'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-black border border-white/10 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`px-2.5 py-1 rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'preview'
                  ? 'bg-white text-zinc-950 font-medium'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('code')}
              className={`px-2.5 py-1 rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                viewMode === 'code'
                  ? 'bg-white text-zinc-950 font-medium'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>Code</span>
            </button>
          </div>
        </div>

        {/* Content Box (Fixed consistent height container) */}
        <div className="rounded-2xl border border-white/12 bg-[#060608] p-5 sm:p-6 mb-6 relative overflow-hidden flex flex-col justify-between h-[300px]">
          <AnimatePresence mode="wait">
            {viewMode === 'code' ? (
              <motion.div
                key={`${activeTab}-code`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col h-full font-mono text-xs text-zinc-300"
              >
                <div className="flex items-center justify-between pb-3 mb-2 border-b border-white/8 text-[11px] text-zinc-500">
                  <span>tsx · {activeTab === 'welcome' ? 'user-welcome.tsx' : activeTab === 'otp' ? 'auth-otp.tsx' : 'weekly-digest.tsx'}</span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1.5 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy snippet</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto text-[11px] text-zinc-300 leading-relaxed py-1 flex-1 select-all">
                  {snippets[activeTab]}
                </pre>
              </motion.div>
            ) : (
              <motion.div
                key={`${activeTab}-preview`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="flex flex-col h-full justify-between"
              >
                {/* Email Header: From / Subject */}
                <div className="border-b border-white/8 pb-3 text-left space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400 font-mono">
                      From: <strong className="text-zinc-200">Varkyro &lt;auth@varkyro.com&gt;</strong>
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">Sample data</span>
                  </div>
                  <div className="text-xs text-zinc-300 font-medium">
                    Subject:{' '}
                    {activeTab === 'welcome'
                      ? 'Welcome to Varkyro - Your workspace is ready'
                      : activeTab === 'otp'
                      ? 'Your security verification code [Sample data]'
                      : 'Weekly MMD Core Deliverability Digest'}
                  </div>
                </div>

                {/* Email Body Content */}
                <div className="py-2 flex-1 flex flex-col justify-center">
                  {activeTab === 'welcome' && (
                    <div className="space-y-3 text-left">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-white/10 flex items-center justify-center text-white">
                          <VarkyroMark size={12} variant="dark" />
                        </span>
                        <span className="text-xs font-semibold text-white">Hi Alex, welcome!</span>
                      </div>
                      <div className="space-y-1.5 text-xs text-zinc-400 font-sans">
                        {[
                          '1. Verify sending domain (DKIM & SPF active)',
                          '2. Create MMD Core API key',
                          '3. Send first transactional email',
                        ].map((step, idx) => (
                          <div key={idx} className="flex items-center gap-2 text-zinc-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="text-[11px] truncate">{step}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeTab === 'otp' && (
                    <div className="space-y-3 text-center">
                      <p className="text-xs text-zinc-400">
                        Enter this verification code to confirm your login request:
                      </p>
                      <div className="flex items-center justify-center gap-1.5">
                        {['4', '8', '2', '9', '1', '6'].map((digit, idx) => (
                          <div
                            key={idx}
                            className="w-8 h-10 rounded-lg border border-white/20 bg-black flex items-center justify-center font-mono text-base font-bold text-white shadow-inner"
                          >
                            {digit}
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono px-2">
                        <span>Expires in: 4m 58s (Sample data)</span>
                        <span className="text-amber-400/90">San Francisco, US</span>
                      </div>
                    </div>
                  )}

                  {activeTab === 'digest' && (
                    <div className="space-y-3 text-left">
                      {/* 3 Stat Tiles */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="p-2.5 rounded-lg border border-white/10 bg-black">
                          <p className="text-[9px] text-zinc-500 uppercase font-mono">Sent</p>
                          <p className="text-xs font-semibold text-white tabular-nums mt-0.5">142,840</p>
                        </div>
                        <div className="p-2.5 rounded-lg border border-white/10 bg-black">
                          <p className="text-[9px] text-zinc-500 uppercase font-mono">Delivered %</p>
                          <p className="text-xs font-semibold text-emerald-400 tabular-nums mt-0.5">99.8%</p>
                        </div>
                        <div className="p-2.5 rounded-lg border border-white/10 bg-black">
                          <p className="text-[9px] text-zinc-500 uppercase font-mono">Bounced</p>
                          <p className="text-xs font-semibold text-zinc-300 tabular-nums mt-0.5">0.2%</p>
                        </div>
                      </div>

                      {/* 7-Day Bar Chart in plain CSS/SVG */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                          <span>7-Day Dispatch Volume (Sample data)</span>
                          <span>Peak: 24.2k</span>
                        </div>
                        <div className="h-12 flex items-end gap-1.5 pt-1 px-1 rounded-lg bg-black border border-white/8">
                          {[
                            { day: 'Mon', h: '65%' },
                            { day: 'Tue', h: '82%' },
                            { day: 'Wed', h: '95%' },
                            { day: 'Thu', h: '78%' },
                            { day: 'Fri', h: '100%' },
                            { day: 'Sat', h: '45%' },
                            { day: 'Sun', h: '55%' },
                          ].map((bar) => (
                            <div key={bar.day} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                              <div
                                className="w-full rounded-t bg-gradient-to-t from-zinc-700 to-white/85"
                                style={{ height: bar.h }}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Email Footer */}
                <div className="pt-2 border-t border-white/8 flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                  <span>
                    {activeTab === 'otp'
                      ? "Didn't request this? Secure your account immediately."
                      : 'Varkyro MMD Core · Secure Deliverability'}
                  </span>
                  <button
                    type="button"
                    onClick={onGetStarted}
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <span>Inspect</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div>
        <h3 className="text-lg font-semibold text-white">Develop templates using React</h3>
        <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
          Create clean responsive transactional templates without legacy table layouts. Preview and test straight inside MMD Core.
        </p>
      </div>
    </div>
  );
};
