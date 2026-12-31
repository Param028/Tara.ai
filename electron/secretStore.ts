import fs from 'fs';
import path from 'path';
import { safeStorage } from 'electron';
import { getDataDir, writeLog } from './logger';

interface PersistedConfig {
  encryptedApiKey?: string;
  flashModelId?: string;
  liveModelId?: string;
  defaultLanguage?: 'auto' | 'en' | 'hi' | 'mr';
  updatedAt?: string;
}

function getConfigDir(): string {
  const dir = path.join(getDataDir(), 'config');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getConfigPath(): string {
  return path.join(getConfigDir(), 'settings.json');
}

function readConfig(): PersistedConfig {
  try {
    const file = getConfigPath();
    if (!fs.existsSync(file)) return {};
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as PersistedConfig;
  } catch (err) {
    writeLog('error', 'secretStore', 'Failed to read config file', err);
    return {};
  }
}

function writeConfig(config: PersistedConfig): void {
  const file = getConfigPath();
  const next = { ...config, updatedAt: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(next, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

export function hasStoredApiKey(): boolean {
  const cfg = readConfig();
  return typeof cfg.encryptedApiKey === 'string' && cfg.encryptedApiKey.length > 0;
}

export function saveApiKey(rawKey: string): { ok: boolean; error?: string } {
  const trimmed = rawKey.trim();
  if (trimmed.length < 16 || /\s/.test(trimmed)) {
    return {
      ok: false,
      error: 'API key format looks invalid. Paste the full Gemini API key with no spaces.',
    };
  }
  if (!isEncryptionAvailable()) {
    return {
      ok: false,
      error: 'OS credential encryption (Electron safeStorage) is unavailable on this system.',
    };
  }

  try {
    const encrypted = safeStorage.encryptString(trimmed).toString('base64');
    const cfg = readConfig();
    cfg.encryptedApiKey = encrypted;
    writeConfig(cfg);
    writeLog('info', 'secretStore', 'Saved encrypted Gemini API key via Electron safeStorage.');
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    writeLog('error', 'secretStore', 'Failed to encrypt API key', err);
    return { ok: false, error: msg };
  }
}

export function getApiKey(): string | null {
  const cfg = readConfig();
  if (!cfg.encryptedApiKey) return null;
  if (!isEncryptionAvailable()) {
    writeLog('error', 'secretStore', 'Cannot decrypt API key: safeStorage unavailable.');
    return null;
  }
  try {
    const buffer = Buffer.from(cfg.encryptedApiKey, 'base64');
    return safeStorage.decryptString(buffer);
  } catch (err) {
    writeLog('error', 'secretStore', 'Failed to decrypt stored API key', err);
    return null;
  }
}

export function clearApiKey(): void {
  const cfg = readConfig();
  delete cfg.encryptedApiKey;
  writeConfig(cfg);
  writeLog('info', 'secretStore', 'Cleared stored Gemini API key.');
}

export function getPersistedModels(): {
  flashModelId: string;
  liveModelId: string;
  defaultLanguage: 'auto' | 'en' | 'hi' | 'mr';
} {
  const cfg = readConfig();
  return {
    flashModelId: cfg.flashModelId || 'gemini-3.5-flash-lite',
    liveModelId: cfg.liveModelId || 'gemini-4-live',
    defaultLanguage: cfg.defaultLanguage || 'auto',
  };
}

export function savePersistedModels(patch: {
  flashModelId?: string;
  liveModelId?: string;
  defaultLanguage?: 'auto' | 'en' | 'hi' | 'mr';
}): void {
  const cfg = readConfig();
  if (patch.flashModelId && /^[a-z0-9._-]{3,64}$/i.test(patch.flashModelId)) {
    cfg.flashModelId = patch.flashModelId;
  }
  if (patch.liveModelId && /^[a-z0-9._-]{3,64}$/i.test(patch.liveModelId)) {
    cfg.liveModelId = patch.liveModelId;
  }
  if (
    patch.defaultLanguage === 'auto' ||
    patch.defaultLanguage === 'en' ||
    patch.defaultLanguage === 'hi' ||
    patch.defaultLanguage === 'mr'
  ) {
    cfg.defaultLanguage = patch.defaultLanguage;
  }
  writeConfig(cfg);
}

export interface StoredUserProfile {
  fullName: string;
  nickname: string;
  email: string;
  phone: string;
  city: string;
  roleOrOrg: string;
  notes: string;
  updatedAt?: string;
}

const PROFILE_SECRET_PATTERNS: RegExp[] = [
  /\b(password|passwd|pwd|passphrase|secret\s*key|api\s*key|private\s*key|access\s*token|auth\s*token|cvv|cvc|otp|pin\s*code|bank\s*pin|upi\s*pin)\b/i,
  /\bAIza[0-9A-Za-z\-_]{20,}\b/,
  /\bsk-[0-9A-Za-z\-_]{20,}\b/,
  /\b(?:\d[ -]*?){13,19}\b/,
];

function getProfilePath(): string {
  return path.join(getConfigDir(), 'profile.json');
}

function emptyProfile(): StoredUserProfile {
  return {
    fullName: '',
    nickname: '',
    email: '',
    phone: '',
    city: '',
    roleOrOrg: '',
    notes: '',
  };
}

function sanitizeProfileInput(raw?: Partial<StoredUserProfile> | null): StoredUserProfile {
  const clip = (val: unknown, max: number) =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';
  return {
    fullName: clip(raw?.fullName, 120),
    nickname: clip(raw?.nickname, 60),
    email: clip(raw?.email, 160),
    phone: clip(raw?.phone, 40),
    city: clip(raw?.city, 120),
    roleOrOrg: clip(raw?.roleOrOrg, 160),
    notes: clip(raw?.notes, 600),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getUserProfile(): StoredUserProfile {
  try {
    const file = getProfilePath();
    if (!fs.existsSync(file)) return emptyProfile();
    const raw = fs.readFileSync(file, 'utf8');
    return sanitizeProfileInput(JSON.parse(raw) as Partial<StoredUserProfile>);
  } catch (err) {
    writeLog('error', 'secretStore', 'Failed to read user profile', err);
    return emptyProfile();
  }
}

export function saveUserProfile(
  raw: Partial<StoredUserProfile>
): { ok: boolean; profile?: StoredUserProfile; error?: string } {
  const profile = sanitizeProfileInput(raw);
  const combined = [
    profile.fullName,
    profile.nickname,
    profile.email,
    profile.phone,
    profile.city,
    profile.roleOrOrg,
    profile.notes,
  ].join('\n');

  for (const pat of PROFILE_SECRET_PATTERNS) {
    if (pat.test(combined)) {
      return {
        ok: false,
        error: 'Blocked: never store passwords, OTPs, card numbers, or API keys in your profile.',
      };
    }
  }

  try {
    const next: StoredUserProfile = { ...profile, updatedAt: new Date().toISOString() };
    fs.writeFileSync(getProfilePath(), JSON.stringify(next, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    writeLog('info', 'secretStore', 'Saved user profile.');
    return { ok: true, profile: next };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    writeLog('error', 'secretStore', 'Failed to save user profile', err);
    return { ok: false, error: msg };
  }
}
