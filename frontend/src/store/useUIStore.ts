import { create } from 'zustand';
import {
  TapSoundId,
  VALID_TAP_SOUNDS,
  DEFAULT_TAP_SOUND,
  DEFAULT_SOUND_VOLUME,
  DEFAULT_HAPTIC_FEEDBACK,
  stopAllInteractionSounds,
} from '../services/soundManager';

export type { TapSoundId };

export type AccentColor = 'blue' | 'purple' | 'green' | 'orange' | 'red' | 'teal';
export type ThemeMode = 'light' | 'dark' | 'system';

export const ACCENT_PRESETS: Record<AccentColor, { color: string; hover: string; light: string; gradient: string; glow: string }> = {
  blue: {
    color: '#3458CE',
    hover: '#2947B0',
    light: '#E8EEFF',
    gradient: 'linear-gradient(135deg, #3458CE, #2947B0)',
    glow: 'rgba(52, 88, 206, 0.22)'
  },
  purple: {
    color: '#8B5CF6',
    hover: '#7C3AED',
    light: 'rgba(139, 92, 246, 0.15)',
    gradient: 'linear-gradient(135deg, #8B5CF6, #6366F1)',
    glow: 'rgba(139, 92, 246, 0.35)'
  },
  green: {
    color: '#22C55E',
    hover: '#16A34A',
    light: 'rgba(34, 197, 94, 0.15)',
    gradient: 'linear-gradient(135deg, #22C55E, #10B981)',
    glow: 'rgba(34, 197, 94, 0.35)'
  },
  orange: {
    color: '#F97316',
    hover: '#EA580C',
    light: 'rgba(249, 115, 22, 0.15)',
    gradient: 'linear-gradient(135deg, #F97316, #F59E0B)',
    glow: 'rgba(249, 115, 22, 0.35)'
  },
  red: {
    color: '#EF4444',
    hover: '#DC2626',
    light: 'rgba(239, 68, 68, 0.15)',
    gradient: 'linear-gradient(135deg, #EF4444, #F43F5E)',
    glow: 'rgba(239, 68, 68, 0.35)'
  },
  teal: {
    color: '#14B8A6',
    hover: '#0D9488',
    light: 'rgba(20, 184, 166, 0.15)',
    gradient: 'linear-gradient(135deg, #14B8A6, #06B6D4)',
    glow: 'rgba(20, 184, 166, 0.35)'
  },
};

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastNotification {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
}

interface DashboardPrefs {
  showWidgets: boolean;
  showStats: boolean;
  showRecentActivity: boolean;
  landingPage: string;
}

export interface AppearanceSnapshot {
  themeMode: ThemeMode;
  accentColor: AccentColor;
  glassEffects: boolean;
  livePulse: boolean;
  compactMode: boolean;
  tapSound: TapSoundId;
  soundVolume: number;
  hapticFeedback: boolean;
}

