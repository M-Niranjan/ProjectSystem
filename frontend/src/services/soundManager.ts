/**
 * Centralized, zero-dependency Web Audio API & Haptics Feedback Manager.
 * Lazy-initializes a single AudioContext strictly after an intentional user gesture,
 * synthesizes crisp 35ms–105ms micro-sounds without network calls, prevents overlapping
 * distortion on rapid taps, and safely degrades on unsupported devices.
 */

export type TapSoundId =
  | 'none'
  | 'soft_tap'
  | 'crystal_click'
  | 'digital_pop'
  | 'mechanical_click'
  | 'liquid_drop'
  | 'premium_tick'
  | 'soft_pulse';

export interface TapSoundOption {
  id: TapSoundId;
  name: string;
  description: string;
  durationMs: number;
}

export const TAP_SOUND_OPTIONS: TapSoundOption[] = [
  {
    id: 'none',
    name: 'None',
    description: 'Completely disable all application interaction sounds.',
    durationMs: 0,
  },
  {
    id: 'soft_tap',
    name: 'Soft Tap',
    description: 'Gentle, minimal touch feedback.',
    durationMs: 45,
  },
  {
    id: 'crystal_click',
    name: 'Crystal Click',
    description: 'Elegant glass-like interaction sound.',
    durationMs: 70,
  },
  {
    id: 'digital_pop',
    name: 'Digital Pop',
    description: 'Lightweight modern digital feedback.',
    durationMs: 52,
  },
  {
    id: 'mechanical_click',
    name: 'Mechanical Click',
    description: 'Crisp, tactile clicking sound.',
    durationMs: 40,
  },
  {
    id: 'liquid_drop',
    name: 'Liquid Drop',
    description: 'Smooth, subtle water-inspired feedback.',
    durationMs: 90,
  },
  {
    id: 'premium_tick',
    name: 'Premium Tick',
    description: 'Refined and professional clicking sound.',
    durationMs: 35,
  },
  {
    id: 'soft_pulse',
    name: 'Soft Pulse',
    description: 'Gentle futuristic interaction feedback.',
    durationMs: 100,
  },
];

export const VALID_TAP_SOUNDS = new Set<TapSoundId>(TAP_SOUND_OPTIONS.map((o) => o.id));
export const DEFAULT_TAP_SOUND: TapSoundId = 'none';
export const DEFAULT_SOUND_VOLUME = 30;
export const DEFAULT_HAPTIC_FEEDBACK = false;

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let activeBusGain: GainNode | null = null;
let lastGlobalTriggerMs = 0;

const MIN_TAP_INTERVAL_MS = 48;

export function isWebAudioSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean((window as any).AudioContext || (window as any).webkitAudioContext);
}

export function isHapticSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.vibrate === 'function';
}

function getAudioContext(): AudioContext | null {
  if (!isWebAudioSupported()) return null;
  try {
    if (audioCtx && (audioCtx.state as string) === 'closed') {
      audioCtx = null;
      noiseBuffer = null;
      activeBusGain = null;
    }
    if (!audioCtx) {
      const Ctor = (window as any).AudioContext || (window as any).webkitAudioContext;
      audioCtx = new Ctor();
    }
    if (audioCtx && audioCtx.state !== 'running') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.04));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Perceptual gain mapping: keeps 30% default crisp and audible on laptop & mobile speakers without clipping.
 */
function resolvePeakGain(volumePercent: number): number {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(volumePercent) ? volumePercent : DEFAULT_SOUND_VOLUME));
  if (clamped <= 0) return 0;
  return Math.pow(clamped / 100, 1.15) * 0.52;
}

interface PendingAudioPlay {
  token: number;
  soundId: TapSoundId;
  volumePercent: number;
  expiresAt: number;
}

let playSequence = 0;
let pendingAudioPlay: PendingAudioPlay | null = null;

/**
 * Smoothly silences any currently decaying micro-sound so rapid tapping stays distortion-free.
 */
function silenceActiveBus(ctx: AudioContext): void {
  if (!activeBusGain) return;
  try {
    const prev = activeBusGain;
    const now = ctx.currentTime;
    prev.gain.cancelScheduledValues(now);
    prev.gain.setTargetAtTime(0.0001, now, 0.004);
    activeBusGain = null;
  } catch {
    activeBusGain = null;
  }
}

