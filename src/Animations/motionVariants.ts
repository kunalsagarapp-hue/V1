import type { Variants } from 'motion/react';

export const VARKYRO_EASE = [0.16, 1, 0.3, 1] as const;

export const fadeUpVariant: Variants = {
  hidden: { opacity: 0, y: 16 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: VARKYRO_EASE },
  },
};

export const staggerContainerVariant: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.06,
    },
  },
};

export const cardHoverTransition = {
  duration: 0.18,
  ease: VARKYRO_EASE,
};

export const pageSwitchVariant: Variants = {
  initial: { opacity: 0, y: 8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: VARKYRO_EASE },
  },
  exit: {
    opacity: 0,
    y: -6,
    transition: { duration: 0.18, ease: VARKYRO_EASE },
  },
};
