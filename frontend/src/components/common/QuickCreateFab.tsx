import React from 'react';
import { Plus } from 'lucide-react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';

interface QuickCreateFabProps {
  visible: boolean;
  onClick: () => void;
  ariaLabel?: string;
}

/**
 * Mobile-only Floating Action Button (56px circular) positioned above MobileBottomNav.
 * Uses the active theme accent color, respects reduced motion, and hides when modals are open.
 */
export const QuickCreateFab: React.FC<QuickCreateFabProps> = ({
  visible,
  onClick,
  ariaLabel = 'Create Project',
}) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel}
          title={ariaLabel}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 12 }}
          animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 12 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.92 }}
          transition={
            prefersReducedMotion
              ? { duration: 0.12 }
              : { type: 'spring', stiffness: 420, damping: 28, mass: 0.8 }
          }
          style={{
            backgroundColor: 'var(--accent-solid)',
            boxShadow: '0 8px 22px -4px rgba(0, 0, 0, 0.35), 0 4px 10px -2px rgba(0, 0, 0, 0.2)',
          }}
          className="sm:hidden fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-30 w-14 h-14 rounded-full flex items-center justify-center text-white border border-white/15 cursor-pointer select-none touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
        </motion.button>
      )}
    </AnimatePresence>
  );
};

export default QuickCreateFab;
