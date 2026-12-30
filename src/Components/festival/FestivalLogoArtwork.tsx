import React from 'react';
import type { FestivalArtworkKey } from '../../lib/festivalTypes';

interface FestivalDecorationProps {
  artworkKey: FestivalArtworkKey;
  /** Compact mode renders cleaner minimal overlays for small header/sidebar icons */
  compact?: boolean;
  /** Accent hex from active theme config */
  accentHex?: string;
  secondaryHex?: string;
}

/**
 * Original composable SVG artwork layers placed around the untouched official Varkyro V-mark.
 * Every motif is custom-authored vector geometry designed for crisp legibility on both obsidian
 * and light surfaces, never copying third-party illustrations.
 */
export const FestivalLogoOverlay: React.FC<FestivalDecorationProps> = ({
  artworkKey,
  compact = false,
  accentHex = '#F59E0B',
  secondaryHex = '#FFFFFF',
}) => {
  switch (artworkKey) {
    case 'christmas':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Original stylized Santa hat perched cleanly over top-left stroke of Varkyro mark */}
          <path
            d="M4.2 10.2C5.6 4.8 10.2 1.6 16.4 2.3C19.1 2.6 21.1 4.0 22.0 6.0L18.4 6.7C17.4 5.5 15.8 5.0 13.7 5.4C10.9 6.0 9.4 7.8 8.9 10.1L4.2 10.2Z"
            fill="#DC2626"
          />
          <path
            d="M5.5 9.2C6.9 5.6 10.4 3.2 15.3 3.4C13.1 4.0 10.1 5.7 8.3 9.2H5.5Z"
            fill="#F87171"
            opacity="0.45"
          />
          {/* Plush cream fur brim */}
          <rect
            x="2.8"
            y="8.8"
            width="12.6"
            height="3.2"
            rx="1.6"
            fill="#F8FAFC"
            stroke="#E2E8F0"
            strokeWidth={compact ? 0.35 : 0.45}
          />
          {/* Soft cream pom-pom */}
          <circle
            cx="22.1"
            cy="6.2"
            r={compact ? 2.2 : 2.5}
            fill="#F8FAFC"
            stroke="#E2E8F0"
            strokeWidth={compact ? 0.3 : 0.4}
          />
          {!compact && (
            <>
              <g stroke="#E0F2FE" strokeWidth="0.9" strokeLinecap="round" opacity="0.9">
                <line x1="27.4" y1="6.8" x2="27.4" y2="11.0" />
                <line x1="25.3" y1="8.9" x2="29.5" y2="8.9" />
                <line x1="25.9" y1="7.4" x2="28.9" y2="10.4" />
                <line x1="28.9" y1="7.4" x2="25.9" y2="10.4" />
              </g>
              <circle cx="25.8" cy="24.4" r="1.2" fill="#FDE047" className="varkyro-festive-twinkle" />
              <circle cx="7.2" cy="25.8" r="1.1" fill="#34D399" className="varkyro-festive-twinkle" />
            </>
          )}
        </g>
      );

    case 'diwali':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Illuminated terracotta diya positioned cleanly to the lower-right of V */}
          {!compact && (
            <circle cx="25.8" cy="22.8" r="3.8" fill="#F59E0B" opacity="0.16" />
          )}
          <ellipse cx="25.8" cy="26.5" rx={compact ? 4.3 : 4.5} ry="1.65" fill="#92400E" />
          <path
            d="M21.8 26.2C22.6 28.6 29.0 28.6 29.8 26.2H21.8Z"
            fill="#D97706"
            stroke="#F59E0B"
            strokeWidth={compact ? 0.35 : 0.45}
          />
          <path
            d="M25.8 20.1C27.6 22.5 27.8 24.4 25.8 25.6C23.8 24.4 24.0 22.5 25.8 20.1Z"
            fill="#FBBF24"
            className="varkyro-diya-flicker"
          />
          <path
            d="M25.8 21.8C26.7 23.1 26.7 24.3 25.8 25.0C24.9 24.3 24.9 23.1 25.8 21.8Z"
            fill="#FFFBEB"
          />
          {!compact && (
            <>
              <circle cx="25.6" cy="6.2" r="1.15" fill="#FCD34D" className="varkyro-festive-twinkle" />
              <circle cx="6.0" cy="26.0" r="1.05" fill="#FB923C" className="varkyro-festive-twinkle" />
              <path
                d="M4.8 28.2C6.8 26.8 9.0 26.8 11.0 28.2"
                stroke="#F59E0B"
                strokeWidth="0.95"
                strokeLinecap="round"
                fill="none"
                opacity="0.78"
              />
            </>
          )}
        </g>
      );

    case 'holi':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Vibrant gulal powder bursts framing outside the V strokes */}
          <circle cx="6.0" cy="24.2" r={compact ? 2.4 : 3.1} fill="#EC4899" opacity="0.86" />
          <circle cx="26.4" cy="7.8" r={compact ? 2.2 : 2.9} fill="#06B6D4" opacity="0.86" />
          <circle cx="26.2" cy="24.4" r={compact ? 1.8 : 2.2} fill="#FACC15" opacity="0.9" />
          {!compact && (
            <>
              <circle cx="6.0" cy="24.2" r="4.1" fill="#EC4899" opacity="0.18" />
              <circle cx="26.4" cy="7.8" r="3.9" fill="#06B6D4" opacity="0.18" />
              <circle cx="3.8" cy="14.6" r="1.2" fill="#22C55E" opacity="0.85" />
              <circle cx="29.0" cy="14.8" r="1.15" fill="#A855F7" opacity="0.84" />
              <circle cx="19.6" cy="5.2" r="1.05" fill="#F97316" opacity="0.82" />
            </>
          )}
        </g>
      );

    case 'chhath':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Rising Surya Dev orb + serene river ripples clear of V */}
          {!compact && <circle cx="25.6" cy="8.4" r="5.0" fill="#F97316" opacity="0.2" />}
          <circle cx="25.6" cy="8.4" r={compact ? 3.1 : 3.6} fill="#F97316" opacity="0.94" />
          <circle cx="25.6" cy="8.4" r={compact ? 1.8 : 2.1} fill="#FEF08A" />
          {!compact && (
            <>
              <g stroke="#FDBA74" strokeWidth="0.75" strokeLinecap="round" opacity="0.85">
                <line x1="25.6" y1="3.4" x2="25.6" y2="2.2" />
                <line x1="29.2" y1="4.8" x2="30.0" y2="4.0" />
                <line x1="30.6" y1="8.4" x2="31.6" y2="8.4" />
              </g>
              <g stroke="#38BDF8" strokeWidth="0.95" strokeLinecap="round" fill="none" opacity="0.72">
                <path d="M4.5 29.2C8.2 27.9 11.8 30.2 15.5 29.0C19.2 27.8 22.8 30.2 27.2 29.0" />
              </g>
            </>
          )}
        </g>
      );

    case 'raksha_bandhan':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Twisted red-gold silk thread arcing cleanly beneath the official V silhouette (y=27) */}
          <path
            d="M1.4 27.8Q10.0 31.8 18.0 30.5Q26.0 29.2 30.6 27.8"
            stroke="#9F1239"
            strokeWidth={compact ? 2.25 : 2.0}
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M1.4 27.8Q10.0 31.8 18.0 30.5Q26.0 29.2 30.6 27.8"
            stroke="#E11D48"
            strokeWidth={compact ? 1.5 : 1.35}
            strokeDasharray={compact ? '2.2 1.8' : '2.0 1.6'}
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M1.4 27.8Q10.0 31.8 18.0 30.5Q26.0 29.2 30.6 27.8"
            stroke="#FBBF24"
            strokeWidth={compact ? 1.25 : 1.1}
            strokeDasharray={compact ? '1.8 2.2' : '1.6 2.0'}
            strokeDashoffset="1.9"
            strokeLinecap="round"
            fill="none"
          />
          {!compact && (
            <path
              d="M1.8 28.3Q10.0 31.4 18.0 30.2Q26.0 29.0 30.2 28.3"
              stroke="#FDE68A"
              strokeWidth="0.5"
              strokeDasharray="1.2 2.4"
              strokeDashoffset="0.8"
              strokeLinecap="round"
              fill="none"
              opacity="0.9"
            />
          )}

          {/* Small decorative side beads flanking the central medallion */}
          <circle
            cx="12.9"
            cy="30.5"
            r={compact ? 0.72 : 0.78}
            fill="#FBBF24"
            stroke="#9F1239"
            strokeWidth="0.32"
          />
          <circle
            cx="23.1"
            cy="29.9"
            r={compact ? 0.72 : 0.78}
            fill="#FBBF24"
            stroke="#9F1239"
            strokeWidth="0.32"
          />

          {/* Small left & right silk tassels with gold bead cuffs */}
          <circle cx="1.4" cy="27.8" r={compact ? 0.8 : 0.85} fill="#FCD34D" />
          <g strokeLinecap="round" fill="none">
            <path
              d="M1.4 28.3L0.3 31.2"
              stroke="#E11D48"
              strokeWidth={compact ? 1.0 : 0.85}
            />
            <path
              d="M1.4 28.3L1.5 31.6"
              stroke="#FBBF24"
              strokeWidth={compact ? 0.95 : 0.8}
            />
            {!compact && (
              <path d="M1.4 28.3L2.5 31.0" stroke="#BE123C" strokeWidth="0.75" />
            )}
          </g>

          <circle cx="30.6" cy="27.8" r={compact ? 0.8 : 0.85} fill="#FCD34D" />
          <g strokeLinecap="round" fill="none">
            <path
              d="M30.6 28.3L29.5 31.0"
              stroke="#BE123C"
              strokeWidth={compact ? 0.95 : 0.8}
            />
            <path
              d="M30.6 28.3L30.6 31.6"
              stroke="#FBBF24"
              strokeWidth={compact ? 0.95 : 0.8}
            />
            {!compact && (
              <path d="M30.6 28.3L31.7 31.2" stroke="#E11D48" strokeWidth="0.85" />
            )}
          </g>

          {/* Layered lotus-petal medallion centered below the V base (15..21, y=27) */}
          <g transform="translate(18 30.4)">
            {/* Outer warm saffron-gold lotus petal halo */}
            {(compact ? [0, 45, 90, 135, 180, 225, 270, 315] : [0, 45, 90, 135, 180, 225, 270, 315]).map(
              (deg) => (
                <ellipse
                  key={`outer-${deg}`}
                  cx="0"
                  cy={compact ? -1.8 : -1.95}
                  rx={compact ? 0.95 : 0.92}
                  ry={compact ? 1.25 : 1.38}
                  fill="#F59E0B"
                  stroke="#FDE68A"
                  strokeWidth={compact ? 0.2 : 0.25}
                  transform={`rotate(${deg})`}
                />
              )
            )}
            {/* Inner crimson-rose overlapping petal crown */}
            {(compact ? [0, 90, 180, 270] : [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5]).map(
              (deg) => (
                <ellipse
                  key={`inner-${deg}`}
                  cx="0"
                  cy={compact ? -1.15 : -1.25}
                  rx={compact ? 0.72 : 0.62}
                  ry={compact ? 0.95 : 1.0}
                  fill="#E11D48"
                  stroke="#FDA4AF"
                  strokeWidth={compact ? 0.18 : 0.2}
                  transform={`rotate(${deg})`}
                />
              )
            )}
            {/* Gold medallion bezel & luminous pearl-ruby center */}
            <circle
              cx="0"
              cy="0"
              r={compact ? 1.35 : 1.4}
              fill="#9F1239"
              stroke="#FDE047"
              strokeWidth={compact ? 0.65 : 0.55}
            />
            <circle cx="0" cy="0" r={compact ? 0.68 : 0.72} fill="#FEF08A" />
            {!compact && <circle cx="-0.2" cy="-0.2" r="0.26" fill="#FFFFFF" />}
          </g>
        </g>
      );

    case 'eid':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Luminous crescent moon + crisp 4-point star in upper-right clear zone */}
          <path
            d="M24.8 3.6C22.2 4.2 20.7 6.8 21.4 9.4C22.1 12.0 24.7 13.5 27.3 12.8C25.7 13.8 23.5 13.8 21.7 12.6C19.6 11.2 19.0 8.4 20.3 6.2C21.3 4.5 23.0 3.6 24.8 3.6Z"
            fill="#FBBF24"
          />
          <path
            d="M26.6 5.6L27.1 7.0L28.5 7.5L27.1 8.0L26.6 9.4L26.1 8.0L24.7 7.5L26.1 7.0L26.6 5.6Z"
            fill="#6EE7B7"
            className="varkyro-festive-twinkle"
          />
          {!compact && (
            <circle cx="6.2" cy="25.6" r="1.1" fill="#FDE68A" opacity="0.85" className="varkyro-festive-twinkle" />
          )}
        </g>
      );

    case 'lunar_new_year':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Red-and-gold silk lantern hanging cleanly in upper-right */}
          <line x1="25.8" y1="2.0" x2="25.8" y2="5.0" stroke="#FACC15" strokeWidth="1.0" />
          <rect x="24.2" y="4.8" width="3.2" height="1.0" rx="0.5" fill="#FACC15" />
          <ellipse
            cx="25.8"
            cy="9.2"
            rx={compact ? 3.0 : 3.4}
            ry={compact ? 3.4 : 3.9}
            fill="#DC2626"
            stroke="#FACC15"
            strokeWidth={compact ? 0.85 : 0.8}
          />
          {!compact && (
            <ellipse
              cx="25.8"
              cy="9.2"
              rx="1.6"
              ry="3.8"
              fill="none"
              stroke="#FDE047"
              strokeWidth="0.55"
              opacity="0.7"
            />
          )}
          <rect x="24.2" y="12.7" width="3.2" height="0.9" rx="0.45" fill="#FACC15" />
          <line x1="25.8" y1="13.5" x2="25.8" y2="16.4" stroke="#FACC15" strokeWidth="1.05" strokeLinecap="round" />
        </g>
      );

    case 'durga_puja':
    case 'navratri':
    case 'ganesh':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Layered lotus petal crest in upper-right with gold center */}
          <path
            d="M25.6 3.8C27.5 6.8 27.9 9.8 25.6 11.7C23.3 9.8 23.7 6.8 25.6 3.8Z"
            fill={accentHex}
            opacity="0.94"
          />
          <path
            d="M25.6 11.7C22.4 11.1 20.9 9.1 21.3 6.7C23.3 7.9 24.7 9.6 25.6 11.7Z"
            fill={secondaryHex}
            opacity="0.86"
          />
          <path
            d="M25.6 11.7C28.8 11.1 30.3 9.1 29.9 6.7C27.9 7.9 26.5 9.6 25.6 11.7Z"
            fill={secondaryHex}
            opacity="0.86"
          />
          <circle cx="25.6" cy="11.2" r={compact ? 0.95 : 1.0} fill="#FEF08A" />
          {!compact && (
            <circle cx="6.2" cy="25.8" r="1.15" fill={secondaryHex} opacity="0.8" className="varkyro-festive-twinkle" />
          )}
        </g>
      );

    case 'halloween':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Sculpted autumn pumpkin emblem in lower-right */}
          <ellipse cx="25.8" cy="25.4" rx={compact ? 3.8 : 4.2} ry={compact ? 3.1 : 3.4} fill="#F97316" />
          {!compact && (
            <ellipse
              cx="25.8"
              cy="25.4"
              rx="1.8"
              ry="3.3"
              fill="none"
              stroke="#EA580C"
              strokeWidth="0.65"
            />
          )}
          <path d="M25.4 22.0L26.2 20.1" stroke="#22C55E" strokeWidth="1.25" strokeLinecap="round" />
          <circle cx="24.4" cy="24.8" r="0.68" fill="#18181B" />
          <circle cx="27.2" cy="24.8" r="0.68" fill="#18181B" />
          {!compact && (
            <path d="M24.2 26.6Q25.8 27.6 27.4 26.6" stroke="#18181B" strokeWidth="0.65" strokeLinecap="round" fill="none" />
          )}
        </g>
      );

    case 'harvest':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Sun & twin harvest leaves framing upper-right */}
          <circle cx="25.8" cy="8.2" r={compact ? 2.5 : 2.9} fill={accentHex} opacity="0.92" />
          <path
            d="M21.4 10.6C22.2 8.8 24.0 8.5 25.0 9.9C23.8 11.1 22.3 11.3 21.4 10.6Z"
            fill={secondaryHex}
            opacity="0.9"
          />
          {!compact && (
            <circle cx="6.2" cy="25.6" r="1.2" fill={accentHex} opacity="0.82" className="varkyro-festive-twinkle" />
          )}
        </g>
      );

    case 'spring':
    case 'easter':
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Crisp 5-petal spring blossom in upper-right */}
          <g transform="translate(25.6 8.2)">
            {[0, 72, 144, 216, 288].map((deg) => (
              <ellipse
                key={deg}
                cx="0"
                cy={compact ? -1.8 : -2.0}
                rx={compact ? 1.05 : 1.1}
                ry={compact ? 1.55 : 1.7}
                fill={accentHex}
                opacity="0.88"
                transform={`rotate(${deg})`}
              />
            ))}
            <circle cx="0" cy="0" r={compact ? 1.05 : 1.1} fill={secondaryHex} />
          </g>
          {!compact && (
            <circle cx="6.0" cy="25.6" r="1.2" fill={secondaryHex} opacity="0.8" className="varkyro-festive-twinkle" />
          )}
        </g>
      );

    default:
      return (
        <g aria-hidden="true" className="pointer-events-none">
          {/* Crisp 4-point festive starlight burst framing upper-right */}
          <path
            d="M25.6 4.0L26.7 7.2L29.9 8.3L26.7 9.4L25.6 12.6L24.5 9.4L21.3 8.3L24.5 7.2L25.6 4.0Z"
            fill={accentHex}
            className="varkyro-festive-twinkle"
          />
          {!compact && (
            <>
              <circle cx="29.4" cy="4.4" r="0.95" fill={secondaryHex} opacity="0.88" />
              <circle cx="6.2" cy="25.6" r="1.25" fill={secondaryHex} opacity="0.85" className="varkyro-festive-twinkle" />
            </>
          )}
        </g>
      );
  }
};

