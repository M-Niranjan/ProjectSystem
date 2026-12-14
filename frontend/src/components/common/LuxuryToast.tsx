import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, X, AlertTriangle, Info, Sparkles } from 'lucide-react';
import { useUIStore } from '../../store/useUIStore';

export default function LuxuryToast() {
  const { toast, hideToast } = useUIStore();

  useEffect(() => {
    if (!toast) return;
    const duration = toast.duration || 3200;
    const timer = setTimeout(() => {
      hideToast();
    }, duration);
    return () => clearTimeout(timer);
  }, [toast, hideToast]);

  const getTheme = () => {
    switch (toast?.type) {
      case 'error':
        return {
          title: 'Error',
          icon: X,
          strokeWidth: 3,
          iconColor: 'text-[var(--status-error)]',
          badgeText: 'text-[var(--status-error)] bg-[var(--status-error-bg)] border-[var(--status-error)]/30',
          iconBg: 'bg-[var(--status-error-bg)] border-[var(--status-error)]/35',
          borderGlow: 'border-[var(--status-error)]/40',
        };
      case 'warning':
        return {
          title: 'Warning',
          icon: AlertTriangle,
          strokeWidth: 2.5,
          iconColor: 'text-[var(--status-warning)]',
          badgeText: 'text-[var(--status-warning)] bg-[var(--status-warning-bg)] border-[var(--status-warning)]/30',
          iconBg: 'bg-[var(--status-warning-bg)] border-[var(--status-warning)]/35',
          borderGlow: 'border-[var(--status-warning)]/40',
        };
      case 'info':
        return {
          title: 'Notice',
          icon: Info,
          strokeWidth: 2.5,
          iconColor: 'text-[var(--accent-primary)]',
          badgeText: 'text-[var(--accent-primary)] bg-[var(--accent-light)] border-[var(--accent-primary)]/30',
          iconBg: 'bg-[var(--accent-light)] border-[var(--accent-primary)]/35',
          borderGlow: 'border-[var(--accent-primary)]/40',
        };
      case 'success':
      default:
        return {
          title: 'Success',
          icon: Check,
          strokeWidth: 3.5,
          iconColor: 'text-[var(--status-success)]',
          badgeText: 'text-[var(--status-success)] bg-[var(--status-success-bg)] border-[var(--status-success)]/30',
          iconBg: 'bg-[var(--status-success-bg)] border-[var(--status-success)]/35',
          borderGlow: 'border-[var(--status-success)]/40',
        };
    }
  };

  const theme = getTheme();
  const Icon = theme.icon;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {toast && (
        <aside
          aria-label="Notifications"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[999999] pointer-events-none select-none max-w-[94vw] sm:max-w-2xl"
        >
          {/* Luxury Single-Line Header HUD Pill */}
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: -26, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 520, damping: 32 }}
            onClick={hideToast}
            className={`pointer-events-auto px-4 py-2 sm:py-2.5 rounded-full bg-[var(--bg-elevated)] border ${theme.borderGlow} text-[var(--text-primary)] shadow-[var(--shadow-elevated)] flex items-center justify-between gap-3 cursor-pointer group transition-transform active:scale-[0.99]`}
            role="status"
            aria-live="polite"
          >
            {/* Left: Status Icon Pill + Tag + Message */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${theme.iconBg}`}>
                <Icon
                  className={`w-3.5 h-3.5 ${theme.iconColor}`}
                  strokeWidth={theme.strokeWidth}
                />
              </div>

              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border shrink-0 ${theme.badgeText}`}>
                {theme.title}
              </span>

              <span className="w-px h-3 bg-[var(--border-color)] shrink-0 hidden sm:inline-block" />

              <p className="text-xs font-semibold text-[var(--text-primary)] tracking-tight whitespace-nowrap truncate min-w-0">
                {toast.message}
              </p>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                hideToast();
              }}
              className="w-5 h-5 rounded-full hover:bg-[var(--bg-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0 ml-1.5 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        </aside>
      )}
    </AnimatePresence>,
    document.body
  );
}

