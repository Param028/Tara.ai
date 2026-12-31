export type WindowMode = 'full' | 'orb';

export type PresentationMode = 'full' | 'orb' | 'tray' | 'bezel';

export type ReplyLanguage = 'auto' | 'en' | 'hi' | 'mr';

export type AssistantExpertise = 'auto' | 'architect';

export type OverlayCoreMode =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'thinking'
  | 'brightness'
  | 'volume'
  | 'open'
  | 'close'
  | 'install'
  | 'delete'
  | 'code'
  | 'search'
  | 'approval'
  | 'done'
  | 'failed';

export interface OverlayStatePayload {
  visible: boolean;
  mode: OverlayCoreMode;
  level: number;
  indeterminate?: boolean;
  audioLevel: number;
  micActive: boolean;
  label?: string;
}

export interface SystemMetrics {
  cpuPercent: number | null;
  ramUsedGb: number | null;
  ramTotalGb: number | null;
  ramPercent: number | null;
  batteryPercent: number | null;
  batteryCharging: boolean | null;
  platform: string;
  sampledAt: string;
}

export interface DesktopSettingsState {
  startWithWindows: boolean;
  muted: boolean;
  dataDir: string;
  sourceDir: string;
  flashModelId: string;
  liveModelId: string;
  defaultLanguage: ReplyLanguage;
  hasApiKey: boolean;
  encryptionAvailable: boolean;
  helperRunning: boolean;
  helperError: string | null;
}

export interface MainLogEvent {
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  timestamp: string;
}

export interface ApiUsageTokens {
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  totalTokens: number;
}

export interface UserProfile {
  fullName: string;
  nickname: string;
  email: string;
  phone: string;
  city: string;
  roleOrOrg: string;
  notes: string;
  updatedAt?: string;
}

export interface ClientContextPayload {
  localDateTime: string;
  dateLabel: string;
  timeLabel: string;
  timeZone: string;
  utcOffset: string;
  locale: string;
  locationLabel: string;
  coordinates?: { lat: number; lon: number };
}

export interface ChatResponse {
  ok: boolean;
  reply?: string;
  model?: string;
  turnCount?: number;
  error?: string;
  status?: number;
  latencyMs?: number;
  usage?: ApiUsageTokens;
  retryAfterSec?: number;
}

export interface PersistedLogEntry {
  id: string;
  timestamp: string;
  action: string;
  category: string;
  tool: string;
  outcome: string;
  detail: string;
  undoable: boolean;
  undone: boolean;
}

export interface LocalCommandResult {
  matched: boolean;
  ok: boolean;
  blocked?: boolean;
  requiresConfirm?: boolean;
  confirmTool?: string;
  confirmTarget?: string;
  confirmSource?: string;
  confirmReason?: string;
  coreMode?: 'volume' | 'brightness' | 'open' | 'close' | 'install' | 'delete' | 'code' | 'search' | 'done' | 'failed';
  indeterminate?: boolean;
  level?: number;
  muted?: boolean;
  tool?: string;
  reply?: string;
  detail?: string;
  error?: string;
  logEntry?: PersistedLogEntry;
}

export type LiveEventPayload =
  | { type: 'status'; state: 'connecting' | 'reconnecting'; message: string }
  | { type: 'ready'; model: string; voiceName: string; reconnected?: boolean }
  | { type: 'audio'; data: string }
  | { type: 'inputTranscript'; text: string }
  | { type: 'outputTranscript'; text: string }
  | { type: 'interrupted' }
  | { type: 'turnComplete' }
  | { type: 'closed'; reason?: string }
  | { type: 'error'; message: string };

export interface WakeWordStatus {
  ok: boolean;
  available?: boolean;
  running?: boolean;
  modelPath?: string;
  threshold?: number;
  reason?: string | null;
  hasOpenWakeWord?: boolean;
  hasAudioInput?: boolean;
  hasModelFile?: boolean;
  trainingSteps?: string[];
  error?: string;
}

export type MemoryCategory = 'fact' | 'preference' | 'project' | 'person' | 'note';

export interface MemoryEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  category: MemoryCategory;
  content: string;
}

export interface ReminderEntry {
  id: string;
  createdAt?: string;
  dueAt: string;
  title: string;
  kind: 'timer' | 'reminder' | 'scheduled';
  status?: 'pending' | 'fired' | 'cancelled';
}

export interface EmailDraft {
  id: string;
  createdAt: string;
  updatedAt: string;
  recipient: string;
  subject: string;
  body: string;
  status: 'draft' | 'sent';
}

export interface AppPackStatus {
  ok: boolean;
  pack: string;
  installed: boolean;
  executable?: string | null;
  running?: boolean;
  methods: string[];
  helperElevated?: boolean;
  requiresAdminNote?: boolean;
  uacBypassAllowed?: boolean;
  note?: string;
  detail?: string;
}

export interface AppPackInspection {
  ok: boolean;
  platform?: string;
  pywinautoInstalled?: boolean;
  helperElevated?: boolean;
  screenshotClickingPolicy?: string;
  packs: AppPackStatus[];
  error?: string;
}

