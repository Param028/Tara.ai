import React, { useMemo, useState } from 'react';
import {
  Check,
  Database,
  Download,
  HardDrive,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { MemoryCategory, MemoryEntry } from '../types/tara';

interface MemoryScreenProps {
  dataDir: string;
  isElectron: boolean;
  memories: MemoryEntry[];
  busy?: boolean;
  onRefresh: () => void;
  onAdd: (content: string, category: MemoryCategory) => Promise<{ ok: boolean; error?: string }>;
  onUpdate: (
    id: string,
    content: string,
    category: MemoryCategory
  ) => Promise<{ ok: boolean; error?: string }>;
  onDelete: (id: string) => Promise<{ ok: boolean; error?: string }>;
  onExport: () => Promise<{ ok: boolean; path?: string; count?: number; error?: string }>;
  onBackup: () => Promise<{ ok: boolean; path?: string; sizeBytes?: number; error?: string }>;
}

const CATEGORIES: MemoryCategory[] = ['fact', 'preference', 'project', 'person', 'note'];

export const MemoryScreen: React.FC<MemoryScreenProps> = ({
  dataDir,
  isElectron,
  memories,
  busy = false,
  onRefresh,
  onAdd,
  onUpdate,
  onDelete,
  onExport,
  onBackup,
}) => {
  const [query, setQuery] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('fact');
  const [statusMessage, setStatusMessage] = useState<{ text: string; isError?: boolean } | null>(
    null
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return memories;
    return memories.filter(
      (m) =>
        m.content.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
    );
  }, [memories, query]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isElectron) return;
    const text = newContent.trim();
    if (!text) return;
    const res = await onAdd(text, newCategory);
    if (res.ok) {
      setNewContent('');
      setStatusMessage({ text: 'Saved to SQLite memory.' });
    } else {
      setStatusMessage({ text: res.error || 'Could not save memory.', isError: true });
    }
  };

  const startEdit = (entry: MemoryEntry) => {
    setEditingId(entry.id);
    setEditContent(entry.content);
    setEditCategory(entry.category);
    setStatusMessage(null);
  };

  const handleSaveEdit = async (id: string) => {
    const text = editContent.trim();
    if (!text) return;
    const res = await onUpdate(id, text, editCategory);
    if (res.ok) {
      setEditingId(null);
      setStatusMessage({ text: 'Memory entry updated.' });
    } else {
      setStatusMessage({ text: res.error || 'Update failed.', isError: true });
    }
  };

  const handleDelete = async (id: string) => {
    const res = await onDelete(id);
    if (res.ok) {
      setStatusMessage({ text: 'Deleted from SQLite memory.' });
    } else {
      setStatusMessage({ text: res.error || 'Delete failed.', isError: true });
    }
  };

  const handleExport = async () => {
    const res = await onExport();
    if (res.ok) {
      setStatusMessage({
        text: `Exported ${res.count ?? 0} entry/entries to ${res.path || 'exports folder'}.`,
      });
    } else {
      setStatusMessage({ text: res.error || 'Export failed.', isError: true });
    }
  };

  const handleBackup = async () => {
    const res = await onBackup();
    if (res.ok) {
      setStatusMessage({
        text: `SQLite backup saved to ${res.path || 'backups folder'} (${res.sizeBytes ?? 0} bytes).`,
      });
    } else {
      setStatusMessage({ text: res.error || 'Backup failed.', isError: true });
    }
  };

  return (
    <div className="hud-panel mx-auto flex min-h-0 w-full max-w-[1160px] flex-1 flex-col p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#35E0FF]/20 pb-4">
        <div>
          <h1 className="font-display text-lg font-semibold tracking-[0.14em] text-[#E6F7FF] uppercase">
            Memory
          </h1>
          <p className="mt-1 text-xs text-[#7FA6C0]">
            SQLite store at <span className="font-mono text-[#A8CBE0]">{dataDir}\tara.db</span>.
            Only matching facts are shared with Gemini during chat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isElectron || busy}
            onClick={onRefresh}
            className={`hud-cut-sm flex items-center gap-1.5 border px-3 py-1.5 font-display text-xs tracking-[0.08em] uppercase transition-colors ${
              isElectron
                ? 'border-[#35E0FF]/35 bg-[#091A2D]/70 text-[#A8CBE0] hover:border-[#35E0FF] hover:text-[#E6F7FF]'
                : 'cursor-not-allowed border-[#35E0FF]/20 bg-[#06121F]/50 text-[#5C8098]'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            disabled={!isElectron || busy}
            onClick={() => void handleExport()}
            className={`hud-cut-sm flex items-center gap-1.5 border px-3 py-1.5 font-display text-xs tracking-[0.08em] uppercase transition-colors ${
              isElectron
                ? 'border-[#35E0FF]/35 bg-[#091A2D]/70 text-[#A8CBE0] hover:border-[#35E0FF] hover:text-[#E6F7FF]'
                : 'cursor-not-allowed border-[#35E0FF]/20 bg-[#06121F]/50 text-[#5C8098]'
            }`}
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            disabled={!isElectron || busy}
            onClick={() => void handleBackup()}
            className={`hud-cut-sm flex items-center gap-1.5 border px-3 py-1.5 font-display text-xs tracking-[0.08em] uppercase transition-colors ${
              isElectron
                ? 'border-[#35E0FF]/45 bg-[#0B2239]/80 text-[#35E0FF] hover:border-[#35E0FF] hover:bg-[#103050]'
                : 'cursor-not-allowed border-[#35E0FF]/20 bg-[#06121F]/50 text-[#5C8098]'
            }`}
          >
            <HardDrive className="h-3.5 w-3.5" />
            Backup DB
          </button>
        </div>
      </div>

      {!isElectron ? (
        <div className="mt-5 flex min-h-0 flex-1 flex-col items-center justify-center border border-dashed border-[#35E0FF]/22 bg-[#06121F]/50 p-8 text-center">
          <Database className="h-10 w-10 text-[#35E0FF]/60" />
          <h2 className="mt-4 font-display text-sm font-medium tracking-[0.14em] text-[#E6F7FF] uppercase">
            Preview Mode — SQLite Disabled
          </h2>
          <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#8BB4CE]">
            Browser preview never fabricates database rows. Run the desktop Electron app with the
            Python helper to add, search, edit, delete, export, and back up real records in{' '}
            <span className="font-mono text-[#E6F7FF]">{dataDir}\tara.db</span>.
          </p>
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => void handleAddSubmit(e)}
            className="mt-4 flex flex-wrap items-center gap-2 border border-[#35E0FF]/20 bg-[#06121F]/65 p-3"
          >
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
              className="border border-[#35E0FF]/30 bg-[#091A2D] px-2.5 py-1.5 font-mono text-xs text-[#E6F7FF] uppercase focus:border-[#35E0FF] focus:outline-none"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Add a fact or preference (passwords, OTPs, card numbers, and API keys are blocked)…"
              className="min-w-[240px] flex-1 border border-[#35E0FF]/25 bg-[#091A2D]/80 px-3 py-1.5 text-xs text-[#E6F7FF] placeholder-[#5C8098] focus:border-[#35E0FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newContent.trim() || busy}
              className="hud-cut-sm flex items-center gap-1.5 border border-[#35E0FF]/60 bg-[#35E0FF]/15 px-3.5 py-1.5 font-display text-xs tracking-[0.08em] text-[#35E0FF] uppercase transition-colors hover:bg-[#35E0FF]/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Fact
            </button>
          </form>

          {statusMessage && (
            <div
              className={`mt-3 flex items-center justify-between border px-3 py-2 text-xs ${
                statusMessage.isError
                  ? 'border-[#FF5B6E]/50 bg-[#FF5B6E]/10 text-[#FFB3BC]'
                  : 'border-[#35E0FF]/35 bg-[#35E0FF]/10 text-[#A8EFFF]'
              }`}
            >
              <span className="font-mono break-all">{statusMessage.text}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="ml-3 text-[#7FA6C0] hover:text-[#E6F7FF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#5C8098]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter stored facts…"
                className="w-full border border-[#35E0FF]/22 bg-[#06121F]/70 py-1.5 pr-3 pl-8 text-xs text-[#E6F7FF] placeholder-[#5C8098] focus:border-[#35E0FF] focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-[#7FA6C0]">
              <Lock className="h-3 w-3 text-[#35E0FF]" />
              <span>
                {filtered.length} / {memories.length} facts · secrets blocked
              </span>
            </div>
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto border border-[#35E0FF]/18 bg-[#06121F]/45">
            {filtered.length === 0 ? (
              <div className="flex h-full min-h-[180px] flex-col items-center justify-center p-6 text-center text-xs text-[#6E93AC]">
                <Database className="mb-2 h-7 w-7 text-[#35E0FF]/40" />
                {memories.length === 0
                  ? 'No memories saved yet. Add a fact above or type "remember ..." in chat.'
                  : 'No entries match your filter.'}
              </div>
            ) : (
              <div className="divide-y divide-[#35E0FF]/12">
                {filtered.map((entry) => {
                  const isEditing = editingId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-[#0B1F33]/45"
                    >
                      {isEditing ? (
                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                            className="border border-[#35E0FF]/35 bg-[#091A2D] px-2 py-1 font-mono text-[11px] text-[#E6F7FF] uppercase focus:outline-none"
                          >
                            {CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            className="min-w-[200px] flex-1 border border-[#35E0FF]/45 bg-[#091A2D] px-2.5 py-1 text-xs text-[#E6F7FF] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(entry.id)}
                            className="flex items-center gap-1 border border-[#38F2A6]/50 bg-[#38F2A6]/15 px-2.5 py-1 font-mono text-[11px] text-[#38F2A6] hover:bg-[#38F2A6]/25"
                          >
                            <Check className="h-3 w-3" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="flex items-center gap-1 border border-[#35E0FF]/25 px-2 py-1 font-mono text-[11px] text-[#7FA6C0] hover:text-[#E6F7FF]"
                          >
                            <X className="h-3 w-3" />
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="border border-[#35E0FF]/30 bg-[#35E0FF]/10 px-1.5 py-0.5 font-mono text-[10px] tracking-[0.06em] text-[#35E0FF] uppercase">
                                {entry.category}
                              </span>
                              <span className="font-mono text-[10px] text-[#5C8098]">
                                {new Date(entry.updatedAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1.5 text-xs leading-relaxed text-[#E6F7FF]">
                              {entry.content}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEdit(entry)}
                              className="border border-[#35E0FF]/20 p-1.5 text-[#7FA6C0] hover:border-[#35E0FF]/55 hover:text-[#E6F7FF]"
                              title="Edit memory"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(entry.id)}
                              className="border border-[#FF5B6E]/25 p-1.5 text-[#9BB0BF] hover:border-[#FF5B6E]/60 hover:text-[#FF5B6E]"
                              title="Delete memory"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
