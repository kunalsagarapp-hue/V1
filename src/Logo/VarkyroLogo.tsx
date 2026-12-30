import React from 'react';
import { useFestivalBrandSafe } from '../Components/festival/FestivalBrandContext';
import { FestivalLogoOverlay } from '../Components/festival/FestivalLogoArtwork';

interface VarkyroMarkProps {
  size?: number;
  variant?: 'light' | 'dark';
  withTile?: boolean;
  className?: string;
  /** Opt-out flag for contexts that explicitly require the unmodified official mark */
  disableFestival?: boolean;
}

/**
 * Official Varkyro brand mark:
 * Single bold geometric diagonal stroke forming a minimal half-V silhouette.
 * - variant="light": Black logo mark on crisp white surface (official primary identity)
 * - variant="dark": White logo mark on obsidian surface (dark landing & 3D auth)
 *
 * When a festival theme is active in FestivalBrandContext, an original composable
 * SVG artwork layer renders cleanly around the untouched official V-mark silhouette.
 */
export const VarkyroMark: React.FC<VarkyroMarkProps> = ({
  size = 28,
  variant = 'light',
  withTile = false,
  className = '',
  disableFestival = false,
}) => {
  const festivalCtx = useFestivalBrandSafe();
  const activeTheme =
    !disableFestival && festivalCtx?.resolution.active ? festivalCtx.resolution.theme : null;

  const isLight = variant === 'light';
  const markFill = activeTheme?.varkyroBrand.markTintHex
    ? isLight
      ? '#09090B'
      : activeTheme.varkyroBrand.markTintHex
    : isLight
      ? '#09090B'
      : '#FFFFFF';
  const tileBg = isLight ? '#FFFFFF' : '#111113';
  const tileBorder = activeTheme
    ? activeTheme.varkyroBrand.tileBorderColor
    : isLight
      ? '#E4E4E7'
      : 'rgba(255, 255, 255, 0.14)';
  const compact = size < 36;
  const activeFestivalName = festivalCtx?.resolution.festival?.name;

  if (withTile) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${activeTheme ? 'overflow-visible' : ''} ${className}`.trim()}
        aria-label={activeFestivalName && activeTheme ? `Varkyro — ${activeFestivalName}` : 'Varkyro'}
        data-festival-theme={activeTheme?.id || undefined}
      >
        <rect
          x="0.5"
          y="0.5"
          width="39"
          height="39"
          rx="10"
          fill={tileBg}
          stroke={tileBorder}
        />
        <path
          d="M11 10.5H17.4L23.9 26.8L27.7 17.5H30.5L24.5 30.5H18.9L11 10.5Z"
          fill={markFill}
        />
        {activeTheme && (
          <g transform="translate(4 4) scale(1)">
            <FestivalLogoOverlay
              artworkKey={activeTheme.artworkKey}
              compact={compact}
              accentHex={activeTheme.varkyroBrand.accentHex}
              secondaryHex={activeTheme.varkyroBrand.secondaryHex}
            />
          </g>
        )}
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${activeTheme ? 'overflow-visible' : ''} ${className}`.trim()}
      aria-label={activeFestivalName && activeTheme ? `Varkyro — ${activeFestivalName}` : 'Varkyro'}
      data-festival-theme={activeTheme?.id || undefined}
    >
      <path
        d="M6.5 6H13.4L20.4 23.4L24.4 13.4H27.4L21 27H15L6.5 6Z"
        fill={markFill}
      />
      {activeTheme && (
        <FestivalLogoOverlay
          artworkKey={activeTheme.artworkKey}
          compact={compact}
          accentHex={activeTheme.varkyroBrand.accentHex}
          secondaryHex={activeTheme.varkyroBrand.secondaryHex}
        />
      )}
    </svg>
  );
};

export interface VarkyroWordmarkProps {
  variant?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  disableFestival?: boolean;
}

