import React, { useEffect, useRef } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import type { ChatMessage, VoiceMode } from '../types/tara';

interface ChatPanelProps {
  messages: ChatMessage[];
  voiceMode: VoiceMode;
  isElectron: boolean;
  isThinking: boolean;
  turnCount: number;
  activeModel: string;
  onResetChat: () => void;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  voiceMode,
  isElectron,
  isThinking,
  turnCount,
  activeModel,
  onResetChat,
}) => {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isThinking]);

  return (
    <section
      aria-label="Conversation"
      className="hud-panel flex min-h-0 flex-1 flex-col p-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#35E0FF]/18 pb-2.5">
        <div className="min-w-0">
          <h2 className="font-display text-xs font-semibold tracking-[0.16em] text-[#35E0FF] uppercase">
            Conversation
          </h2>
          <p className="mt-0.5 truncate font-mono text-[10px] text-[#7FA6C0] tabular-nums">
            {activeModel} · {turnCount} {turnCount === 1 ? 'turn' : 'turns'}
          </p>
        </div>

        <button
          type="button"
          onClick={onResetChat}
          title="Start fresh conversation"
          className="flex shrink-0 items-center gap-1 border border-[#35E0FF]/25 bg-[#06121F]/65 px-2 py-1 font-mono text-[10px] text-[#8BB4CE] transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
        >
          <RotateCcw className="h-3 w-3" />
          New
        </button>
      </div>

      <div className="hud-scroll mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
        {messages.map((msg) => {
          const isUser = msg.sender === 'user';
          const isSystem = msg.sender === 'system';

          if (isSystem) {
            return (
              <div
                key={msg.id}
                className={`border px-3 py-2 text-xs leading-relaxed ${
                  msg.isError
                    ? 'border-[#FF4D5A]/45 bg-[#FF4D5A]/10 text-[#FFC4C9]'
                    : 'border-[#F5A623]/30 bg-[#F5A623]/8 text-[#F5C572]'
                }`}
              >
                <div
                  className={`flex items-center justify-between font-mono text-[10px] ${
                    msg.isError ? 'text-[#FF4D5A]' : 'text-[#F5A623]/85'
                  }`}
                >
                  <span>{msg.isError ? 'Error' : 'Notice'}</span>
                  <span className="tabular-nums">{msg.timestamp}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap">{msg.text}</p>
              </div>
            );
          }

          return (
            <article
              key={msg.id}
              className={`flex flex-col gap-1 ${isUser ? 'items-end' : 'items-start'}`}
            >
              <div className="flex items-center gap-2 font-mono text-[10px] text-[#7FA6C0]">
                <span className={isUser ? 'text-[#E6F7FF]' : 'text-[#35E0FF]'}>
                  {isUser ? 'You' : 'Tara'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{msg.timestamp}</span>
              </div>
              <div
                className={`max-w-[92%] px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap ${
                  isUser
                    ? 'border border-[#35E0FF]/40 bg-[#35E0FF]/12 text-[#E6F7FF]'
                    : msg.isError
                      ? 'border border-[#FF4D5A]/45 bg-[#FF4D5A]/10 text-[#FFC4C9]'
                      : 'border border-[#35E0FF]/18 bg-[#06121F]/65 text-[#D6EEFA]'
                }`}
              >
                <p>{msg.text}</p>
                {msg.note && (
                  <p className="mt-1.5 font-mono text-[10px] text-[#7FA6C0]">
                    {msg.note}
                  </p>
                )}
              </div>
            </article>
          );
        })}

        {isThinking && (
          <div className="flex items-center gap-2 self-start border border-[#35E0FF]/25 bg-[#06121F]/60 px-3 py-2 font-mono text-xs text-[#35E0FF]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Thinking…</span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-3 border-t border-[#35E0FF]/15 pt-2.5 text-[11px] leading-snug text-[#7FA6C0]">
        {voiceMode === 'chat'
          ? 'Silent chat mode · Mic fully off · '
          : 'English · हिंदी · मराठी · '}
        {isElectron
          ? 'Phase 2 Gemini chat (OS tools connect in Phase 3).'
          : 'Preview mode · Windows tools disabled.'}
      </div>
    </section>
  );
};