/**
 * Lightweight ambient hero tile overlay (snowfall, fairy lights, subtle golden sparkle dots).
 * Strictly CSS-only & zero layout shift. Completely still under prefers-reduced-motion.
 */
export const FestivalHeroAmbientLayer: React.FC<{
  artworkKey: FestivalArtworkKey;
  showSnowfall?: boolean;
  showLights?: boolean;
  showSparkles?: boolean;
  accentHex: string;
  secondaryHex: string;
}> = ({ artworkKey, showSnowfall, showLights, showSparkles, accentHex, secondaryHex }) => {
  const snowDots = [
    { left: '14%', dur: '5.6s', delay: '0s', size: 3 },
    { left: '30%', dur: '6.8s', delay: '1.2s', size: 2.5 },
    { left: '48%', dur: '5.2s', delay: '0.6s', size: 3.5 },
    { left: '66%', dur: '7.1s', delay: '1.8s', size: 2.5 },
    { left: '84%', dur: '6.1s', delay: '0.3s', size: 3 },
    { left: '22%', dur: '7.6s', delay: '2.6s', size: 2 },
    { left: '74%', dur: '6.4s', delay: '3.1s', size: 2 },
  ];

  const lightColors =
    artworkKey === 'christmas'
      ? ['#EF4444', '#FBBF24', '#10B981', '#F8FAFC', '#EF4444', '#FBBF24']
      : [accentHex, secondaryHex, accentHex, secondaryHex, accentHex];

  return (
    <div className="pointer-events-none absolute inset-0 rounded-[inherit] overflow-hidden z-[5]" aria-hidden="true">
      {showLights && (
        <div className="absolute inset-x-4 top-2.5 flex items-center justify-between px-1">
          {lightColors.map((col, idx) => (
            <span
              key={idx}
              className="w-1.5 h-1.5 rounded-full varkyro-festive-twinkle"
              style={{
                backgroundColor: col,
                boxShadow: `0 0 8px ${col}`,
                animationDelay: `${idx * 0.35}s`,
              }}
            />
          ))}
        </div>
      )}

      {showSnowfall &&
        snowDots.map((dot, idx) => (
          <span
            key={idx}
            className="varkyro-snow-dot absolute top-0 rounded-full bg-white/80"
            style={{
              left: dot.left,
              width: `${dot.size}px`,
              height: `${dot.size}px`,
              animationDuration: dot.dur,
              animationDelay: dot.delay,
            }}
          />
        ))}

      {showSparkles && !showSnowfall && (
        <>
          <span
            className="varkyro-festive-twinkle absolute top-5 left-5 w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: accentHex, boxShadow: `0 0 10px ${accentHex}` }}
          />
          <span
            className="varkyro-festive-twinkle absolute bottom-6 right-5 w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: secondaryHex,
              boxShadow: `0 0 10px ${secondaryHex}`,
              animationDelay: '0.9s',
            }}
          />
          <span
            className="varkyro-festive-twinkle absolute top-10 right-7 w-1 h-1 rounded-full"
            style={{ backgroundColor: accentHex, animationDelay: '1.5s' }}
          />
        </>
      )}
    </div>
  );
};
