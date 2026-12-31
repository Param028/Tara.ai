import type { ApiUsageLimits, ApiUsageTokens } from '../types/tara';

export interface ApiUsageEvent {
  ts: number; // epoch ms
  model: string;
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  totalTokens: number;
  ok: boolean;
  status?: number;
}

export interface ApiRateLimitHit {
  at: number; // epoch ms
  retryUntil: number | null; // epoch ms when retry hint expires
  model: string;
  message: string;
}

export interface ApiUsageStore {
  events: ApiUsageEvent[];
  limitsByModel: Record<string, ApiUsageLimits>;
  lastUsage: {
    model: string;
    ts: number;
    tokens: ApiUsageTokens;
  } | null;
  lastRateLimit: ApiRateLimitHit | null;
}

export interface ApiUsageSummary {
  model: string;
  rpmUsed: number;
  rpmLimit: number | null;
  rpmRemaining: number | null;
  rpdUsed: number;
  rpdLimit: number | null;
  rpdRemaining: number | null;
  tpmUsed: number;
  tpmLimit: number | null;
  tpmRemaining: number | null;
  tokensToday: number;
  requestsTodayAllModels: number;
  lastUsage: ApiUsageStore['lastUsage'];
  lastRateLimit: ApiUsageStore['lastRateLimit'];
  cooldownSecondsRemaining: number;
  secondsUntilMinuteReset: number;
  secondsUntilDayReset: number;
}

const STORAGE_KEY = 'tara_api_usage_v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const MAX_STORED_EVENTS = 1500;

export const EMPTY_LIMITS: ApiUsageLimits = {
  rpmLimit: null,
  rpdLimit: null,
  tpmLimit: null,
};

function startOfLocalDayMs(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function nextLocalMidnightMs(now: number): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

export function loadApiUsageStore(): ApiUsageStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { events: [], limitsByModel: {}, lastUsage: null, lastRateLimit: null };
    }
    const parsed = JSON.parse(raw) as Partial<ApiUsageStore>;
    const cutoff = Date.now() - 2 * DAY_MS;
    const events = Array.isArray(parsed.events)
      ? parsed.events.filter((e) => typeof e?.ts === 'number' && e.ts >= cutoff)
      : [];
    return {
      events,
      limitsByModel:
        parsed.limitsByModel && typeof parsed.limitsByModel === 'object'
          ? parsed.limitsByModel
          : {},
      lastUsage: parsed.lastUsage ?? null,
      lastRateLimit: parsed.lastRateLimit ?? null,
    };
  } catch {
    return { events: [], limitsByModel: {}, lastUsage: null, lastRateLimit: null };
  }
}

export function saveApiUsageStore(store: ApiUsageStore): void {
  try {
    const cutoff = Date.now() - 2 * DAY_MS;
    const trimmedEvents = store.events
      .filter((e) => e.ts >= cutoff)
      .slice(-MAX_STORED_EVENTS);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...store, events: trimmedEvents })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function recordApiCall(
  store: ApiUsageStore,
  entry: {
    model: string;
    ok: boolean;
    status?: number;
    usage?: ApiUsageTokens;
    error?: string;
    retryAfterSec?: number;
  }
): ApiUsageStore {
  const now = Date.now();
  const inputTokens = Math.max(0, Math.round(entry.usage?.inputTokens ?? 0));
  const outputTokens = Math.max(0, Math.round(entry.usage?.outputTokens ?? 0));
  const thoughtTokens = Math.max(0, Math.round(entry.usage?.thoughtTokens ?? 0));
  const totalTokens = Math.max(
    0,
    Math.round(entry.usage?.totalTokens ?? inputTokens + outputTokens + thoughtTokens)
  );

  const event: ApiUsageEvent = {
    ts: now,
    model: entry.model,
    inputTokens,
    outputTokens,
    thoughtTokens,
    totalTokens,
    ok: entry.ok,
    status: entry.status,
  };

  let lastRateLimit = store.lastRateLimit;
  if (entry.status === 429) {
    let retrySec =
      typeof entry.retryAfterSec === 'number' && entry.retryAfterSec > 0
        ? entry.retryAfterSec
        : null;
    if (retrySec === null && entry.error) {
      const m = entry.error.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/i);
      if (m) retrySec = Math.ceil(Number(m[1]));
    }
    lastRateLimit = {
      at: now,
      retryUntil: retrySec ? now + retrySec * 1000 : null,
      model: entry.model,
      message: entry.error || 'HTTP 429 rate limit reached.',
    };
  }

  const next: ApiUsageStore = {
    events: [...store.events, event].slice(-MAX_STORED_EVENTS),
    limitsByModel: store.limitsByModel,
    lastUsage:
      totalTokens > 0 || inputTokens > 0 || outputTokens > 0
        ? {
            model: entry.model,
            ts: now,
            tokens: { inputTokens, outputTokens, thoughtTokens, totalTokens },
          }
        : store.lastUsage,
    lastRateLimit,
  };

  saveApiUsageStore(next);
  return next;
}

