import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Menu,
  MoreVertical,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { EmailPortalWordmark } from '../Logo';
import { PWAInstallButton } from './PWAInstallButton';
import type { AppView } from '../lib/types';

interface NavbarProps {
  onNavigateLogin: () => void;
  onNavigateSignup: () => void;
  onNavigateAccount?: () => void;
  onEnterWorkspace?: () => void;
  onNavigatePublic?: (view: AppView) => void;
  activeView?: AppView;
  isSignedIn: boolean;
}

interface NavItem {
  view: AppView;
  href: string;
  label: string;
  highlight?: boolean;
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { view: 'features', href: '/features', label: 'Features' },
  { view: 'integrations', href: '/integrations', label: 'Integrations' },
  { view: 'trust-scale', href: '/trust-scale', label: 'Trust & Scale' },
  { view: 'security', href: '/security', label: 'Security' },
  { view: 'trust', href: '/trust', label: 'Trust Center', highlight: true },
  { view: 'pricing', href: '/pricing', label: 'Pricing' },
  { view: 'services', href: '/services', label: 'Services' },
  { view: 'about', href: '/about', label: 'About' },
  { view: 'founder', href: '/founder', label: 'Founder' },
];

const OVERFLOW_NAV_ITEMS: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Platform',
    items: [
      { view: 'features', href: '/features', label: 'Features' },
      { view: 'integrations', href: '/integrations', label: 'Integrations' },
      { view: 'trust-scale', href: '/trust-scale', label: 'Trust & Scale' },
      { view: 'pricing', href: '/pricing', label: 'Pricing' },
      { view: 'services', href: '/services', label: 'Services' },
    ],
  },
  {
    group: 'Trust & Company',
    items: [
      { view: 'security', href: '/security', label: 'Security' },
      { view: 'trust', href: '/trust', label: 'Trust Center', highlight: true },
      { view: 'about', href: '/about', label: 'About' },
      { view: 'founder', href: '/founder', label: 'Founder' },
    ],
  },
  {
    group: 'Legal & Support',
    items: [
      { view: 'privacy', href: '/privacy', label: 'Privacy Policy' },
      { view: 'terms', href: '/terms', label: 'Terms of Service' },
      { view: 'cookies', href: '/cookies', label: 'Cookie Policy' },
      { view: 'acceptable-use', href: '/acceptable-use', label: 'Acceptable Use Policy' },
      { view: 'contact', href: '/contact', label: 'Contact' },
      { view: 'help', href: '/help', label: 'Help / Documentation' },
    ],
  },
];

