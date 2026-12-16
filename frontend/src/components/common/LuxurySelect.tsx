import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, Check } from 'lucide-react';

export interface LuxurySelectOption {
  value: string | number;
  label: string;
  subLabel?: string;
  icon?: React.ReactNode;
  badge?: string;
  badgeColor?: string;
}

interface LuxurySelectProps {
  value: string | number;
  onChange: (value: string) => void;
  options: LuxurySelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  dropdownClassName?: string;
  minDropdownWidth?: number;
  icon?: React.ReactNode;
  id?: string;
}

export default function LuxurySelect({
  value,
  onChange,
  options,
  placeholder = 'Select an option...',
  disabled = false,
  className = '',
  buttonClassName = '',
  dropdownClassName = '',
  minDropdownWidth,
  icon,
  id,
}: LuxurySelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [coords, setCoords] = useState<{ top: number; left: number; width: number; placeAbove?: boolean }>({
    top: 0,
    left: 0,
    width: 0,
    placeAbove: false,
  });

  const selectedOption = options.find((opt) => String(opt.value) === String(value));

  // Compute fixed viewport coordinates so dropdown is 100% immune to parent stacking contexts, backdrop-filter and overflow
  useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();

      // If trigger is detached or scrolled out of view completely, close
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setIsOpen(false);
        return;
      }

      const spaceBelow = window.innerHeight - rect.bottom;
      const estimatedDropdownHeight = Math.min(options.length * 44 + 20, 280);
      const placeAbove = spaceBelow < estimatedDropdownHeight && rect.top > estimatedDropdownHeight;

      const targetWidth = minDropdownWidth ? Math.max(rect.width, minDropdownWidth) : Math.max(rect.width, 180);
      const maxLeft = window.innerWidth - targetWidth - 10;
      const left = Math.max(8, Math.min(rect.left, maxLeft));

      setCoords({
        top: placeAbove ? rect.top - 6 : rect.bottom + 6,
        left,
        width: Math.min(targetWidth, window.innerWidth - 16),
        placeAbove,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);

    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, options.length, minDropdownWidth]);

  // Close on outside click or touch (checking both trigger container and portaled dropdown in capture phase)
  useEffect(() => {
    function handleClickOutside(event: Event) {
      const target = event.target as Node | null;
      if (
        target &&
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('pointerdown', handleClickOutside, true);
      document.addEventListener('touchstart', handleClickOutside, true);
    }
    return () => {
      document.removeEventListener('pointerdown', handleClickOutside, true);
      document.removeEventListener('touchstart', handleClickOutside, true);
    };
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleSelect = (val: string | number) => {
    onChange(String(val));
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      id={id}
      className={`relative w-full max-w-full text-left select-none ${className}`}
    >
      {/* Trigger Button - strictly 100% width of parent, zero overflow */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`w-full max-w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border transition-all cursor-pointer min-w-0 ${
          isOpen
            ? 'border-[var(--border-focus)] ring-2 ring-[var(--accent-glow)] bg-[var(--bg-elevated)] shadow-xs'
            : 'border-[var(--border-color)] hover:border-[var(--border-glass-highlight)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${buttonClassName}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
          {selectedOption?.icon ? (
            <span className="flex-shrink-0 flex items-center justify-center">{selectedOption.icon}</span>
          ) : icon ? (
            <span className="flex-shrink-0 text-slate-400 flex items-center justify-center">{icon}</span>
          ) : null}

          <div className="min-w-0 flex-1 text-left truncate">
            {selectedOption ? (
              <span className="text-slate-800 dark:text-white font-bold truncate block">
                {selectedOption.label}
                {selectedOption.subLabel && (
                  <span className="ml-1.5 text-[10px] font-medium text-slate-400 dark:text-zinc-400 opacity-80">
                    ({selectedOption.subLabel})
                  </span>
                )}
              </span>
            ) : (
              <span className="text-slate-400 dark:text-zinc-500 font-medium truncate block">
                {placeholder}
              </span>
            )}
          </div>
        </div>

        <ChevronDown
          className={`w-3.5 h-3.5 flex-shrink-0 text-slate-400 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-blue-500' : ''
          }`}
        />
      </button>

      {/* Floating Dropdown Menu - rendered via Portal directly to body with z-[99999] */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                ref={dropdownRef}
                initial={{ opacity: 0, y: coords.placeAbove ? 6 : -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: coords.placeAbove ? 6 : -6, scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.placeAbove ? undefined : `${coords.top}px`,
                  bottom: coords.placeAbove ? `${window.innerHeight - coords.top}px` : undefined,
                  left: `${coords.left}px`,
                  width: `${coords.width}px`,
                  zIndex: 99999,
                }}
                className={`relative bg-[var(--bg-elevated)] border border-[var(--border-color)] rounded-2xl shadow-[var(--shadow-elevated)] p-1.5 max-h-64 overflow-y-auto overflow-x-hidden space-y-1 custom-scrollbar ${dropdownClassName}`}
                role="listbox"
              >
                {options.length === 0 ? (
                  <div className="px-3 py-3 text-center text-xs text-[var(--text-muted)] italic">
                    No options available
                  </div>
                ) : (
                  options.map((opt) => {
                    const isSelected = String(opt.value) === String(value);
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => handleSelect(opt.value)}
                        className={`group w-full max-w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2.5 transition-all cursor-pointer min-w-0 ${
                          isSelected
                            ? 'bg-[var(--bg-active-nav)] text-[var(--accent-primary)] font-bold border border-[var(--accent-primary)]/30'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)] active:scale-[0.99]'
                        }`}
                        role="option"
                        aria-selected={isSelected}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
                          {opt.icon ? (
                            <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-transform group-hover:scale-110 ${
                              isSelected
                                ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]'
                                : 'bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[var(--text-secondary)]'
                            }`}>
                              {opt.icon}
                            </div>
                          ) : (
                            <span className={`w-2 h-2 rounded-full shrink-0 transition-all ${
                              isSelected
                                ? 'bg-[var(--accent-primary)]'
                                : 'bg-[var(--border-color)] group-hover:bg-[var(--accent-primary)]'
                            }`} />
                          )}
                          <div className="min-w-0 flex-1 truncate">
                            <span className="truncate block font-semibold leading-tight tracking-tight">
                              {opt.label}
                            </span>
                            {opt.subLabel && (
                              <span
                                className={`text-[10px] truncate block leading-tight mt-0.5 ${
                                  isSelected
                                    ? 'text-[var(--accent-primary)] opacity-85'
                                    : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {opt.subLabel}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-shrink-0 ml-1">
                          {opt.badge && (
                            <span
                              className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
                                isSelected
                                  ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] border-[var(--accent-primary)]/30'
                                  : opt.badgeColor || 'bg-[var(--accent-light)] text-[var(--accent-primary)] border-[var(--border-glass-highlight)]'
                              }`}
                            >
                              {opt.badge}
                            </span>
                          )}
                          {isSelected && (
                            <div className="w-5 h-5 rounded-md bg-[var(--accent-primary)] flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
