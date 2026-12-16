import type { Transition } from 'framer-motion';

/**
 * Centralized Motion Design Tokens for PMS
 * GPU-friendly (transform & opacity only) with natural elastic spring physics.
 */
export const MOTION_DURATIONS = {
  micro: 0.12,   // 120ms
  button: 0.14,  // 140ms
  page: 0.16,    // 160ms
  sidebar: 0.22, // 220ms
  modal: 0.22,   // 220ms
} as const;

export const MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const MOTION_SPRINGS: Record<'elastic' | 'sidebar' | 'modal' | 'press', Transition> = {
  elastic: { type: 'spring', stiffness: 420, damping: 28, mass: 0.8 },
  sidebar: { type: 'spring', stiffness: 380, damping: 32, mass: 0.85 },
  modal: { type: 'spring', stiffness: 400, damping: 30, mass: 0.85 },
  press: { type: 'spring', stiffness: 520, damping: 32, mass: 0.7 },
};

export const PAGE_TRANSITION: Transition = {
  duration: MOTION_DURATIONS.page,
  ease: MOTION_EASE,
};

export const MODAL_VARIANTS = {
  initial: { opacity: 0, scale: 0.96, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0, transition: MOTION_SPRINGS.modal },
  exit: { opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.14, ease: MOTION_EASE } },
};

export const BACKDROP_VARIANTS = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.16, ease: MOTION_EASE } },
  exit: { opacity: 0, transition: { duration: 0.14, ease: MOTION_EASE } },
};

export const PRESS_TAP = { scale: 0.98 } as const;