export const Navbar: React.FC<NavbarProps> = ({
  onNavigateLogin,
  onNavigateSignup,
  onNavigateAccount,
  onEnterWorkspace,
  onNavigatePublic,
  activeView = 'landing',
  isSignedIn,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreContainerRef = useRef<HTMLDivElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  const navigate = (e: React.MouseEvent<HTMLAnchorElement>, target: AppView) => {
    setMobileOpen(false);
    setMoreOpen(false);
    if (onNavigatePublic) {
      e.preventDefault();
      onNavigatePublic(target);
    }
  };

  useEffect(() => {
    if (!moreOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (moreContainerRef.current && !moreContainerRef.current.contains(event.target as Node)) {
        setMoreOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMoreOpen(false);
        moreTriggerRef.current?.focus();
        return;
      }
      if (!moreMenuRef.current) return;
      const items = Array.from(
        moreMenuRef.current.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')
      );
      if (items.length === 0) return;
      const currentIdx = items.indexOf(document.activeElement as HTMLAnchorElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const next = currentIdx < 0 ? 0 : (currentIdx + 1) % items.length;
        items[next]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prev = currentIdx <= 0 ? items.length - 1 : currentIdx - 1;
        items[prev]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [mobileOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-black/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Brand wordmark */}
        <a
          href="/"
          onClick={(e) => navigate(e, 'landing')}
          className="inline-flex items-center whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-md"
          aria-label="VARKYRO Home"
        >
          <EmailPortalWordmark variant="dark" size="md" />
        </a>

        {/* Zone 2: Desktop primary navigation */}
        <nav aria-label="Primary navigation" className="hidden xl:flex items-center gap-5 text-sm">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const isActive = activeView === item.view;
            return (
              <a
                key={item.view}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => navigate(e, item.view)}
                className={`transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  item.highlight
                    ? isActive
                      ? 'text-emerald-300 font-semibold'
                      : 'text-emerald-400 hover:text-emerald-300 font-medium'
                    : isActive
                    ? 'text-white font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {item.highlight && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        {/* Zone 2 (compact lg/md): 핵심 links + More menu */}
        <nav aria-label="Compact primary navigation" className="hidden md:flex xl:hidden items-center gap-4 text-sm">
          {PRIMARY_NAV_ITEMS.slice(0, 6).map((item) => {
            const isActive = activeView === item.view;
            return (
              <a
                key={item.view}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => navigate(e, item.view)}
                className={`transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1 rounded-md px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                  item.highlight
                    ? isActive
                      ? 'text-emerald-300 font-semibold'
                      : 'text-emerald-400 hover:text-emerald-300 font-medium'
                    : isActive
                    ? 'text-white font-semibold'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {item.highlight && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Overflow More menu + Auth CTA */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          <div className="relative" ref={moreContainerRef}>
            <button
              ref={moreTriggerRef}
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              aria-label="More pages and documentation menu"
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              className={`p-2 rounded-lg border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                moreOpen
                  ? 'border-white/30 bg-white/10 text-white'
                  : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:text-white hover:border-white/25'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {moreOpen && (
              <div
                ref={moreMenuRef}
                role="menu"
                aria-label="All VARKYRO pages"
                className="absolute right-0 mt-2 w-72 rounded-xl border border-white/15 bg-[#0A0A0D] shadow-2xl shadow-black/80 py-2 z-50"
              >
                {OVERFLOW_NAV_ITEMS.map((section, idx) => (
                  <div
                    key={section.group}
                    className={idx > 0 ? 'mt-2 pt-2 border-t border-white/10' : ''}
                  >
                    <p className="px-3.5 pb-1 text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      {section.group}
                    </p>
                    {section.items.map((item) => {
                      const isActive = activeView === item.view;
                      return (
                        <a
                          key={item.view}
                          href={item.href}
                          role="menuitem"
                          aria-current={isActive ? 'page' : undefined}
                          onClick={(e) => navigate(e, item.view)}
                          className={`flex items-center justify-between px-3.5 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:bg-white/10 ${
                            isActive
                              ? 'bg-red-500/15 text-white font-semibold'
                              : item.highlight
                              ? 'text-emerald-400 hover:bg-white/5 hover:text-emerald-300'
                              : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            {item.highlight && <ShieldCheck className="w-3.5 h-3.5 shrink-0" />}
                            <span>{item.label}</span>
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                        </a>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>

          <PWAInstallButton />

          {isSignedIn ? (
            <>
              <button
                type="button"
                onClick={onNavigateAccount}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer"
              >
                <User className="w-3.5 h-3.5" />
                <span>Account</span>
              </button>
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="px-4 py-2 text-xs font-semibold bg-white text-zinc-950 rounded-lg hover:bg-zinc-200 transition-colors whitespace-nowrap cursor-pointer shadow-[0_2px_12px_rgba(255,255,255,0.12)]"
              >
                Open Inbox
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onNavigateLogin}
                className="px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                Login
              </button>
              <button
                type="button"
                onClick={onNavigateSignup}
                className="px-3.5 py-2 text-xs font-semibold bg-white text-zinc-950 rounded-lg hover:bg-zinc-200 transition-colors whitespace-nowrap cursor-pointer shadow-[0_2px_12px_rgba(255,255,255,0.12)]"
              >
                Create Account
              </button>
            </>
          )}
        </div>

        {/* Mobile menu toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          className="md:hidden p-2 text-zinc-300 hover:text-white rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-white/10 bg-black px-5 py-5 space-y-5 max-h-[82vh] overflow-y-auto">
          {OVERFLOW_NAV_ITEMS.map((section) => (
            <div key={section.group} className="space-y-1.5">
              <p className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                {section.group}
              </p>
              <div className="flex flex-col gap-1 text-sm">
                {section.items.map((item) => {
                  const isActive = activeView === item.view;
                  return (
                    <a
                      key={item.view}
                      href={item.href}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(e) => navigate(e, item.view)}
                      className={`py-2 px-2.5 rounded-lg flex items-center justify-between transition-colors ${
                        isActive
                          ? 'bg-red-500/15 text-white font-semibold'
                          : item.highlight
                          ? 'text-emerald-400 font-medium hover:bg-white/5'
                          : 'text-zinc-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        {item.highlight && <ShieldCheck className="w-4 h-4 shrink-0" />}
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-zinc-600" />
                    </a>
                  );
                })}
              </div>
            </div>
          ))}

          {isSignedIn && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onNavigateAccount?.();
              }}
              className="w-full text-left py-2 px-2.5 rounded-lg text-sm text-zinc-200 hover:bg-white/5 cursor-pointer"
            >
              Account Settings
            </button>
          )}

          <div className="flex flex-col gap-2 pt-3 border-t border-white/10">
            {isSignedIn ? (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onEnterWorkspace?.();
                }}
                className="w-full py-2.5 px-4 text-sm font-semibold bg-white text-zinc-950 rounded-lg cursor-pointer text-center"
              >
                Open Inbox
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateLogin();
                  }}
                  className="w-full py-2 px-4 text-sm font-medium border border-white/15 text-white rounded-lg cursor-pointer text-center"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onNavigateSignup();
                  }}
                  className="w-full py-2.5 px-4 text-sm font-semibold bg-white text-zinc-950 rounded-lg cursor-pointer text-center"
                >
                  Create Account
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