export function stopAllInteractionSounds(): void {
  pendingAudioPlay = null;
  if (!audioCtx) return;
  silenceActiveBus(audioCtx);
}

function renderSoundNodes(ctx: AudioContext, soundId: TapSoundId, peak: number): boolean {
  if (!soundId || soundId === 'none' || peak <= 0) return false;
  try {
    silenceActiveBus(ctx);

    const bus = ctx.createGain();
    bus.gain.setValueAtTime(1, ctx.currentTime);
    bus.connect(ctx.destination);
    activeBusGain = bus;

    const now = ctx.currentTime + 0.003;

    switch (soundId) {
      case 'soft_tap': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.042);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.72, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);

        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.05);
        break;
      }

      case 'crystal_click': {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const g = ctx.createGain();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(1480, now);
        osc1.frequency.exponentialRampToValueAtTime(1240, now + 0.065);
        osc2.frequency.setValueAtTime(2220, now);
        osc2.frequency.exponentialRampToValueAtTime(1980, now + 0.055);

        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.32, now);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.68, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);

        osc1.connect(g);
        osc2.connect(g2);
        g2.connect(g);
        g.connect(bus);
        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.075);
        osc2.stop(now + 0.075);
        break;
      }

      case 'digital_pop': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(860, now + 0.018);
        osc.frequency.exponentialRampToValueAtTime(590, now + 0.052);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.78, now + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.058);
        break;
      }

      case 'mechanical_click': {
        const noise = ctx.createBufferSource();
        noise.buffer = getNoiseBuffer(ctx);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(2100, now);
        filter.Q.setValueAtTime(2.0, now);

        const ng = ctx.createGain();
        ng.gain.setValueAtTime(peak * 0.85, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

        noise.connect(filter);
        filter.connect(ng);
        ng.connect(bus);
        noise.start(now);
        noise.stop(now + 0.028);

        const body = ctx.createOscillator();
        const bg = ctx.createGain();
        body.type = 'sine';
        body.frequency.setValueAtTime(210, now);
        body.frequency.exponentialRampToValueAtTime(95, now + 0.035);
        bg.gain.setValueAtTime(peak * 0.55, now);
        bg.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

        body.connect(bg);
        bg.connect(bus);
        body.start(now);
        body.stop(now + 0.042);
        break;
      }

      case 'liquid_drop': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(510, now);
        osc.frequency.exponentialRampToValueAtTime(1260, now + 0.075);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.65, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.088);

        osc.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.095);
        break;
      }

      case 'premium_tick': {
        const osc = ctx.createOscillator();
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(900, now);

        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2500, now);
        osc.frequency.exponentialRampToValueAtTime(1100, now + 0.032);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.72, now + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);

        osc.connect(hp);
        hp.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + 0.04);
        break;
      }

      case 'soft_pulse': {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1600, now);

        const g = ctx.createGain();
        osc1.type = 'sine';
        osc2.type = 'triangle';
        osc1.frequency.setValueAtTime(580, now);
        osc1.frequency.exponentialRampToValueAtTime(440, now + 0.095);
        osc2.frequency.setValueAtTime(870, now);
        osc2.frequency.exponentialRampToValueAtTime(660, now + 0.095);

        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.25, now);

        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak * 0.68, now + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

        osc1.connect(lp);
        osc2.connect(g2);
        g2.connect(lp);
        lp.connect(g);
        g.connect(bus);

        osc1.start(now);
        osc2.start(now);
        osc1.stop(now + 0.105);
        osc2.stop(now + 0.105);
        break;
      }
    }

    return true;
  } catch {
    return false;
  }
}

