import React, { useEffect, useState } from 'react';
import {
  Palette,
  Sun,
  Moon,
  Monitor,
  Check,
  Layers,
  Sliders,
  Eye,
  Zap,
  CheckCircle2,
  Plus,
  MessageSquare,
} from 'lucide-react';
import {
  useUIStore,
  ThemeMode,
  AccentColor,
  ACCENT_PRESETS,
} from '../../store/useUIStore';

interface AppearanceThemeSectionProps {
  onDirtyChange?: (isDirty: boolean) => void;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  light: 'Pearl Platinum',
  dark: 'Obsidian Black',
  system: 'System Default',
};

export default function AppearanceThemeSection({ onDirtyChange }: AppearanceThemeSectionProps) {
  const {
    themeMode,
    setThemeMode,
    accentColor,
    setAccentColor,
    darkMode,
    glassEffects,
    setGlassEffects,
    livePulse,
    setLivePulse,
    compactMode,
    setCompactMode,
  } = useUIStore();

  const [osPrefersDark, setOsPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setOsPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const shouldAutoPersist = !onDirtyChange;

  const handleToggleGlass = (val: boolean) => {
    setGlassEffects(val, shouldAutoPersist);
    onDirtyChange?.(true);
  };

  const handleTogglePulse = (val: boolean) => {
    setLivePulse(val, shouldAutoPersist);
    onDirtyChange?.(true);
  };

  const handleToggleCompact = (val: boolean) => {
    setCompactMode(val, shouldAutoPersist);
    onDirtyChange?.(true);
  };

  const handleThemeSelect = (mode: ThemeMode) => {
    // Instant live visual preview; persisted when clicking Save in Settings
    setThemeMode(mode, shouldAutoPersist);
    onDirtyChange?.(true);
  };

  const handleAccentSelect = (color: AccentColor) => {
    setAccentColor(color, shouldAutoPersist);
    onDirtyChange?.(true);
  };

  const currentPreset = ACCENT_PRESETS[accentColor] || ACCENT_PRESETS.blue;
  const resolvedAccentColor =
    accentColor === 'blue' ? (darkMode ? '#8BA4D9' : '#365A9D') : currentPreset.color;
  const resolvedAccentLight =
    accentColor === 'blue' ? (darkMode ? '#1D222B' : '#EBF0F8') : currentPreset.light;

  const accentList: { id: AccentColor; name: string; hex: string; desc: string }[] = [
    {
      id: 'blue',
      name: 'Enterprise Slate Blue',
      hex: darkMode ? '#8BA4D9' : '#365A9D',
      desc: 'Default restrained accent',
    },
    { id: 'teal', name: 'Teal', hex: '#14B8A6', desc: 'Balanced cool accent' },
    { id: 'green', name: 'Forest', hex: '#22C55E', desc: 'Clear semantic green' },
    { id: 'purple', name: 'Slate Indigo', hex: '#8B5CF6', desc: 'Subtle violet accent' },
    { id: 'orange', name: 'Amber', hex: '#F97316', desc: 'Warm neutral amber' },
    { id: 'red', name: 'Crimson', hex: '#EF4444', desc: 'High-contrast accent' },
  ];

  const activeThemeLabel =
    themeMode === 'system'
      ? `System Default (${osPrefersDark ? 'Obsidian Black' : 'Pearl Platinum'})`
      : THEME_LABELS[themeMode];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Main Container */}
      <div className="p-5 sm:p-6 rounded-xl bg-[var(--bg-card)] border border-[var(--border-color)] shadow-[var(--shadow-card)] space-y-6">
        {/* Header Title */}
        <div className="border-b border-[var(--border-color)] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[var(--accent-light)] border border-[var(--border-glass-highlight)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Palette className="w-4.5 h-4.5" />
              </div>
              <span>Appearance &amp; Theme</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Select your preferred workspace theme, live OS synchronization, and interface preferences.
            </p>
          </div>
          <div className="flex items-center gap-1.5 self-start sm:self-auto px-3 py-1 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[11px] font-semibold text-[var(--text-secondary)]">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: resolvedAccentColor }}
            />
            <span>Active: {activeThemeLabel}</span>
          </div>
        </div>

        {/* 1. CHOOSE THEME — Premium Miniature UI Previews */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Interface Theme
            </label>
            <span className="text-[11px] text-[var(--text-muted)] font-medium">
              Applies instantly across all modules
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1.1 PEARL PLATINUM (LIGHT) */}
            <button
              type="button"
              aria-pressed={themeMode === 'light'}
              onClick={() => handleThemeSelect('light')}
              className={`group relative text-left rounded-2xl border p-3.5 flex flex-col justify-between transition-all duration-200 cursor-pointer overflow-hidden hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 ${
                themeMode === 'light'
                  ? 'border-[#3458CE] dark:border-[#7895F5] bg-[#E8EEFF]/45 dark:bg-[#252A38]/40 ring-2 ring-[#3458CE]/20 dark:ring-[#7895F5]/25 shadow-sm'
                  : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-glass-highlight)]'
              }`}
            >
              {/* Miniature Application Layout Preview — Pearl Platinum */}
              <div className="w-full h-32 rounded-xl bg-[#F3F5F7] border border-[#DFE3E8] overflow-hidden flex select-none mb-3 pointer-events-none transition-transform duration-200 group-hover:scale-[1.015]">
                {/* Mini Sidebar */}
                <div className="w-11 bg-[#FFFFFF] border-r border-[#DFE3E8] p-1.5 flex flex-col justify-between shrink-0">
                  <div className="space-y-1.5">
                    <div className="w-4 h-4 rounded-md bg-[#3458CE]/15 border border-[#3458CE]/30 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-xs bg-[#3458CE]" />
                    </div>
                    <div className="w-full h-2 rounded-sm bg-[#E8EEFF] border-l-2 border-[#3458CE]" />
                    <div className="w-7 h-1.5 rounded-sm bg-[#DFE3E8]" />
                    <div className="w-6 h-1.5 rounded-sm bg-[#DFE3E8]" />
                    <div className="w-7 h-1.5 rounded-sm bg-[#DFE3E8]" />
                  </div>
                  <div className="w-5 h-5 rounded-full bg-[#EDF0F4] border border-[#DFE3E8]" />
                </div>

                {/* Mini Main Area (Header + Content) */}
                <div className="flex-1 flex flex-col min-w-0">
                  {/* Mini Header */}
                  <div className="h-5 bg-[#FFFFFF] border-b border-[#DFE3E8] px-2 flex items-center justify-between shrink-0">
                    <div className="w-14 h-2 rounded-full bg-[#F3F5F7] border border-[#DFE3E8]" />
                    <div className="flex items-center gap-1">
                      <div className="w-2 h-2 rounded-full bg-[#DFE3E8]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#3458CE]" />
                    </div>
                  </div>
                  {/* Mini Content Canvas */}
                  <div className="flex-1 p-2 space-y-1.5 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <div className="w-14 h-2 rounded bg-[#18181B]" />
                      <div className="w-8 h-2 rounded-full bg-[#E8EEFF]" />
                    </div>
                    {/* Mini KPI Cards */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="p-1.5 rounded-md bg-[#FFFFFF] border border-[#DFE3E8]">
                        <div className="w-5 h-1 rounded bg-[#64748B]/50" />
                        <div className="w-6 h-2 rounded bg-[#18181B] mt-1" />
                      </div>
                      <div className="p-1.5 rounded-md bg-[#FFFFFF] border border-[#DFE3E8]">
                        <div className="w-5 h-1 rounded bg-[#64748B]/50" />
                        <div className="w-6 h-2 rounded bg-[#15803D] mt-1" />
                      </div>
                      <div className="p-1.5 rounded-md bg-[#FFFFFF] border border-[#DFE3E8]">
                        <div className="w-5 h-1 rounded bg-[#64748B]/50" />
                        <div className="w-6 h-2 rounded bg-[#B45309] mt-1" />
                      </div>
                    </div>
                    {/* Mini Table/List Card */}
                    <div className="p-1.5 rounded-md bg-[#FFFFFF] border border-[#DFE3E8] space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="w-16 h-1.5 rounded bg-[#18181B]/80" />
                        <div className="w-4 h-1.5 rounded-full bg-[#15803D]/25" />
                      </div>
                      <div className="w-full h-1.5 rounded bg-[#F8F9FB] border border-[#DFE3E8]/60" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Label & Checkmark */}
              <div className="flex items-center justify-between gap-2 pt-0.5 w-full">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                      themeMode === 'light'
                        ? 'bg-[#E8EEFF] border-[#3458CE]/30 text-[#3458CE]'
                        : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Sun className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                      Pearl Platinum
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)] block truncate">
                      Clean platinum &amp; pearl surfaces
                    </span>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                    themeMode === 'light'
                      ? 'bg-[#3458CE] dark:bg-[#7895F5] text-white'
                      : 'border border-[var(--border-color)] bg-[var(--bg-card)]'
                  }`}
                >
                  {themeMode === 'light' && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </div>
            </button>

            {/* 1.2 OBSIDIAN BLACK (DARK) */}
            <button
              type="button"
              aria-pressed={themeMode === 'dark'}
              onClick={() => handleThemeSelect('dark')}
              className={`group relative text-left rounded-2xl border p-3.5 flex flex-col justify-between transition-all duration-200 cursor-pointer overflow-hidden hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 ${
                themeMode === 'dark'
                  ? 'border-[#3458CE] dark:border-[#7895F5] bg-[#E8EEFF]/45 dark:bg-[#252A38]/40 ring-2 ring-[#3458CE]/20 dark:ring-[#7895F5]/25 shadow-sm'
                  : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-glass-highlight)]'
              }`}
            >
              {/* Miniature Application Layout Preview — Obsidian Black */}
              <div className="w-full h-32 rounded-xl bg-[#0A0A0B] border border-[#29292D] overflow-hidden flex select-none mb-3 pointer-events-none transition-transform duration-200 group-hover:scale-[1.015]">
                {/* Mini Sidebar */}
                <div className="w-11 bg-[#111113] border-r border-[#29292D] p-1.5 flex flex-col justify-between shrink-0">
                  <div className="space-y-1.5">
                    <div className="w-4 h-4 rounded-md bg-[#252A38] border border-[#7895F5]/30 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-xs bg-[#7895F5]" />
                    </div>
                    <div className="w-full h-2 rounded-sm bg-[#252A38] border-l-2 border-[#7895F5]" />
                    <div className="w-7 h-1.5 rounded-sm bg-[#29292D]" />
                    <div className="w-6 h-1.5 rounded-sm bg-[#29292D]" />
                    <div className="w-7 h-1.5 rounded-sm bg-[#29292D]" />
                  </div>
                  <div className="w-5 h-5 rounded-full bg-[#202024] border border-[#29292D]" />
                </div>

                {/* Mini Main Area (Header + Content) */}
                <div className="flex-1 flex flex-col min-w-0">
                  {/* Mini Header */}
                  <div className="h-5 bg-[#141416] border-b border-[#29292D] px-2 flex items-center justify-between shrink-0">
                    <div className="w-14 h-2 rounded-full bg-[#202024] border border-[#29292D]" />
                    <div className="flex items-center gap-1">
                      <div className="w-2 h-2 rounded-full bg-[#29292D]" />
                      <div className="w-2.5 h-2.5 rounded-full bg-[#7895F5]" />
                    </div>
                  </div>
                  {/* Mini Content Canvas */}
                  <div className="flex-1 p-2 space-y-1.5 overflow-hidden">
                    <div className="flex items-center justify-between">
                      <div className="w-14 h-2 rounded bg-[#F5F5F5]" />
                      <div className="w-8 h-2 rounded-full bg-[#252A38]" />
                    </div>
                    {/* Mini KPI Cards */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="p-1.5 rounded-md bg-[#18181B] border border-[#29292D]">
                        <div className="w-5 h-1 rounded bg-[#85858F]" />
                        <div className="w-6 h-2 rounded bg-[#F5F5F5] mt-1" />
                      </div>
                      <div className="p-1.5 rounded-md bg-[#18181B] border border-[#29292D]">
                        <div className="w-5 h-1 rounded bg-[#85858F]" />
                        <div className="w-6 h-2 rounded bg-[#34D399] mt-1" />
                      </div>
                      <div className="p-1.5 rounded-md bg-[#18181B] border border-[#29292D]">
                        <div className="w-5 h-1 rounded bg-[#85858F]" />
                        <div className="w-6 h-2 rounded bg-[#FBBF24] mt-1" />
                      </div>
                    </div>
                    {/* Mini Table/List Card */}
                    <div className="p-1.5 rounded-md bg-[#18181B] border border-[#29292D] space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="w-16 h-1.5 rounded bg-[#A1A1AA]" />
                        <div className="w-4 h-1.5 rounded-full bg-[#34D399]/30" />
                      </div>
                      <div className="w-full h-1.5 rounded bg-[#202024] border border-[#29292D]" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Label & Checkmark */}
              <div className="flex items-center justify-between gap-2 pt-0.5 w-full">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                      themeMode === 'dark'
                        ? 'bg-[#252A38] border-[#7895F5]/40 text-[#7895F5]'
                        : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Moon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                      Obsidian Black
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)] block truncate">
                      Deep black &amp; charcoal layers
                    </span>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                    themeMode === 'dark'
                      ? 'bg-[#3458CE] dark:bg-[#7895F5] text-white'
                      : 'border border-[var(--border-color)] bg-[var(--bg-card)]'
                  }`}
                >
                  {themeMode === 'dark' && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </div>
            </button>

            {/* 1.3 SYSTEM DEFAULT (SPLIT LIGHT / DARK) */}
            <button
              type="button"
              aria-pressed={themeMode === 'system'}
              onClick={() => handleThemeSelect('system')}
              className={`group relative text-left rounded-2xl border p-3.5 flex flex-col justify-between transition-all duration-200 cursor-pointer overflow-hidden hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 ${
                themeMode === 'system'
                  ? 'border-[#3458CE] dark:border-[#7895F5] bg-[#E8EEFF]/45 dark:bg-[#252A38]/40 ring-2 ring-[#3458CE]/20 dark:ring-[#7895F5]/25 shadow-sm'
                  : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-glass-highlight)]'
              }`}
            >
              {/* Miniature Application Layout Preview — Split Pearl & Obsidian */}
              <div className="w-full h-32 rounded-xl border border-[var(--border-color)] overflow-hidden flex select-none mb-3 pointer-events-none transition-transform duration-200 group-hover:scale-[1.015]">
                {/* Left Half: Pearl Platinum */}
                <div className="w-1/2 bg-[#F3F5F7] border-r border-[#DFE3E8] flex">
                  <div className="w-8 bg-[#FFFFFF] border-r border-[#DFE3E8] p-1 space-y-1.5 shrink-0">
                    <div className="w-3.5 h-3.5 rounded bg-[#3458CE]" />
                    <div className="w-full h-1.5 rounded-sm bg-[#E8EEFF]" />
                    <div className="w-4 h-1 rounded-sm bg-[#DFE3E8]" />
                    <div className="w-3.5 h-1 rounded-sm bg-[#DFE3E8]" />
                  </div>
                  <div className="flex-1 flex flex-col">
                    <div className="h-5 bg-[#FFFFFF] border-b border-[#DFE3E8] px-1.5 flex items-center">
                      <div className="w-8 h-1.5 rounded-full bg-[#DFE3E8]" />
                    </div>
                    <div className="flex-1 p-1.5 space-y-1.5">
                      <div className="w-10 h-1.5 rounded bg-[#18181B]" />
                      <div className="p-1.5 rounded bg-[#FFFFFF] border border-[#DFE3E8] space-y-1">
                        <div className="w-6 h-1 rounded bg-[#64748B]/50" />
                        <div className="w-8 h-1.5 rounded bg-[#3458CE]" />
                      </div>
                      <div className="p-1.5 rounded bg-[#FFFFFF] border border-[#DFE3E8]">
                        <div className="w-9 h-1 rounded bg-[#18181B]/70" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Half: Obsidian Black */}
                <div className="w-1/2 bg-[#0A0A0B] flex">
                  <div className="flex-1 flex flex-col">
                    <div className="h-5 bg-[#141416] border-b border-[#29292D] px-1.5 flex items-center justify-end">
                      <div className="w-2.5 h-2.5 rounded-full bg-[#7895F5]" />
                    </div>
                    <div className="flex-1 p-1.5 space-y-1.5">
                      <div className="w-10 h-1.5 rounded bg-[#F5F5F5]" />
                      <div className="p-1.5 rounded bg-[#18181B] border border-[#29292D] space-y-1">
                        <div className="w-6 h-1 rounded bg-[#85858F]" />
                        <div className="w-8 h-1.5 rounded bg-[#34D399]" />
                      </div>
                      <div className="p-1.5 rounded bg-[#202024] border border-[#29292D]">
                        <div className="w-9 h-1 rounded bg-[#A1A1AA]" />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Label & Checkmark */}
              <div className="flex items-center justify-between gap-2 pt-0.5 w-full">
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                      themeMode === 'system'
                        ? 'bg-[var(--accent-light)] border-[var(--border-glass-highlight)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-card)] border-[var(--border-color)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <Monitor className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-[var(--text-primary)] block truncate">
                      System Default
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)] block truncate">
                      Follows OS ({osPrefersDark ? 'Obsidian' : 'Pearl'})
                    </span>
                  </div>
                </div>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-all ${
                    themeMode === 'system'
                      ? 'bg-[#3458CE] dark:bg-[#7895F5] text-white'
                      : 'border border-[var(--border-color)] bg-[var(--bg-card)]'
                  }`}
                >
                  {themeMode === 'system' && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 2. ACCENT COLOR PALETTE */}
        <div className="pt-4 border-t border-[var(--border-color)] space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Accent Color Palette
            </label>
            <span className="text-[11px] text-[var(--text-muted)] font-medium">
              Selected:{' '}
              <strong className="text-[var(--text-primary)] capitalize">
                {accentList.find((a) => a.id === accentColor)?.name || 'Enterprise Blue'}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {accentList.map((item) => {
              const isSelected = accentColor === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleAccentSelect(item.id)}
                  className={`p-3 rounded-2xl border text-left transition-all duration-150 flex flex-col items-center text-center gap-2 cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--bg-active-nav)]/60 shadow-xs'
                      : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <div className="relative">
                    <span
                      className="w-7 h-7 rounded-full block shadow-xs transition-transform hover:scale-110"
                      style={{ backgroundColor: item.hex }}
                    />
                    {isSelected && (
                      <span className="absolute inset-0 rounded-full flex items-center justify-center text-white ring-2 ring-[var(--bg-card)]">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-xs font-bold text-[var(--text-primary)] block">
                      {item.name}
                    </span>
                    <span className="text-[10px] text-[var(--text-muted)] block leading-tight mt-0.5">
                      {item.desc}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. INTERFACE CONFIGURATION & LIVE COMPONENT PREVIEW */}
        <div className="pt-4 border-t border-[var(--border-color)] grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Toggles */}
          <div className="lg:col-span-6 space-y-4">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] block">
              Interface Configuration
            </label>

            <div className="space-y-3">
              {/* Toggle 1: Surface Translucency */}
              <div className="p-3.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent-light)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-[var(--text-primary)] block">
                      Header Blur &amp; Depth
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] block">
                      Enable subtle translucency on sticky headers
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={glassEffects}
                  aria-label="Toggle header blur"
                  onClick={() => handleToggleGlass(!glassEffects)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                    glassEffects ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow-xs transform transition-transform ${
                      glassEffects ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Toggle 2: Live Sync Beacon */}
              <div className="p-3.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--status-success-bg)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-[var(--text-primary)] block">
                      Live Sync Beacon
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] block">
                      Show pulsing real-time sync indicators
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={livePulse}
                  aria-label="Toggle live sync beacon"
                  onClick={() => handleTogglePulse(!livePulse)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                    livePulse ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow-xs transform transition-transform ${
                      livePulse ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Toggle 3: Compact Mode */}
              <div className="p-3.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[var(--accent-light)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                    <Sliders className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-[var(--text-primary)] block">
                      Compact Interface Spacing
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] block">
                      Higher information density on desktop
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={compactMode}
                  aria-label="Toggle compact interface spacing"
                  onClick={() => handleToggleCompact(!compactMode)}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center ${
                    compactMode ? 'bg-[var(--accent-primary)]' : 'bg-[var(--border-color)]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full bg-white shadow-xs transform transition-transform ${
                      compactMode ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Interactive Component Preview Card */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)] flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                <span>Live Component Preview</span>
              </label>
              <span className="text-[10px] text-[var(--text-muted)]">Updates instantly</span>
            </div>

            {/* Dynamic Preview Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-color)] shadow-[var(--shadow-card)] space-y-3.5">
              {/* Card Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-white"
                    style={{ backgroundColor: resolvedAccentColor }}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      Project Alpha Pipeline
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] font-mono">
                      Workspace: PMS-2026
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[var(--status-error-bg)] text-[var(--status-error)] border border-[var(--status-error)]/25">
                  High Priority
                </span>
              </div>

              {/* Sample Task Title */}
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  Sprint Delivery &amp; Architecture Modernization
                </p>
                <div className="flex items-center gap-2 mt-2">
                  <span
                    className="px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors"
                    style={{
                      backgroundColor: resolvedAccentLight,
                      color: resolvedAccentColor,
                      borderColor: `${resolvedAccentColor}40`,
                    }}
                  >
                    In Progress
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">Due in 3 days</span>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                  <span>Sprint Completion</span>
                  <span style={{ color: resolvedAccentColor }}>75% • 12/16 Steps</span>
                </div>
                <div className="w-full h-2 rounded-full bg-[var(--bg-main)] border border-[var(--border-color)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: '75%',
                      backgroundColor: resolvedAccentColor,
                    }}
                  />
                </div>
              </div>

              {/* Sample Action Buttons */}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-1.5 shadow-xs transition-all"
                  style={{ backgroundColor: 'var(--accent-solid)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Task</span>
                </button>
                <button
                  type="button"
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center gap-1.5 hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Discussion</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
