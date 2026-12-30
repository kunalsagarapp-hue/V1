import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';

interface ActivityPoint {
  time: string;
  activeUsers: number;
  emailDeliveries: number;
  otpRequests: number;
  domainChecks: number;
  apiTraffic: number;
  normalizedY: number;
}

const BASE_SERIES: Omit<ActivityPoint, 'normalizedY'>[] = [
  { time: '08:00', activeUsers: 1840, emailDeliveries: 42100, otpRequests: 6120, domainChecks: 418, apiTraffic: 118400 },
  { time: '08:10', activeUsers: 2110, emailDeliveries: 46800, otpRequests: 6890, domainChecks: 462, apiTraffic: 132900 },
  { time: '08:20', activeUsers: 2490, emailDeliveries: 51300, otpRequests: 7420, domainChecks: 505, apiTraffic: 149200 },
  { time: '08:30', activeUsers: 2380, emailDeliveries: 49900, otpRequests: 7180, domainChecks: 489, apiTraffic: 144600 },
  { time: '08:40', activeUsers: 2760, emailDeliveries: 58400, otpRequests: 8340, domainChecks: 544, apiTraffic: 168100 },
  { time: '08:50', activeUsers: 3120, emailDeliveries: 64200, otpRequests: 9150, domainChecks: 612, apiTraffic: 186400 },
  { time: '09:00', activeUsers: 3480, emailDeliveries: 71900, otpRequests: 10240, domainChecks: 684, apiTraffic: 204800 },
  { time: '09:10', activeUsers: 3890, emailDeliveries: 78500, otpRequests: 11180, domainChecks: 742, apiTraffic: 229500 },
];

export const LiveActivityChart: React.FC = () => {
  const [tick, setTick] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setTick((prev) => prev + 1);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  const points: ActivityPoint[] = useMemo(() => {
    return BASE_SERIES.map((item, idx) => {
      const wave = Math.sin((tick + idx) * 0.85) * 0.06;
      const apiBoost = 1 + wave;
      const apiTraffic = Math.round(item.apiTraffic * apiBoost);
      const emailDeliveries = Math.round(item.emailDeliveries * (1 + wave * 0.7));
      const otpRequests = Math.round(item.otpRequests * (1 + wave * 0.9));
      const activeUsers = Math.round(item.activeUsers * (1 + wave * 0.5));
      const domainChecks = Math.round(item.domainChecks * (1 + wave * 0.4));
      // Map throughput smoothly between y=84 and y=14
      const ratio = Math.min(1, Math.max(0, (apiTraffic - 105000) / 145000));
      const normalizedY = Number((84 - ratio * 68).toFixed(2));
      return {
        ...item,
        activeUsers,
        emailDeliveries,
        otpRequests,
        domainChecks,
        apiTraffic,
        normalizedY,
      };
    });
  }, [tick]);

  const width = 600;
  const height = 100;
  const stepX = width / (points.length - 1);

  const pathD = useMemo(() => {
    return points.reduce((acc, pt, i, arr) => {
      const x = i * stepX;
      const y = pt.normalizedY;
      if (i === 0) return `M ${x} ${y}`;
      const prevX = (i - 1) * stepX;
      const prevY = arr[i - 1].normalizedY;
      const cx = (prevX + x) / 2;
      return `${acc} C ${cx} ${prevY}, ${cx} ${y}, ${x} ${y}`;
    }, '');
  }, [points, stepX]);

  const areaD = `${pathD} L ${width} ${height} L 0 ${height} Z`;
  const activePoint = points[hoveredIndex ?? points.length - 1];
  const activeX = (hoveredIndex ?? points.length - 1) * stepX;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const idx = Math.round(relX * (points.length - 1));
    setHoveredIndex(idx);
  };

  return (
    <div className="lg:col-span-7 min-h-[212px] rounded-xl border border-white/10 bg-black p-4 flex flex-col justify-between relative overflow-hidden">
      {/* Header Row with Live Telemetry Counters */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span className="text-zinc-300 font-medium">Live MMD Activity Stream</span>
          <span className="font-mono text-[11px] text-zinc-500">· {activePoint.time} UTC</span>
        </div>
        <span className="font-mono tabular-nums text-zinc-200">
          {activePoint.apiTraffic.toLocaleString()} req / 10m
        </span>
      </div>

      {/* Interactive Hover Metrics Pill Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 my-2 text-[11px] font-mono">
        <div className="rounded-lg border border-white/8 bg-[#08080B] px-2.5 py-1.5">
          <span className="text-zinc-500 block text-[10px]">USERS</span>
          <span className="text-white tabular-nums">{activePoint.activeUsers.toLocaleString()}</span>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#08080B] px-2.5 py-1.5">
          <span className="text-zinc-500 block text-[10px]">EMAILS</span>
          <span className="text-white tabular-nums">
            {(activePoint.emailDeliveries / 1000).toFixed(1)}k
          </span>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#08080B] px-2.5 py-1.5">
          <span className="text-zinc-500 block text-[10px]">OTPS</span>
          <span className="text-white tabular-nums">
            {(activePoint.otpRequests / 1000).toFixed(1)}k
          </span>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#08080B] px-2.5 py-1.5">
          <span className="text-zinc-500 block text-[10px]">DNS</span>
          <span className="text-white tabular-nums">{activePoint.domainChecks}</span>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-lg border border-white/8 bg-[#08080B] px-2.5 py-1.5">
          <span className="text-zinc-500 block text-[10px]">API</span>
          <span className="text-emerald-400 tabular-nums">
            {(activePoint.apiTraffic / 1000).toFixed(0)}k
          </span>
        </div>
      </div>

      {/* Animated Smooth SVG Curve with Traveling Light Pulse & Hover Crosshair */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoveredIndex(null)}
        className="w-full h-24 overflow-visible cursor-crosshair select-none"
        role="img"
        aria-label="Live Varkyro MMD Core activity graph"
      >
        <defs>
          <linearGradient id="varkyroLiveArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(255,255,255,0.24)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0)" />
          </linearGradient>
          <linearGradient id="varkyroPulseStroke" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(255,255,255,0.4)" />
            <stop offset="50%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.65)" />
          </linearGradient>
        </defs>

        {/* Subtle reference lines */}
        <line x1="0" y1="25" x2={width} y2="25" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 4" />
        <line x1="0" y1="60" x2={width} y2="60" stroke="rgba(255,255,255,0.05)" strokeDasharray="3 4" />

        <motion.path
          d={areaD}
          fill="url(#varkyroLiveArea)"
          animate={{ d: areaD }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
        />

        <motion.path
          d={pathD}
          fill="none"
          stroke="url(#varkyroPulseStroke)"
          strokeWidth="2.2"
          animate={{ d: pathD }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
        />

        {/* Animated traveling shimmer overlay along live path */}
        <motion.path
          d={pathD}
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeDasharray="48 260"
          strokeLinecap="round"
          animate={{ strokeDashoffset: [0, -308] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
          style={{ opacity: 0.9 }}
        />

        {/* Vertical guide + active hover node */}
        <line
          x1={activeX}
          y1={8}
          x2={activeX}
          y2={height}
          stroke="rgba(255,255,255,0.22)"
          strokeDasharray="2 3"
        />
        <circle
          cx={activeX}
          cy={activePoint.normalizedY}
          r={4.5}
          fill="#FFFFFF"
          stroke="#000000"
          strokeWidth={2}
        />
      </svg>
    </div>
  );
};
