import React from 'react';
import {
  BatteryCharging,
  BatteryMedium,
  Blocks,
  Cpu,
  History,
  MemoryStick,
  Minimize2,
  Minus,
  Settings,
  Square,
  X,
  BrainCircuit,
  CircleDot,
} from 'lucide-react';
import type { ScreenId, SystemMetrics } from '../types/tara';

interface TopBarProps {
  activeScreen: ScreenId;
  onSelectScreen: (screen: ScreenId) => void;
  onEnterSmallMode: () => void;
  metrics: SystemMetrics;
  isElectron: boolean;
  statusLabel: string;
  isWarningState: boolean;
  isErrorState: boolean;
  onMinimizeWindow?: () => void;
  onMaximizeWindow?: () => void;
  onCloseWindow?: () => void;
  clockLabel?: string;
  timeZoneLabel?: string;
}

const NAV_ITEMS: { id: ScreenId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'hud', label: 'HUD', icon: CircleDot },
  { id: 'history', label: 'History', icon: History },
  { id: 'memory', label: 'Memory', icon: BrainCircuit },
  { id: 'skills', label: 'Skills', icon: Blocks },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeScreen,
  onSelectScreen,
  onEnterSmallMode,
  metrics,
  isElectron,
  statusLabel,
  isWarningState,
  isErrorState,
  onMinimizeWindow,
  onMaximizeWindow,
  onCloseWindow,
  clockLabel,
  timeZoneLabel,
}) => {
  const cpuText =
    metrics.cpuPercent !== null ? `${Math.round(metrics.cpuPercent)}%` : '—';
  const ramText =
    metrics.ramPercent !== null ? `${Math.round(metrics.ramPercent)}%` : '—';
  const batteryText =
    metrics.batteryPercent !== null ? `${Math.round(metrics.batteryPercent)}%` : '—';

  const statusColor = isErrorState
    ? 'text-[#FF4D5A]'
    : isWarningState || !isElectron
      ? 'text-[#F5A623]'
      : 'text-[#35E0FF]';

  return (
    <header className="electron-drag relative z-30 flex h-[54px] shrink-0 items-center justify-between gap-4 border-b border-[#35E0FF]/25 bg-[#040B14]/90 px-4 backdrop-blur-md">
      {/* Left: Brand & honest status */}
      <div className="electron-no-drag flex min-w-0 items-center gap-4">
        <button
          type="button"
          onClick={() => onSelectScreen('hud')}
          className="font-display text-lg font-semibold tracking-[0.22em] text-[#E6F7FF] uppercase whitespace-nowrap shrink-0 transition-colors hover:text-[#35E0FF]"
        >
          Tara
        </button>

        <span className="h-4 w-px bg-[#35E0FF]/20 shrink-0" aria-hidden="true" />

        <div className="flex items-center gap-3 text-xs whitespace-nowrap shrink-0">
          {!isElectron ? (
            <span className="font-display font-medium tracking-[0.08em] text-[#F5A623] uppercase">
              Preview mode · tools disabled
            </span>
          ) : (
            <span className={`font-display font-medium tracking-[0.08em] uppercase ${statusColor}`}>
              {statusLabel}
            </span>
          )}
        </div>
      </div>

      {/* Center: System telemetry (honest — shows real Electron/browser values or '—') */}
      <div
        className="hidden lg:flex items-center gap-5 font-mono text-xs text-[#A8CBE0] tabular-nums"
        title={
          isElectron
            ? 'Live CPU & RAM via Electron main process; battery via Python helper.'
            : 'CPU/RAM require the Windows Electron desktop shell. Showing real browser battery only if available.'
        }
      >
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <Cpu className="h-3.5 w-3.5 text-[#35E0FF]/75" />
          <span className="text-[#6F96B0]">CPU</span>
          <span className="text-[#E6F7FF]">{cpuText}</span>
        </div>
        <span className="text-[#35E0FF]/20" aria-hidden="true">·</span>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <MemoryStick className="h-3.5 w-3.5 text-[#35E0FF]/75" />
          <span className="text-[#6F96B0]">RAM</span>
          <span className="text-[#E6F7FF]">
            {metrics.ramUsedGb !== null && metrics.ramTotalGb !== null
              ? `${metrics.ramUsedGb}/${metrics.ramTotalGb} GB (${ramText})`
              : ramText}
          </span>
        </div>
        <span className="text-[#35E0FF]/20" aria-hidden="true">·</span>
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          {metrics.batteryCharging ? (
            <BatteryCharging className="h-3.5 w-3.5 text-[#35E0FF]" />
          ) : (
            <BatteryMedium className="h-3.5 w-3.5 text-[#35E0FF]/75" />
          )}
          <span className="text-[#6F96B0]">BAT</span>
          <span className="text-[#E6F7FF]">{batteryText}</span>
        </div>
        {clockLabel && (
          <>
            <span className="text-[#35E0FF]/20" aria-hidden="true">·</span>
            <div
              className="flex items-center gap-1.5 whitespace-nowrap"
              title={timeZoneLabel ? `Laptop timezone: ${timeZoneLabel}` : 'Laptop local time'}
            >
              <span className="text-[#E6F7FF]">{clockLabel}</span>
            </div>
          </>
        )}
      </div>

      {/* Right: Screen switcher, small mode orb, and Electron window controls */}
      <div className="electron-no-drag flex items-center gap-2 shrink-0">
        <nav className="flex items-center gap-1" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeScreen === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectScreen(id)}
                className={`hud-cut-sm flex items-center gap-1.5 px-3 py-1.5 font-display text-xs tracking-[0.08em] uppercase whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border border-[#35E0FF]/70 bg-[#35E0FF]/15 text-[#35E0FF]'
                    : 'border border-transparent text-[#8BB4CE] hover:bg-[#35E0FF]/10 hover:text-[#E6F7FF]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </nav>

        <span className="mx-1 h-4 w-px bg-[#35E0FF]/20" aria-hidden="true" />

        <button
          type="button"
          onClick={onEnterSmallMode}
          className="hud-cut-sm flex items-center gap-1.5 border border-[#35E0FF]/35 bg-[#091A2D]/70 px-2.5 py-1.5 text-xs text-[#A8CBE0] whitespace-nowrap shrink-0 transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
          title="Small mode (floating orb)"
          aria-label="Small mode"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          <span className="hidden xl:inline font-display tracking-[0.08em] uppercase">
            Orb
          </span>
        </button>

        {isElectron && (
          <div className="ml-1 flex items-center gap-1 border-l border-[#35E0FF]/20 pl-2">
            <button
              type="button"
              onClick={onMinimizeWindow}
              className="flex h-7 w-7 items-center justify-center text-[#8BB4CE] transition-colors hover:bg-[#35E0FF]/15 hover:text-[#E6F7FF]"
              title="Minimize"
              aria-label="Minimize window"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onMaximizeWindow}
              className="flex h-7 w-7 items-center justify-center text-[#8BB4CE] transition-colors hover:bg-[#35E0FF]/15 hover:text-[#E6F7FF]"
              title="Maximize or restore"
              aria-label="Maximize or restore window"
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={onCloseWindow}
              className="flex h-7 w-7 items-center justify-center text-[#8BB4CE] transition-colors hover:bg-[#FF4D5A]/25 hover:text-[#FF4D5A]"
              title="Hide to system tray"
              aria-label="Hide to system tray"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