function dispatchAudioPlay(soundId: TapSoundId, volumePercent: number, tapTimeMs: number): boolean {
  if (!soundId || soundId === 'none') return false;
  const peak = resolvePeakGain(volumePercent);
  if (peak <= 0) return false;

  const ctx = getAudioContext();
  if (!ctx) return false;

  if (ctx.state === 'running') {
    pendingAudioPlay = null;
    return renderSoundNodes(ctx, soundId, peak);
  }

  // Context is suspended (first tap on page or after Android/desktop sleep):
  // wait until resume() resolves to 'running' before scheduling the short 35–105ms envelope,
  // and track a pending token so a trailing pointerup/click can unlock if pointerdown couldn't.
  const token = ++playSequence;
  pendingAudioPlay = {
    token,
    soundId,
    volumePercent,
    expiresAt: tapTimeMs + 1000,
  };

  ctx
    .resume()
    .then(() => {
      if (ctx.state !== 'running') return;
      if (!pendingAudioPlay || pendingAudioPlay.token !== token) return;
      pendingAudioPlay = null;
      const freshPeak = resolvePeakGain(volumePercent);
      if (freshPeak > 0) {
        renderSoundNodes(ctx, soundId, freshPeak);
      }
    })
    .catch(() => {});

  return true;
}

function flushPendingAudioOnActivation(): void {
  if (!pendingAudioPlay) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now > pendingAudioPlay.expiresAt) {
    pendingAudioPlay = null;
    return;
  }

  const pending = pendingAudioPlay;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'running') {
    pendingAudioPlay = null;
    const peak = resolvePeakGain(pending.volumePercent);
    if (peak > 0) renderSoundNodes(ctx, pending.soundId, peak);
    return;
  }

  ctx
    .resume()
    .then(() => {
      if (ctx.state !== 'running') return;
      if (!pendingAudioPlay || pendingAudioPlay.token !== pending.token) return;
      pendingAudioPlay = null;
      const peak = resolvePeakGain(pending.volumePercent);
      if (peak > 0) renderSoundNodes(ctx, pending.soundId, peak);
    })
    .catch(() => {});
}

/**
 * Plays a single crisp 35–100ms Web Audio synthesized feedback tone.
 * Safe when AudioContext is suspended: resumes cleanly before scheduling nodes.
 */
export function playTapSound(soundId: TapSoundId, volumePercent: number): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return dispatchAudioPlay(soundId, volumePercent, now);
}

export function triggerHapticFeedback(): boolean {
  if (!isHapticSupported()) return false;
  try {
    return navigator.vibrate(8);
  } catch {
    return false;
  }
}

export function previewTapSound(soundId: TapSoundId, volumePercent: number, triggerHaptic = false): boolean {
  const played = playTapSound(soundId, volumePercent);
  if (triggerHaptic) {
    triggerHapticFeedback();
  }
  return played;
}

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'select',
  'summary',
  'label',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="switch"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="link"]',
  '[role="treeitem"]',
  'input[type="checkbox"]',
  'input[type="radio"]',
  'input[type="submit"]',
  'input[type="button"]',
  '[data-tap-sound]',
].join(', ');

function isDisabledElement(el: Element): boolean {
  return Boolean((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true');
}

function isNonTapInput(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'textarea' || (el as HTMLElement).isContentEditable) return true;
  if (tag === 'input') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'submit', 'button', 'reset'].includes(inputType);
  }
  return false;
}

function findInteractiveTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  if (target.closest('[data-sound-skip="true"]')) return null;

  // Never play tap audio while user clicks/types into text inputs, search bars, range sliders, or editable areas
  if (isNonTapInput(target)) return null;

  let cur: Element | null = target;
  let depth = 0;
  while (cur && cur !== document.body && cur !== document.documentElement && depth < 12) {
    if (cur.getAttribute('data-sound-skip') === 'true') return null;
    if (isDisabledElement(cur)) return null;

    if (cur.matches(INTERACTIVE_SELECTOR)) {
      if (cur.tagName.toLowerCase() === 'label') {
        const htmlFor = cur.getAttribute('for');
        const ctrl = htmlFor
          ? document.getElementById(htmlFor)
          : cur.querySelector('input, textarea, select');
        if (ctrl && isNonTapInput(ctrl)) return null;
      }
      return cur as HTMLElement;
    }

    // Catch clickable cards, table rows, chat list items, and custom UI controls using cursor-pointer
    if (typeof window !== 'undefined') {
      const cursor = window.getComputedStyle(cur).cursor;
      if (cursor === 'pointer') {
        return cur as HTMLElement;
      }
    }

    cur = cur.parentElement;
    depth++;
  }

  return null;
}

