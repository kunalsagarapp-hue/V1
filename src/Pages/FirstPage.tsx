import { useMemo, useState } from 'react';
import { ArrowUpRight, Globe, Layers, Mail, MessageSquare } from 'lucide-react';
import { VarkyroMark } from '../Logo';

type TimeRange = '7d' | '14d' | '30d';
type ChannelFilter = 'all' | 'email' | 'whatsapp';

interface FirstPageProps {
  onNavigateHome: () => void;
  onOpenWorkspace: () => void;
  onOpenPricing?: () => void;
  onOpenDocs?: () => void;
}

interface DayPoint {
  label: string;
  deliveries: number;
  errors: number;
}

interface BreakdownRow {
  label: string;
  count: number;
  share: number;
  note: string;
}

interface CountryRow {
  code: string;
  name: string;
  deliveries: number;
  share: number;
  zone: string;
}

interface SourceRow {
  label: string;
  deliveries: number;
  share: number;
}

interface DeviceSlice {
  label: string;
  share: number;
  count: number;
  stroke: string;
}

const CHANNEL_MULTIPLIERS: Record<ChannelFilter, { deliveries: number; errors: number }> = {
  all: { deliveries: 1, errors: 1 },
  email: { deliveries: 0.78, errors: 0.84 },
  whatsapp: { deliveries: 0.22, errors: 0.16 },
};

const RANGE_LABELS: Record<TimeRange, string> = {
  '7d': 'Last 7 days',
  '14d': 'Last 14 days',
  '30d': 'Last 30 days',
};

const BASE_SERIES: Record<TimeRange, DayPoint[]> = {
  '7d': [
    { label: 'Mon', deliveries: 18420, errors: 142 },
    { label: 'Tue', deliveries: 21380, errors: 168 },
    { label: 'Wed', deliveries: 24910, errors: 129 },
    { label: 'Thu', deliveries: 28640, errors: 194 },
    { label: 'Fri', deliveries: 26190, errors: 151 },
    { label: 'Sat', deliveries: 16840, errors: 96 },
    { label: 'Sun', deliveries: 14920, errors: 84 },
  ],
  '14d': [
    { label: 'Day 1', deliveries: 16200, errors: 121 },
    { label: 'Day 2', deliveries: 18900, errors: 144 },
    { label: 'Day 3', deliveries: 19540, errors: 138 },
    { label: 'Day 4', deliveries: 22100, errors: 162 },
    { label: 'Day 5', deliveries: 23800, errors: 149 },
    { label: 'Day 6', deliveries: 17400, errors: 112 },
    { label: 'Day 7', deliveries: 15980, errors: 98 },
    { label: 'Day 8', deliveries: 18420, errors: 142 },
    { label: 'Day 9', deliveries: 21380, errors: 168 },
    { label: 'Day 10', deliveries: 24910, errors: 129 },
    { label: 'Day 11', deliveries: 28640, errors: 194 },
    { label: 'Day 12', deliveries: 26190, errors: 151 },
    { label: 'Day 13', deliveries: 16840, errors: 96 },
    { label: 'Day 14', deliveries: 14920, errors: 84 },
  ],
  '30d': [
    { label: 'W1', deliveries: 128400, errors: 960 },
    { label: 'W2', deliveries: 141200, errors: 1040 },
    { label: 'W3', deliveries: 156800, errors: 980 },
    { label: 'W4', deliveries: 169400, errors: 1120 },
    { label: 'W5', deliveries: 151300, errors: 964 },
  ],
};

const BASE_COUNTRIES: Array<{
  code: string;
  name: string;
  weight: number;
  zone: string;
}> = [
  { code: 'IN', name: 'India', weight: 0.34, zone: 'ap-south-1' },
  { code: 'US', name: 'United States', weight: 0.24, zone: 'us-east-1' },
  { code: 'DE', name: 'Germany', weight: 0.14, zone: 'eu-west-1' },
  { code: 'GB', name: 'United Kingdom', weight: 0.11, zone: 'eu-west-1' },
  { code: 'SG', name: 'Singapore', weight: 0.09, zone: 'ap-northeast-1' },
  { code: 'CA', name: 'Canada', weight: 0.08, zone: 'us-east-1' },
];

