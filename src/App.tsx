import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scan } from 'lucide-react';
import { BezelOverlay } from './components/BezelOverlay';
import { BottomBar } from './components/BottomBar';
import { ChatPanel } from './components/ChatPanel';
import { HistoryScreen } from './components/HistoryScreen';
import { MemoryScreen } from './components/MemoryScreen';
import { OperationPanel } from './components/OperationPanel';
import { SettingsScreen } from './components/SettingsScreen';
import { SkillsScreen } from './components/SkillsScreen';
import { SmallOrbView } from './components/SmallOrbView';
import { StatusDeck } from './components/StatusDeck';
import { TaraCore } from './components/TaraCore';
import { TopBar } from './components/TopBar';
import { useLaptopContext } from './hooks/useLaptopContext';
import { useLiveVoice } from './hooks/useLiveVoice';
import { useMicLevel } from './hooks/useMicLevel';
import {
  clearApiUsageEvents,
  loadApiUsageStore,
  recordApiCall,
  setModelLimits,
  summarizeApiUsage,
  type ApiUsageStore,
} from './lib/apiUsage';
import {
  createEmptyMetrics,
  createSessionId,
  formatTimeNow,
  getTaraBridge,
  loadPreferences,
  savePreferences,
} from './lib/bridge';
import { DEMO_PRESET_MAP } from './lib/demoStates';
import {
  loadLocalProfile,
  saveLocalProfile,
  validateProfileNoSecrets,
} from './lib/profile';
import { matchModeCommand, type ModeCommandMatch } from './lib/modeCommands';
import { matchPreviewLocalRule } from './lib/safetyRules';
import type {
  ActionLogEntry,
  ApiUsageLimits,
  AppPackInspection,
  ApprovalRequest,
  AssistantExpertise,
  ChatMessage,
  ChatResponse,
  CoreVisualMode,
  DemoPreferences,
  LocalCommandResult,
  MemoryCategory,
  MemoryEntry,
  OperationStep,
  PersistedLogEntry,
  ScreenId,
  SkillRecord,
  SystemMetrics,
  UserProfile,
  VoiceMode,
  WakeWordStatus,
  WindowMode,
} from './types/tara';

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'welcome-1',
    sender: 'tara',
    text: 'Online and ready, boss. Voice (Gemini Live in EN/HI/MR), silent Chat mode, local rules, files, winget, web, documents, code runner, email drafts, reminders, SQLite memory, app packs, and custom skills are wired.',
    language: 'en',
    timestamp: formatTimeNow(),
    note: 'Press the mic or Ctrl+Shift+Space to talk, or type a command/message below.',
  },
];

