import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import type { MainLogEvent } from './types';

const PREFERRED_DATA_DIR = 'D:\\TaraData';

function resolveDataDir(): string {
  try {
    if (process.platform === 'win32' && fs.existsSync('D:\\')) {
      const logDir = path.join(PREFERRED_DATA_DIR, 'logs');
      fs.mkdirSync(logDir, { recursive: true });
      return PREFERRED_DATA_DIR;
    }
  } catch {
    // Fall back to userData if D:\ cannot be written
  }
  const fallback = path.join(app.getPath('userData'), 'TaraData');
  fs.mkdirSync(path.join(fallback, 'logs'), { recursive: true });
  return fallback;
}

let cachedDataDir: string | null = null;

export function getDataDir(): string {
  if (!cachedDataDir) {
    cachedDataDir = resolveDataDir();
  }
  return cachedDataDir;
}

export function getLogFilePath(): string {
  return path.join(getDataDir(), 'logs', 'tara-main.log');
}

export function writeLog(
  level: MainLogEvent['level'],
  scope: string,
  message: string,
  err?: unknown
): MainLogEvent {
  const errorDetail =
    err instanceof Error
      ? `\n${err.stack ?? err.message}`
      : err !== undefined
        ? `\n${String(err)}`
        : '';

  const entry: MainLogEvent = {
    level,
    scope,
    message: `${message}${errorDetail}`,
    timestamp: new Date().toISOString(),
  };

  const line = `[${entry.timestamp}] [${level.toUpperCase()}] [${scope}] ${entry.message}\n`;

  try {
    fs.appendFileSync(getLogFilePath(), line, { encoding: 'utf8' });
  } catch (writeErr) {
    process.stderr.write(`Failed to write log file: ${String(writeErr)}\n${line}`);
  }

  return entry;
}