const BASE_SOURCES: Array<{ label: string; weight: number; channel: ChannelFilter }> = [
  { label: 'Transactional API', weight: 0.38, channel: 'email' },
  { label: 'OTP & Auth Flows', weight: 0.26, channel: 'all' },
  { label: 'WhatsApp Templates', weight: 0.17, channel: 'whatsapp' },
  { label: 'Automated Digests', weight: 0.11, channel: 'email' },
  { label: 'SDK Dispatches', weight: 0.08, channel: 'all' },
];

const BASE_DEVICES: Array<{ label: string; share: number; stroke: string }> = [
  { label: 'Desktop', share: 58, stroke: 'rgba(125, 211, 252, 0.92)' },
  { label: 'Mobile', share: 33, stroke: 'rgba(167, 139, 250, 0.88)' },
  { label: 'Tablet', share: 9, stroke: 'rgba(148, 163, 184, 0.72)' },
];

// Compact stylized dotted world map coordinates (grid columns x rows)
const WORLD_MAP_DOTS: Array<{ x: number; y: number; zone: string }> = (() => {
  const bands: Array<{ zone: string; rows: Array<[number, number, number]> }> = [
    // North America
    {
      zone: 'us-east-1',
      rows: [
        [2, 5, 13],
        [3, 4, 15],
        [4, 5, 15],
        [5, 6, 14],
        [6, 7, 13],
        [7, 8, 12],
        [8, 9, 11],
        [9, 11, 13],
      ],
    },
    // South America
    {
      zone: 'sa-east-1',
      rows: [
        [10, 12, 16],
        [11, 13, 18],
        [12, 14, 18],
        [13, 14, 17],
        [14, 14, 16],
        [15, 14, 15],
      ],
    },
    // Europe
    {
      zone: 'eu-west-1',
      rows: [
        [2, 23, 29],
        [3, 22, 30],
        [4, 21, 30],
        [5, 22, 29],
      ],
    },
    // Africa
    {
      zone: 'eu-west-1',
      rows: [
        [6, 22, 29],
        [7, 21, 30],
        [8, 22, 31],
        [9, 23, 30],
        [10, 24, 29],
        [11, 25, 29],
        [12, 26, 28],
        [13, 26, 27],
      ],
    },
    // India / South Asia
    {
      zone: 'ap-south-1',
      rows: [
        [5, 34, 38],
        [6, 33, 39],
        [7, 34, 38],
        [8, 35, 37],
      ],
    },
    // East Asia / APAC
    {
      zone: 'ap-northeast-1',
      rows: [
        [2, 31, 44],
        [3, 31, 45],
        [4, 31, 44],
        [5, 39, 44],
        [6, 40, 43],
        [7, 40, 44],
        [8, 41, 43],
      ],
    },
    // Australia
    {
      zone: 'ap-northeast-1',
      rows: [
        [11, 41, 46],
        [12, 40, 47],
        [13, 41, 46],
        [14, 43, 45],
      ],
    },
  ];
  const dots: Array<{ x: number; y: number; zone: string }> = [];
  for (const band of bands) {
    for (const [row, start, end] of band.rows) {
      for (let col = start; col <= end; col++) {
        dots.push({ x: col * 12 + 10, y: row * 12 + 14, zone: band.zone });
      }
    }
  }
  return dots;
})();

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

