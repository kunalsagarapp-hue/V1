import React from 'react';
import { Globe, KeyRound, Lock, Mail, Server, ShieldCheck } from 'lucide-react';

/**
 * Displays supported email & authentication protocols implemented in VARKYRO.
 * Replaces fabricated third-party customer logos with factual protocol capabilities.
 */
export const PartnerMarks: React.FC = () => {
  const protocols = [
    { label: 'SMTP / STARTTLS', icon: Server },
    { label: 'DKIM (RSA-2048)', icon: KeyRound },
    { label: 'SPF & DMARC', icon: ShieldCheck },
    { label: 'IMAP4rev1', icon: Mail },
    { label: 'REST API v1', icon: Globe },
    { label: 'HMAC / Svix', icon: Lock },
  ];

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-10 gap-y-6 items-center justify-items-center max-w-3xl mx-auto">
      {protocols.map(({ label, icon: Icon }) => (
        <div
          key={label}
          className="flex items-center gap-2 text-zinc-300 opacity-90 hover:opacity-100 transition-opacity"
        >
          <Icon className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium tracking-tight">{label}</span>
        </div>
      ))}
    </div>
  );
};