export const VarkyroWordmark: React.FC<VarkyroWordmarkProps> = ({
  variant = 'dark',
  size = 'md',
  className = '',
  disableFestival = false,
}) => {
  const festivalCtx = useFestivalBrandSafe();
  const activeTheme =
    !disableFestival && festivalCtx?.resolution.active ? festivalCtx.resolution.theme : null;

  const iconSizes = { sm: 20, md: 24, lg: 30 };
  const textClasses = {
    sm: 'text-[15px]',
    md: 'text-[18px]',
    lg: 'text-[22px]',
  };
  const colorClass = variant === 'light' ? 'text-zinc-950' : 'text-white';
  const accentHex = activeTheme?.varkyroBrand.wordmarkAccentHex || activeTheme?.varkyroBrand.accentHex;

  return (
    <span
      className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 ${colorClass} ${className}`}
      data-festival-theme={activeTheme?.id || undefined}
    >
      <VarkyroMark size={iconSizes[size]} variant={variant} disableFestival={disableFestival} />
      <span
        className={`relative font-semibold tracking-[-0.03em] ${textClasses[size]}`}
        style={
          activeTheme && variant === 'dark'
            ? {
                textShadow: `0 0 18px ${activeTheme.varkyroBrand.glowRgba}`,
              }
            : undefined
        }
      >
        Varkyro
        {activeTheme && accentHex && (
          <span
            aria-hidden="true"
            className="absolute -bottom-0.5 left-0 right-0 h-[1.5px] rounded-full opacity-75 pointer-events-none"
            style={{
              background: `linear-gradient(90deg, ${accentHex} 0%, ${activeTheme.varkyroBrand.secondaryHex} 100%)`,
            }}
          />
        )}
      </span>
    </span>
  );
};

export const EmailPortalWordmark: React.FC<VarkyroWordmarkProps> = ({
  variant = 'dark',
  size = 'md',
  className = '',
  disableFestival = false,
}) => {
  const festivalCtx = useFestivalBrandSafe();
  const activeTheme =
    !disableFestival && festivalCtx?.resolution.active ? festivalCtx.resolution.theme : null;
  const activeFestival =
    !disableFestival && festivalCtx?.resolution.active ? festivalCtx.resolution.festival : null;

  const iconSizes = { sm: 20, md: 24, lg: 30 };
  const textClasses = {
    sm: 'text-[15px]',
    md: 'text-[18px]',
    lg: 'text-[22px]',
  };
  const colorClass = variant === 'light' ? 'text-zinc-950' : 'text-white';
  const emailBrand = activeTheme?.varkyroEmailBrand;
  const wordmarkAccent =
    activeTheme?.varkyroBrand.wordmarkAccentHex || activeTheme?.varkyroBrand.accentHex;

  return (
    <span
      className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${colorClass} ${className}`}
      title={
        activeFestival
          ? `${activeFestival.name}: ${activeFestival.shortGreeting}`
          : undefined
      }
      data-festival-theme={activeTheme?.id || undefined}
    >
      <VarkyroMark
        size={iconSizes[size]}
        variant={variant}
        withTile={variant === 'light'}
        disableFestival={disableFestival}
      />
      <span className="flex items-center gap-1.5 font-semibold tracking-[-0.03em]">
        <span
          className={`relative ${textClasses[size]}`}
          style={
            activeTheme && variant === 'dark'
              ? {
                  textShadow: `0 0 18px ${activeTheme.varkyroBrand.glowRgba}`,
                }
              : undefined
          }
        >
          Varkyro
          {activeTheme && wordmarkAccent && (
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 left-0 right-0 h-[1.5px] rounded-full opacity-80 pointer-events-none"
              style={{
                background: `linear-gradient(90deg, ${wordmarkAccent} 0%, ${activeTheme.varkyroBrand.secondaryHex} 100%)`,
              }}
            />
          )}
        </span>
        <span
          className={`text-[11px] font-mono tracking-wider px-1.5 py-0.5 rounded border transition-colors ${
            emailBrand
              ? ''
              : variant === 'light'
                ? 'border-zinc-300 text-zinc-700 bg-zinc-100'
                : 'border-white/20 text-zinc-300'
          }`}
          style={
            emailBrand
              ? {
                  color: variant === 'light' ? '#18181B' : emailBrand.badgeTextColor,
                  borderColor: emailBrand.badgeBorderColor,
                  backgroundColor: emailBrand.badgeBgColor,
                }
              : undefined
          }
        >
          {emailBrand?.labelPrefix ? `${emailBrand.labelPrefix} ` : ''}Email Portal
        </span>
      </span>
    </span>
  );
};