export interface FeedbackStateProvider {
  (): { tapSound: TapSoundId; soundVolume: number; hapticFeedback: boolean };
}

/**
 * Installs capture-phase listeners for intentional taps, clicks, and keyboard activations
 * across desktop mice and Android touchscreens without firing on scrolls, drags, or typing.
 */
export function attachGlobalInteractionFeedback(getState: FeedbackStateProvider): () => void {
  if (typeof document === 'undefined') return () => {};

  const touchStartMap = new Map<number, { x: number; y: number; interactive: boolean }>();
  let handledCurrentPress = false;
  let handledCurrentKeyClick = false;
  let lastTapSoundTimestamp = 0;

  const triggerOnce = (now: number) => {
    if (now - lastGlobalTriggerMs < MIN_TAP_INTERVAL_MS) return;
    lastGlobalTriggerMs = now;
    lastTapSoundTimestamp = now;

    const { tapSound, soundVolume, hapticFeedback } = getState();
    if (tapSound !== 'none' && soundVolume > 0) {
      dispatchAudioPlay(tapSound, soundVolume, now);
    }
    if (hapticFeedback) {
      triggerHapticFeedback();
    }
  };

  const handlePointerDown = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const interactive = findInteractiveTarget(event.target);

    if (event.pointerType === 'touch') {
      // Wait for pointerup on touch devices so scrolling never fires an accidental tap sound,
      // while pre-warming existing AudioContext if permitted.
      touchStartMap.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
        interactive: Boolean(interactive),
      });
      handledCurrentPress = false;
      if (interactive && audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return;
    }

    // Mouse / Pen: trigger immediately on press for crisp 0ms feedback
    handledCurrentPress = Boolean(interactive);
    if (!interactive) return;
    triggerOnce(now);
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (!event.isTrusted) return;

    // On pointerup (valid browser user-activation gesture), resume any suspended pending AudioContext play
    flushPendingAudioOnActivation();

    if (event.pointerType === 'touch') {
      const start = touchStartMap.get(event.pointerId);
      touchStartMap.delete(event.pointerId);
      const dist = start
        ? Math.hypot(event.clientX - start.x, event.clientY - start.y)
        : 0;

      // Ignore scroll drags (> 14px movement)
      if (start && dist > 14) {
        handledCurrentPress = true;
        return;
      }

      const interactive = findInteractiveTarget(event.target);
      if (interactive || start?.interactive) {
        handledCurrentPress = true;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        triggerOnce(now);
      }
    }
  };

  const handlePointerCancel = (event: PointerEvent) => {
    touchStartMap.delete(event.pointerId);
    handledCurrentPress = false;
  };

  const handleClick = (event: MouseEvent) => {
    if (!event.isTrusted) return;

    flushPendingAudioOnActivation();

    const wasPointerHandled = handledCurrentPress;
    const wasKeyHandled = handledCurrentKeyClick;
    handledCurrentPress = false;
    handledCurrentKeyClick = false;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // Avoid re-triggering if pointerdown/pointerup/keydown already played for this interaction
    if (wasPointerHandled || (wasKeyHandled && now - lastTapSoundTimestamp < 250)) {
      return;
    }

    if (!findInteractiveTarget(event.target)) return;
    triggerOnce(now);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.repeat) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!findInteractiveTarget(event.target)) return;
    handledCurrentKeyClick = true;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    triggerOnce(now);
  };

  document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
  document.addEventListener('pointerup', handlePointerUp, { capture: true, passive: true });
  document.addEventListener('pointercancel', handlePointerCancel, { capture: true, passive: true });
  document.addEventListener('click', handleClick, { capture: true, passive: true });
  document.addEventListener('keydown', handleKeyDown, { capture: true, passive: true });

  return () => {
    touchStartMap.clear();
    document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
    document.removeEventListener('pointerup', handlePointerUp, { capture: true });
    document.removeEventListener('pointercancel', handlePointerCancel, { capture: true });
    document.removeEventListener('click', handleClick, { capture: true });
    document.removeEventListener('keydown', handleKeyDown, { capture: true });
  };
}
