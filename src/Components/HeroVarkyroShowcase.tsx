import React, { useEffect, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { Activity, CheckCircle2, Globe, KeyRound, Mail, ShieldCheck } from 'lucide-react';
import { VarkyroMark } from '../Logo';
import { VARKYRO_EASE } from '../Animations/motionVariants';
import { useFestivalBrandSafe } from './festival/FestivalBrandContext';
import { FestivalHeroAmbientLayer } from './festival/FestivalLogoArtwork';

interface HeroVarkyroShowcaseProps {
  activeIndex?: number;
}

const LIVE_TELEMETRY = [
  {
    service: 'Email Engine',
    event: 'Delivered to ops@acme.io',
    latency: '14ms',
    icon: Mail,
  },
  {
    service: 'OTP Authentication',
    event: 'Code #849201 verified',
    latency: '0.6s',
    icon: KeyRound,
  },
  {
    service: 'DNS Verification',
    event: 'DKIM · SPF · DMARC valid',
    latency: '100%',
    icon: Globe,
  },
  {
    service: 'API Platform',
    event: 'POST /api/v1/mmd 200 OK',
    latency: '9ms',
    icon: Activity,
  },
];

export const HeroVarkyroShowcase: React.FC<HeroVarkyroShowcaseProps> = ({ activeIndex = 0 }) => {
  const festivalCtx = useFestivalBrandSafe();
  const activeTheme = festivalCtx?.resolution.active ? festivalCtx.resolution.theme : null;
  const activeFestival = festivalCtx?.resolution.active ? festivalCtx.resolution.festival : null;

  const [pulseIndex, setPulseIndex] = useState(activeIndex % LIVE_TELEMETRY.length);
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);

  const smoothX = useSpring(pointerX, { stiffness: 150, damping: 22 });
  const smoothY = useSpring(pointerY, { stiffness: 150, damping: 22 });

  const rotateY = useTransform(smoothX, [-1, 1], [-8, 8]);
  const rotateX = useTransform(smoothY, [-1, 1], [6, -6]);
  const cardShiftLeft = useTransform(smoothX, [-1, 1], [-8, 8]);
  const cardShiftRight = useTransform(smoothX, [-1, 1], [8, -8]);

  useEffect(() => {
    setPulseIndex(activeIndex % LIVE_TELEMETRY.length);
  }, [activeIndex]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setPulseIndex((prev) => (prev + 1) % LIVE_TELEMETRY.length);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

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

  const current = LIVE_TELEMETRY[pulseIndex];
  const CurrentIcon = current.icon;

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative max-w-4xl mx-auto pt-2 pb-6 select-none"
      style={{ perspective: 1200 }}
      data-festival-active={activeFestival?.id || undefined}
    >
      {/* Multi-layered Ambient Radial Illumination behind Varkyro emblem */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[380px] h-[240px] rounded-full opacity-55 blur-3xl transition-all duration-700"
        style={{
          background: activeTheme
            ? `radial-gradient(circle, ${activeTheme.varkyroEmailBrand.heroGlowRgba} 0%, ${activeTheme.varkyroBrand.glowRgba} 46%, rgba(0,0,0,0) 78%)`
            : 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 55%, rgba(0,0,0,0) 78%)',
        }}
      />

      <div className="relative flex flex-col md:flex-row items-center justify-center gap-5">
        {/* Left Animated MMD Card */}
        <motion.div
          style={{ x: cardShiftLeft }}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: VARKYRO_EASE }}
          whileHover={{ y: -4, borderColor: 'rgba(255,255,255,0.32)' }}
          className="hidden md:flex w-[236px] rounded-2xl border border-white/14 bg-[#09090C]/90 backdrop-blur-md p-4 flex-col gap-3 text-left shadow-[0_22px_60px_rgba(0,0,0,0.75)] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono text-zinc-400">MMD Core</span>
            <span className="text-[11px] font-mono text-emerald-400 tabular-nums">
              {current.latency}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/12 flex items-center justify-center text-white shrink-0">
              <CurrentIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{current.service}</p>
              <p className="text-[11px] text-zinc-400 truncate">{current.event}</p>
            </div>
          </div>
        </motion.div>

        {/* Center Original Varkyro Emblem Monolith */}
        <motion.div
          style={{
            rotateX,
            rotateY,
            ...(activeTheme
              ? {
                  background: activeTheme.varkyroEmailBrand.heroTileGradient,
                  borderColor: activeTheme.varkyroEmailBrand.heroTileBorderColor,
                  boxShadow: `0 34px 100px rgba(0,0,0,0.92), 0 0 42px ${activeTheme.varkyroBrand.glowRgba}, inset 0 1px 0 rgba(255,255,255,0.28)`,
                }
              : undefined),
          }}
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.6, ease: VARKYRO_EASE }}
          whileHover={{ scale: 1.03 }}
          className="relative w-[172px] h-[172px] sm:w-[200px] sm:h-[200px] rounded-[34px] border border-white/22 bg-gradient-to-b from-[#1B1B20] via-[#0B0B0E] to-[#050507] flex items-center justify-center shadow-[0_34px_100px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.24)]"
        >
          {/* Outer precision hairline ring */}
          <div
            className="absolute inset-3 rounded-[24px] border border-white/10 pointer-events-none"
            style={
              activeTheme
                ? { borderColor: activeTheme.varkyroBrand.tileBorderColor }
                : undefined
            }
          />
          {/* Subtle diagonal specular sheen */}
          <div
            className="absolute inset-0 rounded-[34px] pointer-events-none"
            style={{
              background:
                'linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.015) 44%, rgba(0,0,0,0) 70%)',
            }}
          />
          {activeTheme && (
            <FestivalHeroAmbientLayer
              artworkKey={activeTheme.artworkKey}
              showSnowfall={activeTheme.varkyroBrand.showSnowfall}
              showLights={activeTheme.varkyroBrand.showLights}
              showSparkles={activeTheme.varkyroBrand.showSparkles}
              accentHex={activeTheme.varkyroBrand.accentHex}
              secondaryHex={activeTheme.varkyroBrand.secondaryHex}
            />
          )}
          <motion.div
            animate={{ y: [0, -3, 0] }}
            transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
            className="relative z-10 flex flex-col items-center gap-1.5"
          >
            <VarkyroMark size={84} variant="dark" />
          </motion.div>
        </motion.div>

        {/* Right Animated DNS & Isolation Card */}
        <motion.div
          style={{ x: cardShiftRight }}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: VARKYRO_EASE }}
          whileHover={{ y: -4, borderColor: 'rgba(255,255,255,0.32)' }}
          className="hidden md:flex w-[236px] rounded-2xl border border-white/14 bg-[#09090C]/90 backdrop-blur-md p-4 flex-col gap-3 text-left shadow-[0_22px_60px_rgba(0,0,0,0.75)] transition-colors"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono text-zinc-400">Domain Auth</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/12 flex items-center justify-center text-white shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">DNS Verified</p>
              <p className="text-[11px] text-zinc-400 truncate">DKIM · SPF · DMARC</p>
            </div>
          </div>
        </motion.div>
      </div>

      {activeTheme && activeFestival && (
        <p
          className="mt-4 text-center text-xs font-medium tracking-wide"
          style={{ color: activeTheme.varkyroEmailBrand.heroTitleAccentHex }}
          title={activeFestival.shortGreeting}
        >
          {activeTheme.varkyroEmailBrand.heroKickerText} · {activeFestival.name}
        </p>
      )}
    </div>
  );
};