export function setModelLimits(
  store: ApiUsageStore,
  model: string,
  limits: ApiUsageLimits
): ApiUsageStore {
  const clean = (v: number | null): number | null => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
    return Math.floor(v);
  };
  const next: ApiUsageStore = {
    ...store,
    limitsByModel: {
      ...store.limitsByModel,
      [model]: {
        rpmLimit: clean(limits.rpmLimit),
        rpdLimit: clean(limits.rpdLimit),
        tpmLimit: clean(limits.tpmLimit),
      },
    },
  };
  saveApiUsageStore(next);
  return next;
}

export function clearApiUsageEvents(store: ApiUsageStore): ApiUsageStore {
  const next: ApiUsageStore = {
    ...store,
    events: [],
    lastUsage: null,
    lastRateLimit: null,
  };
  saveApiUsageStore(next);
  return next;
}

export function summarizeApiUsage(
  store: ApiUsageStore,
  model: string,
  nowMs = Date.now()
): ApiUsageSummary {
  const minuteStart = nowMs - MINUTE_MS;
  const dayStart = startOfLocalDayMs(nowMs);
  const limits = store.limitsByModel[model] ?? EMPTY_LIMITS;

  let rpmUsed = 0;
  let tpmUsed = 0;
  let rpdUsed = 0;
  let tokensToday = 0;
  let requestsTodayAllModels = 0;
  let oldestMinuteTs: number | null = null;

  for (const ev of store.events) {
    if (ev.ts >= dayStart) {
      requestsTodayAllModels += 1;
      if (ev.model === model) {
        rpdUsed += 1;
        tokensToday += ev.totalTokens;
      }
    }
    if (ev.ts >= minuteStart && ev.model === model) {
      rpmUsed += 1;
      tpmUsed += ev.totalTokens;
      if (oldestMinuteTs === null || ev.ts < oldestMinuteTs) {
        oldestMinuteTs = ev.ts;
      }
    }
  }

  const secondsUntilMinuteReset =
    oldestMinuteTs !== null
      ? Math.max(1, Math.ceil((oldestMinuteTs + MINUTE_MS - nowMs) / 1000))
      : 0;

  const secondsUntilDayReset = Math.max(
    0,
    Math.ceil((nextLocalMidnightMs(nowMs) - nowMs) / 1000)
  );

  const cooldownSecondsRemaining =
    store.lastRateLimit?.retryUntil && store.lastRateLimit.retryUntil > nowMs
      ? Math.ceil((store.lastRateLimit.retryUntil - nowMs) / 1000)
      : 0;

  return {
    model,
    rpmUsed,
    rpmLimit: limits.rpmLimit,
    rpmRemaining: limits.rpmLimit !== null ? Math.max(0, limits.rpmLimit - rpmUsed) : null,
    rpdUsed,
    rpdLimit: limits.rpdLimit,
    rpdRemaining: limits.rpdLimit !== null ? Math.max(0, limits.rpdLimit - rpdUsed) : null,
    tpmUsed,
    tpmLimit: limits.tpmLimit,
    tpmRemaining: limits.tpmLimit !== null ? Math.max(0, limits.tpmLimit - tpmUsed) : null,
    tokensToday,
    requestsTodayAllModels,
    lastUsage: store.lastUsage,
    lastRateLimit: store.lastRateLimit,
    cooldownSecondsRemaining,
    secondsUntilMinuteReset,
    secondsUntilDayReset,
  };
}
