import React from 'react';
import type { CoreVisualMode } from '../types/tara';
import { DEMO_PRESET_MAP, DEMO_PRESETS } from '../lib/demoStates';

interface DemoStripProps {
  activeMode: CoreVisualMode;
  level: number;
  indeterminate: boolean;
  onSelectMode: (mode: CoreVisualMode) => void;
  onChangeLevel: (level: number) => void;
  onToggleIndeterminate: (value: boolean) => void;
}

export const DemoStrip: React.FC<DemoStripProps> = ({
  activeMode,
  level,
  indeterminate,
  onSelectMode,
  onChangeLevel,
  onToggleIndeterminate,
}) => {
  const activePreset = DEMO_PRESET_MAP[activeMode];

  return (
    <div className="w-full max-w-[680px] border border-[#35E0FF]/20 bg-[#06121F]/72 px-3 py-2.5 backdrop-blur-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[10px] tracking-[0.12em] text-[#7FA6C0] uppercase">
          Core demo states · Phase 1 preview
        </span>
        {activePreset.hasLevelSlider && (
          <div className="flex items-center gap-3">
            {activePreset.supportsIndeterminate && (
              <label className="flex cursor-pointer items-center gap-1.5 font-mono text-[10px] text-[#A8CBE0]">
                <input
                  type="checkbox"
                  checked={indeterminate}
                  onChange={(e) => onToggleIndeterminate(e.target.checked)}
                  className="accent-[#35E0FF]"
                />
                Indeterminate
              </label>
            )}
            <label className="flex items-center gap-2 font-mono text-[10px] text-[#A8CBE0] tabular-nums">
              <span>{activePreset.levelLabel}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={level}
                disabled={activePreset.supportsIndeterminate && indeterminate}
                onChange={(e) => onChangeLevel(Number(e.target.value))}
                className="hud-slider w-24 disabled:opacity-35"
              />
              <span className="w-8 text-right text-[#35E0FF]">
                {activePreset.supportsIndeterminate && indeterminate ? '…' : `${level}%`}
              </span>
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap justify-center gap-1.5">
        {DEMO_PRESETS.map((preset) => {
          const isActive = preset.mode === activeMode;
          const isAmber = preset.mode === 'approval';
          const isRed = preset.mode === 'failed';

          const styleClass = isActive
            ? isAmber
              ? 'border-[#F5A623] bg-[#F5A623]/22 text-[#FFE8BD]'
              : isRed
                ? 'border-[#FF4D5A] bg-[#FF4D5A]/22 text-[#FFD6D9]'
                : 'border-[#35E0FF] bg-[#35E0FF]/18 text-[#E6F7FF]'
            : isAmber
              ? 'border-[#F5A623]/30 text-[#E9C27B] hover:border-[#F5A623]/70'
              : isRed
                ? 'border-[#FF4D5A]/30 text-[#F09BA2] hover:border-[#FF4D5A]/70'
                : 'border-[#35E0FF]/18 text-[#8BB4CE] hover:border-[#35E0FF]/55 hover:text-[#E6F7FF]';

          return (
            <button
              key={preset.mode}
              type="button"
              onClick={() => onSelectMode(preset.mode)}
              className={`border px-2 py-1 font-mono text-[10px] tracking-[0.04em] whitespace-nowrap transition-colors ${styleClass}`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