export function FirstPage({
  onNavigateHome,
  onOpenWorkspace,
  onOpenPricing,
  onOpenDocs,
}: FirstPageProps) {
  const [range, setRange] = useState<TimeRange>('7d');
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const metrics = useMemo(() => {
    const mult = CHANNEL_MULTIPLIERS[channel];
    const series = BASE_SERIES[range].map((point) => ({
      label: point.label,
      deliveries: Math.max(1, Math.round(point.deliveries * mult.deliveries)),
      errors: Math.max(1, Math.round(point.errors * mult.errors)),
    }));
    const totalDeliveries = series.reduce((sum, d) => sum + d.deliveries, 0);
    const totalErrors = series.reduce((sum, d) => sum + d.errors, 0);
    const errorRate = totalDeliveries > 0 ? (totalErrors / totalDeliveries) * 100 : 0;

    const busiest = series.reduce((peak, curr) =>
      curr.deliveries > peak.deliveries ? curr : peak
    );

    const maxDeliveries = Math.max(...series.map((d) => d.deliveries), 1);

    const errorBreakdown: BreakdownRow[] = [
      {
        label: 'Soft bounce',
        count: Math.round(totalErrors * 0.44),
        share: 44,
        note: 'Temporary mailbox full or deferred retry',
      },
      {
        label: 'Rate deferred',
        count: Math.round(totalErrors * 0.28),
        share: 28,
        note: 'Throttled automatically for sender reputation',
      },
      {
        label: 'Hard bounce',
        count: Math.round(totalErrors * 0.19),
        share: 19,
        note: 'Suppressed after invalid address response',
      },
      {
        label: 'Policy reject',
        count: Math.max(1, totalErrors - Math.round(totalErrors * 0.91)),
        share: 9,
        note: 'DMARC or recipient domain filter rejection',
      },
    ];

    const countries: CountryRow[] = BASE_COUNTRIES.map((c) => ({
      code: c.code,
      name: c.name,
      zone: c.zone,
      deliveries: Math.round(totalDeliveries * c.weight),
      share: Math.round(c.weight * 100),
    }));

    const activeSources = BASE_SOURCES.filter((s) => {
      if (channel === 'all') return true;
      return s.channel === 'all' || s.channel === channel;
    });
    const sourceWeightSum = activeSources.reduce((sum, s) => sum + s.weight, 0) || 1;
    const sources: SourceRow[] = activeSources.map((s) => {
      const normalized = s.weight / sourceWeightSum;
      return {
        label: s.label,
        deliveries: Math.round(totalDeliveries * normalized),
        share: Math.round(normalized * 100),
      };
    });

    const devices: DeviceSlice[] = BASE_DEVICES.map((d) => ({
      label: d.label,
      share: d.share,
      count: Math.round((totalDeliveries * d.share) / 100),
      stroke: d.stroke,
    }));

    return {
      series,
      totalDeliveries,
      totalErrors,
      errorRate,
      busiest,
      maxDeliveries,
      errorBreakdown,
      countries,
      sources,
      devices,
    };
  }, [range, channel]);

  const activeCountryObj = selectedCountry
    ? metrics.countries.find((c) => c.code === selectedCountry) || null
    : null;

  const chartWidth = 960;
  const chartHeight = 220;
  const chartPadX = 36;
  const chartPadY = 20;
  const plotW = chartWidth - chartPadX * 2;
  const plotH = chartHeight - chartPadY * 2;

  const lineCoords = metrics.series.map((point, idx) => {
    const x =
      metrics.series.length === 1
        ? chartPadX + plotW / 2
        : chartPadX + (idx / (metrics.series.length - 1)) * plotW;
    const y = chartPadY + plotH - (point.deliveries / metrics.maxDeliveries) * (plotH - 12);
    return { x, y, point };
  });

  const linePath = lineCoords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    lineCoords.length > 0
      ? `${linePath} L ${lineCoords[lineCoords.length - 1].x.toFixed(1)} ${(
          chartPadY + plotH
        ).toFixed(1)} L ${lineCoords[0].x.toFixed(1)} ${(chartPadY + plotH).toFixed(1)} Z`
      : '';

  const hoveredPoint = hoveredIdx !== null ? lineCoords[hoveredIdx] : null;

  const donutRadius = 56;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let donutOffset = 0;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#070a14] text-slate-100 font-sans">
      {/* Ambient neon blue/purple glowing wave mesh backdrop inspired by Reference Image 2 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-44 -left-32 h-[38rem] w-[38rem] rounded-full bg-indigo-600/24 blur-[140px]" />
        <div className="absolute top-[18%] -right-24 h-[34rem] w-[34rem] rounded-full bg-cyan-400/22 blur-[145px]" />
        <div className="absolute bottom-[-8%] left-[22%] h-[32rem] w-[44rem] rounded-full bg-purple-600/24 blur-[155px]" />
        <div className="absolute top-[52%] -left-16 h-[24rem] w-[28rem] rounded-full bg-sky-500/18 blur-[130px]" />
        <svg
          viewBox="0 0 1440 780"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-75"
        >
          <defs>
            <linearGradient id="fp-wave-cyan" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(34,211,238,0)" />
              <stop offset="28%" stopColor="rgba(56,189,248,0.68)" />
              <stop offset="62%" stopColor="rgba(99,102,241,0.54)" />
              <stop offset="100%" stopColor="rgba(192,132,252,0)" />
            </linearGradient>
            <linearGradient id="fp-wave-violet" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="rgba(168,85,247,0)" />
              <stop offset="35%" stopColor="rgba(192,132,252,0.56)" />
              <stop offset="70%" stopColor="rgba(56,189,248,0.44)" />
              <stop offset="100%" stopColor="rgba(34,211,238,0)" />
            </linearGradient>
            <filter id="fp-soft-glow" x="-10%" y="-20%" width="120%" height="140%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g filter="url(#fp-soft-glow)">
            {[0, 14, 28, 42, 56, 70].map((offset, idx) => (
              <path
                key={`cyan-mesh-${offset}`}
                d={`M-40 ${490 + offset} C260 ${320 + offset * 0.7}, 540 ${620 - offset * 0.4}, 860 ${440 + offset * 0.5} C1140 ${280 + offset * 0.6}, 1300 ${410 - offset * 0.2}, 1480 ${290 + offset * 0.4}`}
                fill="none"
                stroke="url(#fp-wave-cyan)"
                strokeWidth={idx === 0 ? 2 : 1.15}
                opacity={Math.max(0.24, 0.85 - idx * 0.11)}
              />
            ))}
            {[0, 16, 32, 48, 64].map((offset, idx) => (
              <path
                key={`violet-mesh-${offset}`}
                d={`M-40 ${340 + offset} C280 ${520 - offset * 0.6}, 610 ${210 + offset * 0.8}, 950 ${360 + offset * 0.5} C1180 ${470 - offset * 0.4}, 1340 ${240 + offset * 0.5}, 1480 ${280 + offset * 0.3}`}
                fill="none"
                stroke="url(#fp-wave-violet)"
                strokeWidth={idx === 0 ? 1.85 : 1.05}
                opacity={Math.max(0.2, 0.78 - idx * 0.12)}
              />
            ))}
          </g>

          {/* Subtle luminous particles echoing Reference Image 2 atmospheric field */}
          {[
            [180, 140, 2.2, 'rgba(125,211,252,0.55)'],
            [420, 95, 1.8, 'rgba(192,132,252,0.52)'],
            [690, 170, 2.4, 'rgba(96,165,250,0.46)'],
            [1020, 120, 2.1, 'rgba(167,139,250,0.56)'],
            [1260, 210, 2.6, 'rgba(34,211,238,0.48)'],
            [1340, 480, 2.0, 'rgba(192,132,252,0.46)'],
            [240, 560, 2.3, 'rgba(56,189,248,0.44)'],
            [880, 620, 1.9, 'rgba(167,139,250,0.42)'],
          ].map(([cx, cy, r, fill], idx) => (
            <circle
              key={`bokeh-${idx}`}
              cx={cx as number}
              cy={cy as number}
              r={r as number}
              fill={fill as string}
            />
          ))}
        </svg>
        <div className="absolute inset-0 bg-gradient-to-b from-[#070a14]/38 via-[#070a14]/52 to-[#070a14]/76" />
      </div>

      {/* Top Navigation Bar — 3-zone contract, no login card */}
      <header className="relative z-20 border-b border-white/10 bg-[#070a14]/60 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-5 sm:px-8">
          <button
            type="button"
            onClick={onNavigateHome}
            className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 rounded-md"
          >
            <VarkyroMark size={22} variant="dark" />
            <span>Varkyro</span>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a
              href="#delivery-overview"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
            >
              Overview
            </a>
            <button
              type="button"
              onClick={onNavigateHome}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
            >
              Home
            </button>
            <button
              type="button"
              onClick={onOpenPricing ?? onNavigateHome}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
            >
              Pricing
            </button>
            <a
              href="/trust"
              className="whitespace-nowrap shrink-0 text-emerald-400 transition-colors hover:text-emerald-300"
            >
              Trust Center
            </a>
            <button
              type="button"
              onClick={onOpenDocs ?? onOpenWorkspace}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
            >
              Docs
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-semibold text-slate-950 transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
            >
              Open Workspace
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8 pb-20">
        {/* Hero Band combining Reference Image 2 atmospheric glass composition without any login card */}
        <section className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 pt-14 pb-12 sm:pt-18 sm:pb-16">
          <div className="lg:col-span-6 space-y-6">
            <h1 className="text-[clamp(2.25rem,4.4vw,3.65rem)] font-semibold leading-[1.06] tracking-tight text-white [text-wrap:balance]">
              Messaging visibility. Built with calm clarity.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-300">
              Monitor transactional email delivery, WhatsApp Cloud dispatches, bounce patterns, and regional routing from a single softly layered workspace view.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-cyan-400 to-indigo-400 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition-transform duration-200 hover:-translate-y-0.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                Open Workspace
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onNavigateHome}
                className="px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:text-white whitespace-nowrap shrink-0"
              >
                View main homepage
              </button>
            </div>
          </div>

          {/* Floating frosted glass preview cluster — inspired by Reference Image 2 (NO login card) */}
          <div className="lg:col-span-6 relative min-h-[290px] sm:min-h-[330px] flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-6 rounded-full bg-gradient-to-tr from-cyan-400/18 via-indigo-400/15 to-violet-400/22 blur-3xl"
            />
            <div className="relative w-full max-w-lg grid grid-cols-12 gap-4">
              <div className="col-span-7 -rotate-2 rounded-2xl border border-cyan-300/25 bg-gradient-to-br from-sky-400/[0.11] via-white/[0.06] to-indigo-500/[0.09] p-5 backdrop-blur-2xl shadow-[0_20px_50px_rgba(2,6,23,0.65),0_0_28px_rgba(56,189,248,0.14)] transition-transform duration-300 hover:rotate-0">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Delivery trend</span>
                  <span className="font-mono tabular-nums text-cyan-200">
                    {(100 - metrics.errorRate).toFixed(2)}%
                  </span>
                </div>
                <svg viewBox="0 0 220 74" className="mt-4 h-16 w-full" aria-hidden="true">
                  <defs>
                    <linearGradient id="fp-mini-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="rgba(56,189,248,0.38)" />
                      <stop offset="100%" stopColor="rgba(56,189,248,0)" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M4 58 C34 50, 56 36, 86 42 C116 48, 138 18, 168 24 C192 28, 206 14, 216 12 L216 70 L4 70 Z"
                    fill="url(#fp-mini-fill)"
                  />
                  <path
                    d="M4 58 C34 50, 56 36, 86 42 C116 48, 138 18, 168 24 C192 28, 206 14, 216 12"
                    fill="none"
                    stroke="rgba(125,211,252,0.9)"
                    strokeWidth="2"
                  />
                </svg>
              </div>

              <div className="col-span-5 rotate-2 self-end rounded-2xl border border-violet-300/25 bg-gradient-to-br from-violet-400/[0.12] via-white/[0.055] to-fuchsia-500/[0.09] p-4 backdrop-blur-2xl shadow-[0_20px_46px_rgba(2,6,23,0.65),0_0_26px_rgba(167,139,250,0.16)] transition-transform duration-300 hover:rotate-0">
                <div className="text-xs text-slate-300">Channels</div>
                <div className="mt-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />
                      Email
                    </span>
                    <span className="font-mono tabular-nums">78%</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <MessageSquare className="h-3.5 w-3.5 text-violet-300" aria-hidden="true" />
                      WhatsApp
                    </span>
                    <span className="font-mono tabular-nums">22%</span>
                  </div>
                </div>
              </div>

              <div className="col-span-10 col-start-2 rounded-2xl border border-indigo-300/22 bg-gradient-to-r from-cyan-400/[0.08] via-white/[0.055] to-violet-400/[0.1] p-4 backdrop-blur-2xl shadow-[0_20px_46px_rgba(2,6,23,0.65),0_0_26px_rgba(99,102,241,0.14)]">
                <div className="flex items-center justify-between gap-4 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-300" aria-hidden="true" />
                    Regional routing distribution
                  </span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {metrics.countries.length} regions
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-3 text-xs">
                  {metrics.countries.slice(0, 3).map((country) => (
                    <div key={country.code} className="space-y-1">
                      <div className="text-slate-300">{country.name}</div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-300/80 to-indigo-300/80"
                          style={{ width: `${Math.min(100, country.share * 2.4)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Reference Image 1 Structured Analytics Surface with Soft Translucent Blur */}
        <section id="delivery-overview" className="space-y-5">
          {/* Controls bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
            <div>
              <h2 className="text-lg font-semibold text-white">Delivery overview</h2>
              <p className="text-xs text-slate-400">
                Sample preview metrics · Switch timeframe or channel to inspect breakdowns
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                role="tablist"
                aria-label="Channel filter"
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] p-1 backdrop-blur-xl"
              >
                {([
                  ['all', 'All Channels'],
                  ['email', 'Email API'],
                  ['whatsapp', 'WhatsApp'],
                ] as Array<[ChannelFilter, string]>).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={channel === key}
                    onClick={() => setChannel(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      channel === key
                        ? 'bg-white/16 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                role="tablist"
                aria-label="Timeframe filter"
                className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] p-1 backdrop-blur-xl"
              >
                {(['7d', '14d', '30d'] as TimeRange[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={range === key}
                    onClick={() => setRange(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      range === key
                        ? 'bg-white/16 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {RANGE_LABELS[key]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4-column KPI row matching Image 1 top 2x2 cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <article className="rounded-2xl border border-white/12 bg-white/[0.06] p-5 backdrop-blur-2xl">
              <div className="text-xs font-medium text-slate-300">Deliveries</div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-white font-mono tabular-nums">
                {formatCount(metrics.totalDeliveries)}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">
                {RANGE_LABELS[range]} · {(100 - metrics.errorRate).toFixed(2)}% delivered
              </div>
            </article>

            <article className="rounded-2xl border border-white/12 bg-white/[0.06] p-5 backdrop-blur-2xl">
              <div className="text-xs font-medium text-slate-300">Errors</div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-white font-mono tabular-nums">
                {formatCount(metrics.totalErrors)}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">
                {metrics.errorRate.toFixed(2)}% total error rate
              </div>
            </article>

            <article className="rounded-2xl border border-white/12 bg-white/[0.06] p-5 backdrop-blur-2xl">
              <div className="text-xs font-medium text-slate-300">Busiest day</div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-white font-mono tabular-nums">
                {metrics.busiest.label}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">
                {formatCount(metrics.busiest.deliveries)} messages processed
              </div>
            </article>

            <article className="rounded-2xl border border-white/12 bg-white/[0.06] p-5 backdrop-blur-2xl">
              <div className="text-xs font-medium text-slate-300">Countries</div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-white font-mono tabular-nums">
                {metrics.countries.length}
              </div>
              <div className="mt-1.5 text-xs text-slate-400">
                Top region · {metrics.countries[0].name}
              </div>
            </article>
          </div>

          {/* Deliveries by day chart card */}
          <article className="rounded-2xl border border-white/12 bg-white/[0.055] p-6 backdrop-blur-2xl">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-white">Deliveries by day</h3>
              <span className="text-xs text-slate-400">{RANGE_LABELS[range]}</span>
            </div>

            <div className="relative mt-5">
              <svg
                viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                className="h-56 w-full overflow-visible"
                role="img"
                aria-label="Deliveries trend chart"
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id="fp-area-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(125,211,252,0.28)" />
                    <stop offset="100%" stopColor="rgba(125,211,252,0.01)" />
                  </linearGradient>
                  <linearGradient id="fp-line-grad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="rgba(56,189,248,0.9)" />
                    <stop offset="100%" stopColor="rgba(167,139,250,0.9)" />
                  </linearGradient>
                </defs>

                {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                  const y = chartPadY + plotH * step;
                  return (
                    <line
                      key={step}
                      x1={chartPadX}
                      x2={chartWidth - chartPadX}
                      y1={y}
                      y2={y}
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="1"
                    />
                  );
                })}

                <path d={areaPath} fill="url(#fp-area-grad)" />
                <path
                  d={linePath}
                  fill="none"
                  stroke="url(#fp-line-grad)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {lineCoords.map((pt, idx) => {
                  const isActive = hoveredIdx === idx;
                  return (
                    <g key={pt.point.label}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isActive ? 5.5 : 3.2}
                        fill={isActive ? '#e0f2fe' : '#7dd3fc'}
                        className="transition-all duration-150"
                      />
                      <rect
                        x={pt.x - plotW / (metrics.series.length * 2)}
                        y={chartPadY}
                        width={plotW / metrics.series.length}
                        height={plotH}
                        fill="transparent"
                        onMouseEnter={() => setHoveredIdx(idx)}
                      />
                      {(metrics.series.length <= 7 || idx % 2 === 0 || idx === metrics.series.length - 1) && (
                        <text
                          x={pt.x}
                          y={chartHeight - 2}
                          textAnchor="middle"
                          fontSize="11"
                          fill="rgba(148,163,184,0.9)"
                        >
                          {pt.point.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {hoveredPoint && (
                <div className="pointer-events-none mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/12 bg-slate-950/75 px-3.5 py-2 text-xs text-slate-200 backdrop-blur-xl">
                  <span>{hoveredPoint.point.label}</span>
                  <span className="font-mono tabular-nums text-cyan-200">
                    {formatCount(hoveredPoint.point.deliveries)} delivered ·{' '}
                    {formatCount(hoveredPoint.point.errors)} errors
                  </span>
                </div>
              )}
            </div>
          </article>

          {/* Errors by day breakdown card */}
          <article className="rounded-2xl border border-white/12 bg-white/[0.055] p-6 backdrop-blur-2xl">
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-sm font-semibold text-white">Errors by day</h3>
              <span className="text-xs text-slate-400">{RANGE_LABELS[range]}</span>
            </div>

            <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div className="h-full bg-cyan-300/75" style={{ width: '44%' }} />
              <div className="h-full bg-indigo-300/70" style={{ width: '28%' }} />
              <div className="h-full bg-violet-300/70" style={{ width: '19%' }} />
              <div className="h-full bg-slate-300/50" style={{ width: '9%' }} />
            </div>

            <div className="mt-5 divide-y divide-white/[0.07]">
              {metrics.errorBreakdown.map((row) => (
                <div
                  key={row.label}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm text-slate-100">{row.label}</div>
                    <div className="text-xs text-slate-400">{row.note}</div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="hidden sm:block h-1.5 w-32 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-white/45"
                        style={{ width: `${row.share}%` }}
                      />
                    </div>
                    <span className="w-16 text-right text-xs font-mono tabular-nums text-slate-200">
                      {formatCount(row.count)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </article>

          {/* Deliveries by country with dotted world map matching Reference Image 1 */}
          <article className="rounded-2xl border border-white/12 bg-white/[0.055] p-6 backdrop-blur-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-white">Deliveries by country</h3>
              </div>
              {activeCountryObj ? (
                <button
                  type="button"
                  onClick={() => setSelectedCountry(null)}
                  className="text-xs text-cyan-200 transition-colors hover:text-white"
                >
                  Showing {activeCountryObj.name} · Clear filter
                </button>
              ) : (
                <span className="text-xs text-slate-400">Select a country to highlight region</span>
              )}
            </div>

            <div className="mt-5 overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.025] p-4">
              <svg
                viewBox="0 0 600 210"
                className="mx-auto h-48 sm:h-56 w-full max-w-3xl"
                role="img"
                aria-label="Global delivery distribution map"
              >
                {WORLD_MAP_DOTS.map((dot, idx) => {
                  const isHighlighted =
                    !activeCountryObj || activeCountryObj.zone === dot.zone;
                  return (
                    <circle
                      key={idx}
                      cx={dot.x}
                      cy={dot.y}
                      r={isHighlighted ? 2.4 : 1.9}
                      fill={
                        activeCountryObj && activeCountryObj.zone === dot.zone
                          ? 'rgba(125,211,252,0.92)'
                          : isHighlighted
                          ? 'rgba(226,232,240,0.42)'
                          : 'rgba(148,163,184,0.14)'
                      }
                    />
                  );
                })}
              </svg>
            </div>

            <div className="mt-5 divide-y divide-white/[0.07]">
              {metrics.countries.map((country) => {
                const selected = selectedCountry === country.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() =>
                      setSelectedCountry((prev) => (prev === country.code ? null : country.code))
                    }
                    className={`flex w-full items-center justify-between gap-4 py-3 text-left transition-colors ${
                      selected ? 'bg-white/[0.06] px-3 -mx-3 rounded-lg' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="text-sm text-slate-100">{country.name}</span>
                      <span className="text-xs text-slate-400">{country.zone}</span>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="hidden sm:block h-1.5 w-36 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-300/80 to-indigo-300/80"
                          style={{ width: `${Math.min(100, country.share * 2.6)}%` }}
                        />
                      </div>
                      <span className="w-20 text-right text-xs font-mono tabular-nums text-slate-200">
                        {formatCount(country.deliveries)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </article>

          {/* Bottom 2-column split: Where traffic comes from + Devices donut */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            <article className="rounded-2xl border border-white/12 bg-white/[0.055] p-6 backdrop-blur-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-sm font-semibold text-white">Where traffic comes from</h3>
                <span className="text-xs text-slate-400">Deliveries</span>
              </div>

              <div className="mt-5 divide-y divide-white/[0.07]">
                {metrics.sources.map((src) => (
                  <div key={src.label} className="space-y-2 py-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-100">{src.label}</span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {formatCount(src.deliveries)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-300/80 to-cyan-300/80"
                        style={{ width: `${Math.max(8, src.share)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </article>

            <article className="rounded-2xl border border-white/12 bg-white/[0.055] p-6 backdrop-blur-2xl">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-sm font-semibold text-white">Devices</h3>
                <span className="text-xs text-slate-400">Deliveries</span>
              </div>

              <div className="mt-6 flex flex-col sm:flex-row items-center gap-8">
                <svg
                  viewBox="0 0 150 150"
                  className="h-36 w-36 shrink-0"
                  role="img"
                  aria-label="Client device distribution chart"
                >
                  <circle
                    cx="75"
                    cy="75"
                    r={donutRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth="12"
                  />
                  {metrics.devices.map((slice) => {
                    const length = (slice.share / 100) * donutCircumference;
                    const dashOffset = -donutOffset;
                    donutOffset += length;
                    return (
                      <circle
                        key={slice.label}
                        cx="75"
                        cy="75"
                        r={donutRadius}
                        fill="none"
                        stroke={slice.stroke}
                        strokeWidth="12"
                        strokeDasharray={`${Math.max(0, length - 3)} ${donutCircumference}`}
                        strokeDashoffset={dashOffset}
                        transform="rotate(-90 75 75)"
                      />
                    );
                  })}
                  <text
                    x="75"
                    y="72"
                    textAnchor="middle"
                    fill="#f8fafc"
                    fontSize="16"
                    fontWeight="600"
                  >
                    100%
                  </text>
                  <text
                    x="75"
                    y="89"
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize="10"
                  >
                    clients
                  </text>
                </svg>

                <div className="w-full space-y-3">
                  {metrics.devices.map((slice) => (
                    <div
                      key={slice.label}
                      className="flex items-center justify-between gap-4 border-b border-white/[0.06] pb-2.5 last:border-b-0 last:pb-0 text-sm"
                    >
                      <span className="text-slate-200">{slice.label}</span>
                      <div className="text-right font-mono tabular-nums">
                        <span className="text-white">{slice.share}%</span>
                        <span className="ml-2 text-xs text-slate-400">
                          {formatCount(slice.count)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 border-t border-white/10 bg-[#070a14]/50 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-5 sm:px-8 py-6 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <VarkyroMark size={16} variant="dark" />
            <span>© 2026 Varkyro · varkyro.com</span>
          </div>
          <div className="flex items-center gap-6">
            <button type="button" onClick={onNavigateHome} className="hover:text-white transition-colors">
              Home
            </button>
            <button type="button" onClick={onOpenWorkspace} className="hover:text-white transition-colors">
              Workspace
            </button>
            <button
              type="button"
              onClick={onOpenPricing ?? onNavigateHome}
              className="hover:text-white transition-colors"
            >
              Pricing
            </button>
            <a href="/trust" className="text-emerald-400 hover:text-emerald-300 transition-colors">
              Trust Center
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
