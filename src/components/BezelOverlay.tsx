import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getTaraBridge } from '../lib/bridge';
import type { CoreVisualMode, OverlayStatePayload } from '../types/tara';
import { TaraCore } from './TaraCore';

interface BezelOverlayProps {
  visible: boolean;
  mode: CoreVisualMode;
  level: number;
  indeterminate?: boolean;
  audioLevel: number;
  micActive: boolean;
  label?: string;
  reducedMotion: boolean;
  /** Optional interactive controls shown only during in-app / browser preview */
  previewMode?: boolean;
  onSelectPreviewState?: (mode: CoreVisualMode, level?: number, indeterminate?: boolean) => void;
  onClosePreview?: () => void;
}

const PREVIEW_STATES: {
  mode: CoreVisualMode;
  label: string;
  level?: number;
  indeterminate?: boolean;
}[] = [
  { mode: 'listening', label: 'Listening' },
  { mode: 'thinking', label: 'Thinking' },
  { mode: 'speaking', label: 'Speaking' },
  { mode: 'volume', label: 'Volume', level: 68 },
  { mode: 'brightness', label: 'Brightness', level: 78 },
  { mode: 'open', label: 'Open app' },
  { mode: 'close', label: 'Close app' },
  { mode: 'install', label: 'Install', indeterminate: true },
  { mode: 'delete', label: 'Delete' },
  { mode: 'code', label: 'Code' },
  { mode: 'search', label: 'Search' },
  { mode: 'approval', label: 'Approval' },
  { mode: 'done', label: 'Done' },
  { mode: 'failed', label: 'Failed' },
];

function getAccentHex(mode: CoreVisualMode): string {
  if (mode === 'approval') return '#F5A623';
  if (mode === 'failed') return '#FF4D5A';
  return '#35E0FF';
}

function getDefaultLabel(mode: CoreVisualMode, level: number, indeterminate?: boolean): string {
  switch (mode) {
    case 'idle':
      return 'Idle';
    case 'listening':
      return 'Listening';
    case 'speaking':
      return 'Speaking';
    case 'thinking':
      return 'Thinking';
    case 'brightness':
      return `Brightness · ${Math.round(level)}%`;
    case 'volume':
      return level <= 0 ? 'Volume · Muted' : `Volume · ${Math.round(level)}%`;
    case 'open':
      return 'Opening app';
    case 'close':
      return 'Closing app';
    case 'install':
      return indeterminate ? 'Installing' : `Installing · ${Math.round(level)}%`;
    case 'delete':
      return 'Moving to Recycle Bin';
    case 'code':
      return 'Writing';
    case 'search':
      return 'Scanning';
    case 'approval':
      return 'Approval required';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Failed';
  }
}