function mapPersistedLog(entry: PersistedLogEntry): ActionLogEntry {
  const category: ActionLogEntry['category'] =
    entry.category === 'Safety' ||
    entry.category === 'Chat' ||
    entry.category === 'Core Demo'
      ? entry.category
      : 'System';
  const outcome: ActionLogEntry['outcome'] =
    entry.outcome === 'Failed' ||
    entry.outcome === 'Cancelled' ||
    entry.outcome === 'Preview'
      ? entry.outcome
      : 'Done';
  const timeStr = entry.timestamp.includes('T')
    ? new Date(entry.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
    : entry.timestamp;

  return {
    id: entry.id,
    timestamp: timeStr,
    action: entry.action,
    category,
    outcome,
    detail: entry.detail,
    undoable: entry.undoable,
    undone: entry.undone,
    persisted: true,
  };
}

export default function App() {
  const bridge = useMemo(() => getTaraBridge(), []);
  const isElectron = bridge !== null;

  const [windowMode, setWindowMode] = useState<WindowMode>('full');
  const [activeScreen, setActiveScreen] = useState<ScreenId>('hud');
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('voice');
  const [expertise, setExpertise] = useState<AssistantExpertise>('auto');
  const [muted, setMuted] = useState(false);

  const [coreMode, setCoreMode] = useState<CoreVisualMode>('idle');
  const [level, setLevel] = useState(72);
  const [indeterminate, setIndeterminate] = useState(false);

  const [preferences, setPreferences] = useState<DemoPreferences>(() => loadPreferences());
  const [metrics, setMetrics] = useState<SystemMetrics>(() => createEmptyMetrics());

  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [hasDesktopApiKey, setHasDesktopApiKey] = useState(false);
  const [encryptionAvailable, setEncryptionAvailable] = useState(false);
  const [helperRunning, setHelperRunning] = useState(false);
  const [helperError, setHelperError] = useState<string | null>(null);
  const [wakeWordStatus, setWakeWordStatus] = useState<WakeWordStatus | null>(null);

  const [sessionId, setSessionId] = useState<string>(() => createSessionId());
  const [turnCount, setTurnCount] = useState(0);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveSteps, setLiveSteps] = useState<OperationStep[] | null>(null);
  const [liveTaskName, setLiveTaskName] = useState<string | null>(null);
  const [liveApproval, setLiveApproval] = useState<ApprovalRequest | null>(null);
  const [pendingConfirmCommand, setPendingConfirmCommand] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (!isElectron) {
      return [
        ...INITIAL_MESSAGES,
        {
          id: 'preview-banner',
          sender: 'system',
          text: 'Preview mode active. Gemini chat runs via the server endpoint, and local rules/safety checks are previewed here — real Windows control requires the desktop Electron app + Python helper.',
          timestamp: formatTimeNow(),
        },
      ];
    }
    return INITIAL_MESSAGES;
  });

  const [actionLogs, setActionLogs] = useState<ActionLogEntry[]>([]);
  const [memories, setMemories] = useState<MemoryEntry[]>([]);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => loadLocalProfile());
  const [apiUsageStore, setApiUsageStore] = useState<ApiUsageStore>(() => loadApiUsageStore());
  const [appPacks, setAppPacks] = useState<AppPackInspection | null>(null);
  const [stagedSkills, setStagedSkills] = useState<SkillRecord[]>([]);
  const [installedSkills, setInstalledSkills] = useState<SkillRecord[]>([]);
  const [skillsBusy, setSkillsBusy] = useState(false);
  const [windowVisible, setWindowVisible] = useState(
    () => (typeof document !== 'undefined' ? !document.hidden : true)
  );
  const [reducedMotion, setReducedMotion] = useState(false);
  const [overlayPreviewOpen, setOverlayPreviewOpen] = useState(false);

  const resetTimerRef = useRef<number | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const liveUserMsgIdRef = useRef<string | null>(null);
  const liveTaraMsgIdRef = useRef<string | null>(null);
  const liveUserUtteranceRef = useRef<string>('');
  const liveHandledUtteranceRef = useRef<string>('');
  const executeModeCommandRef = useRef<
    ((match: ModeCommandMatch, source: 'voice' | 'text') => void) | null
  >(null);
  const lastOverlaySentRef = useRef<number>(0);
  const prevLiveStateRef = useRef<string>('idle');
  const mic = useMicLevel();

  const tryHandleSpokenModeCommand = useCallback(() => {
    const utterance = liveUserUtteranceRef.current.trim();
    if (!utterance || utterance === liveHandledUtteranceRef.current) return;
    const match = matchModeCommand(utterance);
    if (!match) return;
    liveHandledUtteranceRef.current = utterance;
    liveUserUtteranceRef.current = '';
    executeModeCommandRef.current?.(match, 'voice');
  }, []);

  const appendOrUpdateLiveTranscript = useCallback(
    (role: 'user' | 'tara', chunk: string) => {
      if (!chunk) return;
      if (role === 'user') {
        liveUserUtteranceRef.current = `${liveUserUtteranceRef.current}${chunk}`;
      } else {
        // First chunk of Tara's reply means the user finished speaking their turn
        tryHandleSpokenModeCommand();
      }
      const targetRef = role === 'user' ? liveUserMsgIdRef : liveTaraMsgIdRef;
      const otherRef = role === 'user' ? liveTaraMsgIdRef : liveUserMsgIdRef;
      otherRef.current = null;

      if (!targetRef.current) {
        const newId = `live-${role}-${Date.now()}`;
        targetRef.current = newId;
        setMessages((prev) => [
          ...prev,
          {
            id: newId,
            sender: role,
            text: chunk.trimStart(),
            timestamp: formatTimeNow(),
            note: role === 'tara' ? 'Live voice' : 'Voice input',
          },
        ]);
      } else {
        const id = targetRef.current;
        setMessages((prev) =>
          prev.map((m) => (m.id === id ? { ...m, text: `${m.text}${chunk}` } : m))
        );
      }
    },
    [tryHandleSpokenModeCommand]
  );

  const laptopCtx = useLaptopContext(userProfile.city);
  const laptopCtxRef = useRef(laptopCtx);
  laptopCtxRef.current = laptopCtx;
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;

  const liveVoice = useLiveVoice({
    bridge,
    liveModelId: preferences.liveModelId,
    liveVoiceName: preferences.liveVoiceName,
    language: preferences.defaultLanguage,
    getClientContext: () => laptopCtxRef.current.buildPayload(),
    getProfile: () => userProfileRef.current,
    onUserTranscript: (chunk) => appendOrUpdateLiveTranscript('user', chunk),
    onTaraTranscript: (chunk) => appendOrUpdateLiveTranscript('tara', chunk),
    onTurnComplete: () => {
      tryHandleSpokenModeCommand();
      liveUserUtteranceRef.current = '';
      liveHandledUtteranceRef.current = '';
      liveUserMsgIdRef.current = null;
      liveTaraMsgIdRef.current = null;
    },
    onStatusMessage: (msg, isError) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `live-sys-${Date.now()}`,
          sender: 'system',
          text: msg,
          timestamp: formatTimeNow(),
          isError,
        },
      ]);
      if (isError) {
        setLiveError(msg);
        setCoreMode('failed');
        window.setTimeout(() => setCoreMode('idle'), 1400);
      }
    },
  });

  const liveVoiceRef = useRef(liveVoice);
  liveVoiceRef.current = liveVoice;
  const voiceModeRef = useRef(voiceMode);
  voiceModeRef.current = voiceMode;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const appendLog = useCallback(
    (
      action: string,
      category: ActionLogEntry['category'],
      outcome: ActionLogEntry['outcome'],
      detail: string
    ) => {
      setActionLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: formatTimeNow(),
          action,
          category,
          outcome,
          detail,
          undoable: false,
        },
        ...prev,
      ]);
    },
    []
  );

  const refreshPersistedLogs = useCallback(async () => {
    if (!bridge) return;
    const res = await bridge.getLogs(200);
    if (res.ok) {
      setActionLogs(res.logs.map(mapPersistedLog));
    }
  }, [bridge]);

  const refreshMemories = useCallback(async () => {
    if (!bridge) return;
    setMemoryBusy(true);
    try {
      const res = await bridge.listMemories(200);
      if (res.ok) {
        setMemories(res.memories);
      }
    } finally {
      setMemoryBusy(false);
    }
  }, [bridge]);

  const handleAddMemory = useCallback(
    async (content: string, category: MemoryCategory) => {
      if (!bridge) return { ok: false, error: 'SQLite memory requires the desktop Electron app.' };
      setMemoryBusy(true);
      try {
        const res = await bridge.addMemory({ content, category });
        if (res.ok) await refreshMemories();
        return res;
      } finally {
        setMemoryBusy(false);
      }
    },
    [bridge, refreshMemories]
  );

  const handleUpdateMemory = useCallback(
    async (id: string, content: string, category: MemoryCategory) => {
      if (!bridge) return { ok: false, error: 'SQLite memory requires the desktop Electron app.' };
      setMemoryBusy(true);
      try {
        const res = await bridge.updateMemory({ id, content, category });
        if (res.ok) await refreshMemories();
        return res;
      } finally {
        setMemoryBusy(false);
      }
    },
    [bridge, refreshMemories]
  );

  const handleDeleteMemory = useCallback(
    async (id: string) => {
      if (!bridge) return { ok: false, error: 'SQLite memory requires the desktop Electron app.' };
      setMemoryBusy(true);
      try {
        const res = await bridge.deleteMemory(id);
        if (res.ok) await refreshMemories();
        return res;
      } finally {
        setMemoryBusy(false);
      }
    },
    [bridge, refreshMemories]
  );

  const handleExportMemories = useCallback(async () => {
    if (!bridge) return { ok: false, error: 'Export requires the desktop Electron app.' };
    return bridge.exportMemories();
  }, [bridge]);

  const handleBackupMemories = useCallback(async () => {
    if (!bridge) return { ok: false, error: 'Backup requires the desktop Electron app.' };
    return bridge.backupMemoryDb();
  }, [bridge]);

  const refreshSkillsAndPacks = useCallback(async () => {
    if (!bridge) return;
    setSkillsBusy(true);
    try {
      const [packRes, skillRes] = await Promise.all([
        bridge.inspectAppPacks(),
        bridge.listSkills(),
      ]);
      setAppPacks(packRes);
      if (skillRes.ok) {
        setStagedSkills(skillRes.staged);
        setInstalledSkills(skillRes.installed);
      }
    } finally {
      setSkillsBusy(false);
    }
  }, [bridge]);

  const handleStageSkill = useCallback(
    async (payload: { name: string; description: string; code: string; testCode: string }) => {
      if (!bridge) return { ok: false, error: 'Requires the desktop Electron app.' };
      setSkillsBusy(true);
      try {
        const res = await bridge.stageSkill(payload);
        if (res.ok) await refreshSkillsAndPacks();
        return res;
      } finally {
        setSkillsBusy(false);
      }
    },
    [bridge, refreshSkillsAndPacks]
  );

  const handleApproveSkill = useCallback(
    async (name: string) => {
      if (!bridge) return { ok: false, error: 'Requires the desktop Electron app.' };
      setSkillsBusy(true);
      try {
        const res = await bridge.approveSkill({ name, confirmed: true });
        if (res.ok) await refreshSkillsAndPacks();
        return res;
      } finally {
        setSkillsBusy(false);
      }
    },
    [bridge, refreshSkillsAndPacks]
  );

  const handleDeleteSkill = useCallback(
    async (name: string) => {
      if (!bridge) return { ok: false, error: 'Requires the desktop Electron app.' };
      setSkillsBusy(true);
      try {
        const res = await bridge.deleteSkill(name);
        if (res.ok) await refreshSkillsAndPacks();
        return res;
      } finally {
        setSkillsBusy(false);
      }
    },
    [bridge, refreshSkillsAndPacks]
  );

  const handleRunSkill = useCallback(
    async (name: string) => {
      if (!bridge) return { ok: false, error: 'Requires the desktop Electron app.' };
      setSkillsBusy(true);
      try {
        return await bridge.runSkill({ name, input: {}, confirmed: true });
      } finally {
        setSkillsBusy(false);
      }
    },
    [bridge]
  );

  const clearAutoReturnTimer = useCallback(() => {
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  const scheduleIdleReturn = useCallback(
    (delayMs = 1000) => {
      clearAutoReturnTimer();
      resetTimerRef.current = window.setTimeout(() => {
        setCoreMode('idle');
        setLiveSteps(null);
        setLiveTaskName(null);
        setLiveError(null);
        setLiveApproval(null);
        resetTimerRef.current = null;
      }, delayMs);
    },
    [clearAutoReturnTimer]
  );

  const selectCoreMode = useCallback(
    (mode: CoreVisualMode, logIt = true) => {
      clearAutoReturnTimer();
      const preset = DEMO_PRESET_MAP[mode];
      setLiveSteps(null);
      setLiveTaskName(null);
      setLiveError(null);
      setLiveApproval(null);
      setPendingConfirmCommand(null);
      setCoreMode(mode);

      if (typeof preset.defaultLevel === 'number') {
        setLevel(preset.defaultLevel);
      }
      if (mode !== 'install') {
        setIndeterminate(false);
      }

      if (logIt && mode !== 'idle') {
        appendLog(
          `Demo state: ${preset.label}`,
          mode === 'approval' ? 'Safety' : 'Core Demo',
          mode === 'failed' ? 'Failed' : mode === 'done' ? 'Done' : 'Preview',
          preset.taskName
        );
      }

      if (mode === 'done' || mode === 'failed') {
        scheduleIdleReturn(1000);
      }
    },
    [appendLog, clearAutoReturnTimer, scheduleIdleReturn]
  );

  const handleEmergencyStop = useCallback(() => {
    clearAutoReturnTimer();
    mic.stop();
    liveVoiceRef.current.stop();
    liveUserMsgIdRef.current = null;
    liveTaraMsgIdRef.current = null;

    if (fetchAbortRef.current) {
      fetchAbortRef.current.abort();
      fetchAbortRef.current = null;
    }
    if (bridge) {
      void bridge.cancelActiveChat();
    }

    const wasBusy = isSendingChat;
    const wasMode = coreMode;
    setIsSendingChat(false);
    setIndeterminate(false);
    setLiveSteps(null);
    setLiveTaskName(null);
    setLiveError(null);
    setLiveApproval(null);
    setPendingConfirmCommand(null);
    setCoreMode('idle');

    appendLog(
      'Emergency Stop',
      'Safety',
      'Cancelled',
      wasBusy
        ? 'Cancelled active command/request.'
        : wasMode === 'idle'
          ? 'Stop pressed while idle.'
          : `Cancelled active state (${DEMO_PRESET_MAP[wasMode].label}).`
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `stop-${Date.now()}`,
        sender: 'system',
        text: `Emergency stop triggered (${preferences.emergencyStopHotkey}). Pending steps cleared.`,
        timestamp: formatTimeNow(),
      },
    ]);
  }, [
    appendLog,
    bridge,
    clearAutoReturnTimer,
    coreMode,
    isSendingChat,
    mic,
    preferences.emergencyStopHotkey,
  ]);

  // Web preview Gemini status
  useEffect(() => {
    if (isElectron) return;
    let cancelled = false;
    fetch('/api/chat/status')
      .then((res) => res.json() as Promise<{ configured?: boolean }>)
      .then((data) => {
        if (!cancelled) setServerConfigured(Boolean(data.configured));
      })
      .catch(() => {
        if (!cancelled) setServerConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isElectron]);

  // Reduced motion
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Pause animations when hidden
  useEffect(() => {
    const onVisChange = () => setWindowVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // Real browser battery API fallback (never fabricated)
  useEffect(() => {
    if (isElectron) return;
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (event: string, cb: () => void) => void;
        removeEventListener: (event: string, cb: () => void) => void;
      }>;
    };
    if (!nav.getBattery) return;

    let disposed = false;
    let cleanup: (() => void) | null = null;

    nav
      .getBattery()
      .then((battery) => {
        if (disposed) return;
        const sync = () => {
          setMetrics((prev) => ({
            ...prev,
            batteryPercent: Math.round(battery.level * 100),
            batteryCharging: battery.charging,
            sampledAt: new Date().toISOString(),
          }));
        };
        sync();
        battery.addEventListener('levelchange', sync);
        battery.addEventListener('chargingchange', sync);
        cleanup = () => {
          battery.removeEventListener('levelchange', sync);
          battery.removeEventListener('chargingchange', sync);
        };
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [isElectron]);

  // Electron IPC listeners
  useEffect(() => {
    if (!bridge) return;

    let mounted = true;
    bridge
      .getInitialState()
      .then(({ mode, settings, metrics: initialMetrics }) => {
        if (!mounted) return;
        setWindowMode(mode);
        setMuted(settings.muted);
        setMetrics(initialMetrics);
        setHasDesktopApiKey(settings.hasApiKey);
        setEncryptionAvailable(settings.encryptionAvailable);
        setHelperRunning(settings.helperRunning);
        setHelperError(settings.helperError);
        setPreferences((prev) => ({
          ...prev,
          startWithWindows: settings.startWithWindows,
          dataDir: settings.dataDir,
          sourceDir: settings.sourceDir,
          flashModelId: settings.flashModelId || prev.flashModelId,
          liveModelId: settings.liveModelId || prev.liveModelId,
          defaultLanguage: settings.defaultLanguage || prev.defaultLanguage,
        }));
        void refreshPersistedLogs();
        void bridge.getProfile().then((res) => {
          if (mounted && res.ok && res.profile) {
            setUserProfile(res.profile);
            saveLocalProfile(res.profile);
          }
        }).catch(() => {});
      })
      .catch((err) => {
        appendLog('IPC init failed', 'System', 'Failed', String(err));
      });

    const unsubs = [
      bridge.onMetrics((next) => setMetrics(next)),
      bridge.onWindowModeChanged((mode) => setWindowMode(mode)),
      bridge.onMuteChanged((nextMuted) => setMuted(nextMuted)),
      bridge.onWindowVisibility((visible) => setWindowVisible(visible)),
      bridge.onEmergencyStop(() => handleEmergencyStop()),
      bridge.onPushToTalk(() => {
        if (voiceModeRef.current === 'chat' || mutedRef.current) return;
        if (liveVoiceRef.current.active) {
          liveVoiceRef.current.stop();
          setCoreMode('idle');
        } else {
          void liveVoiceRef.current.start();
        }
      }),
      bridge.onWakeWordDetected(({ model, score }) => {
        appendLog('Wake word detected', 'System', 'Done', `${model} (score ${score})`);
        if (voiceModeRef.current === 'voice' && !mutedRef.current && !liveVoiceRef.current.active) {
          void liveVoiceRef.current.start();
        }
      }),
      bridge.onReminderDue((reminder) => {
        const prefix = reminder.kind === 'timer' ? 'Timer finished' : 'Reminder due';
        appendLog(prefix, 'System', 'Done', reminder.title);
        setMessages((prev) => [
          ...prev,
          {
            id: `rem-due-${reminder.id}-${Date.now()}`,
            sender: 'tara',
            text: `${prefix}, boss: ${reminder.title}`,
            timestamp: formatTimeNow(),
            note: `SQLite scheduler · ${reminder.kind}`,
          },
        ]);
      }),
      bridge.onMainError((entry) => {
        appendLog(`Main error (${entry.scope})`, 'System', 'Failed', entry.message);
      }),
    ];

    return () => {
      mounted = false;
      for (const unsub of unsubs) unsub();
    };
  }, [bridge, appendLog, handleEmergencyStop, refreshPersistedLogs]);

  // Keep core animation synchronized with real Gemini Live voice state
  useEffect(() => {
    const prev = prevLiveStateRef.current;
    prevLiveStateRef.current = liveVoice.state;
    if (liveVoice.state === 'connecting' || liveVoice.state === 'reconnecting') {
      setCoreMode('thinking');
      setLiveTaskName(
        liveVoice.state === 'reconnecting'
          ? 'Reconnecting Live voice (keeping context)…'
          : `Connecting to ${preferences.liveModelId}…`
      );
    } else if (liveVoice.state === 'listening') {
      setCoreMode('listening');
      setLiveTaskName(`Live voice listening (${preferences.liveModelId})`);
    } else if (liveVoice.state === 'speaking') {
      setCoreMode('speaking');
      setLiveTaskName(`Tara speaking (${preferences.liveVoiceName})`);
    } else if (liveVoice.state === 'idle' && prev !== 'idle') {
      setCoreMode((cur) =>
        cur === 'listening' || cur === 'speaking' || cur === 'thinking' ? 'idle' : cur
      );
    }
  }, [liveVoice.state, preferences.liveModelId, preferences.liveVoiceName]);

  // Renderer fallback listener for Ctrl+Alt+Escape (Stop) and Ctrl+Shift+Space (Push-to-Talk)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.altKey && e.key === 'Escape') {
        e.preventDefault();
        handleEmergencyStop();
      } else if (e.ctrlKey && e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        if (voiceModeRef.current === 'chat' || mutedRef.current) return;
        if (liveVoiceRef.current.active) {
          liveVoiceRef.current.stop();
          setCoreMode('idle');
        } else {
          void liveVoiceRef.current.start();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleEmergencyStop]);

  useEffect(() => {
    return () => {
      clearAutoReturnTimer();
      fetchAbortRef.current?.abort();
    };
  }, [clearAutoReturnTimer]);

  const applyLocalCommandResult = useCallback(
    (res: LocalCommandResult, originalText: string) => {
      if (res.logEntry) {
        setActionLogs((prev) => [mapPersistedLog(res.logEntry!), ...prev]);
      }

      if (res.blocked) {
        setLiveError(res.error || 'Blocked by safety layer.');
        setLiveTaskName('Blocked by safety policy');
        setLiveSteps([
          { id: 's1', label: 'Safety layer evaluated request', status: 'done' },
          { id: 's2', label: res.error || 'Action prohibited', status: 'failed' },
        ]);
        setCoreMode('failed');
        setMessages((prev) => [
          ...prev,
          {
            id: `blk-${Date.now()}`,
            sender: 'system',
            text: res.reply || res.error || 'Action blocked by safety layer.',
            timestamp: formatTimeNow(),
            isError: true,
          },
        ]);
        scheduleIdleReturn(1400);
        return;
      }

      if (res.requiresConfirm) {
        const confirmLabel =
          res.confirmTool === 'delete_file'
            ? 'Confirm Recycle Bin delete'
            : res.confirmTool === 'install_app'
              ? `Confirm install: ${res.confirmTarget || 'package'}`
              : res.confirmTool === 'uninstall_app'
                ? `Confirm uninstall: ${res.confirmTarget || 'package'}`
                : res.confirmTool === 'move_file'
                  ? 'Confirm file move'
                  : res.confirmTool === 'overwrite_file'
                    ? 'Confirm overwrite'
                    : res.confirmTool === 'run_code'
                      ? `Confirm running code`
                      : res.confirmTool === 'send_email'
                        ? `Confirm sending email`
                        : res.confirmTool === 'whatsapp_send'
                          ? `Confirm WhatsApp send`
                          : res.confirmTool === 'approve_skill'
                            ? `Confirm approving skill`
                            : res.confirmTool === 'run_skill'
                              ? `Confirm running skill`
                              : `Confirm closing ${res.confirmTarget || 'app'}`;
        const safetyNote =
          res.confirmTool === 'delete_file'
            ? 'Confirmed deletes go strictly to the Windows Recycle Bin (never permanent delete).'
            : res.confirmTool === 'install_app'
              ? 'Runs winget with shell=False and requests D:\\Apps. You can press Stop at any time to abort.'
              : res.confirmTool === 'move_file'
                ? 'Moving files always asks for boss approval first. Undo is stored in SQLite.'
                : res.confirmTool === 'overwrite_file'
                  ? 'Existing file contents will be replaced only after you click Allow.'
                  : res.confirmTool === 'run_code'
                    ? 'Runs inside the project folder with shell=False and a 30s timeout. Press Stop anytime to terminate.'
                    : res.confirmTool === 'send_email'
                      ? 'Sends via configured SMTP credentials only after you verify the recipient, subject, and body above.'
                      : res.confirmTool === 'whatsapp_send'
                        ? 'Opens the official whatsapp://send draft for final review. Tara never silently bypasses WhatsApp confirmation.'
                        : res.confirmTool === 'approve_skill'
                          ? 'Review the skill code and isolated test output before clicking Allow to install.'
                          : res.confirmTool === 'run_skill'
                            ? 'Executes the approved skill in a fresh temp folder with shell=False.'
                            : 'Tara never force-closes unsaved work without your explicit approval.';

        setPendingConfirmCommand(originalText);
        setIndeterminate(Boolean(res.indeterminate));
        setLiveTaskName(confirmLabel);
        setLiveApproval({
          title: confirmLabel,
          risk: 'Confirm',
          actionSummary: res.confirmReason || 'Explicit approval is required before continuing.',
          target: res.confirmTarget || originalText,
          source: res.confirmSource,
          safetyNote,
        });
        setLiveSteps([
          { id: 'u1', label: 'Matched local rule (no Gemini call)', status: 'done' },
          { id: 'u2', label: res.confirmSource || 'Safety gate paused execution', status: 'done' },
          { id: 'u3', label: 'Waiting for Allow or Cancel', status: 'active' },
        ]);
        setCoreMode('approval');
        setMessages((prev) => [
          ...prev,
          {
            id: `cf-${Date.now()}`,
            sender: 'tara',
            text: res.reply || 'Approval required, boss. Use Allow or Cancel in the Operation panel.',
            timestamp: formatTimeNow(),
          },
        ]);
        return;
      }

      if (typeof res.level === 'number') {
        setLevel(res.level);
      }
      setIndeterminate(Boolean(res.indeterminate));

      if (res.ok) {
        setCoreMode(res.coreMode || 'done');
        setLiveTaskName(res.detail || res.reply || 'Verified');
        setLiveSteps([
          { id: 'lr1', label: 'Matched local rule without Gemini', status: 'done' },
          { id: 'lr2', label: `Ran tool: ${res.tool || 'local'}`, status: 'done' },
          { id: 'lr3', label: 'Verified result via read-back', status: 'done' },
        ]);
        setMessages((prev) => [
          ...prev,
          {
            id: `t-${Date.now()}`,
            sender: 'tara',
            text: res.reply || 'Done, boss.',
            timestamp: formatTimeNow(),
            note: `Local rule · ${res.tool || 'verified'} (no Gemini call)`,
          },
        ]);
        // Hold value-synced / Phase 4 core animation briefly, then show Done tick (1s) -> Idle
        const holdMs =
          res.coreMode === 'volume' || res.coreMode === 'brightness'
            ? 1400
            : res.coreMode === 'install' || res.coreMode === 'delete' || res.coreMode === 'code' || res.coreMode === 'search'
              ? 1200
              : 850;
        clearAutoReturnTimer();
        resetTimerRef.current = window.setTimeout(() => {
          setIndeterminate(false);
          setCoreMode('done');
          scheduleIdleReturn(1000);
        }, holdMs);
      } else {
        const errText = res.error || 'Tool execution failed.';
        setIndeterminate(false);
        setLiveError(errText);
        setLiveTaskName('Local tool failed');
        setLiveSteps([
          { id: 'lf1', label: 'Matched local rule without Gemini', status: 'done' },
          { id: 'lf2', label: errText, status: 'failed' },
        ]);
        setCoreMode('failed');
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: 'system',
            text: errText,
            timestamp: formatTimeNow(),
            isError: true,
          },
        ]);
        scheduleIdleReturn(1400);
      }
    },
    [clearAutoReturnTimer, scheduleIdleReturn]
  );

  const handleToggleVoiceMode = (nextMode: VoiceMode) => {
    setVoiceMode(nextMode);
    if (nextMode === 'chat') {
      mic.stop();
      liveVoice.stop();
      if (coreMode === 'listening' || coreMode === 'speaking') {
        selectCoreMode('idle', false);
      }
      appendLog('Switched to Chat mode', 'System', 'Done', 'Microphone and Live voice fully disabled.');
    } else {
      appendLog('Switched to Voice mode', 'System', 'Done', 'Live voice and push-to-talk enabled.');
    }
  };

  const handleToggleMic = async () => {
    if (voiceMode === 'chat' || muted) return;
    if (liveVoice.active) {
      liveVoice.stop();
      selectCoreMode('idle', false);
      appendLog('Live voice stopped', 'Chat', 'Done', 'Microphone closed.');
      return;
    }
    mic.stop();
    await liveVoice.start();
    appendLog('Live voice started', 'Chat', 'Done', `${preferences.liveModelId} (${preferences.liveVoiceName})`);
  };

  const handleToggleWakeWord = async (enabled: boolean) => {
    if (!bridge) return;
    const status = await bridge.setWakeWordEnabled(enabled);
    setWakeWordStatus(status);
    if (!status.ok && status.error) {
      setMessages((prev) => [
        ...prev,
        {
          id: `wake-err-${Date.now()}`,
          sender: 'system',
          text: status.error!,
          timestamp: formatTimeNow(),
          isError: true,
        },
      ]);
    }
  };

  const handleResetChat = async () => {
    const oldSession = sessionId;
    const nextSession = createSessionId();
    setSessionId(nextSession);
    setTurnCount(0);
    setLiveError(null);
    setLiveSteps(null);
    setLiveTaskName(null);
    setMessages([
      {
        id: `reset-${Date.now()}`,
        sender: 'tara',
        text: 'Fresh slate, boss. What are we tackling?',
        timestamp: formatTimeNow(),
      },
    ]);

    if (bridge) {
      await bridge.resetChat(oldSession);
    } else {
      void fetch('/api/chat/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: oldSession }),
      }).catch(() => undefined);
    }
    appendLog('Conversation reset', 'Chat', 'Done', 'Cleared multi-turn session history.');
  };

  const handleUndoLog = async (logId: string) => {
    if (!bridge) return;
    const res = await bridge.undoAction(logId);
    if (res.ok) {
      if (typeof res.level === 'number') setLevel(res.level);
      setMessages((prev) => [
        ...prev,
        {
          id: `undo-${Date.now()}`,
          sender: 'tara',
          text: `Reverted cleanly, boss. ${res.detail || ''}`.trim(),
          timestamp: formatTimeNow(),
          note: 'Undo verified via SQLite log',
        },
      ]);
      await refreshPersistedLogs();
    } else {
      setMessages((prev) => [
        ...prev,
        {
          id: `undo-err-${Date.now()}`,
          sender: 'system',
          text: `Undo failed: ${res.error || 'Unknown error'}`,
          timestamp: formatTimeNow(),
          isError: true,
        },
      ]);
    }
  };

  const executeModeCommand = (match: ModeCommandMatch, source: 'voice' | 'text') => {
    const tag = source === 'voice' ? 'Voice mode switch' : 'Mode switch';
    const reply = (text: string, note = tag) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `mode-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: 'tara',
          text,
          timestamp: formatTimeNow(),
          note,
        },
      ]);
    };

    const openScreen = (screen: ScreenId, label: string) => {
      setActiveScreen(screen);
      if (screen === 'history' && bridge) void refreshPersistedLogs();
      if (screen === 'memory' && bridge) void refreshMemories();
      if (screen === 'skills' && bridge) void refreshSkillsAndPacks();
      if (screen === 'settings' && bridge) {
        void bridge.getHelperStatus().then((st) => {
          setHelperRunning(st.running);
          setHelperError(st.lastError);
        });
        void bridge.getWakeWordStatus().then((wst) => {
          setWakeWordStatus(wst);
        });
      }
      if (bridge) {
        void bridge.setPresentationMode('full');
      } else {
        setOverlayPreviewOpen(false);
        setWindowMode('full');
      }
      appendLog(`Switched to ${label}`, 'System', 'Done', `${tag} (${source})`);
      reply(`Opened ${label}, boss.`);
    };

    switch (match.id) {
      case 'bezel':
        if (bridge) {
          void bridge.setPresentationMode('bezel');
          reply('Shifted to Bezel Overlay mode, boss. UI tucked into the tray — click the tray icon or say "full mode" to return.');
        } else {
          setOverlayPreviewOpen(true);
          reply('Opened Bezel Overlay preview, boss. Say "full mode" or click Close to exit.');
        }
        appendLog('Switched to Bezel Overlay', 'System', 'Done', `${tag} (${source})`);
        return;

      case 'background_tray':
        if (bridge) {
          void bridge.setPresentationMode('tray');
          reply('Shifted to background working in the Windows tray, boss. Use your wake word, Ctrl+Shift+Space, or click the tray icon anytime.');
        } else {
          reply('Hiding to the Windows system tray requires the desktop Electron app, boss. You can say "bezel mode" or "orb mode" to preview compact background styles here.');
        }
        appendLog('Switched to Background (Tray)', 'System', 'Done', `${tag} (${source})`);
        return;

      case 'orb':
        if (bridge) {
          void bridge.setPresentationMode('orb');
        } else {
          setOverlayPreviewOpen(false);
          setWindowMode('orb');
        }
        appendLog('Switched to Small Orb mode', 'System', 'Done', `${tag} (${source})`);
        reply('Switched to Small Orb mode, boss.');
        return;

      case 'full':
        if (bridge) {
          void bridge.setPresentationMode('full');
        } else {
          setOverlayPreviewOpen(false);
          setWindowMode('full');
        }
        appendLog('Switched to Full HUD mode', 'System', 'Done', `${tag} (${source})`);
        reply('Back in Full HUD mode, boss.');
        return;

      case 'chat':
        handleToggleVoiceMode('chat');
        reply('Switched to silent Chat mode, boss. Mic is completely off.');
        return;

      case 'voice':
        handleToggleVoiceMode('voice');
        if (!mutedRef.current && !liveVoiceRef.current.active && source === 'text') {
          void liveVoiceRef.current.start();
        }
        reply('Switched to Voice mode, boss. Listening is ready.');
        return;

      case 'architect':
        setExpertise('architect');
        setActiveScreen('hud');
        appendLog('Switched to Code & Design mode', 'System', 'Done', `${tag} (${source})`);
        reply('Code & Design expert mode is active, boss.');
        return;

      case 'auto_expertise':
        setExpertise('auto');
        appendLog('Switched to Auto mode', 'System', 'Done', `${tag} (${source})`);
        reply('Switched back to Auto mode, boss.');
        return;

      case 'mute_voice':
        setMuted(true);
        void bridge?.setMuted(true);
        liveVoiceRef.current.stop();
        appendLog('Voice muted', 'System', 'Done', `${tag} (${source})`);
        reply('Tara voice muted, boss.');
        return;

      case 'unmute_voice':
        setMuted(false);
        void bridge?.setMuted(false);
        appendLog('Voice unmuted', 'System', 'Done', `${tag} (${source})`);
        reply('Tara voice unmuted, boss.');
        return;

      case 'screen_hud':
        openScreen('hud', 'Home HUD');
        return;
      case 'screen_history':
        openScreen('history', 'History');
        return;
      case 'screen_memory':
        openScreen('memory', 'Memory & Profile');
        return;
      case 'screen_skills':
        openScreen('skills', 'Skills');
        return;
      case 'screen_settings':
        openScreen('settings', 'Settings');
        return;
    }
  };
  executeModeCommandRef.current = executeModeCommand;

  const handleSendMessage = async (text: string) => {
    clearAutoReturnTimer();
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text,
      timestamp: formatTimeNow(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLiveError(null);
    setLiveApproval(null);
    setPendingConfirmCommand(null);

    // 0. Instant local mode-switch command (zero Gemini call, works in both desktop & preview)
    const modeMatch = matchModeCommand(text);
    if (modeMatch) {
      executeModeCommand(modeMatch, 'text');
      return;
    }

    // 1. Desktop Electron: try deterministic local rule + safety layer FIRST (skips Gemini!)
    if (bridge) {
      setIsSendingChat(true);
      const localRes = await bridge.runLocalCommand({ text, confirmed: false });
      if (localRes.matched) {
        setIsSendingChat(false);
        applyLocalCommandResult(localRes, text);
        return;
      }
    } else {
      // Preview mode: run browser-safe safety check & local rule preview honestly
      const previewRule = matchPreviewLocalRule(text);
      if (previewRule) {
        if (previewRule.kind === 'blocked') {
          setLiveError(previewRule.reason || 'Blocked by safety policy.');
          setLiveTaskName('Blocked by safety layer');
          setLiveSteps([
            { id: 'pb1', label: 'Safety layer evaluated request', status: 'done' },
            { id: 'pb2', label: previewRule.reason || 'Prohibited action', status: 'failed' },
          ]);
          setCoreMode('failed');
          setMessages((prev) => [
            ...prev,
            {
              id: `pblk-${Date.now()}`,
              sender: 'system',
              text: previewRule.reason || 'Blocked by safety layer.',
              timestamp: formatTimeNow(),
              isError: true,
            },
          ]);
          appendLog('Blocked request', 'Safety', 'Failed', previewRule.reason || text);
          scheduleIdleReturn(1400);
          return;
        }

        if (previewRule.kind === 'confirm') {
          setPendingConfirmCommand(null);
          setIndeterminate(previewRule.label.toLowerCase().includes('install'));
          setCoreMode('approval');
          setLiveTaskName(`${previewRule.label} (Preview only)`);
          setLiveApproval({
            title: previewRule.label,
            risk: 'Confirm',
            actionSummary: previewRule.reason || 'Preview only — requires explicit boss approval in the Windows Electron app.',
            target: previewRule.target || text,
            source: previewRule.source,
            safetyNote: 'Preview mode active: clicking Allow only logs the preview. No files or software are touched.',
          });
          setLiveSteps([
            { id: 'pc1', label: 'Matched risky local rule (skipped Gemini)', status: 'done' },
            { id: 'pc2', label: 'Safety gate requested approval', status: 'done' },
            { id: 'pc3', label: 'Waiting for Allow or Cancel (Preview mode)', status: 'active' },
          ]);
          setMessages((prev) => [
            ...prev,
            {
              id: `pcf-${Date.now()}`,
              sender: 'tara',
              text: `"${previewRule.label}" always asks for approval first, boss. I opened the amber confirmation card in the Operation panel (Preview mode only — nothing executes in browser preview).`,
              timestamp: formatTimeNow(),
              note: 'Preview mode · Confirm gate shown',
            },
          ]);
          appendLog(previewRule.label, 'Safety', 'Preview', previewRule.reason || text);
          return;
        }

        const targetLevel =
          typeof previewRule.level === 'number'
            ? previewRule.level
            : typeof previewRule.delta === 'number'
              ? Math.max(0, Math.min(100, level + previewRule.delta))
              : level;

        const nextCore: CoreVisualMode =
          previewRule.kind === 'volume' || previewRule.kind === 'mute'
            ? 'volume'
            : previewRule.kind === 'brightness'
              ? 'brightness'
              : previewRule.kind === 'open'
                ? 'open'
                : previewRule.kind === 'close'
                  ? 'close'
                  : previewRule.kind === 'code'
                    ? 'code'
                    : 'search';

        setIndeterminate(false);
        setLevel(targetLevel);
        setCoreMode(nextCore);
        setLiveTaskName(`${previewRule.label} (Preview only)`);
        setLiveSteps([
          { id: 'pr1', label: 'Matched local rule (skipped Gemini)', status: 'done' },
          { id: 'pr2', label: 'Windows helper disabled in Preview mode', status: 'active' },
        ]);
        setMessages((prev) => [
          ...prev,
          {
            id: `pr-${Date.now()}`,
            sender: 'tara',
            text: `Matched local rule "${previewRule.label}", boss (Gemini skipped). Real Windows execution runs inside the desktop Electron app + Python helper — here in Preview mode I animated the core to match.`,
            timestamp: formatTimeNow(),
            note: 'Preview mode · no Windows action executed',
          },
        ]);
        appendLog(previewRule.label, 'Core Demo', 'Preview', 'Matched local rule in Preview mode');
        return;
      }
    }

    // 2. Everything else goes to Gemini
    setIsSendingChat(true);
    setCoreMode('thinking');
    setLiveTaskName(
      expertise === 'architect'
        ? `Querying ${preferences.flashModelId} (Code & Design)`
        : `Querying ${preferences.flashModelId}`
    );
    setLiveSteps([
      { id: 'c1', label: 'No local rule matched — routing to Gemini', status: 'done' },
      {
        id: 'c2',
        label: isElectron
          ? `Calling Gemini via Electron main process (${preferences.flashModelId})`
          : `Calling Gemini via server endpoint (${preferences.flashModelId})`,
        status: 'active',
      },
      { id: 'c3', label: 'Verify non-empty reply', status: 'pending' },
    ]);

    let result: ChatResponse;
    const clientContext = laptopCtx.buildPayload();
    try {
      if (bridge) {
        result = await bridge.sendChat({
          sessionId,
          message: text,
          model: preferences.flashModelId,
          language: preferences.defaultLanguage,
          expertise,
          clientContext,
          profile: userProfile,
        });
      } else {
        const controller = new AbortController();
        fetchAbortRef.current = controller;
        const timeoutId = window.setTimeout(() => {
          controller.abort('timeout');
        }, 50000);
        try {
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId,
              message: text,
              model: preferences.flashModelId,
              language: preferences.defaultLanguage,
              expertise,
              clientContext,
              profile: userProfile,
            }),
            signal: controller.signal,
          });
          result = (await response.json()) as ChatResponse;
        } finally {
          window.clearTimeout(timeoutId);
          fetchAbortRef.current = null;
        }
      }
    } catch (err) {
      fetchAbortRef.current = null;
      if (err instanceof DOMException && err.name === 'AbortError') {
        setIsSendingChat(false);
        return;
      }
      if (err === 'timeout') {
        result = {
          ok: false,
          error: `Request to "${preferences.flashModelId}" timed out after 50s. Try "gemini-3.5-flash-lite" in Settings.`,
        };
      } else {
        result = {
          ok: false,
          error: err instanceof Error ? err.message : 'Network request failed.',
        };
      }
    }

    const usedModel = result.model ?? preferences.flashModelId;
    setApiUsageStore((prev) =>
      recordApiCall(prev, {
        model: usedModel,
        ok: result.ok,
        status: result.status,
        usage: result.usage,
        error: result.error,
        retryAfterSec: result.retryAfterSec,
      })
    );

    setIsSendingChat(false);

    if (result.ok && result.reply) {
      const nextTurn = result.turnCount ?? turnCount + 1;
      setTurnCount(nextTurn);
      setMessages((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          sender: 'tara',
          text: result.reply!,
          timestamp: formatTimeNow(),
          note: `${result.model ?? preferences.flashModelId}${result.latencyMs ? ` · ${result.latencyMs}ms` : ''} · turn ${nextTurn}`,
        },
      ]);
      setLiveTaskName(`Reply received (turn ${nextTurn})`);
      setLiveSteps([
        { id: 'c1', label: 'Sent to Gemini Interactions API', status: 'done' },
        { id: 'c2', label: `Received response from ${result.model ?? preferences.flashModelId}`, status: 'done' },
        { id: 'c3', label: 'Verified non-empty text output', status: 'done' },
      ]);
      setCoreMode('done');
      appendLog(
        `Gemini chat (turn ${nextTurn})`,
        'Chat',
        'Done',
        `${result.model ?? preferences.flashModelId}${result.latencyMs ? ` in ${result.latencyMs}ms` : ''}`
      );
      scheduleIdleReturn(1000);
    } else {
      const errText = result.error || 'Gemini call failed with no additional detail.';
      setLiveError(errText);
      setLiveTaskName('Gemini request failed');
      setLiveSteps([
        { id: 'c1', label: 'Sent to Gemini Interactions API', status: 'done' },
        { id: 'c2', label: errText, status: 'failed' },
      ]);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'system',
          text: errText,
          timestamp: formatTimeNow(),
          isError: true,
        },
      ]);
      setCoreMode('failed');
      appendLog('Gemini chat failed', 'Chat', 'Failed', errText);
      scheduleIdleReturn(1400);
    }
  };

  const handleAllowApproval = async () => {
    if (pendingConfirmCommand && bridge) {
      const cmdText = pendingConfirmCommand;
      const showInstallSpin = /^\s*(?:winget\s+install|install)\s+/i.test(cmdText);
      setPendingConfirmCommand(null);
      setLiveApproval(null);
      setIsSendingChat(true);
      if (showInstallSpin) {
        setIndeterminate(true);
        setCoreMode('install');
        setLiveTaskName(`Installing via winget: ${cmdText}`);
        setLiveSteps([
          { id: 'wi1', label: 'Boss approved install request', status: 'done' },
          { id: 'wi2', label: 'Running winget (press Stop to abort)', status: 'active' },
        ]);
      }
      const res = await bridge.runLocalCommand({ text: cmdText, confirmed: true });
      setIsSendingChat(false);
      applyLocalCommandResult(res, cmdText);
      return;
    }

    appendLog(
      'Approval previewed',
      'Safety',
      'Preview',
      'Boss clicked Allow in Preview mode. No Windows files or software were modified.'
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `app-ok-${Date.now()}`,
        sender: 'tara',
        text: 'Preview approval logged, boss. No files or apps were touched — real execution happens only in the Windows Electron app.',
        timestamp: formatTimeNow(),
        note: 'Preview mode · nothing executed',
      },
    ]);
    setIndeterminate(false);
    selectCoreMode('done', false);
  };

  const handleCancelApproval = () => {
    setPendingConfirmCommand(null);
    setLiveApproval(null);
    setIndeterminate(false);
    appendLog(
      'Approval cancelled',
      'Safety',
      'Cancelled',
      'Boss cancelled the pending safety card.'
    );
    setMessages((prev) => [
      ...prev,
      {
        id: `app-cancel-${Date.now()}`,
        sender: 'tara',
        text: 'Cancelled cleanly, boss. Nothing touched.',
        timestamp: formatTimeNow(),
      },
    ]);
    selectCoreMode('idle', false);
  };

  const handleUpdatePreferences = (patch: Partial<DemoPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next);
      return next;
    });
    if (bridge) {
      if (typeof patch.startWithWindows === 'boolean') {
        void bridge.setStartWithWindows(patch.startWithWindows);
      }
      if (
        patch.flashModelId !== undefined ||
        patch.liveModelId !== undefined ||
        patch.defaultLanguage !== undefined
      ) {
        void bridge.saveModelSettings({
          flashModelId: patch.flashModelId,
          liveModelId: patch.liveModelId,
          defaultLanguage: patch.defaultLanguage,
        });
      }
    }
  };

  const handleSaveDesktopApiKey = async (apiKey: string) => {
    if (!bridge) {
      return { ok: false, error: 'Electron safeStorage is only available on desktop.' };
    }
    const res = await bridge.saveApiKey(apiKey);
    const status = await bridge.getKeyStatus();
    setHasDesktopApiKey(status.hasApiKey);
    setEncryptionAvailable(status.encryptionAvailable);
    if (res.ok) {
      appendLog('API key stored', 'System', 'Done', 'Encrypted via Electron safeStorage.');
    }
    return res;
  };

  const handleClearDesktopApiKey = async () => {
    if (!bridge) return;
    await bridge.clearApiKey();
    setHasDesktopApiKey(false);
    appendLog('API key cleared', 'System', 'Done', 'Removed encrypted API key from disk.');
  };

  const handleSaveProfile = async (draft: UserProfile) => {
    const secretErr = validateProfileNoSecrets(draft);
    if (secretErr) {
      return { ok: false, error: secretErr };
    }
    if (bridge) {
      const res = await bridge.saveProfile(draft);
      if (res.ok && res.profile) {
        setUserProfile(res.profile);
        saveLocalProfile(res.profile);
        appendLog('Profile saved', 'System', 'Done', 'Updated personal profile for Tara.');
      }
      return { ok: res.ok, error: res.error };
    }
    const saved = saveLocalProfile(draft);
    setUserProfile(saved);
    appendLog('Profile saved', 'System', 'Done', 'Saved personal profile in browser storage.');
    return { ok: true };
  };

  const handleSaveModelLimits = (model: string, limits: ApiUsageLimits) => {
    setApiUsageStore((prev) => setModelLimits(prev, model, limits));
  };

  const handleResetApiUsage = () => {
    setApiUsageStore((prev) => clearApiUsageEvents(prev));
  };

  const handleOpenExternalUrl = (url: string) => {
    if (bridge) {
      void bridge.openExternalUrl(url);
    } else if (typeof window !== 'undefined') {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    }
  };

  const handleEnterSmallMode = () => {
    if (bridge) {
      void bridge.setWindowMode('orb');
    } else {
      setWindowMode('orb');
    }
  };

  const handleExpandFromOrb = () => {
    if (bridge) {
      void bridge.setWindowMode('full');
    } else {
      setWindowMode('full');
    }
  };

  const activePreset = DEMO_PRESET_MAP[coreMode];
  const dynamicProgress =
    coreMode === 'brightness' || coreMode === 'volume'
      ? level
      : coreMode === 'install'
        ? indeterminate
          ? null
          : level
        : liveSteps
          ? coreMode === 'done'
            ? 100
            : coreMode === 'thinking'
              ? 55
              : null
          : activePreset.progress;

  const activeAudioLevel = liveVoice.active ? liveVoice.audioLevel : mic.level;
  const activeMicFlag = liveVoice.active || mic.active;
  const apiUsageSummary = summarizeApiUsage(
    apiUsageStore,
    preferences.flashModelId,
    laptopCtx.now.getTime()
  );

  // Sync Tara's real core state and live voice level to Electron's fullscreen bezel overlay
  useEffect(() => {
    if (!bridge) return;
    const isActive = coreMode !== 'idle' || liveVoice.active;
    const now = performance.now();
    // Throttle high-frequency audio level ticks while keeping state transitions instant
    if (isActive && coreMode !== 'idle' && now - lastOverlaySentRef.current < 55) {
      const id = window.setTimeout(() => {
        lastOverlaySentRef.current = performance.now();
        bridge.sendOverlayState({
          visible: true,
          mode: coreMode,
          level,
          indeterminate,
          audioLevel: activeAudioLevel,
          micActive: activeMicFlag,
          label: activePreset.label,
        });
      }, 60);
      return () => window.clearTimeout(id);
    }
    lastOverlaySentRef.current = now;
    bridge.sendOverlayState({
      visible: isActive,
      mode: coreMode,
      level,
      indeterminate,
      audioLevel: activeAudioLevel,
      micActive: activeMicFlag,
      label: activePreset.label,
    });
  }, [
    bridge,
    coreMode,
    level,
    indeterminate,
    activeAudioLevel,
    activeMicFlag,
    activePreset.label,
    liveVoice.active,
  ]);

  const handleOpenOverlayPreview = () => {
    if (bridge) {
      void bridge.previewOverlay(true);
    } else {
      setOverlayPreviewOpen(true);
    }
  };

  if (windowMode === 'orb') {
    return (
      <SmallOrbView
        mode={coreMode}
        level={level}
        indeterminate={indeterminate}
        audioLevel={activeAudioLevel}
        micActive={activeMicFlag}
        paused={!windowVisible}
        reducedMotion={reducedMotion}
        onExpand={handleExpandFromOrb}
        isElectron={isElectron}
      />
    );
  }

  return (
    <div className="hud-grid-bg flex h-screen w-screen flex-col overflow-hidden text-[#E6F7FF]">
      <TopBar
        activeScreen={activeScreen}
        onSelectScreen={(s) => {
          setActiveScreen(s);
          if (s === 'history' && bridge) void refreshPersistedLogs();
          if (s === 'memory' && bridge) void refreshMemories();
          if (s === 'skills' && bridge) void refreshSkillsAndPacks();
          if (s === 'settings' && bridge) {
            void bridge.getHelperStatus().then((st) => {
              setHelperRunning(st.running);
              setHelperError(st.lastError);
            });
            void bridge.getWakeWordStatus().then((wst) => {
              setWakeWordStatus(wst);
            });
          }
        }}
        onEnterSmallMode={handleEnterSmallMode}
        metrics={metrics}
        isElectron={isElectron}
        statusLabel={activePreset.label}
        isWarningState={coreMode === 'approval'}
        isErrorState={coreMode === 'failed'}
        onMinimizeWindow={() => void bridge?.minimizeWindow()}
        onMaximizeWindow={() => void bridge?.maximizeOrRestoreWindow()}
        onCloseWindow={() => void bridge?.closeToTray()}
        clockLabel={laptopCtx.timeLabel}
        timeZoneLabel={`${laptopCtx.timeZone} (${laptopCtx.utcOffset})`}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden p-4">
        {activeScreen === 'hud' && (
          <div className="grid h-full min-h-0 w-full grid-cols-1 gap-4 lg:grid-cols-[minmax(280px,350px)_minmax(380px,1fr)_minmax(280px,340px)]">
            <ChatPanel
              messages={messages}
              voiceMode={voiceMode}
              isElectron={isElectron}
              isThinking={isSendingChat}
              turnCount={turnCount}
              activeModel={preferences.flashModelId}
              expertise={expertise}
              onChangeExpertise={setExpertise}
              onResetChat={() => void handleResetChat()}
            />

            <section
              aria-label="Tara Core"
              className="relative flex min-h-0 flex-col items-center justify-between gap-2 px-2 py-1"
            >
              <button
                type="button"
                onClick={handleOpenOverlayPreview}
                title={
                  isElectron
                    ? 'Preview the glowing bezel border and bottom hologram on your desktop (6s)'
                    : 'Preview the glowing bezel border and bottom hologram animations'
                }
                className="hud-cut-sm absolute top-1 right-2 z-20 flex items-center gap-1.5 border border-[#35E0FF]/30 bg-[#06121F]/75 px-2.5 py-1 font-display text-[10px] tracking-[0.1em] text-[#8BB4CE] uppercase whitespace-nowrap shrink-0 transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
              >
                <Scan className="h-3 w-3" />
                <span>Bezel Overlay</span>
              </button>

              <div className="flex min-h-0 w-full flex-1 items-center justify-center">
                <TaraCore
                  mode={coreMode}
                  level={level}
                  indeterminate={indeterminate}
                  audioLevel={activeAudioLevel}
                  micActive={activeMicFlag}
                  paused={!windowVisible}
                  reducedMotion={reducedMotion}
                />
              </div>

              <StatusDeck
                timeLabel={laptopCtx.timeLabel}
                dateLabel={laptopCtx.dateLabel}
                timeZone={laptopCtx.timeZone}
                utcOffset={laptopCtx.utcOffset}
                locationLabel={laptopCtx.locationLabel}
                geoStatus={laptopCtx.geoStatus}
                geoError={laptopCtx.geoError}
                onRequestLocation={laptopCtx.requestExactLocation}
                usage={apiUsageSummary}
                onOpenLimitsSettings={() => setActiveScreen('settings')}
                onOpenProfileSettings={() => setActiveScreen('memory')}
              />
            </section>

            <OperationPanel
              opState={activePreset.opState}
              taskName={liveTaskName ?? activePreset.taskName}
              progress={dynamicProgress}
              steps={liveSteps ?? activePreset.steps}
              approval={liveApproval ?? activePreset.approval}
              errorReason={liveError ?? activePreset.errorReason}
              onAllowApproval={() => void handleAllowApproval()}
              onCancelApproval={handleCancelApproval}
              onEmergencyStop={handleEmergencyStop}
              emergencyStopHotkey={preferences.emergencyStopHotkey}
            />
          </div>
        )}

        {activeScreen === 'history' && (
          <HistoryScreen
            logs={actionLogs}
            isElectron={isElectron}
            onClearSessionLog={() => setActionLogs([])}
            onRefreshLogs={() => void refreshPersistedLogs()}
            onUndoLog={(id) => void handleUndoLog(id)}
          />
        )}

        {activeScreen === 'memory' && (
          <MemoryScreen
            dataDir={preferences.dataDir}
            isElectron={isElectron}
            memories={memories}
            profile={userProfile}
            onSaveProfile={handleSaveProfile}
            busy={memoryBusy}
            onRefresh={() => void refreshMemories()}
            onAdd={handleAddMemory}
            onUpdate={handleUpdateMemory}
            onDelete={handleDeleteMemory}
            onExport={handleExportMemories}
            onBackup={handleBackupMemories}
          />
        )}

        {activeScreen === 'skills' && (
          <SkillsScreen
            isElectron={isElectron}
            appPacks={appPacks}
            stagedSkills={stagedSkills}
            installedSkills={installedSkills}
            busy={skillsBusy}
            onRefresh={() => void refreshSkillsAndPacks()}
            onStageSkill={handleStageSkill}
            onApproveSkill={handleApproveSkill}
            onDeleteSkill={handleDeleteSkill}
            onRunSkill={handleRunSkill}
          />
        )}

        {activeScreen === 'settings' && (
          <SettingsScreen
            preferences={preferences}
            onUpdatePreferences={handleUpdatePreferences}
            isElectron={isElectron}
            serverConfigured={serverConfigured}
            hasDesktopApiKey={hasDesktopApiKey}
            encryptionAvailable={encryptionAvailable}
            onSaveDesktopApiKey={handleSaveDesktopApiKey}
            onClearDesktopApiKey={handleClearDesktopApiKey}
            electronVersions={bridge?.versions}
            helperRunning={helperRunning}
            helperError={helperError}
            wakeWordStatus={wakeWordStatus}
            onToggleWakeWord={handleToggleWakeWord}
            reducedMotion={reducedMotion}
            windowPaused={!windowVisible}
            apiUsage={apiUsageSummary}
            onSaveModelLimits={handleSaveModelLimits}
            onResetApiUsage={handleResetApiUsage}
            onOpenExternalUrl={handleOpenExternalUrl}
          />
        )}
      </main>

      <BottomBar
        voiceMode={voiceMode}
        onToggleVoiceMode={handleToggleVoiceMode}
        micActive={activeMicFlag}
        micError={liveVoice.error || mic.error}
        onToggleMic={handleToggleMic}
        onSendMessage={(text) => void handleSendMessage(text)}
        muted={muted}
        busy={isSendingChat}
        liveState={liveVoice.state}
        pushToTalkHotkey={preferences.pushToTalkHotkey}
      />

      {!isElectron && overlayPreviewOpen && (
        <BezelOverlay
          visible={overlayPreviewOpen}
          mode={coreMode === 'idle' ? 'listening' : coreMode}
          level={level}
          indeterminate={indeterminate}
          audioLevel={activeAudioLevel}
          micActive={activeMicFlag}
          label={activePreset.label === 'Idle' ? 'Listening' : activePreset.label}
          reducedMotion={reducedMotion}
          previewMode
          onSelectPreviewState={(nextMode, nextLevel, nextIndet) => {
            clearAutoReturnTimer();
            setCoreMode(nextMode);
            if (typeof nextLevel === 'number') setLevel(nextLevel);
            setIndeterminate(Boolean(nextIndet));
          }}
          onClosePreview={() => {
            setOverlayPreviewOpen(false);
            setCoreMode('idle');
            setIndeterminate(false);
          }}
        />
      )}
    </div>
  );
}