interface UIState {
  sidebarExpanded: boolean;
  darkMode: boolean;
  themeMode: ThemeMode;
  accentColor: AccentColor;
  dashboardPrefs: DashboardPrefs;
  activeLanguage: string;
  voiceOverlayOpen: boolean;
  pomodoroTimerOpen: boolean;
  activeView: string;
  selectedProjectId: number | null;
  projectModalOpen: boolean;
  taskModalOpen: boolean;
  preselectedStatus: string | null;
  isTaskEditMode: boolean;
  editingTask: any | null;
  chatContactId: string | number | null;
  toast: ToastNotification | null;
  showToast: (message: string, type?: ToastType, duration?: number) => void;
  hideToast: () => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;
  setThemeMode: (mode: ThemeMode, persist?: boolean, options?: { skipRemoteSync?: boolean }) => void;
  setAccentColor: (color: AccentColor, persist?: boolean) => void;
  setDashboardPrefs: (prefs: Partial<DashboardPrefs>) => void;
  initTheme: () => void;
  setLanguage: (lang: string) => void;
  setVoiceOverlay: (isOpen: boolean) => void;
  setPomodoroTimer: (isOpen: boolean) => void;
  setView: (view: string, projectId?: number | null) => void;
  setProjectModalOpen: (isOpen: boolean) => void;
  setTaskModalOpen: (isOpen: boolean, status?: string | null, isEdit?: boolean, task?: any | null) => void;
  setChatContactId: (id: string | number | null) => void;
  glassEffects: boolean;
  livePulse: boolean;
  compactMode: boolean;
  tapSound: TapSoundId;
  soundVolume: number;
  hapticFeedback: boolean;
  savedAppearance: AppearanceSnapshot;
  setGlassEffects: (enabled: boolean, persist?: boolean) => void;
  setLivePulse: (enabled: boolean, persist?: boolean) => void;
  setCompactMode: (enabled: boolean, persist?: boolean) => void;
  setTapSound: (sound: TapSoundId, persist?: boolean, options?: { skipRemoteSync?: boolean }) => void;
  setSoundVolume: (volume: number, persist?: boolean, options?: { skipRemoteSync?: boolean }) => void;
  setHapticFeedback: (enabled: boolean, persist?: boolean, options?: { skipRemoteSync?: boolean }) => void;
  commitAppearance: (options?: { skipRemoteSync?: boolean }) => void;
  discardAppearance: () => void;
  signOutModalOpen: boolean;
  setSignOutModalOpen: (isOpen: boolean) => void;
  loginSplashActive: boolean;
  loginSplashExiting: boolean;
  startLoginSplash: () => void;
  finishLoginSplash: () => Promise<void>;
  cancelLoginSplash: () => void;
}

export const applyInterfaceStyles = (glass: boolean, pulse: boolean, compact: boolean) => {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  // 1. Glass effects
  if (!glass) {
    root.classList.add('disable-glass');
    root.setAttribute('data-glass', 'false');
    root.style.setProperty('--blur-glass', '0px');
  } else {
    root.classList.remove('disable-glass');
    root.removeAttribute('data-glass');
    root.style.removeProperty('--blur-glass');
  }

  // 2. Live sync pulse beacon
  if (!pulse) {
    root.classList.add('disable-pulse');
    root.setAttribute('data-pulse', 'false');
  } else {
    root.classList.remove('disable-pulse');
    root.removeAttribute('data-pulse');
  }

  // 3. Compact interface spacing density
  if (compact) {
    root.setAttribute('data-density', 'compact');
    root.classList.add('compact-density');
    root.style.setProperty('--density-padding', '0.5rem');
    root.style.setProperty('--density-scale', '0.94');
  } else {
    root.removeAttribute('data-density');
    root.classList.remove('compact-density');
    root.style.removeProperty('--density-padding');
    root.style.removeProperty('--density-scale');
  }
};

export const resolveIsDarkMode = (mode: ThemeMode): boolean => {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
};

const applyAccentStyles = (accent: AccentColor, isDark = false) => {
  const preset = ACCENT_PRESETS[accent] || ACCENT_PRESETS.blue;
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    // Human-crafted Obsidian Black (#8BA4D9) & Pearl Platinum (#365A9D) tokens
    const effectiveColor = accent === 'blue' ? (isDark ? '#8BA4D9' : '#365A9D') : preset.color;
    const effectiveHover = accent === 'blue' ? (isDark ? '#7894CF' : '#2C4B84') : preset.hover;
    const effectiveSolid =
      accent === 'blue'
        ? isDark
          ? '#2D5299'
          : '#365A9D'
        : accent === 'purple'
        ? '#6D28D9'
        : accent === 'green'
        ? '#15803D'
        : accent === 'orange'
        ? '#B45309'
        : accent === 'red'
        ? '#B91C1C'
        : accent === 'teal'
        ? '#0F766E'
        : preset.color;
    const effectiveSolidHover =
      accent === 'blue'
        ? isDark
          ? '#3962B3'
          : '#2C4B84'
        : effectiveSolid;
    const effectiveLight = accent === 'blue' ? (isDark ? '#1D222B' : '#EBF0F8') : preset.light;
    const effectiveGradient =
      accent === 'blue'
        ? isDark
          ? 'linear-gradient(135deg, #8BA4D9, #718CC7)'
          : 'linear-gradient(135deg, #365A9D, #2C4B84)'
        : preset.gradient;
    const effectiveGlow =
      accent === 'blue'
        ? isDark
          ? 'rgba(139, 164, 217, 0.16)'
          : 'rgba(54, 90, 157, 0.14)'
        : preset.glow;

    root.style.setProperty('--accent-primary', effectiveColor);
    root.style.setProperty('--accent-color', effectiveColor);
    root.style.setProperty('--accent-hover', effectiveHover);
    root.style.setProperty('--accent-solid', effectiveSolid);
    root.style.setProperty('--accent-solid-hover', effectiveSolidHover);
    root.style.setProperty('--accent-light', effectiveLight);
    root.style.setProperty('--accent-gradient', effectiveGradient);
    root.style.setProperty('--accent-glow', effectiveGlow);
    root.style.setProperty('--primary', effectiveColor);
    root.style.setProperty('--primary-hover', effectiveHover);
    root.style.setProperty('--primary-light', effectiveLight);
    root.style.setProperty('--border-focus', effectiveColor);

    // Override Tailwind v4 / standard CSS color variables dynamically with WCAG AA button contrast
    root.style.setProperty('--color-blue-500', effectiveColor);
    root.style.setProperty('--color-blue-600', effectiveSolid);
    root.style.setProperty('--color-indigo-600', effectiveSolid);
  }
};