export const BezelOverlay: React.FC<BezelOverlayProps> = ({
  visible,
  mode,
  level,
  indeterminate = false,
  audioLevel,
  micActive,
  label,
  reducedMotion,
  previewMode = false,
  onSelectPreviewState,
  onClosePreview,
}) => {
  const accent = getAccentHex(mode);
  const displayLabel = label && label.trim() ? label.trim() : getDefaultLabel(mode, level, indeterminate);

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-[100] transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${previewMode ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {/* Crisp glowing perimeter frame hugging all four screen bezels */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          boxShadow: `inset 0 0 0 2px ${accent}CC, inset 0 0 22px ${accent}78, inset 0 0 72px ${accent}2E`,
          transition: 'box-shadow 300ms ease',
        }}
      />

      {/* Soft breathing energy layer along the bezel border (compositor-only opacity) */}
      <div
        className={`pointer-events-none absolute inset-0 ${
          visible && !reducedMotion ? 'tara-bezel-pulse' : ''
        }`}
        style={{
          boxShadow: `inset 0 0 0 3px ${accent}, inset 0 0 42px ${accent}AA, inset 0 0 128px ${accent}42`,
          transition: 'box-shadow 300ms ease',
        }}
      />

      {/* Optical corner ticks matching Tara HUD geometry */}
      <div className="pointer-events-none absolute inset-2">
        <span
          className="absolute top-0 left-0 h-6 w-6 border-t-2 border-l-2"
          style={{ borderColor: accent, opacity: 0.9 }}
        />
        <span
          className="absolute top-0 right-0 h-6 w-6 border-t-2 border-r-2"
          style={{ borderColor: accent, opacity: 0.9 }}
        />
        <span
          className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2"
          style={{ borderColor: accent, opacity: 0.9 }}
        />
        <span
          className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2"
          style={{ borderColor: accent, opacity: 0.9 }}
        />
      </div>

      {/* Bottom bezel center projection glow rising upward into the circular hologram */}
      <div
        className="pointer-events-none absolute bottom-0 left-1/2 h-[220px] w-[420px] -translate-x-1/2 transition-all duration-300"
        style={{
          background: `radial-gradient(ellipse at 50% 100%, ${accent}4A 0%, ${accent}1A 42%, rgba(0,0,0,0) 74%)`,
        }}
      />

      {/* Bottom-bezel-center anchored circular Tara hologram */}
      <div
        className={`pointer-events-none absolute bottom-4 left-1/2 flex -translate-x-1/2 flex-col items-center gap-2.5 transition-all duration-300 ${
          visible ? 'translate-y-0 scale-100' : 'translate-y-6 scale-90'
        }`}
        style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
      >
        {/* Clean unboxed single-line state label above hologram */}
        <div
          className="hud-cut-sm border px-3.5 py-1 font-display text-[11px] font-medium tracking-[0.16em] uppercase backdrop-blur-md whitespace-nowrap"
          style={{
            borderColor: `${accent}80`,
            backgroundColor: 'rgba(4, 11, 20, 0.86)',
            color: accent,
            boxShadow: `0 0 18px ${accent}38`,
          }}
        >
          {displayLabel}
        </div>

        {/* Circular Hologram Medallion running the exact same TaraCore animations */}
        <div
          className="relative flex h-[138px] w-[138px] items-center justify-center rounded-full backdrop-blur-md"
          style={{
            background: 'radial-gradient(circle, rgba(6, 18, 31, 0.90) 58%, rgba(4, 11, 20, 0.72) 100%)',
            border: `1.5px solid ${accent}B8`,
            boxShadow: `0 0 28px ${accent}58, 0 0 64px ${accent}2A, inset 0 0 18px ${accent}24`,
            transition: 'border-color 300ms ease, box-shadow 300ms ease',
          }}
        >
          <div className="h-[126px] w-[126px]">
            <TaraCore
              mode={mode}
              level={level}
              indeterminate={indeterminate}
              audioLevel={audioLevel}
              micActive={micActive}
              paused={!visible}
              reducedMotion={reducedMotion}
              compact
            />
          </div>
        </div>

        {/* Thin luminous base arc resting flush near the bottom bezel */}
        <div
          className="h-[2px] w-28"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${accent} 50%, transparent 100%)`,
            boxShadow: `0 0 12px ${accent}`,
          }}
        />
      </div>

      {/* Interactive state switcher — ONLY rendered when user opens the in-app preview */}
      {previewMode && visible && onSelectPreviewState && onClosePreview && (
        <div className="hud-panel absolute top-6 left-1/2 z-20 flex max-w-[92vw] -translate-x-1/2 flex-col items-center gap-2.5 bg-[#040B14]/92 px-4 py-3 backdrop-blur-md">
          <div className="flex w-full items-center justify-between gap-4 border-b border-[#35E0FF]/20 pb-2">
            <span className="font-display text-xs font-medium tracking-[0.14em] text-[#35E0FF] uppercase whitespace-nowrap">
              Bezel Overlay Preview · Background wake view
            </span>
            <button
              type="button"
              onClick={onClosePreview}
              className="flex items-center gap-1 border border-[#35E0FF]/35 px-2.5 py-1 font-display text-[10px] tracking-[0.1em] text-[#E6F7FF] uppercase whitespace-nowrap shrink-0 transition-colors hover:border-[#35E0FF] hover:bg-[#35E0FF]/15"
            >
              <X className="h-3 w-3" />
              Close
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {PREVIEW_STATES.map((item) => {
              const active = mode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  onClick={() => onSelectPreviewState(item.mode, item.level, item.indeterminate)}
                  className={`px-2.5 py-1 font-display text-[10px] tracking-[0.08em] uppercase whitespace-nowrap shrink-0 transition-colors border ${
                    active
                      ? 'border-[#35E0FF] bg-[#35E0FF]/20 text-[#35E0FF]'
                      : 'border-[#35E0FF]/25 bg-[#06121F]/70 text-[#A8CBE0] hover:border-[#35E0FF]/60 hover:text-[#E6F7FF]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/** Standalone host mounted inside Electron's transparent fullscreen overlay window (?view=overlay). */
export const BezelOverlayHost: React.FC = () => {
  const [state, setState] = useState<OverlayStatePayload>({
    visible: false,
    mode: 'idle',
    level: 72,
    indeterminate: false,
    audioLevel: 0,
    micActive: false,
    label: 'Idle',
  });
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const bridge = getTaraBridge();
    if (!bridge) return;
    return bridge.onOverlayState((next) => {
      setState(next);
    });
  }, []);

  return (
    <BezelOverlay
      visible={state.visible}
      mode={state.mode}
      level={state.level}
      indeterminate={Boolean(state.indeterminate)}
      audioLevel={state.audioLevel}
      micActive={state.micActive}
      label={state.label}
      reducedMotion={reducedMotion}
    />
  );
};
