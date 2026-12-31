import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  shell,
  Tray,
} from 'electron';
import { resetChatSession, sendGeminiChatTurn } from './geminiClient';
import { HelperClient } from './helperClient';
import { DesktopLiveManager } from './liveClient';
import { matchLocalRule } from './localRules';
import { getDataDir, writeLog } from './logger';
import {
  clearApiKey,
  getPersistedModels,
  getUserProfile,
  hasStoredApiKey,
  isEncryptionAvailable,
  saveApiKey,
  savePersistedModels,
  saveUserProfile,
} from './secretStore';
import {
  IPC_CHANNELS,
  type AppPackInspection,
  type AssistantExpertise,
  type ClientContextPayload,
  type DesktopSettingsState,
  type LocalCommandResult,
  type MemoryCategory,
  type MemoryEntry,
  type OverlayStatePayload,
  type PersistedLogEntry,
  type PresentationMode,
  type ReminderEntry,
  type ReplyLanguage,
  type SkillRecord,
  type SystemMetrics,
  type UserProfile,
  type WakeWordStatus,
  type WindowMode,
} from './types';

const DEV_SERVER_URL = process.env.TARA_DEV_URL || 'http://127.0.0.1:3000';
const EMERGENCY_STOP_ACCELERATOR = 'CommandOrControl+Alt+Escape';
const PUSH_TO_TALK_ACCELERATOR = 'CommandOrControl+Shift+Space';

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let overlayReady = false;
let overlayHideTimer: NodeJS.Timeout | null = null;
let overlayPreviewTimer: NodeJS.Timeout | null = null;
let overlayWantedByBackground = false;
let overlayPinned = false;
let lastOverlayState: OverlayStatePayload = {
  visible: false,
  mode: 'idle',
  level: 72,
  audioLevel: 0,
  micActive: false,
  label: 'Idle',
};
let tray: Tray | null = null;
let isQuitting = false;
let currentMode: WindowMode = 'full';
let lastFullBounds: Electron.Rectangle = { x: 0, y: 0, width: 1380, height: 840 };
let metricsTimer: NodeJS.Timeout | null = null;
let previousCpuTotals: { idle: number; total: number } | null = null;
let activeChatAbort: AbortController | null = null;

const helper = new HelperClient();
const liveManager = new DesktopLiveManager((event) => {
  broadcast(IPC_CHANNELS.LIVE_EVENT, event);
});

const desktopSettings: DesktopSettingsState = {
  startWithWindows: false,
  muted: false,
  dataDir: 'D:\\TaraData',
  sourceDir: 'D:\\Tara',
  flashModelId: 'gemini-3.5-flash-lite',
  liveModelId: 'gemini-4-live',
  defaultLanguage: 'auto',
  hasApiKey: false,
  encryptionAvailable: false,
  helperRunning: false,
  helperError: null,
};