const applyThemeToDocument = (mode: ThemeMode, accent: AccentColor) => {
  if (typeof document === 'undefined') return;
  const isDark = resolveIsDarkMode(mode);
  const root = document.documentElement;

  if (isDark) {
    root.classList.add('dark');
    root.setAttribute('data-theme', 'obsidian');
    root.style.backgroundColor = '#0C0D0E';
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.setAttribute('data-theme', 'pearl');
    root.style.backgroundColor = '#F4F5F6';
    root.style.colorScheme = 'light';
  }
  root.setAttribute('data-theme-mode', mode);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDark ? '#0C0D0E' : '#F4F5F6');
  }

  applyAccentStyles(accent, isDark);
};

const readStoredThemeMode = (): ThemeMode => {
  if (typeof localStorage === 'undefined') return 'light';
  const raw = localStorage.getItem('themeMode') || localStorage.getItem('theme');
  if (raw === 'dark' || raw === 'light' || raw === 'system') return raw;
  return 'light'; // Pearl Platinum default for new users
};

const readStoredTapSound = (): TapSoundId => {
  if (typeof localStorage === 'undefined') return DEFAULT_TAP_SOUND;
  const raw = localStorage.getItem('pms_tap_sound') as TapSoundId | null;
  return raw && VALID_TAP_SOUNDS.has(raw) ? raw : DEFAULT_TAP_SOUND;
};

const readStoredSoundVolume = (): number => {
  if (typeof localStorage === 'undefined') return DEFAULT_SOUND_VOLUME;
  const raw = localStorage.getItem('pms_sound_volume');
  if (raw === null) return DEFAULT_SOUND_VOLUME;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.min(100, Math.round(parsed))) : DEFAULT_SOUND_VOLUME;
};

const readStoredHapticFeedback = (): boolean => {
  if (typeof localStorage === 'undefined') return DEFAULT_HAPTIC_FEEDBACK;
  return localStorage.getItem('pms_haptic_feedback') === 'true';
};

const getInitialView = (): string => {
  if (typeof window !== 'undefined') {
    let path = window.location.pathname;
    if (window.location.hash && window.location.hash.startsWith('#/')) {
      path = window.location.hash.substring(1); // e.g. "/step-verification"
    }
    const cleanPath = path.split('?')[0];
    const pathMap: Record<string, string> = {
      '/dashboard': 'dashboard',
      '/admin/dashboard': 'dashboard',
      '/team-lead/dashboard': 'dashboard',
      '/employee/dashboard': 'dashboard',
      '/projects': 'projects',
      '/my-projects': 'my-projects',
      '/tasks': 'tasks',
      '/my-tasks': 'my-tasks',
      '/boards': 'boards',
      '/calendar': 'calendar',
      '/timeline': 'timeline',
      '/time-tracking': 'time-tracking',
      '/teams': 'teams',
      '/messages': 'messages',
      '/reports': 'reports',
      '/settings': 'settings',
      '/profile': 'profile',
      '/documents': 'documents',
      '/users': 'users',
      '/roles': 'roles',
      '/organization': 'organization',
      '/audit-logs': 'audit-logs',
      '/workspace-activity': 'workspace-activity',
      '/team-tracking': 'team-tracking',
      '/step-verification': 'step-verification',
      '/reviews': 'reviews',
      '/performance': 'performance',
    };
    return pathMap[cleanPath] || 'dashboard';
  }
  return 'dashboard';
};

