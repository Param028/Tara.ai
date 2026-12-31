import React, { useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, Loader2, RotateCcw } from 'lucide-react';
import type { AssistantExpertise, ChatMessage, VoiceMode } from '../types/tara';

interface ChatPanelProps {
  messages: ChatMessage[];
  voiceMode: VoiceMode;
  isElectron: boolean;
  isThinking: boolean;
  turnCount: number;
  activeModel: string;
  expertise: AssistantExpertise;
  onChangeExpertise: (mode: AssistantExpertise) => void;
  onResetChat: () => void;
}

type MessageSegment =
  | { kind: 'text'; content: string }
  | { kind: 'code'; lang: string; code: string; filename?: string };

const LANG_EXT_MAP: Record<string, string> = {
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  mjs: 'mjs',
  cjs: 'cjs',
  py: 'py',
  python: 'py',
  json: 'json',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sql: 'sql',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  ps1: 'ps1',
  powershell: 'ps1',
  cmd: 'bat',
  bat: 'bat',
  md: 'md',
  markdown: 'md',
  yaml: 'yml',
  yml: 'yml',
  xml: 'xml',
  svg: 'svg',
  go: 'go',
  rs: 'rs',
  rust: 'rs',
  java: 'java',
  kt: 'kt',
  kotlin: 'kt',
  cs: 'cs',
  csharp: 'cs',
  cpp: 'cpp',
  c: 'c',
  txt: 'txt',
};

function detectFilename(firstLine: string): string | undefined {
  const trimmed = firstLine.trim();
  const commentMatch = trimmed.match(
    /^(?:\/\/|#|\/\*|<!--)\s*(?:file:\s*)?([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,8})(?:\s*\*\/|\s*-->)?\s*$/i
  );
  return commentMatch?.[1];
}

function sanitizeDownloadName(rawName: string | undefined, lang: string): string {
  const ext = LANG_EXT_MAP[lang.toLowerCase()] || 'txt';
  if (!rawName) return `tara-snippet.${ext}`;
  const base = rawName.split(/[\\/]/).pop() || '';
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '').replace(/^\.+/, '');
  if (!cleaned || cleaned.length > 80) return `tara-snippet.${ext}`;
  return cleaned;
}

