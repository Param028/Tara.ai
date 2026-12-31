import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Gauge,
  HardDrive,
  KeyRound,
  Keyboard,
  Mic,
  MonitorSmartphone,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { ApiUsageSummary } from '../lib/apiUsage';
import type { ApiUsageLimits, DemoPreferences, WakeWordStatus } from '../types/tara';

interface SettingsScreenProps {
  preferences: DemoPreferences;
  onUpdatePreferences: (patch: Partial<DemoPreferences>) => void;
  isElectron: boolean;
  serverConfigured: boolean | null;
  hasDesktopApiKey: boolean;
  encryptionAvailable: boolean;
  onSaveDesktopApiKey: (apiKey: string) => Promise<{ ok: boolean; error?: string }>;
  onClearDesktopApiKey: () => Promise<void>;
  electronVersions?: {
    electron: string;
    chrome: string;
    node: string;
  };
  helperRunning: boolean;
  helperError: string | null;
  wakeWordStatus: WakeWordStatus | null;
  onToggleWakeWord: (enabled: boolean) => Promise<void>;
  reducedMotion: boolean;
  windowPaused: boolean;
  apiUsage: ApiUsageSummary;
  onSaveModelLimits: (model: string, limits: ApiUsageLimits) => void;
  onResetApiUsage: () => void;
  onOpenExternalUrl: (url: string) => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  preferences,
  onUpdatePreferences,
  isElectron,
  serverConfigured,
  hasDesktopApiKey,
  encryptionAvailable,
  onSaveDesktopApiKey,
  onClearDesktopApiKey,
  electronVersions,
  helperRunning,
  helperError,
  wakeWordStatus,
  onToggleWakeWord,
  reducedMotion,
  windowPaused,
  apiUsage,
  onSaveModelLimits,
  onResetApiUsage,
  onOpenExternalUrl,
}) => {
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [keyStatusMsg, setKeyStatusMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [savingKey, setSavingKey] = useState(false);

  const [rpmDraft, setRpmDraft] = useState(apiUsage.rpmLimit !== null ? String(apiUsage.rpmLimit) : '');
  const [rpdDraft, setRpdDraft] = useState(apiUsage.rpdLimit !== null ? String(apiUsage.rpdLimit) : '');
  const [tpmDraft, setTpmDraft] = useState(apiUsage.tpmLimit !== null ? String(apiUsage.tpmLimit) : '');
  const [limitsSavedMsg, setLimitsSavedMsg] = useState<string | null>(null);

  React.useEffect(() => {
    setRpmDraft(apiUsage.rpmLimit !== null ? String(apiUsage.rpmLimit) : '');
    setRpdDraft(apiUsage.rpdLimit !== null ? String(apiUsage.rpdLimit) : '');
    setTpmDraft(apiUsage.tpmLimit !== null ? String(apiUsage.tpmLimit) : '');
  }, [apiUsage.model, apiUsage.rpmLimit, apiUsage.rpdLimit, apiUsage.tpmLimit]);

  const parseOptInt = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
  };

  const handleSaveLimits = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveModelLimits(apiUsage.model, {
      rpmLimit: parseOptInt(rpmDraft),
      rpdLimit: parseOptInt(rpdDraft),
      tpmLimit: parseOptInt(tpmDraft),
    });
    setLimitsSavedMsg(`Saved local caps for ${apiUsage.model}.`);
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyStatusMsg(null);
    setSavingKey(true);
    try {
      const res = await onSaveDesktopApiKey(apiKeyDraft);
      if (res.ok) {
        setApiKeyDraft('');
        setKeyStatusMsg({
          type: 'ok',
          text: 'Key encrypted with Electron safeStorage and saved to D:\\TaraData\\config\\settings.json.',
        });
      } else {
        setKeyStatusMsg({
          type: 'err',
          text: res.error || 'Could not store API key.',
        });
      }
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearKey = async () => {
    setKeyStatusMsg(null);
    await onClearDesktopApiKey();
    setKeyStatusMsg({
      type: 'ok',
      text: 'Stored API key removed from disk.',
    });
  };

  return (
    <div className="hud-panel mx-auto flex min-h-0 w-full max-w-[1160px] flex-1 flex-col p-6">
      <div className="border-b border-[#35E0FF]/20 pb-4">
        <h1 className="font-display text-lg font-semibold tracking-[0.14em] text-[#E6F7FF] uppercase">
          Settings
        </h1>
        <p className="mt-1 text-xs text-[#7FA6C0]">
          {isElectron
            ? 'Your Gemini API key is encrypted with Electron safeStorage and used strictly in the main process.'
            : 'Model IDs and language preferences apply immediately to live preview chat.'}
        </p>
      </div>

      <div className="hud-scroll mt-5 grid min-h-0 flex-1 gap-5 overflow-y-auto pr-1 lg:grid-cols-2">
        {/* Gemini API & Models */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
              <KeyRound className="h-4 w-4" />
              <span>Gemini Connection & Models</span>
            </div>
            {(isElectron ? hasDesktopApiKey : serverConfigured) && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#35E0FF]">
                <CheckCircle2 className="h-3 w-3" />
                Ready
              </span>
            )}
          </div>

          {isElectron ? (
            <form onSubmit={handleSaveKey} className="flex flex-col gap-2 border border-[#35E0FF]/18 bg-[#091A2D]/55 p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-[0.1em] text-[#A8CBE0] uppercase">
                  Gemini API key (Windows safeStorage)
                </span>
                <span className="font-mono text-[10px] text-[#7FA6C0]">
                  {hasDesktopApiKey ? 'Stored encrypted' : 'Not set'}
                </span>
              </div>

              {!encryptionAvailable && (
                <p className="text-[11px] text-[#F5A623]">
                  OS credential encryption reported unavailable on this system.
                </p>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder={hasDesktopApiKey ? 'Enter new key to replace…' : 'Paste Gemini API key…'}
                  className="h-9 min-w-0 flex-1 border border-[#35E0FF]/28 bg-[#06121F] px-3 font-mono text-xs text-[#E6F7FF] placeholder-[#5F86A0] outline-none focus:border-[#35E0FF]"
                />
                <button
                  type="submit"
                  disabled={savingKey || !apiKeyDraft.trim()}
                  className="hud-cut-sm h-9 shrink-0 border border-[#35E0FF]/55 bg-[#35E0FF]/15 px-3 font-display text-[11px] font-medium tracking-[0.08em] text-[#35E0FF] uppercase transition-colors hover:bg-[#35E0FF]/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {savingKey ? 'Saving…' : 'Save'}
                </button>
                {hasDesktopApiKey && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    title="Remove stored API key"
                    aria-label="Remove stored API key"
                    className="hud-cut-sm flex h-9 w-9 shrink-0 items-center justify-center border border-[#FF4D5A]/45 bg-[#FF4D5A]/12 text-[#FF8C94] transition-colors hover:bg-[#FF4D5A]/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {keyStatusMsg && (
                <p
                  className={`font-mono text-[10px] ${
                    keyStatusMsg.type === 'ok' ? 'text-[#35E0FF]' : 'text-[#FF8C94]'
                  }`}
                >
                  {keyStatusMsg.text}
                </p>
              )}
            </form>
          ) : (
            <div className="border border-[#35E0FF]/25 bg-[#35E0FF]/8 px-3 py-2.5 text-xs leading-relaxed text-[#C7E8FA]">
              {serverConfigured === null
                ? 'Checking server-side Gemini connection…'
                : serverConfigured
                  ? 'Connected via server-side Gemini endpoint. Live chat works right here in Preview mode; Windows tools remain disabled.'
                  : 'Server-side Gemini connection is not configured yet. Set GEMINI_API_KEY in Settings > Secrets.'}
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Flash model ID (text & tool calling)
            </span>
            <input
              type="text"
              value={preferences.flashModelId}
              onChange={(e) => onUpdatePreferences({ flashModelId: e.target.value })}
              className="h-9 border border-[#35E0FF]/28 bg-[#091A2D]/80 px-3 font-mono text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Live model ID (voice sessions)
            </span>
            <input
              type="text"
              value={preferences.liveModelId}
              onChange={(e) => onUpdatePreferences({ liveModelId: e.target.value })}
              className="h-9 border border-[#35E0FF]/28 bg-[#091A2D]/80 px-3 font-mono text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Live voice preset
            </span>
            <select
              value={preferences.liveVoiceName}
              onChange={(e) => onUpdatePreferences({ liveVoiceName: e.target.value })}
              className="h-9 border border-[#35E0FF]/28 bg-[#091A2D] px-3 text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
            >
              <option value="Zephyr">Zephyr (calm, balanced)</option>
              <option value="Kore">Kore (clear, crisp)</option>
              <option value="Puck">Puck (warm, expressive)</option>
              <option value="Charon">Charon (deep, steady)</option>
              <option value="Fenrir">Fenrir (bold, energetic)</option>
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdatePreferences({ flashModelId: 'gemini-3.5-flash-lite' })}
              className={`border px-2.5 py-1 font-mono text-[10px] transition-colors ${
                preferences.flashModelId === 'gemini-3.5-flash-lite'
                  ? 'border-[#35E0FF] bg-[#35E0FF]/18 text-[#E6F7FF]'
                  : 'border-[#35E0FF]/20 text-[#8BB4CE] hover:border-[#35E0FF]/55'
              }`}
            >
              gemini-3.5-flash-lite (fast · recommended)
            </button>
            <button
              type="button"
              onClick={() => onUpdatePreferences({ flashModelId: 'gemini-helium' })}
              className={`border px-2.5 py-1 font-mono text-[10px] transition-colors ${
                preferences.flashModelId === 'gemini-helium'
                  ? 'border-[#35E0FF] bg-[#35E0FF]/18 text-[#E6F7FF]'
                  : 'border-[#35E0FF]/20 text-[#8BB4CE] hover:border-[#35E0FF]/55'
              }`}
            >
              gemini-helium (5 RPM free tier)
            </button>
          </div>

          <p className="font-mono text-[10px] leading-relaxed text-[#7FA6C0]">
            Verified defaults: <span className="text-[#A8CBE0]">gemini-3.5-flash-lite</span> (fast Flash text, ~0.7s) and{' '}
            <span className="text-[#A8CBE0]">gemini-4-live</span> (Live voice). Both stay editable above.
          </p>
        </section>

        {/* Storage & Paths */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4">
          <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
            <HardDrive className="h-4 w-4" />
            <span>Storage & Drive Policy</span>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Source directory
            </span>
            <input
              type="text"
              value={preferences.sourceDir}
              readOnly
              className="h-9 border border-[#35E0FF]/18 bg-[#091A2D]/50 px-3 font-mono text-xs text-[#9EC4DA]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Data, logs, SQLite & cache directory
            </span>
            <input
              type="text"
              value={preferences.dataDir}
              readOnly
              className="h-9 border border-[#35E0FF]/18 bg-[#091A2D]/50 px-3 font-mono text-xs text-[#9EC4DA]"
            />
          </label>

          <p className="text-xs leading-relaxed text-[#8BB4CE]">
            Downloads and generated files default to <span className="font-mono text-[#E6F7FF]">D:</span>. App installs request D: via winget when supported. Other drives are accessed only when explicitly named.
          </p>
        </section>

        {/* Hotkeys & Language */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4">
          <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
            <Keyboard className="h-4 w-4" />
            <span>Hotkeys & Languages</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/60 p-2.5">
              <div className="font-mono text-[10px] text-[#7FA6C0] uppercase">
                Emergency Stop
              </div>
              <div className="mt-1 font-mono text-xs text-[#FF8C94]">
                {preferences.emergencyStopHotkey}
              </div>
            </div>
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/60 p-2.5">
              <div className="font-mono text-[10px] text-[#7FA6C0] uppercase">
                Push-to-talk (Global)
              </div>
              <div className="mt-1 font-mono text-xs text-[#35E0FF]">
                {preferences.pushToTalkHotkey}
              </div>
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              Reply language preference
            </span>
            <select
              value={preferences.defaultLanguage}
              onChange={(e) =>
                onUpdatePreferences({
                  defaultLanguage: e.target.value as DemoPreferences['defaultLanguage'],
                })
              }
              className="h-9 border border-[#35E0FF]/28 bg-[#091A2D] px-3 text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
            >
              <option value="auto">Auto (match English / Hindi / Marathi / mixed)</option>
              <option value="en">English</option>
              <option value="hi">Hindi (हिंदी)</option>
              <option value="mr">Marathi (मराठी)</option>
            </select>
          </label>
        </section>

        {/* Runtime Diagnostics & Desktop Options */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4">
          <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
            <MonitorSmartphone className="h-4 w-4" />
            <span>Runtime & System</span>
          </div>

          <div className="flex items-center justify-between border border-[#35E0FF]/18 bg-[#091A2D]/60 px-3 py-2.5">
            <div>
              <p className="text-xs font-medium text-[#E6F7FF]">Start with Windows</p>
              <p className="text-[11px] text-[#7FA6C0]">
                {isElectron
                  ? 'Registers login item via Electron tray/main process.'
                  : 'Requires the Windows Electron desktop shell.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={preferences.startWithWindows}
              disabled={!isElectron}
              onChange={(e) =>
                onUpdatePreferences({ startWithWindows: e.target.checked })
              }
              className="h-4 w-4 accent-[#35E0FF] disabled:opacity-40"
            />
          </div>

          <div className="divide-y divide-[#35E0FF]/12 border border-[#35E0FF]/18 bg-[#091A2D]/50 font-mono text-[11px]">
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#7FA6C0]">Host environment</span>
              <span className={isElectron ? 'text-[#35E0FF]' : 'text-[#F5A623]'}>
                {isElectron ? 'Electron Desktop' : 'Browser Preview mode'}
              </span>
            </div>
            {electronVersions && (
              <div className="flex items-center justify-between px-3 py-2">
                <span className="text-[#7FA6C0]">Electron / Node</span>
                <span className="text-[#E6F7FF]">
                  {electronVersions.electron} · {electronVersions.node}
                </span>
              </div>
            )}
            {isElectron && (
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-[#7FA6C0]">Python helper (stdin/stdout)</span>
                <span className={helperRunning ? 'text-[#35E0FF]' : 'text-[#FF4D5A]'}>
                  {helperRunning ? 'Running' : 'Stopped'}
                </span>
              </div>
            )}
            {isElectron && helperError && (
              <div className="px-3 py-2 text-[10px] leading-relaxed text-[#FF8C94]">
                {helperError}
              </div>
            )}
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#7FA6C0]">Reduced motion</span>
              <span className="text-[#E6F7FF]">
                {reducedMotion ? 'Enabled (OS preference)' : 'Normal (60 fps)'}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-[#7FA6C0]">Animation loop</span>
              <span className="text-[#E6F7FF]">
                {windowPaused ? 'Paused (minimised/hidden)' : 'Active'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#7FA6C0]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#35E0FF]" />
            <span>contextIsolation enabled · nodeIntegration disabled · keys never logged</span>
          </div>
        </section>

        {/* API Usage & Rate Limits */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
              <Gauge className="h-4 w-4" />
              <span>API Usage &amp; Limits ({apiUsage.model})</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenExternalUrl('https://aistudio.google.com/usage')}
              className="flex items-center gap-1 border border-[#35E0FF]/35 bg-[#091A2D]/70 px-2.5 py-1 font-mono text-[10px] text-[#A8CBE0] transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
            >
              <ExternalLink className="h-3 w-3" />
              Open Google AI Studio Usage
            </button>
          </div>

          <p className="text-xs leading-relaxed text-[#8BB4CE]">
            The Gemini API does <strong className="font-medium text-[#E6F7FF]">not</strong> return live remaining-quota headers. Counts below are measured accurately from Tara&apos;s real requests and Gemini token usage; enter your plan&apos;s exact RPM/RPD/TPM limits from Google AI Studio to see remaining counts.
          </p>

          <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-4">
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/55 p-2.5">
              <div className="text-[10px] text-[#7FA6C0] uppercase">RPM (last 60s)</div>
              <div className="mt-1 text-sm text-[#E6F7FF]">
                {apiUsage.rpmUsed}
                {apiUsage.rpmLimit !== null ? ` / ${apiUsage.rpmLimit}` : ''}
              </div>
              <div className="mt-0.5 text-[10px] text-[#7FA6C0]">
                {apiUsage.rpmRemaining !== null ? `${apiUsage.rpmRemaining} remaining` : 'No cap configured'}
              </div>
            </div>
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/55 p-2.5">
              <div className="text-[10px] text-[#7FA6C0] uppercase">Requests Today</div>
              <div className="mt-1 text-sm text-[#E6F7FF]">
                {apiUsage.rpdUsed}
                {apiUsage.rpdLimit !== null ? ` / ${apiUsage.rpdLimit}` : ''}
              </div>
              <div className="mt-0.5 text-[10px] text-[#7FA6C0]">
                {apiUsage.rpdRemaining !== null ? `${apiUsage.rpdRemaining} remaining` : 'No cap configured'}
              </div>
            </div>
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/55 p-2.5">
              <div className="text-[10px] text-[#7FA6C0] uppercase">Tokens (last 60s)</div>
              <div className="mt-1 text-sm text-[#E6F7FF]">
                {apiUsage.tpmUsed.toLocaleString()}
                {apiUsage.tpmLimit !== null ? ` / ${apiUsage.tpmLimit.toLocaleString()}` : ''}
              </div>
              <div className="mt-0.5 text-[10px] text-[#7FA6C0]">
                {apiUsage.tpmRemaining !== null
                  ? `${apiUsage.tpmRemaining.toLocaleString()} remaining`
                  : `${apiUsage.tokensToday.toLocaleString()} today`}
              </div>
            </div>
            <div className="border border-[#35E0FF]/18 bg-[#091A2D]/55 p-2.5">
              <div className="text-[10px] text-[#7FA6C0] uppercase">Last Call Tokens</div>
              <div className="mt-1 text-sm text-[#E6F7FF]">
                {apiUsage.lastUsage ? apiUsage.lastUsage.tokens.totalTokens.toLocaleString() : '—'}
              </div>
              <div className="mt-0.5 text-[10px] text-[#7FA6C0]">
                {apiUsage.lastUsage
                  ? `${apiUsage.lastUsage.tokens.inputTokens} in · ${apiUsage.lastUsage.tokens.outputTokens} out`
                  : 'Waiting for call'}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveLimits} className="flex flex-wrap items-end gap-2.5">
            <label className="flex w-32 flex-col gap-1">
              <span className="font-mono text-[10px] text-[#7FA6C0] uppercase">RPM cap</span>
              <input
                type="number"
                min={1}
                value={rpmDraft}
                onChange={(e) => setRpmDraft(e.target.value)}
                placeholder="e.g. 15"
                className="h-8 border border-[#35E0FF]/25 bg-[#091A2D] px-2.5 font-mono text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
              />
            </label>
            <label className="flex w-32 flex-col gap-1">
              <span className="font-mono text-[10px] text-[#7FA6C0] uppercase">RPD cap</span>
              <input
                type="number"
                min={1}
                value={rpdDraft}
                onChange={(e) => setRpdDraft(e.target.value)}
                placeholder="e.g. 500"
                className="h-8 border border-[#35E0FF]/25 bg-[#091A2D] px-2.5 font-mono text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
              />
            </label>
            <label className="flex w-36 flex-col gap-1">
              <span className="font-mono text-[10px] text-[#7FA6C0] uppercase">TPM cap</span>
              <input
                type="number"
                min={1}
                value={tpmDraft}
                onChange={(e) => setTpmDraft(e.target.value)}
                placeholder="e.g. 250000"
                className="h-8 border border-[#35E0FF]/25 bg-[#091A2D] px-2.5 font-mono text-xs text-[#E6F7FF] outline-none focus:border-[#35E0FF]"
              />
            </label>
            <button
              type="submit"
              className="hud-cut-sm h-8 border border-[#35E0FF]/55 bg-[#35E0FF]/15 px-3 font-display text-[11px] font-medium tracking-[0.08em] text-[#35E0FF] uppercase hover:bg-[#35E0FF]/25"
            >
              Save Caps
            </button>
            <button
              type="button"
              onClick={() => {
                onResetApiUsage();
                setLimitsSavedMsg('Local usage counters reset.');
              }}
              className="hud-cut-sm h-8 border border-[#FF4D5A]/35 bg-[#FF4D5A]/10 px-3 font-display text-[11px] tracking-[0.08em] text-[#FF8C94] uppercase hover:bg-[#FF4D5A]/20"
            >
              Reset Counts
            </button>
          </form>

          {apiUsage.lastRateLimit && (
            <p className="font-mono text-[10px] text-[#F5A623]">
              Last 429 ({new Date(apiUsage.lastRateLimit.at).toLocaleTimeString()} · {apiUsage.lastRateLimit.model}): {apiUsage.lastRateLimit.message}
            </p>
          )}
          {limitsSavedMsg && (
            <p className="font-mono text-[10px] text-[#35E0FF]">{limitsSavedMsg}</p>
          )}
        </section>

        {/* Local Wake Word ("Hey Tara") */}
        <section className="flex flex-col gap-3 border border-[#35E0FF]/20 bg-[#06121F]/55 p-4 lg:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-display text-xs font-semibold tracking-[0.12em] text-[#35E0FF] uppercase">
              <Mic className="h-4 w-4" />
              <span>Local Wake Word (&ldquo;Hey Tara&rdquo;)</span>
            </div>
            <label className="flex items-center gap-2 font-mono text-[11px] text-[#A8CBE0]">
              <input
                type="checkbox"
                checked={Boolean(wakeWordStatus?.running)}
                disabled={!isElectron || !wakeWordStatus?.available}
                onChange={(e) => void onToggleWakeWord(e.target.checked)}
                className="h-4 w-4 accent-[#35E0FF] disabled:opacity-40"
              />
              <span>
                {wakeWordStatus?.running
                  ? 'Listening'
                  : wakeWordStatus?.available
                    ? 'Ready'
                    : 'Model required'}
              </span>
            </label>
          </div>

          <p className="text-xs leading-relaxed text-[#8BB4CE]">
            {isElectron
              ? wakeWordStatus?.reason ||
                `Loaded ${wakeWordStatus?.modelPath || 'D:\\TaraData\\models\\hey_tara.onnx'} via openWakeWord (ONNX).`
              : 'Local wake-word detection runs in the Windows Python helper using openWakeWord. Use Push-to-Talk (Ctrl+Shift+Space) or the mic button right now.'}
          </p>

          <ol className="grid gap-1.5 font-mono text-[11px] text-[#9EC4DA] sm:grid-cols-2">
            {(wakeWordStatus?.trainingSteps ?? [
              'Open an openWakeWord Colab notebook on a free T4 GPU runtime.',
              'Set target phrase to "hey_tara" with synthetic voice + noise augmentation.',
              'Train and export the ONNX model (~45-90 minutes).',
              'Save it to D:\\TaraData\\models\\hey_tara.onnx.',
              'Run: pip install openwakeword==0.6.0 onnxruntime PyAudioWPatch',
              'Restart Tara and enable "Hey Tara" above.',
            ]).map((step, i) => (
              <li key={i} className="border border-[#35E0FF]/14 bg-[#091A2D]/45 px-2.5 py-1.5">
                {i + 1}. {step}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
};