export const useUIStore = create<UIState>((set, get) => ({
  sidebarExpanded: typeof localStorage !== 'undefined' ? localStorage.getItem('sidebarExpanded') !== 'false' : true,
  darkMode: resolveIsDarkMode(readStoredThemeMode()),
  themeMode: readStoredThemeMode(),
  accentColor: (typeof localStorage !== 'undefined' ? (localStorage.getItem('accentColor') as AccentColor) || 'blue' : 'blue'),
  dashboardPrefs: {
    showWidgets: true,
    showStats: true,
    showRecentActivity: true,
    landingPage: 'dashboard',
  },
  activeLanguage: 'EN',
  voiceOverlayOpen: false,
  pomodoroTimerOpen: false,
  activeView: getInitialView(),
  selectedProjectId: null,
  projectModalOpen: false,
  taskModalOpen: false,
  preselectedStatus: null,
  isTaskEditMode: false,
  editingTask: null,
  chatContactId: null,

  toggleSidebar: () => {
    const nextState = !get().sidebarExpanded;
    set({ sidebarExpanded: nextState });
    localStorage.setItem('sidebarExpanded', String(nextState));
  },

  toggleTheme: () => {
    const nextDark = !get().darkMode;
    const nextMode: ThemeMode = nextDark ? 'dark' : 'light';
    get().setThemeMode(nextMode, true);
  },

  setThemeMode: (mode: ThemeMode, persist = true, options?: { skipRemoteSync?: boolean }) => {
    const isDark = resolveIsDarkMode(mode);
    set({ themeMode: mode, darkMode: isDark });
    applyThemeToDocument(mode, get().accentColor);
    if (persist) {
      get().commitAppearance(options);
    }
  },

  glassEffects: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_glass_effects') !== 'false' : true,
  livePulse: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_live_pulse') !== 'false' : true,
  compactMode: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_compact_mode') === 'true' : false,
  tapSound: readStoredTapSound(),
  soundVolume: readStoredSoundVolume(),
  hapticFeedback: readStoredHapticFeedback(),

  savedAppearance: {
    themeMode: readStoredThemeMode(),
    accentColor: (typeof localStorage !== 'undefined' ? localStorage.getItem('accentColor') || 'blue' : 'blue') as AccentColor,
    glassEffects: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_glass_effects') !== 'false' : true,
    livePulse: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_live_pulse') !== 'false' : true,
    compactMode: typeof localStorage !== 'undefined' ? localStorage.getItem('pms_compact_mode') === 'true' : false,
    tapSound: readStoredTapSound(),
    soundVolume: readStoredSoundVolume(),
    hapticFeedback: readStoredHapticFeedback(),
  },

  setGlassEffects: (enabled: boolean, persist = false) => {
    set({ glassEffects: enabled });
    applyInterfaceStyles(enabled, get().livePulse, get().compactMode);
    if (persist) {
      get().commitAppearance();
    }
  },

  setLivePulse: (enabled: boolean, persist = false) => {
    set({ livePulse: enabled });
    applyInterfaceStyles(get().glassEffects, enabled, get().compactMode);
    if (persist) {
      get().commitAppearance();
    }
  },

  setCompactMode: (enabled: boolean, persist = false) => {
    set({ compactMode: enabled });
    applyInterfaceStyles(get().glassEffects, get().livePulse, enabled);
    if (persist) {
      get().commitAppearance();
    }
  },

  setAccentColor: (color: AccentColor, persist = false) => {
    set({ accentColor: color });
    applyAccentStyles(color, get().darkMode);
    if (persist) {
      get().commitAppearance();
    }
  },

  setTapSound: (sound: TapSoundId, persist = true, options?: { skipRemoteSync?: boolean }) => {
    const safeSound = VALID_TAP_SOUNDS.has(sound) ? sound : DEFAULT_TAP_SOUND;
    if (safeSound === 'none') {
      stopAllInteractionSounds();
    }
    set({ tapSound: safeSound });
    if (persist) {
      get().commitAppearance(options);
    }
  },

  setSoundVolume: (volume: number, persist = true, options?: { skipRemoteSync?: boolean }) => {
    const clamped = Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : DEFAULT_SOUND_VOLUME;
    if (clamped <= 0) {
      stopAllInteractionSounds();
    }
    set({ soundVolume: clamped });
    if (persist) {
      get().commitAppearance(options);
    }
  },

  setHapticFeedback: (enabled: boolean, persist = true, options?: { skipRemoteSync?: boolean }) => {
    set({ hapticFeedback: Boolean(enabled) });
    if (persist) {
      get().commitAppearance(options);
    }
  },

  commitAppearance: (options?: { skipRemoteSync?: boolean }) => {
    const { themeMode, darkMode, accentColor, glassEffects, livePulse, compactMode, tapSound, soundVolume, hapticFeedback } = get();
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('themeMode', themeMode);
      localStorage.setItem('theme', darkMode ? 'dark' : 'light');
      localStorage.setItem('accentColor', accentColor);
      localStorage.setItem('pms_glass_effects', String(glassEffects));
      localStorage.setItem('pms_live_pulse', String(livePulse));
      localStorage.setItem('pms_compact_mode', String(compactMode));
      localStorage.setItem('pms_tap_sound', tapSound);
      localStorage.setItem('pms_sound_volume', String(soundVolume));
      localStorage.setItem('pms_haptic_feedback', String(hapticFeedback));
    }
    set({
      savedAppearance: {
        themeMode,
        accentColor,
        glassEffects,
        livePulse,
        compactMode,
        tapSound,
        soundVolume,
        hapticFeedback,
      },
    });
    if (!options?.skipRemoteSync && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('pms-theme-persisted', {
          detail: { themeMode, tapSound, soundVolume, hapticFeedback },
        })
      );
    }
  },

  discardAppearance: () => {
    const { savedAppearance } = get();
    const isDark = resolveIsDarkMode(savedAppearance.themeMode);
    if (savedAppearance.tapSound === 'none' || savedAppearance.soundVolume <= 0) {
      stopAllInteractionSounds();
    }

    set({
      themeMode: savedAppearance.themeMode,
      darkMode: isDark,
      accentColor: savedAppearance.accentColor,
      glassEffects: savedAppearance.glassEffects,
      livePulse: savedAppearance.livePulse,
      compactMode: savedAppearance.compactMode,
      tapSound: savedAppearance.tapSound,
      soundVolume: savedAppearance.soundVolume,
      hapticFeedback: savedAppearance.hapticFeedback,
    });

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('themeMode', savedAppearance.themeMode);
      localStorage.setItem('theme', isDark ? 'dark' : 'light');
      localStorage.setItem('accentColor', savedAppearance.accentColor);
      localStorage.setItem('pms_glass_effects', String(savedAppearance.glassEffects));
      localStorage.setItem('pms_live_pulse', String(savedAppearance.livePulse));
      localStorage.setItem('pms_compact_mode', String(savedAppearance.compactMode));
      localStorage.setItem('pms_tap_sound', savedAppearance.tapSound);
      localStorage.setItem('pms_sound_volume', String(savedAppearance.soundVolume));
      localStorage.setItem('pms_haptic_feedback', String(savedAppearance.hapticFeedback));
    }

    applyThemeToDocument(savedAppearance.themeMode, savedAppearance.accentColor);
    applyInterfaceStyles(savedAppearance.glassEffects, savedAppearance.livePulse, savedAppearance.compactMode);
  },

  setDashboardPrefs: (prefs: Partial<DashboardPrefs>) => {
    const updated = { ...get().dashboardPrefs, ...prefs };
    set({ dashboardPrefs: updated });
    localStorage.setItem('dashboardPrefs', JSON.stringify(updated));
  },

  initTheme: () => {
    const savedMode = readStoredThemeMode();
    const savedAccent = (localStorage.getItem('accentColor') || 'blue') as AccentColor;
    const savedGlass = localStorage.getItem('pms_glass_effects') !== 'false';
    const savedPulse = localStorage.getItem('pms_live_pulse') !== 'false';
    const savedCompact = localStorage.getItem('pms_compact_mode') === 'true';
    const savedSound = readStoredTapSound();
    const savedVolume = readStoredSoundVolume();
    const savedHaptic = readStoredHapticFeedback();
    const savedPrefs = localStorage.getItem('dashboardPrefs');

    const isDark = resolveIsDarkMode(savedMode);

    const snapshot: AppearanceSnapshot = {
      themeMode: savedMode,
      accentColor: savedAccent,
      glassEffects: savedGlass,
      livePulse: savedPulse,
      compactMode: savedCompact,
      tapSound: savedSound,
      soundVolume: savedVolume,
      hapticFeedback: savedHaptic,
    };

    set({
      savedAppearance: snapshot,
      themeMode: savedMode,
      darkMode: isDark,
      accentColor: savedAccent,
      glassEffects: savedGlass,
      livePulse: savedPulse,
      compactMode: savedCompact,
      tapSound: savedSound,
      soundVolume: savedVolume,
      hapticFeedback: savedHaptic,
      dashboardPrefs: savedPrefs ? JSON.parse(savedPrefs) : get().dashboardPrefs,
    });

    applyThemeToDocument(savedMode, savedAccent);
    applyInterfaceStyles(savedGlass, savedPulse, savedCompact);
  },

  setLanguage: (lang) => set({ activeLanguage: lang }),
  setVoiceOverlay: (isOpen) => set({ voiceOverlayOpen: isOpen }),
  setPomodoroTimer: (isOpen) => set({ pomodoroTimerOpen: isOpen }),
  setView: (view, projectId = null) => set({ activeView: view, selectedProjectId: projectId }),
  setProjectModalOpen: (isOpen) => set({ projectModalOpen: isOpen }),
  setTaskModalOpen: (isOpen, status = null, isEdit = false, task = null) => set({ 
    taskModalOpen: isOpen, 
    preselectedStatus: status, 
    isTaskEditMode: isEdit, 
    editingTask: task 
  }),
  setChatContactId: (id) => set({ chatContactId: id }),
  signOutModalOpen: false,
  setSignOutModalOpen: (isOpen) => set({ signOutModalOpen: isOpen }),
  loginSplashActive: false,
  loginSplashExiting: false,
  startLoginSplash: () => set({ loginSplashActive: true, loginSplashExiting: false }),
  finishLoginSplash: async () => {
    set({ loginSplashExiting: true });
    await new Promise((r) => setTimeout(r, 450));
    set({ loginSplashActive: false, loginSplashExiting: false });
  },
  cancelLoginSplash: () => set({ loginSplashActive: false, loginSplashExiting: false }),
  toast: null,
  showToast: (message: string, type: ToastType = 'success', duration = 3500) => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 6);
    set({ toast: { id, message, type, duration } });
  },
  hideToast: () => set({ toast: null })
}));

// Listen for global custom events and OS color-scheme changes
if (typeof window !== 'undefined') {
  window.addEventListener('app-toast', (e: any) => {
    const { message, type, duration } = e.detail || {};
    if (message) {
      useUIStore.getState().showToast(message, type || 'success', duration);
    }
  });

  if (typeof window.matchMedia === 'function') {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = () => {
      const state = useUIStore.getState();
      if (state.themeMode === 'system') {
        const isDark = resolveIsDarkMode('system');
        useUIStore.setState({ darkMode: isDark });
        applyThemeToDocument('system', state.accentColor);
      }
    };
    mediaQuery.addEventListener('change', handleSystemThemeChange);
  }
}
