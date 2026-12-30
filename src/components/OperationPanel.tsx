import React from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  OctagonX,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  ApprovalRequest,
  OperationState,
  OperationStep,
} from '../types/tara';

interface OperationPanelProps {
  opState: OperationState;
  taskName: string;
  progress: number | null;
  steps: OperationStep[];
  approval?: ApprovalRequest;
  errorReason?: string;
  onAllowApproval: () => void;
  onCancelApproval: () => void;
  onEmergencyStop: () => void;
  emergencyStopHotkey: string;
}

const STATE_META: Record<OperationState, { label: string; colorClass: string }> = {
  idle: { label: 'Idle', colorClass: 'text-[#8BB4CE]' },
  listening: { label: 'Listening', colorClass: 'text-[#35E0FF]' },
  thinking: { label: 'Thinking', colorClass: 'text-[#35E0FF]' },
  doing: { label: 'Doing', colorClass: 'text-[#35E0FF]' },
  approval: { label: 'Awaiting Approval', colorClass: 'text-[#F5A623]' },
  done: { label: 'Done', colorClass: 'text-[#35E0FF]' },
  failed: { label: 'Failed', colorClass: 'text-[#FF4D5A]' },
};

export const OperationPanel: React.FC<OperationPanelProps> = ({
  opState,
  taskName,
  progress,
  steps,
  approval,
  errorReason,
  onAllowApproval,
  onCancelApproval,
  onEmergencyStop,
  emergencyStopHotkey,
}) => {
  const meta = STATE_META[opState];
  const isAmber = opState === 'approval';
  const isRed = opState === 'failed';
  const canStop =
    opState !== 'idle' && opState !== 'done' && opState !== 'failed';

  return (
    <section
      aria-label="Operation panel"
      className={`hud-panel flex min-h-0 flex-1 flex-col p-4 ${
        isAmber ? 'hud-panel-amber' : isRed ? 'hud-panel-red' : ''
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#35E0FF]/18 pb-2.5">
        <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-[#35E0FF] uppercase">
          Operation
        </h2>
        <span
          className={`font-display text-xs font-medium tracking-[0.08em] uppercase ${meta.colorClass}`}
        >
          {meta.label}
        </span>
      </div>

      {/* Task header & progress bar */}
      <div className="mt-3">
        <p className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
          Current task
        </p>
        <p className="mt-1 text-sm font-medium text-[#E6F7FF]">{taskName}</p>

        {progress !== null && (
          <div className="mt-2.5">
            <div className="flex items-center justify-between font-mono text-[10px] text-[#7FA6C0] tabular-nums">
              <span>Progress</span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden bg-[#35E0FF]/15">
              <div
                className={`h-full transition-all duration-300 ${
                  isAmber
                    ? 'bg-[#F5A623]'
                    : isRed
                      ? 'bg-[#FF4D5A]'
                      : 'bg-[#35E0FF]'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Scrollable step list / approval card / honest empty state */}
      <div className="hud-scroll mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        {isAmber && approval && (
          <div className="border border-[#F5A623]/60 bg-[#F5A623]/10 p-3">
            <div className="flex items-center gap-2 text-[#F5A623]">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span className="font-display text-xs font-semibold tracking-[0.08em] uppercase">
                {approval.risk} required
              </span>
            </div>
            <p className="mt-2 text-xs font-medium text-[#FFE6B8]">
              {approval.title}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#E9C98E]">
              {approval.actionSummary}
            </p>
            <div className="mt-2.5 border-t border-[#F5A623]/25 pt-2 font-mono text-[10px] text-[#E9C98E] break-all">
              <div>Target: {approval.target}</div>
              {approval.source && <div className="mt-0.5">Source: {approval.source}</div>}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-[#D6B06E]">
              {approval.safetyNote}
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onAllowApproval}
                className="hud-cut-sm border border-[#F5A623] bg-[#F5A623]/25 px-3 py-1.5 font-display text-xs font-semibold tracking-[0.08em] text-[#FFE8BD] uppercase transition-colors hover:bg-[#F5A623]/40"
              >
                Allow
              </button>
              <button
                type="button"
                onClick={onCancelApproval}
                className="hud-cut-sm border border-[#35E0FF]/35 bg-[#06121F]/80 px-3 py-1.5 font-display text-xs font-medium tracking-[0.08em] text-[#D6EEFA] uppercase transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {isRed && errorReason && (
          <div className="border border-[#FF4D5A]/55 bg-[#FF4D5A]/10 p-3 text-xs text-[#FFC4C9]">
            <div className="flex items-center gap-1.5 font-display font-semibold tracking-[0.08em] text-[#FF4D5A] uppercase">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Failure detail</span>
            </div>
            <p className="mt-1.5 leading-relaxed">{errorReason}</p>
          </div>
        )}

        {steps.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center border border-dashed border-[#35E0FF]/20 px-4 py-8 text-center">
            <p className="font-display text-xs tracking-[0.12em] text-[#8BB4CE] uppercase">
              No active steps
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#6E95B0]">
              When a command runs, Tara shows the full plan, verification step, and safety checks here (max 15 steps).
            </p>
          </div>
        ) : (
          <ol className="flex flex-col gap-2">
            {steps.map((step, index) => (
              <li
                key={step.id}
                className={`flex items-start gap-2.5 border px-2.5 py-2 text-xs ${
                  step.status === 'active'
                    ? 'border-[#35E0FF]/45 bg-[#35E0FF]/10 text-[#E6F7FF]'
                    : step.status === 'failed'
                      ? 'border-[#FF4D5A]/45 bg-[#FF4D5A]/10 text-[#FFC4C9]'
                      : step.status === 'done'
                        ? 'border-[#35E0FF]/16 bg-[#06121F]/45 text-[#9EC4DA]'
                        : 'border-[#35E0FF]/10 bg-[#06121F]/30 text-[#6B90A8]'
                }`}
              >
                <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center font-mono text-[10px] tabular-nums">
                  {step.status === 'done' ? (
                    <Check className="h-3.5 w-3.5 text-[#35E0FF]" />
                  ) : step.status === 'failed' ? (
                    <X className="h-3.5 w-3.5 text-[#FF4D5A]" />
                  ) : step.status === 'active' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#35E0FF]" />
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="leading-snug">{step.label}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Emergency Stop Control */}
      <div className="mt-3 border-t border-[#35E0FF]/15 pt-3">
        <button
          type="button"
          onClick={onEmergencyStop}
          disabled={!canStop}
          className={`hud-cut-sm flex w-full items-center justify-center gap-2 border px-3 py-2 font-display text-xs font-semibold tracking-[0.12em] uppercase transition-colors ${
            canStop
              ? 'border-[#FF4D5A]/70 bg-[#FF4D5A]/15 text-[#FF8C94] hover:bg-[#FF4D5A]/28 hover:text-[#FFD6D9]'
              : 'cursor-not-allowed border-[#35E0FF]/18 bg-[#06121F]/40 text-[#5C8098]'
          }`}
        >
          <OctagonX className="h-3.5 w-3.5" />
          <span>Stop</span>
          <span className="font-mono text-[10px] font-normal opacity-80">
            {emergencyStopHotkey}
          </span>
        </button>
      </div>
    </section>
  );
};