function createTrayImage(): Electron.NativeImage {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="6" fill="#06121F"/>
      <circle cx="16" cy="16" r="11" fill="none" stroke="#35E0FF" stroke-width="1.5" stroke-dasharray="3 2"/>
      <circle cx="16" cy="16" r="5.5" fill="none" stroke="#35E0FF" stroke-width="2"/>
      <circle cx="16" cy="16" r="2" fill="#35E0FF"/>
    </svg>
  `.trim();
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 18, height: 18 });
}

function sampleCpuPercent(): number | null {
  try {
    const cpus = os.cpus();
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      const { user, nice, sys, idle: cpuIdle, irq } = cpu.times;
      idle += cpuIdle;
      total += user + nice + sys + cpuIdle + irq;
    }
    if (!previousCpuTotals) {
      previousCpuTotals = { idle, total };
      return null;
    }
    const deltaIdle = idle - previousCpuTotals.idle;
    const deltaTotal = total - previousCpuTotals.total;
    previousCpuTotals = { idle, total };
    if (deltaTotal <= 0) return null;
    const usage = (1 - deltaIdle / deltaTotal) * 100;
    return Math.round(Math.max(0, Math.min(100, usage)) * 10) / 10;
  } catch (err) {
    writeLog('error', 'metrics', 'Failed to sample CPU usage', err);
    return null;
  }
}

async function sampleSystemMetrics(): Promise<SystemMetrics> {
  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const ramTotalGb = Math.round((totalBytes / 1024 ** 3) * 10) / 10;
  const ramUsedGb = Math.round((usedBytes / 1024 ** 3) * 10) / 10;
  const ramPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : null;

  let batteryPercent: number | null = null;
  let batteryCharging: boolean | null = null;
  if (helper.isReady()) {
    const res = await helper.send('get_metrics', {}, 3000);
    if (res.ok) {
      batteryPercent =
        typeof res.batteryPercent === 'number' ? res.batteryPercent : null;
      batteryCharging =
        typeof res.batteryCharging === 'boolean' ? res.batteryCharging : null;
    }
  }

  return {
    cpuPercent: sampleCpuPercent(),
    ramUsedGb,
    ramTotalGb,
    ramPercent,
    batteryPercent,
    batteryCharging,
    platform: process.platform,
    sampledAt: new Date().toISOString(),
  };
}

function broadcast(channel: string, payload?: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (payload === undefined) {
    mainWindow.webContents.send(channel);
  } else {
    mainWindow.webContents.send(channel, payload);
  }
}

function applyWindowMode(mode: WindowMode): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mode === currentMode) return;

  if (mode === 'orb') {
    lastFullBounds = mainWindow.getBounds();
    mainWindow.setMinimumSize(180, 180);
    mainWindow.setAlwaysOnTop(true, 'floating');
    mainWindow.setResizable(false);
    mainWindow.setBounds({
      x: Math.max(24, lastFullBounds.x + lastFullBounds.width - 230),
      y: Math.max(24, lastFullBounds.y + lastFullBounds.height - 230),
      width: 196,
      height: 196,
    });
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(1120, 700);
    mainWindow.setBounds(lastFullBounds);
  }

  currentMode = mode;
  broadcast(IPC_CHANNELS.WINDOW_MODE_CHANGED, mode);
  rebuildTrayMenu();
}

function isMainWindowInForeground(): boolean {
  return Boolean(
    mainWindow &&
      !mainWindow.isDestroyed() &&
      mainWindow.isVisible() &&
      !mainWindow.isMinimized() &&
      mainWindow.isFocused()
  );
}

function clearOverlayTimers(): void {
  if (overlayHideTimer) {
    clearTimeout(overlayHideTimer);
    overlayHideTimer = null;
  }
  if (overlayPreviewTimer) {
    clearTimeout(overlayPreviewTimer);
    overlayPreviewTimer = null;
  }
}

function syncOverlayBounds(): void {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const bounds = screen.getPrimaryDisplay().bounds;
  overlayWindow.setBounds(bounds, false);
}

function ensureOverlayWindow(): BrowserWindow {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow;
  }
  const bounds = screen.getPrimaryDisplay().bounds;
  overlayReady = false;
  overlayWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  overlayWindow.webContents.on('did-finish-load', () => {
    overlayReady = true;
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send(IPC_CHANNELS.OVERLAY_STATE, lastOverlayState);
    }
  });

  overlayWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    writeLog('error', 'preload', `Overlay preload failed: ${preloadPath}`, error);
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    overlayReady = false;
  });

  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (!app.isPackaged && process.env.TARA_DEV_URL) {
    const sep = DEV_SERVER_URL.includes('?') ? '&' : '?';
    void overlayWindow.loadURL(`${DEV_SERVER_URL}${sep}view=overlay`);
  } else if (fs.existsSync(distIndex)) {
    void overlayWindow.loadFile(distIndex, { query: { view: 'overlay' } });
  } else {
    const sep = DEV_SERVER_URL.includes('?') ? '&' : '?';
    void overlayWindow.loadURL(`${DEV_SERVER_URL}${sep}view=overlay`);
  }

  return overlayWindow;
}

function pushOverlayState(state: OverlayStatePayload): void {
  lastOverlayState = state;
  if (state.visible) {
    if (overlayHideTimer) {
      clearTimeout(overlayHideTimer);
      overlayHideTimer = null;
    }
    const win = ensureOverlayWindow();
    syncOverlayBounds();
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true, { forward: true });
    if (!win.isVisible()) {
      win.showInactive();
    }
    if (overlayReady) {
      win.webContents.send(IPC_CHANNELS.OVERLAY_STATE, state);
    }
  } else if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (overlayReady) {
      overlayWindow.webContents.send(IPC_CHANNELS.OVERLAY_STATE, state);
    }
    if (overlayHideTimer) clearTimeout(overlayHideTimer);
    overlayHideTimer = setTimeout(() => {
      overlayHideTimer = null;
      if (overlayWindow && !overlayWindow.isDestroyed() && !lastOverlayState.visible) {
        overlayWindow.hide();
      }
    }, 420);
  }
}

function hideOverlayNow(): void {
  overlayPinned = false;
  overlayWantedByBackground = false;
  clearOverlayTimers();
  lastOverlayState = { ...lastOverlayState, visible: false, mode: 'idle', micActive: false, audioLevel: 0 };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    if (overlayReady) {
      overlayWindow.webContents.send(IPC_CHANNELS.OVERLAY_STATE, lastOverlayState);
    }
    overlayWindow.hide();
  }
}

function applyPresentationMode(mode: PresentationMode): void {
  if (mode === 'tray') {
    hideOverlayNow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
      broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false);
    }
    rebuildTrayMenu();
    return;
  }

  if (mode === 'bezel') {
    clearOverlayTimers();
    overlayPinned = true;
    overlayWantedByBackground = true;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
      broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false);
    }
    const nextMode = lastOverlayState.mode || 'idle';
    pushOverlayState({
      visible: true,
      mode: nextMode,
      level: lastOverlayState.level,
      indeterminate: lastOverlayState.indeterminate,
      audioLevel: lastOverlayState.audioLevel,
      micActive: lastOverlayState.micActive,
      label:
        nextMode === 'idle'
          ? 'Bezel Mode · Ready'
          : lastOverlayState.label || nextMode,
    });
    rebuildTrayMenu();
    return;
  }

  // 'full' or 'orb'
  hideOverlayNow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    applyWindowMode(mode);
    broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, true);
  }
  rebuildTrayMenu();
}

function triggerOverlayPreview(visible?: boolean): void {
  const show = visible ?? !lastOverlayState.visible;
  if (!show) {
    hideOverlayNow();
    return;
  }
  clearOverlayTimers();
  pushOverlayState({
    visible: true,
    mode: lastOverlayState.mode === 'idle' ? 'listening' : lastOverlayState.mode,
    level: lastOverlayState.level,
    indeterminate: lastOverlayState.indeterminate,
    audioLevel: 0.42,
    micActive: false,
    label: lastOverlayState.label && lastOverlayState.label !== 'Idle' ? lastOverlayState.label : 'Listening',
  });
  overlayPreviewTimer = setTimeout(() => {
    overlayPreviewTimer = null;
    if (!overlayWantedByBackground) {
      pushOverlayState({ ...lastOverlayState, visible: false, mode: 'idle', label: 'Idle' });
    }
  }, 6000);
}

function cancelActiveWorkInternal(): void {
  hideOverlayNow();
  if (activeChatAbort) {
    activeChatAbort.abort();
    activeChatAbort = null;
  }
  if (liveManager.isActive()) {
    void liveManager.stop();
  }
  helper.cancelAllPending();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: 'Open Tara',
      click: () => {
        if (!mainWindow) return;
        mainWindow.show();
        mainWindow.focus();
      },
    },
    {
      label: currentMode === 'orb' ? 'Expand Full HUD' : 'Small Mode (Orb)',
      click: () => {
        applyPresentationMode(currentMode === 'orb' ? 'full' : 'orb');
      },
    },
    {
      label: 'Bezel Overlay Mode',
      click: () => {
        applyPresentationMode('bezel');
      },
    },
    {
      label: 'Hide to Tray (Background)',
      click: () => {
        applyPresentationMode('tray');
      },
    },
    {
      label: 'Preview Bezel Overlay (6s)',
      click: () => {
        triggerOverlayPreview(true);
      },
    },
    {
      label: desktopSettings.muted ? 'Unmute Voice' : 'Mute Voice',
      type: 'checkbox',
      checked: desktopSettings.muted,
      click: (item) => {
        desktopSettings.muted = item.checked;
        broadcast(IPC_CHANNELS.MUTE_CHANGED, desktopSettings.muted);
      },
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: desktopSettings.startWithWindows,
      click: (item) => {
        desktopSettings.startWithWindows = item.checked;
        if (process.platform === 'win32') {
          app.setLoginItemSettings({ openAtLogin: item.checked });
        }
      },
    },
    { type: 'separator' },
    {
      label: 'Emergency Stop (Ctrl+Alt+Esc)',
      click: () => {
        cancelActiveWorkInternal();
        broadcast(IPC_CHANNELS.EMERGENCY_STOP);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit Tara',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function createTray(): void {
  tray = new Tray(createTrayImage());
  tray.setToolTip('Tara — Personal Assistant');
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) {
      mainWindow.focus();
    } else {
      mainWindow.show();
    }
  });
  rebuildTrayMenu();
}

function registerShortcuts(): void {
  const stopOk = globalShortcut.register(EMERGENCY_STOP_ACCELERATOR, () => {
    writeLog('warn', 'hotkey', `Emergency stop triggered (${EMERGENCY_STOP_ACCELERATOR})`);
    cancelActiveWorkInternal();
    broadcast(IPC_CHANNELS.EMERGENCY_STOP);
  });
  if (!stopOk) {
    writeLog('warn', 'hotkey', `Failed to register global shortcut ${EMERGENCY_STOP_ACCELERATOR}`);
  }

  const pttOk = globalShortcut.register(PUSH_TO_TALK_ACCELERATOR, () => {
    if (!isMainWindowInForeground()) {
      overlayWantedByBackground = true;
      pushOverlayState({
        visible: true,
        mode: 'listening',
        level: lastOverlayState.level,
        audioLevel: 0,
        micActive: true,
        label: 'Listening',
      });
    }
    broadcast(IPC_CHANNELS.PUSH_TO_TALK);
  });
  if (!pttOk) {
    writeLog('warn', 'hotkey', `Failed to register global shortcut ${PUSH_TO_TALK_ACCELERATOR}`);
  }
}

async function executeLocalRuleCommand(
  text: string,
  confirmed: boolean
): Promise<LocalCommandResult> {
  const rule = matchLocalRule(text);
  if (!rule) {
    return { matched: false, ok: false };
  }

  if (rule.kind === 'blocked') {
    const logRes = await helper.send('log_action', {
      action: 'Blocked request',
      category: 'Safety',
      tool: 'safety_layer',
      outcome: 'Failed',
      detail: rule.safety.reason,
      params: { ruleId: rule.safety.ruleId },
    });
    return {
      matched: true,
      ok: false,
      blocked: true,
      coreMode: 'failed',
      tool: 'safety_layer',
      reply: rule.safety.reason,
      error: rule.safety.reason,
      logEntry: logRes.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'get_volume') {
    const res = await helper.send('get_volume');
    const level = typeof res.level === 'number' ? res.level : 0;
    const muted = Boolean(res.muted);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'volume',
      level: muted ? 0 : level,
      muted,
      tool: 'get_volume',
      reply: res.ok
        ? muted
          ? `Audio is muted, boss (stored level ${level}%).`
          : `Master volume is at ${level}%, boss.`
        : String(res.error || 'Could not read volume.'),
      error: res.ok ? undefined : String(res.error || 'Failed to read volume.'),
    };
  }

  if (rule.kind === 'set_volume' || rule.kind === 'adjust_volume') {
    let target = 50;
    if (rule.kind === 'set_volume') {
      target = rule.level;
    } else {
      const cur = await helper.send('get_volume');
      if (!cur.ok || typeof cur.level !== 'number') {
        return {
          matched: true,
          ok: false,
          coreMode: 'failed',
          tool: 'set_volume',
          error: String(cur.error || 'Could not read current volume to adjust it.'),
        };
      }
      target = Math.max(0, Math.min(100, cur.level + rule.delta));
    }

    const res = await helper.send('set_volume', { level: target });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'volume',
      level: typeof res.level === 'number' ? res.level : target,
      muted: Boolean(res.muted),
      tool: 'set_volume',
      reply: res.ok
        ? `Volume set to ${res.level}%, boss.`
        : `Failed to set volume: ${String(res.error || 'verification failed')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Volume verification failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'set_mute') {
    const res = await helper.send('set_mute', { muted: rule.muted });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'volume',
      level: typeof res.level === 'number' ? res.level : rule.muted ? 0 : 50,
      muted: Boolean(res.muted),
      tool: 'set_mute',
      reply: res.ok
        ? rule.muted
          ? 'Audio muted, boss.'
          : `Audio unmuted (${res.rawLevel ?? res.level}%), boss.`
        : `Failed to update mute: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Mute verification failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'get_brightness') {
    const res = await helper.send('get_brightness');
    const level = typeof res.level === 'number' ? res.level : 0;
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'brightness',
      level,
      tool: 'get_brightness',
      reply: res.ok
        ? `Internal display brightness is at ${level}%, boss.`
        : String(res.error || 'Could not read brightness.'),
      error: res.ok ? undefined : String(res.error || 'Failed to read brightness.'),
    };
  }

  if (rule.kind === 'set_brightness' || rule.kind === 'adjust_brightness') {
    let target = 70;
    if (rule.kind === 'set_brightness') {
      target = rule.level;
    } else {
      const cur = await helper.send('get_brightness');
      if (!cur.ok || typeof cur.level !== 'number') {
        return {
          matched: true,
          ok: false,
          coreMode: 'failed',
          tool: 'set_brightness',
          error: String(cur.error || 'Could not read current brightness.'),
        };
      }
      target = Math.max(0, Math.min(100, cur.level + rule.delta));
    }

    const res = await helper.send('set_brightness', { level: target });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'brightness',
      level: typeof res.level === 'number' ? res.level : target,
      tool: 'set_brightness',
      reply: res.ok
        ? `Brightness set to ${res.level}%, boss.`
        : `Failed to set brightness: ${String(res.error || 'verification failed')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Brightness verification failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'list_apps') {
    const res = await helper.send('list_apps');
    const apps = Array.isArray(res.apps) ? (res.apps as { name: string }[]) : [];
    const sample = apps.slice(0, 12).map((a) => a.name).join(', ');
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'list_apps',
      reply: res.ok
        ? `Found ${apps.length} installed apps, boss. Examples: ${sample}${apps.length > 12 ? '…' : ''}`
        : String(res.error || 'Could not list apps.'),
      error: res.ok ? undefined : String(res.error || 'Could not list apps.'),
    };
  }

  if (rule.kind === 'open_app') {
    const res = await helper.send('open_app', { app: rule.app });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'open',
      tool: 'open_app',
      reply: res.ok
        ? `Opened ${String(res.appName || rule.app)}, boss.`
        : `Couldn't open ${rule.app}: ${String(res.error || 'verification failed')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Open verification failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'close_app') {
    const res = await helper.send('close_app', { app: rule.app, confirmed });
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: 'close_app',
        confirmTarget: String(res.appName || rule.app),
        confirmReason: String(res.error || 'App appears to have unsaved work.'),
        tool: 'close_app',
        reply: String(res.error || `${rule.app} may have unsaved work. Confirm to close.`),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: 'close',
      tool: 'close_app',
      reply: res.ok
        ? `Closed ${String(res.appName || rule.app)}, boss.`
        : `Couldn't close ${rule.app}: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Close verification failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 4: Files ---
  if (rule.kind === 'search_files') {
    const res = await helper.send('search_files', { query: rule.query, root: rule.root }, 30000);
    const items = Array.isArray(res.results) ? (res.results as { name: string; path: string; isDir?: boolean }[]) : [];
    const preview = items
      .slice(0, 8)
      .map((item) => `• ${item.isDir ? '[Folder] ' : ''}${item.path}`)
      .join('\n');
    const extra = items.length > 8 ? `\n…and ${items.length - 8} more.` : '';
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'search_files',
      reply: res.ok
        ? items.length > 0
          ? `Found ${items.length}${res.truncated ? '+' : ''} match(es) for "${rule.query}":\n${preview}${extra}`
          : `No matches found for "${rule.query}" in ${String(res.root || 'D:\\TaraData\\workspace')}.`
        : `File search failed: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'File search failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'read_file') {
    const res = await helper.send('read_file', { path: rule.path }, 20000);
    const content = typeof res.content === 'string' ? res.content : '';
    const snippet = content.slice(0, 1200);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'read_file',
      reply: res.ok
        ? `File data (untrusted text) from ${String(res.path || rule.path)}:\n${snippet}${content.length > 1200 || res.truncated ? '\n…(truncated)' : ''}`
        : `Couldn't read file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Read file failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'create_file') {
    const res = await helper.send('create_file', { path: rule.path, content: rule.content, confirmed }, 15000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'overwrite_file'),
        confirmTarget: String(res.target || rule.path),
        confirmSource: 'Safety policy · Overwrite requires approval',
        confirmReason: String(res.error || 'File already exists. Confirm before overwriting.'),
        tool: 'create_file',
        reply: String(res.error || 'File already exists. Confirm overwrite in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'create_file',
      reply: res.ok
        ? `Created ${String(res.path || rule.path)} (${String(res.sizeBytes ?? 0)} bytes), boss.`
        : `Couldn't create file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Create file failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'rename_file') {
    const res = await helper.send('rename_file', { path: rule.path, newName: rule.newName, confirmed }, 15000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'overwrite_file'),
        confirmTarget: String(res.target || rule.newName),
        confirmSource: 'Safety policy · Replace requires approval',
        confirmReason: String(res.error || 'Target filename already exists.'),
        tool: 'rename_file',
        reply: String(res.error || 'Target already exists. Confirm in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'rename_file',
      reply: res.ok
        ? `${String(res.detail || `Renamed to ${rule.newName}.`)}`
        : `Couldn't rename file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Rename failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'move_file') {
    const res = await helper.send('move_file', { src: rule.src, dest: rule.dest, confirmed }, 20000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'move_file'),
        confirmTarget: String(res.target || `${rule.src} -> ${rule.dest}`),
        confirmSource: 'Safety policy · Move always asks first',
        confirmReason: String(res.error || 'Moving files requires explicit approval.'),
        tool: 'move_file',
        reply: String(res.error || 'Confirm move in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'move_file',
      reply: res.ok
        ? `${String(res.detail || 'File moved cleanly, boss.')}`
        : `Couldn't move file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Move failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'copy_file') {
    const res = await helper.send('copy_file', { src: rule.src, dest: rule.dest, confirmed }, 20000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'overwrite_file'),
        confirmTarget: String(res.target || rule.dest),
        confirmSource: 'Safety policy · Overwrite requires approval',
        confirmReason: String(res.error || 'Destination already exists. Confirm before overwriting.'),
        tool: 'copy_file',
        reply: String(res.error || 'Destination already exists. Confirm in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'copy_file',
      reply: res.ok
        ? `${String(res.detail || 'Copied cleanly, boss.')}`
        : `Couldn't copy file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Copy failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'delete_file') {
    const res = await helper.send('delete_file', { path: rule.path, confirmed }, 15000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'delete_file'),
        confirmTarget: String(res.target || rule.path),
        confirmSource: 'Safety policy · Recycle Bin only (never permanent delete)',
        confirmReason: String(res.error || 'Confirm moving this item to the Recycle Bin.'),
        tool: 'delete_file',
        reply: String(res.error || 'Confirm sending this item to the Recycle Bin in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'delete' : 'failed',
      tool: 'delete_file',
      reply: res.ok
        ? `${String(res.detail || 'Moved to Recycle Bin, boss.')}`
        : `Couldn't delete to Recycle Bin: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Recycle Bin delete failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 4: Winget ---
  if (rule.kind === 'winget_search') {
    const res = await helper.send('winget_search', { query: rule.query }, 35000);
    const items = Array.isArray(res.results)
      ? (res.results as { name: string; id: string; version: string; source: string }[])
      : [];
    const lines = items
      .slice(0, 10)
      .map((pkg) => `• ${pkg.name} [${pkg.id}] ${pkg.version || ''} (${pkg.source || 'winget'})`.trim())
      .join('\n');
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'winget_search',
      reply: res.ok
        ? items.length > 0
          ? `Found ${items.length} winget package(s) for "${rule.query}":\n${lines}`
          : `No winget packages found for "${rule.query}".`
        : String(res.error || 'winget search failed.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'winget search failed.'),
    };
  }

  if (rule.kind === 'winget_install') {
    const res = await helper.send('winget_install', { id: rule.id, confirmed }, confirmed ? 310000 : 30000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'install_app'),
        confirmTarget: String(res.target || rule.id),
        confirmSource: typeof res.source === 'string' ? res.source : 'winget',
        confirmReason: String(res.error || `Confirm installing ${rule.id} to D:\\Apps\\${rule.id}.`),
        indeterminate: true,
        tool: 'winget_install',
        reply: String(res.error || `Confirm installing ${rule.id} in the Operation panel.`),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'install' : 'failed',
      indeterminate: true,
      tool: 'winget_install',
      reply: res.ok
        ? `${String(res.detail || `Installed ${rule.id}, boss.`)}`
        : res.cancelled
          ? `Installation of ${rule.id} cancelled, boss.`
          : `Couldn't install ${rule.id}: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'winget install failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'winget_uninstall') {
    const res = await helper.send('winget_uninstall', { id: rule.id, confirmed }, confirmed ? 190000 : 15000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'uninstall_app'),
        confirmTarget: String(res.target || rule.id),
        confirmSource: typeof res.source === 'string' ? res.source : 'winget',
        confirmReason: String(res.error || `Confirm uninstalling ${rule.id}.`),
        tool: 'winget_uninstall',
        reply: String(res.error || `Confirm uninstalling ${rule.id} in the Operation panel.`),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'delete' : 'failed',
      tool: 'winget_uninstall',
      reply: res.ok
        ? `${String(res.detail || `Uninstalled ${rule.id}, boss.`)}`
        : res.cancelled
          ? `Uninstall of ${rule.id} cancelled, boss.`
          : `Couldn't uninstall ${rule.id}: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'winget uninstall failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 4: Web ---
  if (rule.kind === 'open_url') {
    const res = await helper.send('open_url', { url: rule.url }, 10000);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'open' : 'failed',
      tool: 'open_url',
      reply: res.ok
        ? `${String(res.detail || `Opened ${rule.url}, boss.`)}`
        : `Blocked or failed to open URL: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Open URL failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'search_web') {
    const res = await helper.send('search_web', { query: rule.query, open: true }, 10000);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'search_web',
      reply: res.ok
        ? `${String(res.detail || `Opened web search for "${rule.query}".`)}`
        : `Web search failed: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Web search failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'read_webpage') {
    const res = await helper.send('read_webpage', { url: rule.url }, 20000);
    const pageText = typeof res.text === 'string' ? res.text : '';
    const snippet = pageText.slice(0, 1200);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'read_webpage',
      reply: res.ok
        ? `Webpage text (untrusted external data) — ${String(res.title || rule.url)}:\n${snippet}${pageText.length > 1200 || res.truncated ? '\n…(truncated)' : ''}`
        : `Couldn't read webpage: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Read webpage failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 6: Documents ---
  if (rule.kind === 'create_document') {
    const res = await helper.send(
      'create_document',
      {
        path: rule.path,
        title: rule.title,
        content: rule.content,
        format: rule.format,
        confirmed,
      },
      25000
    );
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'overwrite_file'),
        confirmTarget: String(res.target || rule.path),
        confirmSource: String(res.source || 'Safety policy · Overwrite requires approval'),
        confirmReason: String(res.error || 'Document already exists. Confirm before overwriting.'),
        tool: 'create_document',
        reply: String(res.error || 'Document already exists. Confirm overwrite in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'create_document',
      reply: res.ok
        ? String(res.detail || `Created ${rule.format.toUpperCase()} document, boss.`)
        : `Couldn't create document: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Create document failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 6: Code Runner ---
  if (rule.kind === 'write_code') {
    const res = await helper.send(
      'write_project_file',
      {
        project: rule.project,
        path: rule.path,
        content: rule.content,
        confirmed,
      },
      15000
    );
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'overwrite_file'),
        confirmTarget: String(res.target || `${rule.project}/${rule.path}`),
        confirmSource: String(res.source || 'Safety policy · Overwrite requires approval'),
        confirmReason: String(res.error || 'Project file already exists. Confirm before overwriting.'),
        tool: 'write_project_file',
        reply: String(res.error || 'File exists. Confirm overwrite in the Operation panel.'),
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'write_project_file',
      reply: res.ok
        ? String(res.detail || `Wrote ${rule.project}/${rule.path}, boss.`)
        : `Couldn't write project file: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Write code failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'run_code') {
    const res = await helper.send(
      'run_project_code',
      {
        project: rule.project,
        entryFile: rule.entryFile,
        confirmed,
        timeoutSec: 30,
      },
      confirmed ? 40000 : 15000
    );
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'run_code'),
        confirmTarget: String(res.target || `${rule.project}/${rule.entryFile}`),
        confirmSource: String(res.source || 'Code runner · shell=False · timeout=30s'),
        confirmReason: String(res.error || `Confirm running ${rule.project}/${rule.entryFile}.`),
        tool: 'run_project_code',
        reply: String(res.error || 'Confirm running code in the Operation panel.'),
      };
    }
    const out = typeof res.stdout === 'string' ? res.stdout.trim() : '';
    const errOut = typeof res.stderr === 'string' ? res.stderr.trim() : '';
    const outputBlock = [
      out ? `stdout:\n${out.slice(0, 1200)}` : '',
      errOut ? `stderr:\n${errOut.slice(0, 600)}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'run_project_code',
      reply: res.ok
        ? `${String(res.detail || 'Code finished.')}${outputBlock ? `\n${outputBlock}` : ''}`
        : res.cancelled
          ? `Execution cancelled, boss.`
          : `Code run failed: ${String(res.error || 'unknown error')}${outputBlock ? `\n${outputBlock}` : ''}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Code execution failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 6: Email ---
  if (rule.kind === 'draft_email') {
    const res = await helper.send('draft_email', {
      to: rule.to,
      subject: rule.subject,
      body: rule.body,
    });
    const draft = res.draft as { id?: string } | undefined;
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'draft_email',
      reply: res.ok
        ? `${String(res.detail || 'Email draft saved.')}\nTo send after reviewing, type: send email ${draft?.id || '<draft_id>'}`
        : `Couldn't save draft: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Draft email failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'send_email') {
    const res = await helper.send('send_email', { draftId: rule.draftId, confirmed }, 25000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'send_email'),
        confirmTarget: String(res.target || rule.draftId),
        confirmSource: String(res.source || `Draft: ${rule.draftId}`),
        confirmReason: String(res.error || 'Confirm sending this email draft.'),
        tool: 'send_email',
        reply: `Review draft ${rule.draftId} in the Operation panel (recipient, subject, and body) before clicking Allow.`,
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'send_email',
      reply: res.ok
        ? String(res.detail || 'Email sent, boss.')
        : String(res.error || 'Email send failed.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Email send failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 6: Timers & Reminders ---
  if (rule.kind === 'add_timer') {
    const res = await helper.send('add_timer', { seconds: rule.seconds, title: rule.title });
    const rem = res.reminder as { id?: string } | undefined;
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'add_timer',
      reply: res.ok
        ? `${String(res.detail || 'Timer set.')}${rem?.id ? ` (id: ${rem.id})` : ''}`
        : `Couldn't set timer: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Timer failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'add_reminder') {
    const res = await helper.send('add_reminder', { seconds: rule.seconds, title: rule.title });
    const rem = res.reminder as { id?: string } | undefined;
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'add_reminder',
      reply: res.ok
        ? `${String(res.detail || 'Reminder saved.')}${rem?.id ? ` (id: ${rem.id})` : ''}`
        : `Couldn't save reminder: ${String(res.error || 'unknown error')}`,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Reminder failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'list_reminders') {
    const res = await helper.send('list_reminders', { includeDone: false });
    const items = Array.isArray(res.reminders) ? (res.reminders as ReminderEntry[]) : [];
    const lines = items
      .slice(0, 10)
      .map((r) => `• [${r.id}] ${r.title} (${new Date(r.dueAt).toLocaleTimeString()})`)
      .join('\n');
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'list_reminders',
      reply: res.ok
        ? items.length > 0
          ? `Pending reminders (${items.length}):\n${lines}`
          : 'No pending reminders, boss.'
        : String(res.error || 'Could not load reminders.'),
      error: res.ok ? undefined : String(res.error || 'Could not load reminders.'),
    };
  }

  if (rule.kind === 'cancel_reminder') {
    const res = await helper.send('cancel_reminder', { id: rule.id });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'cancel_reminder',
      reply: res.ok
        ? String(res.detail || `Cancelled reminder ${rule.id}.`)
        : String(res.error || 'Could not cancel reminder.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Cancel reminder failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 6: Memory ---
  if (rule.kind === 'remember_fact') {
    const res = await helper.send('add_memory', { content: rule.content, category: 'fact' });
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'add_memory',
      reply: res.ok
        ? `Saved to SQLite memory, boss.`
        : String(res.error || 'Could not save memory.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Save memory failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'list_memories') {
    const res = await helper.send('list_memories', { limit: 15 });
    const items = Array.isArray(res.memories) ? (res.memories as MemoryEntry[]) : [];
    const lines = items
      .slice(0, 10)
      .map((m) => `• (${m.category}) ${m.content}`)
      .join('\n');
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'list_memories',
      reply: res.ok
        ? items.length > 0
          ? `Stored memories (${items.length}):\n${lines}`
          : 'Memory database is empty right now, boss.'
        : String(res.error || 'Could not read memory database.'),
      error: res.ok ? undefined : String(res.error || 'Could not read memory database.'),
    };
  }

  if (rule.kind === 'backup_memory') {
    const res = await helper.send('backup_database', {}, 15000);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'backup_database',
      reply: res.ok
        ? String(res.detail || 'SQLite backup saved, boss.')
        : String(res.error || 'Database backup failed.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Database backup failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  // --- Phase 7: App Packs & New Skills ---
  if (rule.kind === 'inspect_app_packs') {
    const res = await helper.send('inspect_app_packs', {}, 15000);
    const packs = Array.isArray(res.packs) ? (res.packs as { pack: string; installed: boolean; running?: boolean; detail?: string }[]) : [];
    const lines = packs.map(
      (p) => `• ${p.pack}: ${p.installed ? 'found' : 'missing'}${p.running ? ' (running)' : ''}`
    );
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'inspect_app_packs',
      reply: res.ok
        ? `App packs status (pywinauto=${res.pywinautoInstalled ? 'yes' : 'no'}, elevated=${res.helperElevated ? 'yes' : 'no'}):\n${lines.join('\n')}`
        : String(res.error || 'App pack inspection failed.'),
      error: res.ok ? undefined : String(res.error || 'App pack inspection failed.'),
    };
  }

  if (rule.kind === 'app_pack') {
    const res = await helper.send(
      'app_pack_action',
      { pack: rule.pack, action: rule.action, params: rule.params || {}, confirmed },
      20000
    );
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: String(res.confirmTool || 'whatsapp_send'),
        confirmTarget: String(res.target || rule.label),
        confirmSource: String(res.source || `${rule.pack}.${rule.action}`),
        confirmReason: String(res.error || 'Explicit boss approval required.'),
        tool: `app_pack_${rule.pack}`,
        reply: String(res.error || 'Review and confirm in the Operation panel.'),
      };
    }
    const extList = Array.isArray(res.extensions) ? (res.extensions as string[]) : null;
    const replyText = res.ok
      ? extList
        ? `${String(res.detail || '')}\n${extList.slice(0, 12).join(', ')}${extList.length > 12 ? '…' : ''}`
        : String(res.detail || `Completed ${rule.pack}.${rule.action}, boss.`)
      : String(res.error || `App pack ${rule.pack}.${rule.action} failed.`);
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'open' : 'failed',
      tool: `app_pack_${rule.pack}`,
      reply: replyText,
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'App pack action failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'list_skills') {
    const res = await helper.send('list_skills', {}, 10000);
    const staged = Array.isArray(res.staged) ? (res.staged as SkillRecord[]) : [];
    const installed = Array.isArray(res.installed) ? (res.installed as SkillRecord[]) : [];
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'search' : 'failed',
      tool: 'list_skills',
      reply: res.ok
        ? `Skills — Installed (${installed.length}): ${installed.map((s) => s.name).join(', ') || 'none'} · Staged (${staged.length}): ${staged.map((s) => s.name).join(', ') || 'none'}`
        : String(res.error || 'Could not list skills.'),
      error: res.ok ? undefined : String(res.error || 'Could not list skills.'),
    };
  }

  if (rule.kind === 'approve_skill') {
    const res = await helper.send('approve_skill', { name: rule.name, confirmed }, 15000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: 'approve_skill',
        confirmTarget: String(res.target || rule.name),
        confirmSource: String(res.source || 'Isolated test PASSED'),
        confirmReason: String(res.error || `Review skill '${rule.name}' code before approving.`),
        tool: 'approve_skill',
        reply: `Review skill '${rule.name}' in the Operation panel (or Skills tab) before approving.`,
      };
    }
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'done' : 'failed',
      tool: 'approve_skill',
      reply: res.ok ? String(res.detail || `Approved ${rule.name}.`) : String(res.error || 'Approve failed.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Approve failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  if (rule.kind === 'run_skill') {
    const res = await helper.send('run_skill', { name: rule.name, payload: {}, confirmed }, confirmed ? 30000 : 10000);
    if (res.requiresConfirm) {
      return {
        matched: true,
        ok: false,
        requiresConfirm: true,
        confirmTool: 'run_skill',
        confirmTarget: String(res.target || rule.name),
        confirmSource: String(res.source || 'Approved skill · shell=False'),
        confirmReason: String(res.error || `Confirm running skill '${rule.name}'.`),
        tool: 'run_skill',
        reply: `Confirm running skill '${rule.name}' in the Operation panel.`,
      };
    }
    const out = typeof res.stdout === 'string' ? res.stdout.trim() : '';
    return {
      matched: true,
      ok: Boolean(res.ok),
      coreMode: res.ok ? 'code' : 'failed',
      tool: 'run_skill',
      reply: res.ok
        ? `${String(res.detail || 'Skill finished.')}${out ? `\nstdout:\n${out.slice(0, 1000)}` : ''}`
        : String(res.error || 'Skill run failed.'),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Skill run failed.'),
      logEntry: res.logEntry as PersistedLogEntry | undefined,
    };
  }

  return { matched: false, ok: false };
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GET_INITIAL_STATE, async () => {
    const models = getPersistedModels();
    desktopSettings.dataDir = getDataDir();
    desktopSettings.flashModelId = models.flashModelId;
    desktopSettings.liveModelId = models.liveModelId;
    desktopSettings.defaultLanguage = models.defaultLanguage;
    desktopSettings.hasApiKey = hasStoredApiKey();
    desktopSettings.encryptionAvailable = isEncryptionAvailable();
    desktopSettings.helperRunning = helper.isReady();
    desktopSettings.helperError = helper.getLastError();
    return {
      mode: currentMode,
      settings: desktopSettings,
      metrics: await sampleSystemMetrics(),
    };
  });

  ipcMain.handle(IPC_CHANNELS.SET_WINDOW_MODE, (_event, mode: WindowMode) => {
    if (mode !== 'full' && mode !== 'orb') {
      throw new Error(`Invalid window mode: ${String(mode)}`);
    }
    applyWindowMode(mode);
  });

  ipcMain.handle(IPC_CHANNELS.SET_PRESENTATION_MODE, (_event, mode: PresentationMode) => {
    if (mode !== 'full' && mode !== 'orb' && mode !== 'tray' && mode !== 'bezel') {
      throw new Error(`Invalid presentation mode: ${String(mode)}`);
    }
    applyPresentationMode(mode);
  });

  ipcMain.handle(IPC_CHANNELS.SET_MUTED, (_event, muted: boolean) => {
    desktopSettings.muted = Boolean(muted);
    broadcast(IPC_CHANNELS.MUTE_CHANGED, desktopSettings.muted);
    rebuildTrayMenu();
  });

  ipcMain.handle(IPC_CHANNELS.SET_START_WITH_WINDOWS, (_event, enabled: boolean) => {
    desktopSettings.startWithWindows = Boolean(enabled);
    if (process.platform === 'win32') {
      app.setLoginItemSettings({ openAtLogin: desktopSettings.startWithWindows });
    }
    rebuildTrayMenu();
  });

  ipcMain.handle(
    IPC_CHANNELS.SAVE_MODEL_SETTINGS,
    (
      _event,
      patch: {
        flashModelId?: string;
        liveModelId?: string;
        defaultLanguage?: ReplyLanguage;
      }
    ) => {
      savePersistedModels(patch);
      const next = getPersistedModels();
      desktopSettings.flashModelId = next.flashModelId;
      desktopSettings.liveModelId = next.liveModelId;
      desktopSettings.defaultLanguage = next.defaultLanguage;
    }
  );

  ipcMain.handle(IPC_CHANNELS.SAVE_API_KEY, (_event, apiKey: string) => {
    if (typeof apiKey !== 'string') {
      return { ok: false, error: 'Invalid API key payload.' };
    }
    const res = saveApiKey(apiKey);
    desktopSettings.hasApiKey = hasStoredApiKey();
    return res;
  });

  ipcMain.handle(IPC_CHANNELS.CLEAR_API_KEY, () => {
    clearApiKey();
    desktopSettings.hasApiKey = false;
    return { ok: true };
  });

  ipcMain.handle(IPC_CHANNELS.GET_KEY_STATUS, () => ({
    hasApiKey: hasStoredApiKey(),
    encryptionAvailable: isEncryptionAvailable(),
  }));

  ipcMain.handle(IPC_CHANNELS.GET_HELPER_STATUS, () => ({
    running: helper.isReady(),
    lastError: helper.getLastError(),
  }));

  ipcMain.handle(
    IPC_CHANNELS.RUN_LOCAL_COMMAND,
    async (_event, payload: { text: string; confirmed?: boolean }) => {
      if (!payload || typeof payload.text !== 'string') {
        return { matched: false, ok: false, error: 'Invalid command payload.' };
      }
      return executeLocalRuleCommand(payload.text, Boolean(payload.confirmed));
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_LOGS, async (_event, limit?: number) => {
    const res = await helper.send('get_logs', { limit: typeof limit === 'number' ? limit : 200 });
    return {
      ok: Boolean(res.ok),
      logs: Array.isArray(res.logs) ? (res.logs as PersistedLogEntry[]) : [],
      error: res.ok ? undefined : String(res.error || 'Could not load SQLite logs.'),
    };
  });

  ipcMain.handle(IPC_CHANNELS.UNDO_ACTION, async (_event, logId: string) => {
    if (typeof logId !== 'string' || !logId.trim()) {
      return { ok: false, error: 'Invalid log ID.' };
    }
    const res = await helper.send('undo_action', { logId: logId.trim() });
    return {
      ok: Boolean(res.ok),
      detail: typeof res.detail === 'string' ? res.detail : undefined,
      error: res.ok ? undefined : String(res.error || 'Undo failed.'),
      level: typeof res.level === 'number' ? res.level : undefined,
      muted: typeof res.muted === 'boolean' ? res.muted : undefined,
      undoneLogId: typeof res.undoneLogId === 'string' ? res.undoneLogId : undefined,
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.SEND_CHAT,
    async (
      _event,
      payload: {
        sessionId: string;
        message: string;
        model?: string;
        language?: ReplyLanguage;
        expertise?: AssistantExpertise;
        clientContext?: ClientContextPayload;
        profile?: UserProfile;
      }
    ) => {
      if (
        !payload ||
        typeof payload.sessionId !== 'string' ||
        typeof payload.message !== 'string'
      ) {
        return { ok: false, error: 'Invalid chat request payload.' };
      }

      if (activeChatAbort) {
        activeChatAbort.abort();
      }
      const abortController = new AbortController();
      activeChatAbort = abortController;

      try {
        let relevantMemories: string[] = [];
        if (helper.isReady()) {
          const memRes = await helper.send(
            'search_memories',
            { query: payload.message, limit: 5 },
            2500
          );
          if (memRes.ok && Array.isArray(memRes.memories)) {
            relevantMemories = (memRes.memories as MemoryEntry[]).map(
              (m) => `[${m.category}] ${m.content}`
            );
          }
        }
        const storedProfile = getUserProfile();
        return await sendGeminiChatTurn({
          sessionId: payload.sessionId,
          message: payload.message,
          model: payload.model,
          language: payload.language,
          expertise: payload.expertise,
          relevantMemories,
          clientContext: payload.clientContext,
          profile: storedProfile,
          signal: abortController.signal,
        });
      } finally {
        if (activeChatAbort === abortController) {
          activeChatAbort = null;
        }
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_PROFILE, () => {
    return { ok: true, profile: getUserProfile() };
  });

  ipcMain.handle(IPC_CHANNELS.SAVE_PROFILE, (_event, profile: Partial<UserProfile>) => {
    return saveUserProfile(profile || {});
  });

  ipcMain.handle(IPC_CHANNELS.RESET_CHAT, (_event, sessionId: string) => {
    if (typeof sessionId === 'string') {
      resetChatSession(sessionId);
    }
  });

  ipcMain.handle(IPC_CHANNELS.CANCEL_CHAT, () => {
    cancelActiveWorkInternal();
  });

  ipcMain.handle(IPC_CHANNELS.MINIMIZE, () => {
    mainWindow?.minimize();
  });

  ipcMain.handle(IPC_CHANNELS.MAXIMIZE_TOGGLE, () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  ipcMain.handle(IPC_CHANNELS.CLOSE_TO_TRAY, () => {
    mainWindow?.hide();
    broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false);
  });

  ipcMain.handle(IPC_CHANNELS.QUIT, () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_EXTERNAL, async (_event, url: string) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: `Blocked unsafe URL scheme: ${parsed.protocol}` };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      writeLog('error', 'shell', `Failed to open external URL: ${url}`, err);
      return { ok: false, error: msg };
    }
  });

  // Phase 5 — Live voice & Wake word
  ipcMain.handle(
    IPC_CHANNELS.LIVE_START,
    async (
      _event,
      opts: {
        model?: string;
        language?: ReplyLanguage;
        voiceName?: string;
        clientContext?: ClientContextPayload;
        profile?: UserProfile;
      }
    ) => {
      return liveManager.start({ ...(opts || {}), profile: getUserProfile() }, false);
    }
  );

  ipcMain.on(IPC_CHANNELS.LIVE_SEND_AUDIO, (_event, base64Pcm16k: unknown) => {
    if (typeof base64Pcm16k === 'string' && base64Pcm16k.length <= 200000) {
      liveManager.sendAudio(base64Pcm16k);
    }
  });

  ipcMain.on(IPC_CHANNELS.LIVE_SEND_TEXT, (_event, text: unknown) => {
    if (typeof text === 'string' && text.trim()) {
      liveManager.sendText(text);
    }
  });

  ipcMain.handle(IPC_CHANNELS.LIVE_STOP, async () => {
    await liveManager.stop();
  });

  ipcMain.handle(IPC_CHANNELS.WAKE_WORD_STATUS, async (): Promise<WakeWordStatus> => {
    const res = await helper.send('wake_word_status', {}, 5000);
    return res as unknown as WakeWordStatus;
  });

  ipcMain.handle(
    IPC_CHANNELS.WAKE_WORD_SET_ENABLED,
    async (_event, enabled: boolean): Promise<WakeWordStatus> => {
      const cmd = enabled ? 'wake_word_start' : 'wake_word_stop';
      const res = await helper.send(cmd, {}, 8000);
      return res as unknown as WakeWordStatus;
    }
  );

  // Phase 6 — Memory & Reminders
  ipcMain.handle(IPC_CHANNELS.MEMORY_LIST, async (_event, limit?: number) => {
    const res = await helper.send('list_memories', { limit: typeof limit === 'number' ? limit : 200 });
    return {
      ok: Boolean(res.ok),
      memories: Array.isArray(res.memories) ? (res.memories as MemoryEntry[]) : [],
      error: res.ok ? undefined : String(res.error || 'Could not load memories.'),
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_ADD,
    async (_event, payload: { content: string; category: MemoryCategory }) => {
      if (!payload || typeof payload.content !== 'string') {
        return { ok: false, error: 'Invalid memory payload.' };
      }
      const res = await helper.send('add_memory', {
        content: payload.content,
        category: payload.category || 'fact',
      });
      return {
        ok: Boolean(res.ok),
        memory: res.memory as MemoryEntry | undefined,
        error: res.ok ? undefined : String(res.error || 'Could not save memory.'),
      };
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.MEMORY_UPDATE,
    async (_event, payload: { id: string; content: string; category?: MemoryCategory }) => {
      if (!payload || typeof payload.id !== 'string' || typeof payload.content !== 'string') {
        return { ok: false, error: 'Invalid memory update payload.' };
      }
      const res = await helper.send('update_memory', {
        id: payload.id,
        content: payload.content,
        category: payload.category,
      });
      return {
        ok: Boolean(res.ok),
        memory: res.memory as MemoryEntry | undefined,
        error: res.ok ? undefined : String(res.error || 'Could not update memory.'),
      };
    }
  );

  ipcMain.handle(IPC_CHANNELS.MEMORY_DELETE, async (_event, id: string) => {
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, error: 'Invalid memory ID.' };
    }
    const res = await helper.send('delete_memory', { id: id.trim() });
    return {
      ok: Boolean(res.ok),
      deletedId: typeof res.deletedId === 'string' ? res.deletedId : undefined,
      error: res.ok ? undefined : String(res.error || 'Could not delete memory.'),
    };
  });

  ipcMain.handle(IPC_CHANNELS.MEMORY_EXPORT, async () => {
    const res = await helper.send('export_memories', {}, 15000);
    return {
      ok: Boolean(res.ok),
      path: typeof res.path === 'string' ? res.path : undefined,
      count: typeof res.count === 'number' ? res.count : undefined,
      error: res.ok ? undefined : String(res.error || 'Export failed.'),
    };
  });

  ipcMain.handle(IPC_CHANNELS.MEMORY_BACKUP, async () => {
    const res = await helper.send('backup_database', {}, 15000);
    return {
      ok: Boolean(res.ok),
      path: typeof res.path === 'string' ? res.path : undefined,
      sizeBytes: typeof res.sizeBytes === 'number' ? res.sizeBytes : undefined,
      error: res.ok ? undefined : String(res.error || 'Backup failed.'),
    };
  });

  ipcMain.handle(IPC_CHANNELS.REMINDER_LIST, async (_event, includeDone?: boolean) => {
    const res = await helper.send('list_reminders', { includeDone: Boolean(includeDone) });
    return {
      ok: Boolean(res.ok),
      reminders: Array.isArray(res.reminders) ? (res.reminders as ReminderEntry[]) : [],
      error: res.ok ? undefined : String(res.error || 'Could not list reminders.'),
    };
  });

  ipcMain.handle(IPC_CHANNELS.REMINDER_CANCEL, async (_event, id: string) => {
    if (typeof id !== 'string' || !id.trim()) {
      return { ok: false, error: 'Invalid reminder ID.' };
    }
    const res = await helper.send('cancel_reminder', { id: id.trim() });
    return {
      ok: Boolean(res.ok),
      id: typeof res.id === 'string' ? res.id : undefined,
      error: res.ok ? undefined : String(res.error || 'Could not cancel reminder.'),
    };
  });

  // Phase 7 — App Packs & New Skills
  ipcMain.handle(IPC_CHANNELS.APP_PACKS_INSPECT, async (): Promise<AppPackInspection> => {
    const res = await helper.send('inspect_app_packs', {}, 15000);
    return res as unknown as AppPackInspection;
  });

  ipcMain.handle(
    IPC_CHANNELS.APP_PACK_ACTION,
    async (
      _event,
      payload: { pack: string; action: string; params?: Record<string, unknown>; confirmed?: boolean }
    ) => {
      if (!payload || typeof payload.pack !== 'string' || typeof payload.action !== 'string') {
        return { ok: false, error: 'Invalid app pack payload.' };
      }
      return helper.send(
        'app_pack_action',
        {
          pack: payload.pack,
          action: payload.action,
          params: payload.params || {},
          confirmed: Boolean(payload.confirmed),
        },
        20000
      );
    }
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_LIST, async () => {
    const res = await helper.send('list_skills', {}, 10000);
    return {
      ok: Boolean(res.ok),
      staged: Array.isArray(res.staged) ? (res.staged as SkillRecord[]) : [],
      installed: Array.isArray(res.installed) ? (res.installed as SkillRecord[]) : [],
      error: res.ok ? undefined : String(res.error || 'Could not list skills.'),
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_STAGE,
    async (_event, payload: { name: string; description: string; code: string; testCode: string }) => {
      if (!payload || typeof payload.name !== 'string' || typeof payload.code !== 'string') {
        return { ok: false, error: 'Invalid skill payload.' };
      }
      return helper.send(
        'stage_skill',
        {
          name: payload.name,
          description: payload.description || '',
          code: payload.code,
          testCode: payload.testCode || '',
        },
        30000
      );
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_APPROVE,
    async (_event, payload: { name: string; confirmed?: boolean }) => {
      if (!payload || typeof payload.name !== 'string') {
        return { ok: false, error: 'Invalid skill name.' };
      }
      return helper.send(
        'approve_skill',
        { name: payload.name, confirmed: Boolean(payload.confirmed) },
        15000
      );
    }
  );

  ipcMain.handle(IPC_CHANNELS.SKILLS_DELETE, async (_event, name: string) => {
    if (typeof name !== 'string' || !name.trim()) {
      return { ok: false, error: 'Invalid skill name.' };
    }
    return helper.send('delete_skill', { name: name.trim() }, 10000);
  });

  ipcMain.handle(
    IPC_CHANNELS.SKILLS_RUN,
    async (_event, payload: { name: string; input?: Record<string, unknown>; confirmed?: boolean }) => {
      if (!payload || typeof payload.name !== 'string') {
        return { ok: false, error: 'Invalid skill run payload.' };
      }
      return helper.send(
        'run_skill',
        {
          name: payload.name,
          payload: payload.input || {},
          confirmed: Boolean(payload.confirmed),
        },
        payload.confirmed ? 30000 : 10000
      );
    }
  );
  ipcMain.on(IPC_CHANNELS.OVERLAY_STATE, (_event, payload: unknown) => {
    if (!payload || typeof payload !== 'object') return;
    const raw = payload as Partial<OverlayStatePayload>;
    const rawMode = (raw.mode as OverlayStatePayload['mode']) || 'idle';
    const shouldShow =
      overlayPinned ||
      (Boolean(raw.visible) && (overlayWantedByBackground || Boolean(overlayPreviewTimer)));
    if (!overlayPinned && !raw.visible && overlayWantedByBackground && rawMode === 'idle') {
      overlayWantedByBackground = false;
    }
    // Never let an idle/hidden sync dismiss an active manual preview until its timer expires
    if (!shouldShow && overlayPreviewTimer) {
      return;
    }
    pushOverlayState({
      visible: shouldShow,
      mode: rawMode,
      level: typeof raw.level === 'number' ? raw.level : 72,
      indeterminate: Boolean(raw.indeterminate),
      audioLevel: typeof raw.audioLevel === 'number' ? raw.audioLevel : 0,
      micActive: Boolean(raw.micActive),
      label:
        overlayPinned && rawMode === 'idle'
          ? 'Bezel Mode · Ready'
          : typeof raw.label === 'string'
            ? raw.label
            : undefined,
    });
  });

  ipcMain.handle(IPC_CHANNELS.OVERLAY_PREVIEW, (_event, visible?: boolean) => {
    triggerOverlayPreview(typeof visible === 'boolean' ? visible : undefined);
  });
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 840,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: '#06121F',
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // Keep audio capture, Live voice, timers, and overlay sync responsive while minimized
      backgroundThrottling: false,
    },
  });

  lastFullBounds = mainWindow.getBounds();

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('minimize', () => broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false));
  mainWindow.on('restore', () => {
    broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, true);
    if (!overlayPreviewTimer) hideOverlayNow();
  });
  mainWindow.on('hide', () => broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false));
  mainWindow.on('show', () => broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, true));
  mainWindow.on('focus', () => {
    if (!overlayPreviewTimer) hideOverlayNow();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
      broadcast(IPC_CHANNELS.WINDOW_VISIBILITY, false);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(parsed.toString());
      } else {
        writeLog('warn', 'shell', `Blocked window open for unsafe scheme: ${parsed.protocol}`);
      }
    } catch (err) {
      writeLog('error', 'shell', `Rejected invalid external URL: ${url}`, err);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    writeLog('error', 'renderer', `Render process exited: ${details.reason} (code ${details.exitCode})`);
  });

  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    writeLog('error', 'preload', `Preload script failed: ${preloadPath}`, error);
  });

  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (!app.isPackaged && process.env.TARA_DEV_URL) {
    await mainWindow.loadURL(DEV_SERVER_URL);
  } else if (fs.existsSync(distIndex)) {
    await mainWindow.loadFile(distIndex);
  } else {
    await mainWindow.loadURL(DEV_SERVER_URL);
  }
}

