import fs from 'fs';
import path from 'path';
import readline from 'readline';
import crypto from 'crypto';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { app } from 'electron';
import { writeLog } from './logger';

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  cmd: string;
}

const REQUEST_TIMEOUT_MS = 12000;
const MAX_RESTARTS = 3;

export class HelperClient {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<string, PendingRequest>();
  private restartCount = 0;
  private stopping = false;
  private ready = false;
  private lastError: string | null = null;
  private onWakeWord: ((payload: { model: string; score: number }) => void) | null = null;
  private onReminderDue:
    | ((payload: { id: string; title: string; kind: 'timer' | 'reminder' | 'scheduled'; dueAt: string }) => void)
    | null = null;

  public setWakeWordHandler(cb: (payload: { model: string; score: number }) => void): void {
    this.onWakeWord = cb;
  }

  public setReminderHandler(
    cb: (payload: { id: string; title: string; kind: 'timer' | 'reminder' | 'scheduled'; dueAt: string }) => void
  ): void {
    this.onReminderDue = cb;
  }

  private resolveLaunchTarget(): {
    command: string;
    args: string[];
    isBinary: boolean;
    error?: string;
  } {
    const appRoot = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');

    if (app.isPackaged) {
      const binName = process.platform === 'win32' ? 'tara-helper.exe' : 'tara-helper';
      const packagedBin = path.join(appRoot, 'helper', binName);
      if (fs.existsSync(packagedBin)) {
        return { command: packagedBin, args: [], isBinary: true };
      }
      const packagedOneDir = path.join(appRoot, 'helper', 'tara-helper', binName);
      if (fs.existsSync(packagedOneDir)) {
        return { command: packagedOneDir, args: [], isBinary: true };
      }
      return {
        command: '',
        args: [],
        isBinary: true,
        error: `Packaged helper binary not found at ${packagedBin}. Re-run helper\\build_helper.ps1 before packaging.`,
      };
    }

    const venvWin = path.join(appRoot, 'helper', '.venv', 'Scripts', 'python.exe');
    const venvPosix = path.join(appRoot, 'helper', '.venv', 'bin', 'python');
    const pythonExe = fs.existsSync(venvWin)
      ? venvWin
      : fs.existsSync(venvPosix)
        ? venvPosix
        : process.platform === 'win32'
          ? 'python'
          : 'python3';
    const scriptPath = path.join(appRoot, 'helper', 'main.py');
    if (!fs.existsSync(scriptPath)) {
      return {
        command: '',
        args: [],
        isBinary: false,
        error: `Python helper script not found at ${scriptPath}`,
      };
    }
    return { command: pythonExe, args: [scriptPath], isBinary: false };
  }

  public isReady(): boolean {
    return this.ready && this.proc !== null && !this.proc.killed;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public start(): void {
    if (this.proc && !this.proc.killed) return;
    this.stopping = false;

    const target = this.resolveLaunchTarget();
    if (target.error || !target.command) {
      this.lastError = target.error || 'Could not resolve Python helper launch target.';
      writeLog('error', 'helper', this.lastError);
      return;
    }

    try {
      const child = spawn(target.command, target.args, {
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });

      this.proc = child;
      this.ready = true;
      this.lastError = null;
      writeLog(
        'info',
        'helper',
        `Started ${target.isBinary ? 'packaged helper binary' : 'Python helper'} (${target.command} ${target.args.join(' ')})`
      );

      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
          const msg = JSON.parse(trimmed) as Record<string, unknown>;
          if (msg.event === 'wake_word') {
            this.onWakeWord?.({
              model: String(msg.model || 'hey_tara'),
              score: typeof msg.score === 'number' ? msg.score : 0,
            });
            return;
          }
          if (msg.event === 'reminder_due') {
            const rawKind = String(msg.kind || 'reminder');
            const kind =
              rawKind === 'timer' || rawKind === 'scheduled' ? rawKind : 'reminder';
            this.onReminderDue?.({
              id: String(msg.id || ''),
              title: String(msg.title || 'Reminder'),
              kind,
              dueAt: String(msg.dueAt || new Date().toISOString()),
            });
            return;
          }
          const id = typeof msg.id === 'string' ? msg.id : '';
          const req = this.pending.get(id);
          if (req) {
            clearTimeout(req.timer);
            this.pending.delete(id);
            req.resolve(msg);
          }
        } catch (err) {
          writeLog('error', 'helper', `Invalid JSON line from helper: ${trimmed}`, err);
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8').trim();
        if (text) {
          writeLog('warn', 'helper-stderr', text);
        }
      });

      child.on('error', (err) => {
        this.lastError = `Failed to spawn Python helper: ${err.message}`;
        this.ready = false;
        writeLog('error', 'helper', this.lastError, err);
        this.rejectAllPending(new Error(this.lastError));
      });

      child.on('exit', (code, signal) => {
        this.ready = false;
        this.proc = null;
        this.rejectAllPending(new Error(`Python helper exited (code=${code}, signal=${signal})`));
        if (!this.stopping) {
          writeLog('warn', 'helper', `Python helper exited unexpectedly (code=${code}, signal=${signal})`);
          if (this.restartCount < MAX_RESTARTS) {
            this.restartCount += 1;
            setTimeout(() => this.start(), 800 * this.restartCount);
          } else {
            this.lastError = 'Python helper stopped after repeated crashes. Check D:\\TaraData\\logs\\tara-helper.log.';
            writeLog('error', 'helper', this.lastError);
          }
        }
      });
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.ready = false;
      writeLog('error', 'helper', 'Exception launching Python helper', err);
    }
  }

  public send(
    cmd: string,
    params: Record<string, unknown> = {},
    timeoutMs = REQUEST_TIMEOUT_MS
  ): Promise<Record<string, unknown>> {
    if (!this.proc || !this.ready) {
      return Promise.resolve({
        ok: false,
        error:
          this.lastError ||
          'Python helper is not running. Install helper dependencies in helper\\.venv and restart Tara.',
      });
    }

    const id = `req_${crypto.randomUUID().replace(/-/g, '')}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({
          ok: false,
          error: `Helper command "${cmd}" timed out after ${timeoutMs / 1000}s.`,
        });
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer, cmd });

      try {
        const line = JSON.stringify({ id, cmd, params }) + '\n';
        this.proc!.stdin.write(line, 'utf8');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    });
  }

  public cancelAllPending(): void {
    if (this.proc && this.ready && !this.proc.killed) {
      try {
        const cancelMsg = JSON.stringify({
          id: `cancel_${Date.now()}`,
          cmd: 'cancel',
          params: {},
        }) + '\n';
        this.proc.stdin.write(cancelMsg, 'utf8');
      } catch {
        // Ignore pipe errors during shutdown
      }
    }
    this.rejectAllPending(new Error('Cancelled by emergency stop.'));
  }

  private rejectAllPending(err: Error): void {
    for (const [id, req] of this.pending.entries()) {
      clearTimeout(req.timer);
      req.resolve({ ok: false, error: err.message });
      this.pending.delete(id);
    }
  }

  public stop(): void {
    this.stopping = true;
    this.rejectAllPending(new Error('Helper shutting down.'));
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {
        // Ignore shutdown errors
      }
    }
    this.proc = null;
    this.ready = false;
  }
}
