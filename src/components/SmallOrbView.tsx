import React from 'react';
import { Maximize2 } from 'lucide-react';
import type { CoreVisualMode } from '../types/tara';
import { TaraCore } from './TaraCore';

interface SmallOrbViewProps {
  mode: CoreVisualMode;
  level: number;
  indeterminate: boolean;
  audioLevel: number;
  micActive: boolean;
  paused: boolean;
  reducedMotion: boolean;
  onExpand: () => void;
  isElectron: boolean;
}

export const SmallOrbView: React.FC<SmallOrbViewProps> = ({
  mode,
  level,
  indeterminate,
  audioLevel,
  micActive,
  paused,
  reducedMotion,
  onExpand,
  isElectron,
}) => {
  if (isElectron) {
    return (
      <div
        className="electron-drag relative flex h-screen w-screen flex-col items-center justify-center rounded-full border border-[#35E0FF]/50 bg-[#06121F]/92 shadow-[0_0_28px_rgba(53,224,255,0.28)]"
        onDoubleClick={onExpand}
      >
        <div className="h-[158px] w-[158px]">
          <TaraCore
            mode={mode}
            level={level}
            indeterminate={indeterminate}
            audioLevel={audioLevel}
            micActive={micActive}
            paused={paused}
            reducedMotion={reducedMotion}
            compact
          />
        </div>
        <button
          type="button"
          onClick={onExpand}
          className="electron-no-drag absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full border border-[#35E0FF]/45 bg-[#091A2D] text-[#35E0FF] transition-colors hover:bg-[#35E0FF]/20"
          title="Expand full HUD"
          aria-label="Expand full HUD"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="hud-grid-bg relative flex h-screen w-screen items-center justify-center overflow-hidden p-6">
      <div className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 text-center">
        <p className="font-display text-xs tracking-[0.18em] text-[#35E0FF] uppercase">
          Small Mode Preview · Always-on-top orb
        </p>
        <p className="mt-1 text-xs text-[#8BB4CE]">
          In the Windows Electron shell, this becomes a 196×196 floating frameless orb.
        </p>
      </div>

      <div
        onDoubleClick={onExpand}
        className="relative flex h-[220px] w-[220px] flex-col items-center justify-center rounded-full border border-[#35E0FF]/45 bg-[#06121F]/90 shadow-[0_0_48px_rgba(53,224,255,0.24)] backdrop-blur-md"
      >
        <div className="h-[176px] w-[176px]">
          <TaraCore
            mode={mode}
            level={level}
            indeterminate={indeterminate}
            audioLevel={audioLevel}
            micActive={micActive}
            paused={paused}
            reducedMotion={reducedMotion}
            compact
          />
        </div>
        <button
          type="button"
          onClick={onExpand}
          className="absolute right-3 bottom-3 flex h-8 w-8 items-center justify-center rounded-full border border-[#35E0FF]/55 bg-[#091A2D] text-[#35E0FF] transition-colors hover:bg-[#35E0FF]/20"
          title="Return to full HUD"
          aria-label="Return to full HUD"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onExpand}
        className="hud-cut-sm fixed bottom-8 border border-[#35E0FF]/45 bg-[#091A2D]/85 px-5 py-2 font-display text-xs tracking-[0.12em] text-[#E6F7FF] uppercase transition-colors hover:border-[#35E0FF] hover:bg-[#35E0FF]/15"
      >
        Expand Full HUD
      </button>
    </div>
  );
};
