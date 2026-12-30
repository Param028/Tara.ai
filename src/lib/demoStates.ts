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
    label: 'Idle',
    opState: 'idle',
    taskName: 'Standing by',
    progress: null,
    steps: [],
  },
  {
    mode: 'listening',
    label: 'Listening',
    opState: 'listening',
    taskName: 'Voice capture preview',
    progress: null,
    steps: [
      { id: 'l1', label: 'Radial wave ring reactive', status: 'active' },
      { id: 'l2', label: 'Wake word / Push-to-talk (Phase 5)', status: 'pending' },
    ],
  },
  {
    mode: 'speaking',
    label: 'Speaking',
    opState: 'doing',
    taskName: 'Speech output preview',
    progress: null,
    steps: [
      { id: 'sp1', label: 'Voice envelope synced to ring', status: 'active' },
      { id: 'sp2', label: 'Interrupt stops speech immediately', status: 'pending' },
    ],
  },
  {
    mode: 'thinking',
    label: 'Thinking',
    opState: 'thinking',
    taskName: 'Planning response',
    progress: null,
    steps: [
      { id: 't1', label: 'Check local rule match first', status: 'done' },
      { id: 't2', label: 'Route complex request to Gemini (Phase 2)', status: 'active' },
      { id: 't3', label: 'Safety layer validation', status: 'pending' },
    ],
  },
  {
    mode: 'brightness',
    label: 'Brightness',
    opState: 'doing',
    taskName: 'Adjust screen brightness (Demo)',
    progress: 72,
    hasLevelSlider: true,
    levelLabel: 'Brightness level',
    defaultLevel: 72,
    steps: [
      { id: 'b1', label: 'Matched local rule without Gemini', status: 'done' },
      { id: 'b2', label: 'Set internal display level', status: 'active' },
      { id: 'b3', label: 'Verify actual WMI level (Phase 3)', status: 'pending' },
    ],
  },
  {
    mode: 'volume',
    label: 'Volume',
    opState: 'doing',
    taskName: 'Adjust master volume (Demo)',
    progress: 64,
    hasLevelSlider: true,
    levelLabel: 'Volume level',
    defaultLevel: 64,
    steps: [
      { id: 'v1', label: 'Matched local rule without Gemini', status: 'done' },
      { id: 'v2', label: 'Update Windows endpoint volume', status: 'active' },
      { id: 'v3', label: 'Verify read-back level (Phase 3)', status: 'pending' },
    ],
  },
  {
    mode: 'open',
    label: 'Open',
    opState: 'doing',
    taskName: 'Launch application (Demo)',
    progress: 60,
    steps: [
      { id: 'o1', label: 'Resolve installed app path', status: 'done' },
      { id: 'o2', label: 'Launch window process', status: 'active' },
      { id: 'o3', label: 'Confirm foreground handle', status: 'pending' },
    ],
  },
  {
    mode: 'close',
    label: 'Close',
    opState: 'doing',
    taskName: 'Close application (Demo)',
    progress: 50,
    steps: [
      { id: 'c1', label: 'Inspect unsaved work prompt', status: 'done' },
      { id: 'c2', label: 'Send graceful WM_CLOSE signal', status: 'active' },
      { id: 'c3', label: 'Verify process exited', status: 'pending' },
    ],
  },
  {
    mode: 'install',
    label: 'Install',
    opState: 'doing',
    taskName: 'Install package via winget (Demo)',
    progress: 48,
    hasLevelSlider: true,
    levelLabel: 'Download progress',
    defaultLevel: 48,
    supportsIndeterminate: true,
    steps: [
      { id: 'i1', label: 'Verify publisher and source', status: 'done' },
      { id: 'i2', label: 'Download to D:\\TaraData\\cache', status: 'active' },
      { id: 'i3', label: 'Request D: install directory', status: 'pending' },
    ],
  },
  {
    mode: 'delete',
    label: 'Delete',
    opState: 'doing',
    taskName: 'Move item to Recycle Bin (Demo)',
    progress: 68,
    steps: [
      { id: 'd1', label: 'Safety approval confirmed', status: 'done' },
      { id: 'd2', label: 'Send to Windows Recycle Bin', status: 'active' },
      { id: 'd3', label: 'Log path for undo reference', status: 'pending' },
    ],
  },
  {
    mode: 'code',
    label: 'Code',
    opState: 'doing',
    taskName: 'Write document / code (Demo)',
    progress: 55,
    steps: [
      { id: 'w1', label: 'Prepare target file on D:', status: 'done' },
      { id: 'w2', label: 'Write file contents', status: 'active' },
      { id: 'w3', label: 'Ask approval before running code', status: 'pending' },
    ],
  },
  {
    mode: 'search',
    label: 'Search',
    opState: 'doing',
    taskName: 'Search files & web (Demo)',
    progress: 40,
    steps: [
      { id: 's1', label: 'Index local query parameters', status: 'done' },
      { id: 's2', label: 'Scan matching targets', status: 'active' },
      { id: 's3', label: 'Summarize results cleanly', status: 'pending' },
    ],
  },
  {
    mode: 'approval',
    label: 'Approval',
    opState: 'approval',
    taskName: 'Awaiting boss confirmation',
    progress: 35,
    steps: [
      { id: 'a1', label: 'Safety layer classified action: Confirm', status: 'done' },
      { id: 'a2', label: 'Waiting for Allow or Cancel', status: 'active' },
      { id: 'a3', label: 'Execution blocked until approved', status: 'pending' },
    ],
    approval: {
      title: 'Demo Safety Check: Delete file to Recycle Bin',
      risk: 'Confirm',
      actionSummary: 'Move old draft report into the Windows Recycle Bin.',
      target: 'D:\\TaraData\\workspace\\draft-v1.docx',
      source: 'Phase 1 Safety Layer Demo',
      safetyNote:
        'Demo only — no files exist or are modified. In Phase 4, risky actions always pause here.',
    },
  },
  {
    mode: 'done',
    label: 'Done',
    opState: 'done',
    taskName: 'Task completed (Demo)',
    progress: 100,
    steps: [
      { id: 'dn1', label: 'Action executed', status: 'done' },
      { id: 'dn2', label: 'Result verified — returns to idle in 1s', status: 'done' },
    ],
  },
  {
    mode: 'failed',
    label: 'Failed',
    opState: 'failed',
    taskName: 'Task failed (Demo)',
    progress: null,
    errorReason: 'Demo error: helper returned non-zero exit code. Returns to idle in 1s.',
    steps: [
      { id: 'f1', label: 'Attempted tool call', status: 'done' },
      { id: 'f2', label: 'Verification failed — reported honestly', status: 'failed' },
    ],
  },
];

export const DEMO_PRESET_MAP = Object.fromEntries(
  DEMO_PRESETS.map((preset) => [preset.mode, preset])
) as Record<CoreVisualMode, DemoPreset>;
