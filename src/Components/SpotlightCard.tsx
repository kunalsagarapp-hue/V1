import React, { useState } from 'react';
import { motion } from 'motion/react';
import { VARKYRO_EASE } from '../Animations/motionVariants';

interface SpotlightCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  isActive?: boolean;
  translucent?: boolean;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  children,
  className = '',
  onClick,
  isActive = false,
  translucent = false,
}) => {
  const [coords, setCoords] = useState({ x: 0, y: 0, visible: false });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      visible: true,
    });
  };

  const handleMouseLeave = () => {
    setCoords((prev) => ({ ...prev, visible: false }));
  };

  const surfaceClass = translucent
    ? isActive
      ? 'bg-[#0C0C11]/62 backdrop-blur-xl border-white/30'
      : 'bg-[#08080C]/54 backdrop-blur-xl border-white/16 hover:border-white/28'
    : isActive
    ? 'bg-[#111115] border-white/35'
    : 'bg-[#08080A] border-white/10 hover:border-white/25';

  return (
    <motion.div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      whileHover={{ y: -3 }}
      transition={{ duration: 0.2, ease: VARKYRO_EASE }}
      className={`relative overflow-hidden rounded-2xl border transition-colors duration-200 ${surfaceClass} ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      {/* Mouse spotlight radial illumination */}
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300"
        style={{
          opacity: coords.visible ? 1 : 0,
          background: `radial-gradient(280px circle at ${coords.x}px ${coords.y}px, rgba(255,255,255,0.08), transparent 70%)`,
        }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </motion.div>
  );
};
