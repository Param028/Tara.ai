import React, { useMemo, useState } from 'react';
import { RefreshCw, RotateCcw, Search } from 'lucide-react';
import type { ActionLogEntry } from '../types/tara';

interface HistoryScreenProps {
  logs: ActionLogEntry[];
  isElectron: boolean;
  onClearSessionLog: () => void;
  onRefreshLogs: () => void;
  onUndoLog: (logId: string) => void;
}

const CATEGORIES: ('All' | ActionLogEntry['category'])[] = [
  'All',
  'System',
  'Safety',
  'Chat',
  'Core Demo',
];

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  logs,
  isElectron,
  onClearSessionLog,
  onRefreshLogs,
  onUndoLog,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | ActionLogEntry['category']>('All');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (category !== 'All' && entry.category !== category) return false;
      if (!q) return true;
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q) ||
        entry.outcome.toLowerCase().includes(q)
      );
    });
  }, [logs, query, category]);

  return (
    <div className="hud-panel mx-auto flex min-h-0 w-full max-w-[1160px] flex-1 flex-col p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#35E0FF]/20 pb-4">
        <div>
          <h1 className="font-display text-lg font-semibold tracking-[0.14em] text-[#E6F7FF] uppercase">
            Action History
          </h1>
          <p className="mt-1 text-xs text-[#7FA6C0]">
            {isElectron ? (
              <>
                Backed by SQLite at{' '}
                <span className="font-mono text-[#A8CBE0]">D:\TaraData\tara.db</span> with Undo for supported actions.
              </>
            ) : (
              <>
                Session log in Preview mode. Persistent SQLite logs & Undo run inside the Windows Electron app.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isElectron && (
            <button
              type="button"
              onClick={onRefreshLogs}
              className="hud-cut-sm flex items-center gap-1.5 border border-[#35E0FF]/35 bg-[#06121F]/70 px-3 py-1.5 font-display text-xs tracking-[0.1em] text-[#35E0FF] uppercase transition-colors hover:border-[#35E0FF] hover:bg-[#35E0FF]/15"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          )}
          <button
            type="button"
            onClick={onClearSessionLog}
            disabled={logs.length === 0}
            className="hud-cut-sm border border-[#35E0FF]/35 bg-[#06121F]/70 px-4 py-1.5 font-display text-xs tracking-[0.1em] text-[#A8CBE0] uppercase transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear view
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`border px-3 py-1 font-mono text-[11px] transition-colors ${
                category === cat
                  ? 'border-[#35E0FF] bg-[#35E0FF]/18 text-[#E6F7FF]'
                  : 'border-[#35E0FF]/18 text-[#7FA6C0] hover:border-[#35E0FF]/45 hover:text-[#E6F7FF]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#6F96B0]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs..."
            className="h-9 w-64 border border-[#35E0FF]/25 bg-[#06121F]/80 pr-3 pl-9 text-xs text-[#E6F7FF] placeholder-[#5F86A0] outline-none focus:border-[#35E0FF]"
          />
        </label>
      </div>

      <div className="hud-scroll mt-4 min-h-0 flex-1 overflow-auto border border-[#35E0FF]/16 bg-[#06121F]/55">
        {filtered.length === 0 ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-6 text-center">
            <p className="font-display text-sm tracking-[0.12em] text-[#8BB4CE] uppercase">
              No matching log entries
            </p>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-[#6E95B0]">
              Run a local command (volume, brightness, open/close app), chat with Tara, or test a safety rule in the HUD to see entries here.
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[#091A2D] font-mono text-[10px] tracking-[0.1em] text-[#7FA6C0] uppercase">
              <tr className="border-b border-[#35E0FF]/20">
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Detail</th>
                <th className="px-4 py-2.5">Outcome</th>
                <th className="px-4 py-2.5 text-right">Undo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#35E0FF]/10">
              {filtered.map((entry) => {
                const outcomeColor =
                  entry.outcome === 'Failed'
                    ? 'text-[#FF4D5A]'
                    : entry.outcome === 'Cancelled'
                      ? 'text-[#F5A623]'
                      : 'text-[#35E0FF]';
                return (
                  <tr key={entry.id} className="hover:bg-[#35E0FF]/5">
                    <td className="px-4 py-2.5 font-mono text-[#8BB4CE] tabular-nums whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#A8CBE0] whitespace-nowrap">
                      {entry.category}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#E6F7FF]">
                      {entry.action}
                    </td>
                    <td className="px-4 py-2.5 text-[#9CC2D8]">{entry.detail}</td>
                    <td className={`px-4 py-2.5 font-mono whitespace-nowrap ${outcomeColor}`}>
                      {entry.outcome}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      {entry.undone ? (
                        <span className="font-mono text-[10px] text-[#7FA6C0]">Undone</span>
                      ) : entry.undoable && isElectron ? (
                        <button
                          type="button"
                          onClick={() => onUndoLog(entry.id)}
                          className="inline-flex items-center gap-1 border border-[#35E0FF]/40 bg-[#35E0FF]/12 px-2 py-0.5 font-mono text-[10px] text-[#35E0FF] transition-colors hover:bg-[#35E0FF]/25"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Undo
                        </button>
                      ) : (
                        <span className="font-mono text-[10px] text-[#5C8098]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