export interface SkillRecord {
  name: string;
  description: string;
  status: 'staged' | 'installed';
  createdAt: string;
  approvedAt?: string;
  codeSha256: string;
  testPassed: boolean;
  testExitCode: number;
  testStdout: string;
  testStderr: string;
  code: string;
  testCode: string;
}

export interface TaraBridge {
  isElectron: true;
  platform: string;
  versions: {
    electron: string;
    chrome: string;
    node: string;
  };
  getInitialState: () => Promise<{
    mode: WindowMode;
    settings: DesktopSettingsState;
    metrics: SystemMetrics;
  }>;
  setWindowMode: (mode: WindowMode) => Promise<void>;
  setPresentationMode: (mode: PresentationMode) => Promise<void>;
  setMuted: (muted: boolean) => Promise<void>;
  setStartWithWindows: (enabled: boolean) => Promise<void>;
  saveModelSettings: (patch: {
    flashModelId?: string;
    liveModelId?: string;
    defaultLanguage?: ReplyLanguage;
  }) => Promise<void>;
  saveApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  clearApiKey: () => Promise<{ ok: boolean }>;
  getKeyStatus: () => Promise<{ hasApiKey: boolean; encryptionAvailable: boolean }>;
  getHelperStatus: () => Promise<{ running: boolean; lastError: string | null }>;
  runLocalCommand: (payload: {
    text: string;
    confirmed?: boolean;
  }) => Promise<LocalCommandResult>;
  getLogs: (limit?: number) => Promise<{ ok: boolean; logs: PersistedLogEntry[]; error?: string }>;
  undoAction: (logId: string) => Promise<{
    ok: boolean;
    detail?: string;
    error?: string;
    level?: number;
    muted?: boolean;
    undoneLogId?: string;
  }>;
  sendChat: (payload: {
    sessionId: string;
    message: string;
    model?: string;
    language?: ReplyLanguage;
    expertise?: AssistantExpertise;
    clientContext?: ClientContextPayload;
    profile?: UserProfile;
  }) => Promise<ChatResponse>;
  resetChat: (sessionId: string) => Promise<void>;
  cancelActiveChat: () => Promise<void>;
  getProfile: () => Promise<{ ok: boolean; profile: UserProfile; error?: string }>;
  saveProfile: (profile: UserProfile) => Promise<{ ok: boolean; profile?: UserProfile; error?: string }>;
  minimizeWindow: () => Promise<void>;
  maximizeOrRestoreWindow: () => Promise<void>;
  closeToTray: () => Promise<void>;
  quitApp: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<{ ok: boolean; error?: string }>;
  // Phase 5 — Live voice & Wake Word
  liveStart: (opts: {
    model?: string;
    language?: ReplyLanguage;
    voiceName?: string;
    clientContext?: ClientContextPayload;
    profile?: UserProfile;
  }) => Promise<{ ok: boolean; error?: string }>;
  liveSendAudio: (base64Pcm16k: string) => void;
  liveSendText: (text: string) => void;
  liveStop: () => Promise<void>;
  getWakeWordStatus: () => Promise<WakeWordStatus>;
  setWakeWordEnabled: (enabled: boolean) => Promise<WakeWordStatus>;
  // Phase 6 — Memory & Reminders
  listMemories: (limit?: number) => Promise<{ ok: boolean; memories: MemoryEntry[]; error?: string }>;
  addMemory: (payload: { content: string; category: MemoryCategory }) => Promise<{ ok: boolean; memory?: MemoryEntry; error?: string }>;
  updateMemory: (payload: { id: string; content: string; category?: MemoryCategory }) => Promise<{ ok: boolean; memory?: MemoryEntry; error?: string }>;
  deleteMemory: (id: string) => Promise<{ ok: boolean; deletedId?: string; error?: string }>;
  exportMemories: () => Promise<{ ok: boolean; path?: string; count?: number; error?: string }>;
  backupMemoryDb: () => Promise<{ ok: boolean; path?: string; sizeBytes?: number; error?: string }>;
  listReminders: (includeDone?: boolean) => Promise<{ ok: boolean; reminders: ReminderEntry[]; error?: string }>;
  cancelReminder: (id: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
  // Phase 7 — App Packs & New Skills
  inspectAppPacks: () => Promise<AppPackInspection>;
  runAppPackAction: (payload: {
    pack: string;
    action: string;
    params?: Record<string, unknown>;
    confirmed?: boolean;
  }) => Promise<Record<string, unknown>>;
  listSkills: () => Promise<{ ok: boolean; staged: SkillRecord[]; installed: SkillRecord[]; error?: string }>;
  stageSkill: (payload: {
    name: string;
    description: string;
    code: string;
    testCode: string;
  }) => Promise<{ ok: boolean; skill?: SkillRecord; issues?: string[]; detail?: string; error?: string }>;
  approveSkill: (payload: {
    name: string;
    confirmed?: boolean;
  }) => Promise<{ ok: boolean; requiresConfirm?: boolean; path?: string; detail?: string; error?: string }>;
  deleteSkill: (name: string) => Promise<{ ok: boolean; deleted?: string; error?: string }>;
  runSkill: (payload: {
    name: string;
    input?: Record<string, unknown>;
    confirmed?: boolean;
  }) => Promise<{ ok: boolean; requiresConfirm?: boolean; stdout?: string; stderr?: string; exitCode?: number; detail?: string; error?: string }>;
  onMetrics: (callback: (metrics: SystemMetrics) => void) => () => void;
  onEmergencyStop: (callback: () => void) => () => void;
  onPushToTalk: (callback: () => void) => () => void;
  onWakeWordDetected: (callback: (payload: { model: string; score: number }) => void) => () => void;
  onReminderDue: (callback: (reminder: ReminderEntry) => void) => () => void;
  onLiveEvent: (callback: (event: LiveEventPayload) => void) => () => void;
  onWindowVisibility: (callback: (visible: boolean) => void) => () => void;
  onWindowModeChanged: (callback: (mode: WindowMode) => void) => () => void;
  onMuteChanged: (callback: (muted: boolean) => void) => () => void;
  sendOverlayState: (state: OverlayStatePayload) => void;
  previewOverlay: (visible?: boolean) => Promise<void>;
  onOverlayState: (callback: (state: OverlayStatePayload) => void) => () => void;
  onMainError: (callback: (entry: MainLogEvent) => void) => () => void;
}

export const IPC_CHANNELS = {
  GET_INITIAL_STATE: 'tara:get-initial-state',
  SET_WINDOW_MODE: 'tara:set-window-mode',
  SET_PRESENTATION_MODE: 'tara:set-presentation-mode',
  SET_MUTED: 'tara:set-muted',
  SET_START_WITH_WINDOWS: 'tara:set-start-with-windows',
  SAVE_MODEL_SETTINGS: 'tara:save-model-settings',
  SAVE_API_KEY: 'tara:save-api-key',
  CLEAR_API_KEY: 'tara:clear-api-key',
  GET_KEY_STATUS: 'tara:get-key-status',
  GET_HELPER_STATUS: 'tara:get-helper-status',
  RUN_LOCAL_COMMAND: 'tara:run-local-command',
  GET_LOGS: 'tara:get-logs',
  UNDO_ACTION: 'tara:undo-action',
  SEND_CHAT: 'tara:send-chat',
  RESET_CHAT: 'tara:reset-chat',
  CANCEL_CHAT: 'tara:cancel-chat',
  GET_PROFILE: 'tara:get-profile',
  SAVE_PROFILE: 'tara:save-profile',
  LIVE_START: 'tara:live-start',
  LIVE_SEND_AUDIO: 'tara:live-send-audio',
  LIVE_SEND_TEXT: 'tara:live-send-text',
  LIVE_STOP: 'tara:live-stop',
  LIVE_EVENT: 'tara:live-event',
  WAKE_WORD_STATUS: 'tara:wake-word-status',
  WAKE_WORD_SET_ENABLED: 'tara:wake-word-set-enabled',
  WAKE_WORD_DETECTED: 'tara:wake-word-detected',
  MEMORY_LIST: 'tara:memory-list',
  MEMORY_ADD: 'tara:memory-add',
  MEMORY_UPDATE: 'tara:memory-update',
  MEMORY_DELETE: 'tara:memory-delete',
  MEMORY_EXPORT: 'tara:memory-export',
  MEMORY_BACKUP: 'tara:memory-backup',
  REMINDER_LIST: 'tara:reminder-list',
  REMINDER_CANCEL: 'tara:reminder-cancel',
  REMINDER_DUE: 'tara:reminder-due',
  APP_PACKS_INSPECT: 'tara:app-packs-inspect',
  APP_PACK_ACTION: 'tara:app-pack-action',
  SKILLS_LIST: 'tara:skills-list',
  SKILLS_STAGE: 'tara:skills-stage',
  SKILLS_APPROVE: 'tara:skills-approve',
  SKILLS_DELETE: 'tara:skills-delete',
  SKILLS_RUN: 'tara:skills-run',
  PUSH_TO_TALK: 'tara:push-to-talk',
  MINIMIZE: 'tara:window-minimize',
  MAXIMIZE_TOGGLE: 'tara:window-maximize-toggle',
  CLOSE_TO_TRAY: 'tara:window-close-to-tray',
  QUIT: 'tara:app-quit',
  OPEN_EXTERNAL: 'tara:open-external',
  METRICS_UPDATE: 'tara:metrics-update',
  EMERGENCY_STOP: 'tara:emergency-stop',
  WINDOW_VISIBILITY: 'tara:window-visibility',
  WINDOW_MODE_CHANGED: 'tara:window-mode-changed',
  MUTE_CHANGED: 'tara:mute-changed',
  OVERLAY_STATE: 'tara:overlay-state',
  OVERLAY_PREVIEW: 'tara:overlay-preview',
  MAIN_ERROR: 'tara:main-error',
} as const;
