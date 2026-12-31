import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppPackInspection,
  AssistantExpertise,
  ChatResponse,
  ClientContextPayload,
  DesktopSettingsState,
  LiveEventPayload,
  LocalCommandResult,
  MainLogEvent,
  MemoryCategory,
  MemoryEntry,
  OverlayStatePayload,
  PersistedLogEntry,
  PresentationMode,
  ReminderEntry,
  ReplyLanguage,
  SkillRecord,
  SystemMetrics,
  TaraBridge,
  UserProfile,
  WakeWordStatus,
  WindowMode,
} from './types';

// Inlined here (not imported at runtime from ./types) because Electron's
// sandboxed preload (sandbox: true) forbids local require('./...') calls.
const IPC_CHANNELS = {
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

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => {
    callback(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const taraBridge: TaraBridge = {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getInitialState: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_INITIAL_STATE) as Promise<{
      mode: WindowMode;
      settings: DesktopSettingsState;
      metrics: SystemMetrics;
    }>,
  setWindowMode: (mode: WindowMode) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_WINDOW_MODE, mode) as Promise<void>,
  setPresentationMode: (mode: PresentationMode) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_PRESENTATION_MODE, mode) as Promise<void>,
  setMuted: (muted: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_MUTED, muted) as Promise<void>,
  setStartWithWindows: (enabled: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_START_WITH_WINDOWS, enabled) as Promise<void>,
  saveModelSettings: (patch: {
    flashModelId?: string;
    liveModelId?: string;
    defaultLanguage?: ReplyLanguage;
  }) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_MODEL_SETTINGS, patch) as Promise<void>,
  saveApiKey: (apiKey: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_API_KEY, apiKey) as Promise<{
      ok: boolean;
      error?: string;
    }>,
  clearApiKey: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CLEAR_API_KEY) as Promise<{ ok: boolean }>,
  getKeyStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_KEY_STATUS) as Promise<{
      hasApiKey: boolean;
      encryptionAvailable: boolean;
    }>,
  getHelperStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_HELPER_STATUS) as Promise<{
      running: boolean;
      lastError: string | null;
    }>,
  runLocalCommand: (payload: { text: string; confirmed?: boolean }) =>
    ipcRenderer.invoke(IPC_CHANNELS.RUN_LOCAL_COMMAND, payload) as Promise<LocalCommandResult>,
  getLogs: (limit?: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_LOGS, limit) as Promise<{
      ok: boolean;
      logs: PersistedLogEntry[];
      error?: string;
    }>,
  undoAction: (logId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.UNDO_ACTION, logId) as Promise<{
      ok: boolean;
      detail?: string;
      error?: string;
      level?: number;
      muted?: boolean;
      undoneLogId?: string;
    }>,
  sendChat: (payload: {
    sessionId: string;
    message: string;
    model?: string;
    language?: ReplyLanguage;
    expertise?: AssistantExpertise;
    clientContext?: ClientContextPayload;
    profile?: UserProfile;
  }) => ipcRenderer.invoke(IPC_CHANNELS.SEND_CHAT, payload) as Promise<ChatResponse>,
  resetChat: (sessionId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.RESET_CHAT, sessionId) as Promise<void>,
  cancelActiveChat: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CANCEL_CHAT) as Promise<void>,
  getProfile: () =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_PROFILE) as Promise<{
      ok: boolean;
      profile: UserProfile;
      error?: string;
    }>,
  saveProfile: (profile: UserProfile) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_PROFILE, profile) as Promise<{
      ok: boolean;
      profile?: UserProfile;
      error?: string;
    }>,
  minimizeWindow: () =>
    ipcRenderer.invoke(IPC_CHANNELS.MINIMIZE) as Promise<void>,
  maximizeOrRestoreWindow: () =>
    ipcRenderer.invoke(IPC_CHANNELS.MAXIMIZE_TOGGLE) as Promise<void>,
  closeToTray: () =>
    ipcRenderer.invoke(IPC_CHANNELS.CLOSE_TO_TRAY) as Promise<void>,
  quitApp: () => ipcRenderer.invoke(IPC_CHANNELS.QUIT) as Promise<void>,
  openExternalUrl: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL, url) as Promise<{
      ok: boolean;
      error?: string;
    }>,
  liveStart: (opts: {
    model?: string;
    language?: ReplyLanguage;
    voiceName?: string;
    clientContext?: ClientContextPayload;
    profile?: UserProfile;
  }) => ipcRenderer.invoke(IPC_CHANNELS.LIVE_START, opts) as Promise<{ ok: boolean; error?: string }>,
  liveSendAudio: (base64Pcm16k: string) => {
    ipcRenderer.send(IPC_CHANNELS.LIVE_SEND_AUDIO, base64Pcm16k);
  },
  liveSendText: (text: string) => {
    ipcRenderer.send(IPC_CHANNELS.LIVE_SEND_TEXT, text);
  },
  liveStop: () => ipcRenderer.invoke(IPC_CHANNELS.LIVE_STOP) as Promise<void>,
  getWakeWordStatus: () =>
    ipcRenderer.invoke(IPC_CHANNELS.WAKE_WORD_STATUS) as Promise<WakeWordStatus>,
  setWakeWordEnabled: (enabled: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.WAKE_WORD_SET_ENABLED, enabled) as Promise<WakeWordStatus>,
  listMemories: (limit?: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_LIST, limit) as Promise<{
      ok: boolean;
      memories: MemoryEntry[];
      error?: string;
    }>,
  addMemory: (payload: { content: string; category: MemoryCategory }) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_ADD, payload) as Promise<{
      ok: boolean;
      memory?: MemoryEntry;
      error?: string;
    }>,
  updateMemory: (payload: { id: string; content: string; category?: MemoryCategory }) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_UPDATE, payload) as Promise<{
      ok: boolean;
      memory?: MemoryEntry;
      error?: string;
    }>,
  deleteMemory: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, id) as Promise<{
      ok: boolean;
      deletedId?: string;
      error?: string;
    }>,
  exportMemories: () =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_EXPORT) as Promise<{
      ok: boolean;
      path?: string;
      count?: number;
      error?: string;
    }>,
  backupMemoryDb: () =>
    ipcRenderer.invoke(IPC_CHANNELS.MEMORY_BACKUP) as Promise<{
      ok: boolean;
      path?: string;
      sizeBytes?: number;
      error?: string;
    }>,
  listReminders: (includeDone?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMINDER_LIST, includeDone) as Promise<{
      ok: boolean;
      reminders: ReminderEntry[];
      error?: string;
    }>,
  cancelReminder: (id: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.REMINDER_CANCEL, id) as Promise<{
      ok: boolean;
      id?: string;
      error?: string;
    }>,
  inspectAppPacks: () =>
    ipcRenderer.invoke(IPC_CHANNELS.APP_PACKS_INSPECT) as Promise<AppPackInspection>,
  runAppPackAction: (payload: {
    pack: string;
    action: string;
    params?: Record<string, unknown>;
    confirmed?: boolean;
  }) => ipcRenderer.invoke(IPC_CHANNELS.APP_PACK_ACTION, payload) as Promise<Record<string, unknown>>,
  listSkills: () =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_LIST) as Promise<{
      ok: boolean;
      staged: SkillRecord[];
      installed: SkillRecord[];
      error?: string;
    }>,
  stageSkill: (payload: { name: string; description: string; code: string; testCode: string }) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_STAGE, payload) as Promise<{
      ok: boolean;
      skill?: SkillRecord;
      issues?: string[];
      detail?: string;
      error?: string;
    }>,
  approveSkill: (payload: { name: string; confirmed?: boolean }) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_APPROVE, payload) as Promise<{
      ok: boolean;
      requiresConfirm?: boolean;
      path?: string;
      detail?: string;
      error?: string;
    }>,
  deleteSkill: (name: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_DELETE, name) as Promise<{
      ok: boolean;
      deleted?: string;
      error?: string;
    }>,
  runSkill: (payload: { name: string; input?: Record<string, unknown>; confirmed?: boolean }) =>
    ipcRenderer.invoke(IPC_CHANNELS.SKILLS_RUN, payload) as Promise<{
      ok: boolean;
      requiresConfirm?: boolean;
      stdout?: string;
      stderr?: string;
      exitCode?: number;
      detail?: string;
      error?: string;
    }>,
  onMetrics: (cb) => subscribe<SystemMetrics>(IPC_CHANNELS.METRICS_UPDATE, cb),
  onEmergencyStop: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(IPC_CHANNELS.EMERGENCY_STOP, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EMERGENCY_STOP, listener);
    };
  },
  onPushToTalk: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(IPC_CHANNELS.PUSH_TO_TALK, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PUSH_TO_TALK, listener);
    };
  },
  onWakeWordDetected: (cb) =>
    subscribe<{ model: string; score: number }>(IPC_CHANNELS.WAKE_WORD_DETECTED, cb),
  onReminderDue: (cb) => subscribe<ReminderEntry>(IPC_CHANNELS.REMINDER_DUE, cb),
  onLiveEvent: (cb) => subscribe<LiveEventPayload>(IPC_CHANNELS.LIVE_EVENT, cb),
  onWindowVisibility: (cb) =>
    subscribe<boolean>(IPC_CHANNELS.WINDOW_VISIBILITY, cb),
  onWindowModeChanged: (cb) =>
    subscribe<WindowMode>(IPC_CHANNELS.WINDOW_MODE_CHANGED, cb),
  onMuteChanged: (cb) => subscribe<boolean>(IPC_CHANNELS.MUTE_CHANGED, cb),
  sendOverlayState: (state: OverlayStatePayload) => {
    ipcRenderer.send(IPC_CHANNELS.OVERLAY_STATE, state);
  },
  previewOverlay: (visible?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.OVERLAY_PREVIEW, visible) as Promise<void>,
  onOverlayState: (cb) => subscribe<OverlayStatePayload>(IPC_CHANNELS.OVERLAY_STATE, cb),
  onMainError: (cb) => subscribe<MainLogEvent>(IPC_CHANNELS.MAIN_ERROR, cb),
};

contextBridge.exposeInMainWorld('taraBridge', taraBridge);
