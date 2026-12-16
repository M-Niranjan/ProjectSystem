import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Volume1,
  Check,
  Play,
  CircleDot,
  Sparkles,
  Zap,
  MousePointerClick,
  Droplets,
  Timer,
  Activity,
  Smartphone,
} from 'lucide-react';
import { useUIStore } from '../../store/useUIStore';
import {
  TAP_SOUND_OPTIONS,
  TapSoundId,
  previewTapSound,
  stopAllInteractionSounds,
  isWebAudioSupported,
  isHapticSupported,
} from '../../services/soundManager';

interface SoundFeedbackSectionProps {
  onDirtyChange?: (isDirty: boolean) => void;
}

const SOUND_ICONS: Record<TapSoundId, React.ComponentType<{ className?: string }>> = {
  none: VolumeX,
  soft_tap: CircleDot,
  crystal_click: Sparkles,
  digital_pop: Zap,
  mechanical_click: MousePointerClick,
  liquid_drop: Droplets,
  premium_tick: Timer,
  soft_pulse: Activity,
};

export default function SoundFeedbackSection({ onDirtyChange }: SoundFeedbackSectionProps) {
  const {
    tapSound,
    soundVolume,
    hapticFeedback,
    setTapSound,
    setSoundVolume,
    setHapticFeedback,
  } = useUIStore();

  const [previewingId, setPreviewingId] = useState<TapSoundId | null>(null);
  const webAudioAvailable = isWebAudioSupported();
  const hapticAvailable = isHapticSupported();

  // Inside Settings (with Discard/Save footer), changes apply live and commit on Save.
  // Standalone usage commits directly to storage.
  const shouldAutoPersist = !onDirtyChange;
  const isNoneSelected = tapSound === 'none';
  const activeOption = TAP_SOUND_OPTIONS.find((opt) => opt.id === tapSound) || TAP_SOUND_OPTIONS[0];

  const triggerPreviewBadge = (id: TapSoundId) => {
    setPreviewingId(id);
    window.setTimeout(() => {
      setPreviewingId((prev) => (prev === id ? null : prev));
    }, 240);
  };

  const handleSelectSound = (soundId: TapSoundId) => {
    setTapSound(soundId, shouldAutoPersist);
    onDirtyChange?.(true);

    if (soundId === 'none') {
      stopAllInteractionSounds();
      return;
    }

    if (soundVolume > 0) {
      previewTapSound(soundId, soundVolume, false);
      triggerPreviewBadge(soundId);
    }
  };

  const handlePreview = (soundId: TapSoundId) => {
    if (soundId === 'none') {
      stopAllInteractionSounds();
      return;
    }
    const previewVol = soundVolume > 0 ? soundVolume : 30;
    previewTapSound(soundId, previewVol, false);
    triggerPreviewBadge(soundId);
  };

  const handleVolumeChange = (nextVolume: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVolume)));
    setSoundVolume(clamped, shouldAutoPersist);
    onDirtyChange?.(true);
    if (clamped === 0) {
      stopAllInteractionSounds();
    }
  };

  const handleVolumeRelease = () => {
    if (!isNoneSelected && soundVolume > 0) {
      previewTapSound(tapSound, soundVolume, false);
    }
  };

  const handleToggleMute = () => {
    if (isNoneSelected) return;
    const nextVol = soundVolume === 0 ? 30 : 0;
    setSoundVolume(nextVol, shouldAutoPersist);
    onDirtyChange?.(true);
    if (nextVol === 0) {
      stopAllInteractionSounds();
    } else {
      previewTapSound(tapSound, nextVol, false);
    }
  };

  const handleToggleHaptic = () => {
    const next = !hapticFeedback;
    setHapticFeedback(next, shouldAutoPersist);
    onDirtyChange?.(true);
    if (next) {
      previewTapSound('none', 0, true);
    }
  };

  const VolumeIcon = isNoneSelected || soundVolume === 0 ? VolumeX : soundVolume < 45 ? Volume1 : Volume2;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Main Container */}
      <div className="glass-panel p-5 sm:p-6 rounded-xl shadow-[var(--shadow-card)] space-y-6">
        {/* Section Header */}
        <div className="border-b border-[var(--border-color)] pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[var(--accent-light)] border border-[var(--border-glass-highlight)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <VolumeIcon className="w-4.5 h-4.5" />
              </div>
              <span>Sound &amp; Feedback</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Customize micro-interaction tap sounds, preview profiles, volume level, and Android haptic feedback.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-2 self-start sm:self-auto px-3 py-1.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-color)] text-[11px] font-semibold text-[var(--text-secondary)]"
            data-testid="sound-active-status"
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: isNoneSelected || soundVolume === 0
                  ? 'var(--text-muted)'
                  : 'var(--accent-primary)',
              }}
            />
            <span>
              {activeOption.name}
              {!isNoneSelected ? ` · ${soundVolume === 0 ? 'Muted' : `${soundVolume}%`}` : ''}
            </span>
          </div>
        </div>

        {/* Top Row: Volume Slider & Haptic Toggle */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Volume Control Card */}
          <div className="lg:col-span-7 p-4 sm:p-5 rounded-xl bg-[var(--bg-glass-elevated)] border border-[var(--border-glass)] space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-primary)] shrink-0">
                  <VolumeIcon className="w-4.5 h-4.5" />
                </div>
                <div>
                  <label
                    htmlFor="pms-sound-volume-slider"
                    className="text-sm font-semibold text-[var(--text-primary)] block"
                  >
                    Interaction Volume
                  </label>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {isNoneSelected
                      ? 'Select a sound profile below to enable volume control.'
                      : 'Adjust volume between 0% and 100% (default 30%).'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`text-xs font-semibold tabular-nums px-2.5 py-1 rounded-md border ${
                    isNoneSelected
                      ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-color)]'
                      : 'bg-[var(--nav-active-bg)] text-[var(--accent-primary)] border-[var(--accent-primary)]/25'
                  }`}
                  data-testid="sound-volume-readout"
                >
                  {soundVolume}%
                </span>
                <button
                  type="button"
                  data-sound-skip="true"
                  disabled={isNoneSelected}
                  onClick={handleToggleMute}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    isNoneSelected
                      ? 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-color)] opacity-50 cursor-not-allowed'
                      : soundVolume === 0
                        ? 'text-white border-transparent cursor-pointer'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-primary)] border-[var(--border-color)] hover:bg-[var(--bg-hover)] cursor-pointer'
                  }`}
                  style={
                    !isNoneSelected && soundVolume === 0
                      ? { backgroundColor: 'var(--accent-solid)' }
                      : undefined
                  }
                >
                  {soundVolume === 0 && !isNoneSelected ? 'Unmute' : 'Mute'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5 pt-0.5">
              <input
                id="pms-sound-volume-slider"
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={isNoneSelected}
                value={soundVolume}
                aria-label="Interaction sound volume"
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                onPointerUp={handleVolumeRelease}
                onKeyUp={handleVolumeRelease}
                className={`w-full h-2 rounded-lg accent-[var(--accent-solid)] ${
                  isNoneSelected ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                }`}
              />
              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>0% (Silent)</span>
                <span>30% (Recommended)</span>
                <span>100%</span>
              </div>
            </div>

            {!webAudioAvailable && (
              <p className="text-[11px] text-[var(--status-warning)] bg-[var(--status-warning-bg)] border border-[var(--status-warning)]/25 rounded-lg px-3 py-2">
                Web Audio API is unavailable in this environment. Visual controls remain saved without playback.
              </p>
            )}
          </div>

          {/* Android Haptic Feedback Card */}
          <div className="lg:col-span-5 p-4 sm:p-5 rounded-xl bg-[var(--bg-glass-elevated)] border border-[var(--border-glass)] flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-color)] flex items-center justify-center text-[var(--accent-primary)] shrink-0 mt-0.5">
                  <Smartphone className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold text-[var(--text-primary)] block">
                    Haptic Feedback
                  </span>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    Subtle vibration pulse during intentional taps on supported Android devices.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={hapticFeedback}
                aria-label="Toggle haptic feedback"
                data-sound-skip="true"
                onClick={handleToggleHaptic}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer flex items-center shrink-0 mt-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  hapticFeedback
                    ? 'bg-[var(--accent-solid)]'
                    : 'bg-[var(--border-color)]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full bg-white shadow-xs transform transition-transform ${
                    hapticFeedback ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-[var(--border-color)] flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-muted)]">
                {hapticAvailable
                  ? 'Hardware vibration API detected'
                  : 'Graceful silent fallback on this device'}
              </span>
              <span
                className={`font-semibold ${
                  hapticFeedback ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {hapticFeedback ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          </div>
        </div>

        {/* Sound Profile Cards Grid */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Interaction Sound Profile
            </label>
            <span className="text-[11px] text-[var(--text-muted)]">
              Click Preview to test a sound before selecting · &ldquo;None&rdquo; disables all interaction audio
            </span>
          </div>

          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
            role="radiogroup"
            aria-label="Tap sound profile"
          >
            {TAP_SOUND_OPTIONS.map((option) => {
              const Icon = SOUND_ICONS[option.id];
              const isSelected = tapSound === option.id;
              const isPreviewing = previewingId === option.id;

              return (
                <div
                  key={option.id}
                  data-testid={`sound-card-${option.id}`}
                  className={`relative rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-all duration-150 ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--nav-active-bg)] ring-1 ring-[var(--accent-primary)]/25 shadow-xs'
                      : 'border-[var(--border-color)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-hover)] hover:border-[var(--border-glass-highlight)]'
                  }`}
                >
                  {/* Selection Trigger (not nested with Preview button for WCAG valid interactive DOM) */}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-sound-skip="true"
                    data-testid={`sound-select-${option.id}`}
                    onClick={() => handleSelectSound(option.id)}
                    className="w-full text-left flex items-start justify-between gap-2.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 rounded-lg"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'text-white border-transparent'
                            : 'bg-[var(--bg-card)] text-[var(--text-secondary)] border-[var(--border-color)]'
                        }`}
                        style={isSelected ? { backgroundColor: 'var(--accent-solid)' } : undefined}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-sm font-semibold text-[var(--text-primary)] block">
                          {option.name}
                        </span>
                        <span className="text-xs text-[var(--text-secondary)] leading-snug block mt-0.5">
                          {option.description}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 transition-all ${
                        isSelected
                          ? 'text-white scale-100'
                          : 'border border-[var(--border-color)] bg-transparent text-transparent scale-90'
                      }`}
                      style={isSelected ? { backgroundColor: 'var(--accent-solid)' } : undefined}
                      aria-hidden="true"
                    >
                      <Check className="w-3 h-3 stroke-[2.5]" />
                    </span>
                  </button>

                  {/* Footer: Duration indicator & Independent Preview Button */}
                  <div className="pt-2.5 border-t border-[var(--border-color)]/70 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                      {option.durationMs === 0 ? 'Silent · Default' : `${option.durationMs} ms tone`}
                    </span>

                    {option.id !== 'none' ? (
                      <button
                        type="button"
                        data-sound-skip="true"
                        data-testid={`sound-preview-${option.id}`}
                        aria-label={`Preview ${option.name}`}
                        onClick={() => handlePreview(option.id)}
                        className={`min-h-[36px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
                          isPreviewing
                            ? 'text-white border-transparent scale-[0.97]'
                            : 'bg-[var(--bg-card)] text-[var(--text-primary)] border-[var(--border-color)] hover:bg-[var(--bg-hover)]'
                        }`}
                        style={isPreviewing ? { backgroundColor: 'var(--accent-solid)' } : undefined}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>{isPreviewing ? 'Playing' : 'Preview'}</span>
                      </button>
                    ) : (
                      <span className="min-h-[32px] px-2.5 inline-flex items-center text-[11px] font-medium text-[var(--text-muted)]">
                        Muted mode
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
