import React from 'react';
import {
  Database,
  Globe2,
  KeyRound,
  Lock,
  MailCheck,
  Server,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { SpotlightCard } from './SpotlightCard';

export const EmailTrustScaleSection: React.FC = () => {
  return (
    <section
      id="trust-scale"
      className="relative py-24 px-4 sm:px-6 border-t border-white/10 bg-[#020203] overflow-hidden"
    >
      <div className="relative max-w-7xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <p className="text-xs font-medium text-zinc-400 mb-3 tracking-wide">
            Architecture &amp; Transparency
          </p>
          <h2 className="font-serif text-[clamp(2.25rem,4.5vw,3.5rem)] leading-[1.08] tracking-[-0.02em] text-white text-balance">
            Built for Verifiable Security &amp; Reliability
          </h2>
          <p className="mt-4 text-base text-zinc-400 leading-relaxed">
            Truthful capabilities engineered into VARKYRO today. No fabricated usage totals,
            invented latency numbers, or unverified third-party certification badges.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-12">
          <SpotlightCard className="p-6">
            <div className="flex items-center justify-between text-zinc-400 mb-4">
              <span className="text-xs font-medium text-zinc-400">Domain Auth</span>
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white">
                <MailCheck className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-semibold tracking-tight text-white">2048-bit RSA</p>
            <p className="text-sm font-medium text-zinc-200 mt-2">Per-Domain DKIM Keys</p>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Unique DKIM key generation per custom domain with AES-256-GCM encrypted private keys
              and SPF/DMARC DNS verification.
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-6">
            <div className="flex items-center justify-between text-zinc-400 mb-4">
              <span className="text-xs font-medium text-zinc-400">Outbound Routing</span>
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white">
                <Server className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-semibold tracking-tight text-white">SMTP + Failover</p>
            <p className="text-sm font-medium text-zinc-200 mt-2">Configurable Adapters</p>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Supports self-hosted SMTP as the primary route alongside Resend, Brevo, SES,
              SendGrid, Mailgun, Postmark, and SparkPost when configured.
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-6">
            <div className="flex items-center justify-between text-zinc-400 mb-4">
              <span className="text-xs font-medium text-zinc-400">Identity &amp; Auth</span>
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white">
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-semibold tracking-tight text-white">Scrypt + TOTP</p>
            <p className="text-sm font-medium text-zinc-200 mt-2">Native Auth Controls</p>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Salted scrypt password hashing, RFC 6238 authenticator 2FA, backup codes, Email OTP,
              and revocable multi-device sessions.
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-6">
            <div className="flex items-center justify-between text-zinc-400 mb-4">
              <span className="text-xs font-medium text-zinc-400">Persistence</span>
              <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white">
                <Database className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <p className="text-2xl font-semibold tracking-tight text-white">PostgreSQL</p>
            <p className="text-sm font-medium text-zinc-200 mt-2">Durable Schema &amp; Export</p>
            <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
              Additive Supabase/PostgreSQL migrations (001–016), workspace data export, and
              account deletion/anonymization endpoints.
            </p>
          </SpotlightCard>
        </div>

        <div className="rounded-2xl border border-white/10 bg-[#0C0C10] p-6 sm:p-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-white">
                <Globe2 className="w-4 h-4 text-zinc-300" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Webhook Signature Verification</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Provider webhook verification including Svix (Resend) timestamp checks, Twilio
                HMAC-SHA1, Meta X-Hub-Signature-256, Mailgun, SendGrid, and Razorpay HMAC.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-white">
                <Shield className="w-4 h-4 text-zinc-300" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Honest Compliance Posture</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Formal external certifications such as SOC 2 or ISO 27001 are not claimed without
                independent audit evidence. See the public Trust Center for full disclosures.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-white">
                <ShieldCheck className="w-4 h-4 text-zinc-300" aria-hidden="true" />
                <h3 className="text-sm font-semibold">Render &amp; Cloudflare Ready</h3>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Includes Render Blueprint (`render.yaml`), Cloudflare Pages config, environment template, and SQL migrations so deployments stay portable across your infrastructure.
              </p>
            </div>
          </div>

          <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-zinc-400">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              No fabricated customer counts, SLA claims, or unverified certifications.
            </span>
            <a
              href="/trust"
              className="text-white hover:underline underline-offset-4 font-medium"
            >
              Visit VARKYRO Trust Center
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