function parseMessageSegments(text: string): MessageSegment[] {
  const segments: MessageSegment[] = [];
  const fenceRe = /```([A-Za-z0-9_+#.-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index);
      if (before.trim()) {
        segments.push({ kind: 'text', content: before.replace(/^\n+|\n+$/g, '') });
      }
    }
    const lang = (match[1] || 'text').toLowerCase();
    const rawCode = match[2].replace(/\r?\n$/, '');
    const firstLine = rawCode.split(/\r?\n/, 1)[0] || '';
    segments.push({
      kind: 'code',
      lang,
      code: rawCode,
      filename: detectFilename(firstLine),
    });
    lastIndex = fenceRe.lastIndex;
  }

  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex);
    if (rest.trim() || segments.length === 0) {
      segments.push({ kind: 'text', content: rest.replace(/^\n+|\n+$/g, '') });
    }
  }

  return segments;
}

const CodeBlockCard: React.FC<{
  lang: string;
  code: string;
  filename?: string;
}> = ({ lang, code, filename }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const handleSave = () => {
    const name = sanitizeDownloadName(filename, lang);
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="my-2 overflow-hidden border border-[#35E0FF]/30 bg-[#030A12]">
      <div className="flex items-center justify-between gap-2 border-b border-[#35E0FF]/20 bg-[#071626] px-2.5 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5 font-mono text-[10px] text-[#8BB4CE]">
          <Code2 className="h-3 w-3 shrink-0 text-[#35E0FF]" />
          <span className="truncate">{filename || lang || 'code'}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopy()}
            title="Copy code to clipboard"
            className="flex items-center gap-1 border border-[#35E0FF]/25 bg-[#06121F] px-1.5 py-0.5 font-mono text-[10px] text-[#9AC2DB] whitespace-nowrap transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
          >
            {copied ? (
              <>
                <Check className="h-2.5 w-2.5 text-[#33D17A]" />
                <span className="text-[#33D17A]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-2.5 w-2.5" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleSave}
            title="Download code file"
            className="flex items-center gap-1 border border-[#35E0FF]/25 bg-[#06121F] px-1.5 py-0.5 font-mono text-[10px] text-[#9AC2DB] whitespace-nowrap transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
          >
            <Download className="h-2.5 w-2.5" />
            <span>Save</span>
          </button>
        </div>
      </div>
      <pre className="hud-scroll max-h-80 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed text-[#D6EEFA] whitespace-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  voiceMode,
  isElectron,
  isThinking,
  turnCount,
  activeModel,
  expertise,
  onChangeExpertise,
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
      <div className="flex flex-col gap-2 border-b border-[#35E0FF]/18 pb-2.5">
        <div className="flex items-center justify-between gap-2">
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
            className="flex shrink-0 items-center gap-1 border border-[#35E0FF]/25 bg-[#06121F]/65 px-2 py-1 font-mono text-[10px] text-[#8BB4CE] whitespace-nowrap transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF]"
          >
            <RotateCcw className="h-3 w-3" />
            New
          </button>
        </div>

        <div
          role="group"
          aria-label="Assistant mode"
          className="flex items-center border border-[#35E0FF]/25 bg-[#06121F] p-0.5"
        >
          <button
            type="button"
            onClick={() => onChangeExpertise('auto')}
            title="Concise everyday answers; automatically engages senior coding, UI, and backend depth on technical prompts"
            className={`flex-1 px-2 py-1 font-mono text-[10px] whitespace-nowrap shrink-0 transition-colors ${
              expertise === 'auto'
                ? 'bg-[#35E0FF]/20 text-[#35E0FF]'
                : 'text-[#7FA6C0] hover:text-[#E6F7FF]'
            }`}
          >
            Auto
          </button>
          <button
            type="button"
            onClick={() => onChangeExpertise('architect')}
            title="Always respond with senior full-stack engineering, UI/UX design, and backend architecture depth"
            className={`flex flex-1 items-center justify-center gap-1 px-2 py-1 font-mono text-[10px] whitespace-nowrap shrink-0 transition-colors ${
              expertise === 'architect'
                ? 'bg-[#35E0FF]/20 text-[#35E0FF]'
                : 'text-[#7FA6C0] hover:text-[#E6F7FF]'
            }`}
          >
            <Code2 className="h-2.5 w-2.5" />
            <span>Code &amp; Design</span>
          </button>
        </div>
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

          const segments = parseMessageSegments(msg.text);
          const hasCode = segments.some((seg) => seg.kind === 'code');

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
                className={`${hasCode ? 'w-full' : 'max-w-[92%]'} px-3 py-2 text-[13px] leading-relaxed ${
                  isUser
                    ? 'border border-[#35E0FF]/40 bg-[#35E0FF]/12 text-[#E6F7FF]'
                    : msg.isError
                      ? 'border border-[#FF4D5A]/45 bg-[#FF4D5A]/10 text-[#FFC4C9]'
                      : 'border border-[#35E0FF]/18 bg-[#06121F]/65 text-[#D6EEFA]'
                }`}
              >
                {segments.map((seg, idx) =>
                  seg.kind === 'code' ? (
                    <CodeBlockCard
                      key={`${msg.id}-code-${idx}`}
                      lang={seg.lang}
                      code={seg.code}
                      filename={seg.filename}
                    />
                  ) : (
                    <p
                      key={`${msg.id}-txt-${idx}`}
                      className="whitespace-pre-wrap break-words"
                    >
                      {seg.content}
                    </p>
                  )
                )}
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
            <span>
              {expertise === 'architect' ? 'Drafting solution…' : 'Thinking…'}
            </span>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="mt-3 border-t border-[#35E0FF]/15 pt-2.5 text-[11px] leading-snug text-[#7FA6C0]">
        {expertise === 'architect'
          ? 'Code & Design expert · '
          : voiceMode === 'chat'
            ? 'Silent chat mode · Mic fully off · '
            : 'English · हिंदी · मराठी · '}
        {isElectron
          ? 'Local Windows tools active · Desktop Electron mode.'
          : 'Preview mode · Windows tools disabled.'}
      </div>
    </section>
  );
};

