import type {
  ApprovalRequest,
  CoreVisualMode,
  OperationState,
  OperationStep,
} from '../types/tara';

export interface DemoPreset {
  mode: CoreVisualMode;
  label: string;
  opState: OperationState;
  taskName: string;
  progress: number | null;
  steps: OperationStep[];
  approval?: ApprovalRequest;
  hasLevelSlider?: boolean;
  levelLabel?: string;
  defaultLevel?: number;
  supportsIndeterminate?: boolean;
  errorReason?: string;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    mode: 'idle',
    label: 'Ready',
    opState: 'idle',
    taskName: 'Standing by',
    progress: null,
    steps: [],
  },
  {
    mode: 'listening',
    label: 'Listening',
    opState: 'listening',
    taskName: 'Listening for speech',
    progress: null,
    steps: [
      { id: 'l1', label: 'Capturing microphone audio', status: 'active' },
      { id: 'l2', label: 'Streaming to Gemini Live', status: 'pending' },
    ],
  },
  {
    mode: 'speaking',
    label: 'Speaking',
    opState: 'doing',
    taskName: 'Speaking response',
    progress: null,
    steps: [
      { id: 'sp1', label: 'Playing live voice reply', status: 'active' },
      { id: 'sp2', label: 'Speak or press Stop to interrupt', status: 'pending' },
    ],
  },
  {
    mode: 'thinking',
    label: 'Thinking',
    opState: 'thinking',
    taskName: 'Planning response',
    progress: null,
    steps: [
      { id: 't1', label: 'Checked local rules', status: 'done' },
      { id: 't2', label: 'Waiting for Gemini reply', status: 'active' },
      { id: 't3', label: 'Verify output', status: 'pending' },
    ],
  },
  {
    mode: 'brightness',
    label: 'Brightness',
    opState: 'doing',
    taskName: 'Adjust screen brightness',
    progress: null,
    defaultLevel: 72,
    steps: [],
  },
  {
    mode: 'volume',
    label: 'Volume',
    opState: 'doing',
    taskName: 'Adjust master volume',
    progress: null,
    defaultLevel: 64,
    steps: [],
  },
  {
    mode: 'open',
    label: 'Open',
    opState: 'doing',
    taskName: 'Launch application',
    progress: null,
    steps: [],
  },
  {
    mode: 'close',
    label: 'Close',
    opState: 'doing',
    taskName: 'Close application',
    progress: null,
    steps: [],
  },
  {
    mode: 'install',
    label: 'Install',
    opState: 'doing',
    taskName: 'Install package via winget',
    progress: null,
    supportsIndeterminate: true,
    steps: [],
  },
  {
    mode: 'delete',
    label: 'Delete',
    opState: 'doing',
    taskName: 'Move item to Recycle Bin',
    progress: null,
    steps: [],
  },
  {
    mode: 'code',
    label: 'Code',
    opState: 'doing',
    taskName: 'Write document / code',
    progress: null,
    steps: [],
  },
  {
    mode: 'search',
    label: 'Search',
    opState: 'doing',
    taskName: 'Search files & web',
    progress: null,
    steps: [],
  },
  {
    mode: 'approval',
    label: 'Approval',
    opState: 'approval',
    taskName: 'Awaiting confirmation',
    progress: null,
    steps: [],
  },
  {
    mode: 'done',
    label: 'Done',
    opState: 'done',
    taskName: 'Task completed',
    progress: 100,
    steps: [],
  },
  {
    mode: 'failed',
    label: 'Failed',
    opState: 'failed',
    taskName: 'Task failed',
    progress: null,
    steps: [],
  },
];

export const DEMO_PRESET_MAP = Object.fromEntries(
  DEMO_PRESETS.map((preset) => [preset.mode, preset])
) as Record<CoreVisualMode, DemoPreset>;
