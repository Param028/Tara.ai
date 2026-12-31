import React, { useState } from 'react';
import { MessageSquare, Mic, MicOff, SendHorizontal } from 'lucide-react';
import type { VoiceMode } from '../types/tara';

interface BottomBarProps {
  voiceMode: VoiceMode;
  onToggleVoiceMode: (mode: VoiceMode) => void;
  micActive: boolean;
  micError: string | null;
  onToggleMic: () => void;
  onSendMessage: (text: string) => void;
  muted: boolean;
  busy: boolean;
  liveState?: 'idle' | 'connecting' | 'reconnecting' | 'listening' | 'speaking';
  pushToTalkHotkey?: string;
}

export const BottomBar: React.FC<BottomBarProps> = ({
  voiceMode,
  onToggleVoiceMode,
  micActive,
  micError,
  onToggleMic,
  onSendMessage,
  muted,
  busy,
  liveState = 'idle',
  pushToTalkHotkey = 'Ctrl+Shift+Space',
}) => {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleaned = draft.trim();
    if (!cleaned) return;
    onSendMessage(cleaned);
    setDraft('');
  };

  const micDisabled = voiceMode === 'chat' || muted;
  const isLive = liveState !== 'idle';

  return (
    <footer className="relative z-30 shrink-0 border-t border-[#35E0FF]/25 bg-[#040B14]/92 px-4 py-2.5 backdrop-blur-md">
      {micError && voiceMode === 'voice' && (
        <div className="mb-1.5 text-center font-mono text-[11px] text-[#F5A623]">
          Voice notice: {micError}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleMic}
          disabled={micDisabled}
          title={
            voiceMode === 'chat'
              ? 'Mic is fully off in Chat mode'
              : muted
                ? 'Voice muted in tray/settings'
                : isLive
                  ? `Live voice active (${liveState}) — click or press ${pushToTalkHotkey} to stop`
                  : `Start Gemini Live voice (${pushToTalkHotkey})`
          }
          aria-label={isLive || micActive ? 'Stop voice session' : 'Start voice session'}
          className={`hud-cut-sm flex h-10 w-10 shrink-0 items-center justify-center border transition-colors ${
            micDisabled
              ? 'cursor-not-allowed border-[#35E0FF]/15 bg-[#06121F]/60 text-[#4F7086]'
              : isLive || micActive
                ? 'border-[#35E0FF] bg-[#35E0FF]/22 text-[#35E0FF] shadow-[0_0_16px_rgba(53,224,255,0.3)]'
                : 'border-[#35E0FF]/40 bg-[#091A2D] text-[#A8CBE0] hover:border-[#35E0FF] hover:text-[#35E0FF]'
          }`}
        >
          {micDisabled ? (
            <MicOff className="h-4 w-4" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </button>

        <form onSubmit={handleSubmit} className="flex min-w-0 flex-1 items-end gap-2">
          <textarea
            rows={1}
            maxLength={16000}
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            placeholder={
              busy
                ? 'Waiting for Tara… (press Stop or Ctrl+Alt+Esc to cancel)'
                : voiceMode === 'chat'
                  ? 'Silent chat mode — ask or paste code (Shift+Enter for new line)…'
                  : 'Message Tara or paste code/logs (Shift+Enter for new line)…'
            }
            className="hud-scroll max-h-28 min-h-[2.5rem] min-w-0 flex-1 resize-none border border-[#35E0FF]/28 bg-[#06121F]/85 px-3.5 py-2 text-sm leading-snug text-[#E6F7FF] placeholder-[#5F86A0] outline-none transition-colors focus:border-[#35E0FF] disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            aria-label="Send message"
            className="hud-cut-sm flex h-10 shrink-0 items-center gap-1.5 border border-[#35E0FF]/45 bg-[#35E0FF]/12 px-4 font-display text-xs font-medium tracking-[0.1em] text-[#35E0FF] uppercase transition-colors hover:bg-[#35E0FF]/22 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SendHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{busy ? 'Wait' : 'Send'}</span>
          </button>
        </form>

        <div
          className="flex shrink-0 items-center border border-[#35E0FF]/30 bg-[#06121F] p-0.5"
          role="group"
          aria-label="Voice or Chat mode"
        >
          <button
            type="button"
            onClick={() => onToggleVoiceMode('voice')}
            className={`flex items-center gap-1.5 px-3 py-1.5 font-display text-[11px] font-medium tracking-[0.08em] uppercase transition-colors ${
              voiceMode === 'voice'
                ? 'bg-[#35E0FF]/20 text-[#35E0FF]'
                : 'text-[#7FA6C0] hover:text-[#E6F7FF]'
            }`}
          >
            <Mic className="h-3 w-3" />
            <span>Voice</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleVoiceMode('chat')}
            className={`flex items-center gap-1.5 px-3 py-1.5 font-display text-[11px] font-medium tracking-[0.08em] uppercase transition-colors ${
              voiceMode === 'chat'
                ? 'bg-[#35E0FF]/20 text-[#35E0FF]'
                : 'text-[#7FA6C0] hover:text-[#E6F7FF]'
            }`}
          >
            <MessageSquare className="h-3 w-3" />
            <span>Chat</span>
          </button>
        </div>
      </div>
    </footer>
  );
};