process.on('uncaughtException', (err) => {
  const entry = writeLog('error', 'main', 'Uncaught exception', err);
  broadcast(IPC_CHANNELS.MAIN_ERROR, entry);
});

process.on('unhandledRejection', (reason) => {
  const entry = writeLog('error', 'main', 'Unhandled promise rejection', reason);
  broadcast(IPC_CHANNELS.MAIN_ERROR, entry);
});

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    desktopSettings.dataDir = getDataDir();
    if (process.platform === 'win32') {
      desktopSettings.startWithWindows = app.getLoginItemSettings().openAtLogin;
    }

    helper.setWakeWordHandler((payload) => {
      writeLog('info', 'wake-word', `Detected "${payload.model}" (score=${payload.score})`);
      if (!isMainWindowInForeground()) {
        overlayWantedByBackground = true;
        pushOverlayState({
          visible: true,
          mode: 'listening',
          level: lastOverlayState.level,
          audioLevel: 0,
          micActive: true,
          label: 'Listening',
        });
      }
      broadcast(IPC_CHANNELS.WAKE_WORD_DETECTED, payload);
    });
    helper.setReminderHandler((reminder) => {
      writeLog('info', 'reminder', `Due (${reminder.kind}): ${reminder.title}`);
      if (Notification.isSupported()) {
        new Notification({
          title: reminder.kind === 'timer' ? 'Tara Timer Done' : 'Tara Reminder',
          body: reminder.title,
        }).show();
      }
      broadcast(IPC_CHANNELS.REMINDER_DUE, reminder);
    });
    helper.start();
    registerIpcHandlers();
    createTray();
    registerShortcuts();
    await createMainWindow();
    ensureOverlayWindow();
    screen.on('display-metrics-changed', syncOverlayBounds);
    screen.on('display-added', syncOverlayBounds);
    screen.on('display-removed', syncOverlayBounds);

    sampleCpuPercent();
    metricsTimer = setInterval(() => {
      void sampleSystemMetrics().then((metrics) => {
        broadcast(IPC_CHANNELS.METRICS_UPDATE, metrics);
      });
    }, 2000);

    writeLog('info', 'lifecycle', `Tara Phase 8 shell started (dataDir=${desktopSettings.dataDir})`);
  });

  app.on('will-quit', () => {
    clearOverlayTimers();
    cancelActiveWorkInternal();
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.destroy();
      overlayWindow = null;
    }
    screen.removeListener('display-metrics-changed', syncOverlayBounds);
    screen.removeListener('display-added', syncOverlayBounds);
    screen.removeListener('display-removed', syncOverlayBounds);
    helper.stop();
    globalShortcut.unregisterAll();
    if (metricsTimer) {
      clearInterval(metricsTimer);
      metricsTimer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (isQuitting) {
      app.quit();
    }
  });
}
