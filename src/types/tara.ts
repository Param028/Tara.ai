export type WindowMode = 'full' | 'orb';

export type PresentationMode = 'full' | 'orb' | 'tray' | 'bezel';

export type ScreenId = 'hud' | 'history' | 'memory' | 'skills' | 'settings';

export type VoiceMode = 'voice' | 'chat';

export type AssistantExpertise = 'auto' | 'architect';

export type ReplyLanguage = 'auto' | 'en' | 'hi' | 'mr';

export type OperationState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'doing'
  | 'approval'
  | 'done'
  | 'failed';

export type CoreVisualMode =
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
  mode: CoreVisualMode;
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

export interface ApiUsageLimits {
  rpmLimit: number | null;
  rpdLimit: number | null;
  tpmLimit: number | null;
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
  listMemories: (limit?: number) => Promise<{ ok: boolean; memories: MemoryEntry[]; error?: string }>;
  addMemory: (payload: { content: string; category: MemoryCategory }) => Promise<{ ok: boolean; memory?: MemoryEntry; error?: string }>;
  updateMemory: (payload: { id: string; content: string; category?: MemoryCategory }) => Promise<{ ok: boolean; memory?: MemoryEntry; error?: string }>;
  deleteMemory: (id: string) => Promise<{ ok: boolean; deletedId?: string; error?: string }>;
  exportMemories: () => Promise<{ ok: boolean; path?: string; count?: number; error?: string }>;
  backupMemoryDb: () => Promise<{ ok: boolean; path?: string; sizeBytes?: number; error?: string }>;
  listReminders: (includeDone?: boolean) => Promise<{ ok: boolean; reminders: ReminderEntry[]; error?: string }>;
  cancelReminder: (id: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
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

export interface ChatMessage {
  id: string;
  sender: 'tara' | 'user' | 'system';
  text: string;
  language?: ReplyLanguage | 'mixed';
  timestamp: string;
  note?: string;
  isError?: boolean;
}

export interface OperationStep {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done' | 'failed';
  detail?: string;
}

export interface ApprovalRequest {
  title: string;
  risk: 'Confirm' | 'High';
  actionSummary: string;
  target: string;
  source?: string;
  safetyNote: string;
}

export interface ActionLogEntry {
  id: string;
  timestamp: string;
  action: string;
  category: 'Core Demo' | 'System' | 'Safety' | 'Chat';
  outcome: 'Done' | 'Failed' | 'Cancelled' | 'Preview';
  detail: string;
  undoable: boolean;
  undone?: boolean;
  persisted?: boolean;
}

export interface DemoPreferences {
  flashModelId: string;
  liveModelId: string;
  liveVoiceName: string;
  pushToTalkHotkey: string;
  emergencyStopHotkey: string;
  startWithWindows: boolean;
  sourceDir: string;
  dataDir: string;
  defaultLanguage: ReplyLanguage;
}
