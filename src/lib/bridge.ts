import type { DemoPreferences, SystemMetrics, TaraBridge } from '../types/tara';

export function getTaraBridge(): TaraBridge | null {
  if (typeof window !== 'undefined' && window.taraBridge?.isElectron) {
    return window.taraBridge;
  }
  return null;
}

export function createEmptyMetrics(): SystemMetrics {
  return {
    cpuPercent: null,
    ramUsedGb: null,
    ramTotalGb: null,
    ramPercent: null,
    batteryPercent: null,
    batteryCharging: null,
    platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
    sampledAt: new Date().toISOString(),
  };
}

export const DEFAULT_PREFERENCES: DemoPreferences = {
  flashModelId: 'gemini-3.5-flash-lite',
  liveModelId: 'gemini-4-live',
  liveVoiceName: 'Zephyr',
  pushToTalkHotkey: 'Ctrl+Shift+Space',
  emergencyStopHotkey: 'Ctrl+Alt+Esc',
  startWithWindows: false,
  sourceDir: 'D:\\Tara',
  dataDir: 'D:\\TaraData',
  defaultLanguage: 'auto',
};

const PREFS_STORAGE_KEY = 'tara_ui_prefs_v4';

export function loadPreferences(): DemoPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<DemoPreferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: DemoPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors in restricted frames
  }
}

export function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tara_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `tara_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatTimeNow(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
