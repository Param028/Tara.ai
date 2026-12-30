import React, { useState } from 'react';
import {
  Blocks,
  CheckCircle2,
  Code2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type { AppPackInspection, SkillRecord } from '../types/tara';

interface SkillsScreenProps {
  isElectron: boolean;
  appPacks: AppPackInspection | null;
  stagedSkills: SkillRecord[];
  installedSkills: SkillRecord[];
  busy?: boolean;
  onRefresh: () => void;
  onStageSkill: (payload: {
    name: string;
    description: string;
    code: string;
    testCode: string;
  }) => Promise<{ ok: boolean; issues?: string[]; detail?: string; error?: string }>;
  onApproveSkill: (name: string) => Promise<{ ok: boolean; detail?: string; error?: string }>;
  onDeleteSkill: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onRunSkill: (
    name: string
  ) => Promise<{ ok: boolean; stdout?: string; stderr?: string; detail?: string; error?: string }>;
}

const DEFAULT_SKILL_CODE = `import json
import sys

def compute(value: int) -> int:
    return value * value

if __name__ == "__main__":
    data = json.loads(sys.stdin.read() or "{}")
    print(json.dumps({"result": compute(int(data.get("value", 0)))}))
`;

const DEFAULT_TEST_CODE = `import skill

assert skill.compute(5) == 25
assert skill.compute(0) == 0
print("TEST_OK")
`;

export const SkillsScreen: React.FC<SkillsScreenProps> = ({
  isElectron,
  appPacks,
  stagedSkills,
  installedSkills,
  busy = false,
  onRefresh,
  onStageSkill,
  onApproveSkill,
  onDeleteSkill,
  onRunSkill,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [code, setCode] = useState(DEFAULT_SKILL_CODE);
  const [testCode, setTestCode] = useState(DEFAULT_TEST_CODE);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [pendingApproveName, setPendingApproveName] = useState<string | null>(null);

  const handleStage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isElectron || !name.trim()) return;
    const res = await onStageSkill({ name: name.trim(), description, code, testCode });
    if (res.ok) {
      setStatusMsg({ text: res.detail || `Staged '${name.trim()}' for review.` });
      setName('');
      setDescription('');
    } else {
      const detail = res.issues?.length ? `${res.error} — ${res.issues.join(' | ')}` : res.error;
      setStatusMsg({ text: detail || 'Skill staging failed.', isError: true });
    }
  };

  const handleConfirmApprove = async (skillName: string) => {
    const res = await onApproveSkill(skillName);
    setPendingApproveName(null);
    if (res.ok) {
      setStatusMsg({ text: res.detail || `Installed skill '${skillName}'.` });
    } else {
      setStatusMsg({ text: res.error || 'Approval failed.', isError: true });
    }
  };

  const handleRun = async (skillName: string) => {
    const res = await onRunSkill(skillName);
    if (res.ok) {
      setStatusMsg({
        text: `${res.detail || `Ran '${skillName}'.`}${res.stdout?.trim() ? ` stdout: ${res.stdout.trim()}` : ''}`,
      });
    } else {
      setStatusMsg({ text: res.error || 'Skill run failed.', isError: true });
    }
  };

  return (
    <div className="hud-panel mx-auto flex min-h-0 w-full max-w-[1160px] flex-1 flex-col overflow-hidden p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#35E0FF]/20 pb-4">
        <div>
          <h1 className="font-display text-lg font-semibold tracking-[0.14em] text-[#E6F7FF] uppercase">
            Apps &amp; Skills
          </h1>
          <p className="mt-1 text-xs text-[#7FA6C0]">
            Method order: App CLI/API → UI Automation (<span className="font-mono">pywinauto</span>) → Keyboard shortcuts → Screenshot last resort (asks first).
          </p>
        </div>

        <button
          type="button"
          disabled={!isElectron || busy}
          onClick={onRefresh}
          className={`hud-cut-sm flex items-center gap-1.5 border px-3 py-1.5 font-display text-xs tracking-[0.08em] uppercase transition-colors ${
            isElectron
              ? 'border-[#35E0FF]/40 bg-[#091A2D]/70 text-[#A8CBE0] hover:border-[#35E0FF] hover:text-[#E6F7FF]'
              : 'cursor-not-allowed border-[#35E0FF]/20 bg-[#06121F]/50 text-[#5C8098]'
          }`}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Inspect
        </button>
      </div>

      {!isElectron ? (
        <div className="mt-5 flex min-h-0 flex-1 flex-col items-center justify-center border border-dashed border-[#35E0FF]/22 bg-[#06121F]/50 p-8 text-center">
          <Blocks className="h-10 w-10 text-[#35E0FF]/60" />
          <h2 className="mt-4 font-display text-sm font-medium tracking-[0.14em] text-[#E6F7FF] uppercase">
            Preview Mode — App Packs &amp; Skill Runner Disabled
          </h2>
          <p className="mt-2 max-w-lg text-xs leading-relaxed text-[#8BB4CE]">
            Browser preview never simulates Windows app control or executes arbitrary scripts. Run the Windows Electron app to inspect Chrome, File Explorer, WhatsApp, VS Code, Word, and Gigabyte Control Center (CC40), and to test and approve isolated custom skills.
          </p>
        </div>
      ) : (
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-1">
          {statusMsg && (
            <div
              className={`flex items-center justify-between border px-3 py-2 text-xs ${
                statusMsg.isError
                  ? 'border-[#FF5B6E]/50 bg-[#FF5B6E]/10 text-[#FFB3BC]'
                  : 'border-[#35E0FF]/35 bg-[#35E0FF]/10 text-[#A8EFFF]'
              }`}
            >
              <span className="font-mono break-all">{statusMsg.text}</span>
              <button
                type="button"
                onClick={() => setStatusMsg(null)}
                className="ml-3 text-[#7FA6C0] hover:text-[#E6F7FF]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* App Packs */}
          <section>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xs font-semibold tracking-[0.14em] text-[#35E0FF] uppercase">
                App Packs (6)
              </h2>
              <span className="font-mono text-[11px] text-[#7FA6C0]">
                pywinauto: {appPacks?.pywinautoInstalled ? 'installed' : 'not installed'} · helper elevated: {appPacks?.helperElevated ? 'yes' : 'no'} · UAC bypass: never
              </span>
            </div>

            <div className="mt-2.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(appPacks?.packs || []).map((pack) => (
                <div
                  key={pack.pack}
                  className="border border-[#35E0FF]/20 bg-[#06121F]/65 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-xs font-semibold tracking-[0.1em] text-[#E6F7FF] uppercase">
                      {pack.pack}
                    </span>
                    <span
                      className={`font-mono text-[10px] uppercase ${
                        pack.installed ? 'text-[#38F2A6]' : 'text-[#F5A623]'
                      }`}
                    >
                      {pack.installed ? (pack.running ? 'running' : 'ready') : 'missing'}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono text-[10px] text-[#7FA6C0]">
                    methods: {pack.methods.join(' → ')}
                  </div>
                  {(pack.detail || pack.note) && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#9BBED4]">
                      {pack.detail || pack.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Stage New Skill */}
          <section className="border border-[#35E0FF]/20 bg-[#06121F]/55 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 font-display text-xs font-semibold tracking-[0.14em] text-[#35E0FF] uppercase">
                <Code2 className="h-3.5 w-3.5" />
                Stage &amp; Test New Skill (Isolated Temp Folder)
              </h2>
              <span className="font-mono text-[10px] text-[#7FA6C0]">
                AST scan blocks subprocess/ctypes/winreg/socket/eval/exec
              </span>
            </div>

            <form onSubmit={(e) => void handleStage(e)} className="mt-3 space-y-2.5">
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="skill_name (lowercase, digits, _)"
                  className="border border-[#35E0FF]/25 bg-[#091A2D]/80 px-2.5 py-1.5 font-mono text-xs text-[#E6F7FF] placeholder-[#5C8098] focus:border-[#35E0FF] focus:outline-none"
                />
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Short description"
                  className="border border-[#35E0FF]/25 bg-[#091A2D]/80 px-2.5 py-1.5 text-xs text-[#E6F7FF] placeholder-[#5C8098] focus:border-[#35E0FF] focus:outline-none"
                />
              </div>
              <div className="grid gap-2 lg:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-[#7FA6C0] uppercase">
                    skill.py
                  </label>
                  <textarea
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    rows={6}
                    className="w-full border border-[#35E0FF]/22 bg-[#040B14] p-2 font-mono text-[11px] text-[#D7F4FF] focus:border-[#35E0FF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono text-[10px] text-[#7FA6C0] uppercase">
                    test_skill.py (runs isolated)
                  </label>
                  <textarea
                    value={testCode}
                    onChange={(e) => setTestCode(e.target.value)}
                    rows={6}
                    className="w-full border border-[#35E0FF]/22 bg-[#040B14] p-2 font-mono text-[11px] text-[#D7F4FF] focus:border-[#35E0FF] focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!name.trim() || busy}
                  className="hud-cut-sm border border-[#35E0FF]/60 bg-[#35E0FF]/15 px-3.5 py-1.5 font-display text-xs tracking-[0.08em] text-[#35E0FF] uppercase hover:bg-[#35E0FF]/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Run Isolated Test &amp; Stage
                </button>
              </div>
            </form>
          </section>

          {/* Staged Skills awaiting boss review */}
          {stagedSkills.length > 0 && (
            <section>
              <h2 className="flex items-center gap-1.5 font-display text-xs font-semibold tracking-[0.14em] text-[#F5A623] uppercase">
                <ShieldAlert className="h-3.5 w-3.5" />
                Staged Skills — Awaiting Boss Approval ({stagedSkills.length})
              </h2>
              <div className="mt-2 space-y-2">
                {stagedSkills.map((sk) => (
                  <div
                    key={sk.name}
                    className="border border-[#F5A623]/35 bg-[#1B1609]/45 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#E6F7FF]">
                            {sk.name}
                          </span>
                          {sk.testPassed ? (
                            <span className="flex items-center gap-1 font-mono text-[10px] text-[#38F2A6]">
                              <CheckCircle2 className="h-3 w-3" /> test passed
                            </span>
                          ) : (
                            <span className="flex items-center gap-1 font-mono text-[10px] text-[#FF5B6E]">
                              <XCircle className="h-3 w-3" /> test failed
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#B8A889]">{sk.description}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCode(expandedCode === sk.name ? null : sk.name)
                          }
                          className="border border-[#35E0FF]/30 px-2.5 py-1 font-mono text-[11px] text-[#A8CBE0] hover:text-[#E6F7FF]"
                        >
                          {expandedCode === sk.name ? 'Hide Code' : 'Review Code'}
                        </button>
                        {pendingApproveName === sk.name ? (
                          <button
                            type="button"
                            onClick={() => void handleConfirmApprove(sk.name)}
                            className="border border-[#38F2A6]/70 bg-[#38F2A6]/20 px-2.5 py-1 font-mono text-[11px] text-[#38F2A6]"
                          >
                            Confirm Install
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!sk.testPassed || busy}
                            onClick={() => {
                              setExpandedCode(sk.name);
                              setPendingApproveName(sk.name);
                            }}
                            className="border border-[#F5A623]/60 bg-[#F5A623]/15 px-2.5 py-1 font-mono text-[11px] text-[#F5A623] disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            Approve &amp; Install
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteSkill(sk.name)}
                          className="border border-[#FF5B6E]/35 p-1 text-[#FF8C99] hover:border-[#FF5B6E]"
                          title="Reject staged skill"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {expandedCode === sk.name && (
                      <div className="mt-2.5 space-y-2">
                        <pre className="max-h-56 overflow-auto border border-[#35E0FF]/20 bg-[#040B14] p-2 font-mono text-[11px] text-[#D7F4FF]">
                          {sk.code}
                        </pre>
                        {(sk.testStdout || sk.testStderr) && (
                          <pre className="max-h-28 overflow-auto border border-[#35E0FF]/15 bg-[#040B14] p-2 font-mono text-[10px] text-[#8BB4CE]">
                            {sk.testStdout}
                            {sk.testStderr ? `\nSTDERR:\n${sk.testStderr}` : ''}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Approved Installed Skills */}
          <section>
            <h2 className="flex items-center gap-1.5 font-display text-xs font-semibold tracking-[0.14em] text-[#38F2A6] uppercase">
              <ShieldCheck className="h-3.5 w-3.5" />
              Approved Skills ({installedSkills.length})
            </h2>
            {installedSkills.length === 0 ? (
              <div className="mt-2 border border-dashed border-[#35E0FF]/20 bg-[#06121F]/40 p-4 text-xs text-[#6E93AC]">
                No approved custom skills installed yet. Stage and test a skill above, review its code, then approve it.
              </div>
            ) : (
              <div className="mt-2 space-y-2">
                {installedSkills.map((sk) => (
                  <div
                    key={sk.name}
                    className="flex flex-wrap items-center justify-between gap-2 border border-[#38F2A6]/28 bg-[#06121F]/65 px-3 py-2.5"
                  >
                    <div>
                      <span className="font-mono text-xs font-semibold text-[#E6F7FF]">
                        {sk.name}
                      </span>
                      <p className="mt-0.5 text-[11px] text-[#8BB4CE]">{sk.description}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRun(sk.name)}
                        className="flex items-center gap-1 border border-[#35E0FF]/45 bg-[#35E0FF]/12 px-2.5 py-1 font-mono text-[11px] text-[#35E0FF] hover:bg-[#35E0FF]/22"
                      >
                        <Play className="h-3 w-3" /> Run
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteSkill(sk.name)}
                        className="border border-[#FF5B6E]/30 p-1 text-[#9BB0BF] hover:border-[#FF5B6E] hover:text-[#FF5B6E]"
                        title="Delete installed skill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
