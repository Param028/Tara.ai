import React from 'react';
import {
  Clock,
  Crosshair,
  Gauge,
  MapPin,
  Settings2,
} from 'lucide-react';
import type { ApiUsageSummary } from '../lib/apiUsage';

interface StatusDeckProps {
  timeLabel: string;
  dateLabel: string;
  timeZone: string;
  utcOffset: string;
  locationLabel: string;
  geoStatus: 'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable';
  geoError: string | null;
  onRequestLocation: () => void;
  usage: ApiUsageSummary;
  onOpenLimitsSettings: () => void;
  onOpenProfileSettings: () => void;
}

function formatNumber(n: number): string {
  return n.toLocaleString();
}

export const StatusDeck: React.FC<StatusDeckProps> = ({
  timeLabel,
  dateLabel,
  timeZone,
  utcOffset,
  locationLabel,
  geoStatus,
  geoError,
  onRequestLocation,
  usage,
  onOpenLimitsSettings,
  onOpenProfileSettings,
}) => {
  const rpmPct =
    usage.rpmLimit && usage.rpmLimit > 0
      ? Math.min(100, Math.round((usage.rpmUsed / usage.rpmLimit) * 100))
      : null;
  const rpdPct =
    usage.rpdLimit && usage.rpdLimit > 0
      ? Math.min(100, Math.round((usage.rpdUsed / usage.rpdLimit) * 100))
      : null;

  const isLimitWarning =
    usage.cooldownSecondsRemaining > 0 ||
    (usage.rpmRemaining !== null && usage.rpmRemaining <= 1) ||
    (usage.rpdRemaining !== null && usage.rpdRemaining <= 5);

  const dayResetHours = Math.floor(usage.secondsUntilDayReset / 3600);
  const dayResetMins = Math.floor((usage.secondsUntilDayReset % 3600) / 60);

  return (
    <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
      {/* Live Laptop Time & Location */}
      <section
        aria-label="Laptop timing and location"
        className="hud-panel flex flex-col justify-between gap-2 p-3"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#35E0FF]/15 pb-1.5">
          <div className="flex items-center gap-1.5 font-display text-[10px] font-semibold tracking-[0.14em] text-[#35E0FF] uppercase">
            <Clock className="h-3.5 w-3.5" />
            <span>Laptop Time &amp; Location</span>
          </div>
          <span className="font-mono text-[10px] text-[#7FA6C0]">{utcOffset}</span>
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono text-lg font-medium tracking-[0.06em] text-[#E6F7FF] tabular-nums">
            {timeLabel}
          </span>
          <span className="truncate font-mono text-[10px] text-[#8BB4CE]">
            {dateLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <button
            type="button"
            onClick={onOpenProfileSettings}
            className="flex min-w-0 items-center gap-1.5 truncate text-left text-[#A8CBE0] transition-colors hover:text-[#35E0FF]"
            title="Edit city / location in Memory → My Profile"
          >
            <MapPin className="h-3 w-3 shrink-0 text-[#35E0FF]/80" />
            <span className="truncate">{locationLabel}</span>
          </button>

          <button
            type="button"
            onClick={onRequestLocation}
            disabled={geoStatus === 'requesting'}
            title={`Timezone: ${timeZone}. Click to read exact GPS coordinates from this laptop.`}
            className="flex shrink-0 items-center gap-1 border border-[#35E0FF]/25 bg-[#06121F]/70 px-1.5 py-0.5 font-mono text-[9px] text-[#8BB4CE] uppercase transition-colors hover:border-[#35E0FF] hover:text-[#35E0FF] disabled:opacity-50"
          >
            <Crosshair className="h-2.5 w-2.5" />
            {geoStatus === 'requesting'
              ? 'Locating…'
              : geoStatus === 'granted'
                ? 'GPS On'
                : 'GPS'}
          </button>
        </div>

        {geoError && (
          <p className="font-mono text-[10px] leading-snug text-[#F5A623]">
            {geoError}
          </p>
        )}
      </section>

      {/* Honest Local-Measured API Usage & Limits */}
      <section
        aria-label="API usage and limits"
        className={`hud-panel flex flex-col justify-between gap-2 p-3 ${
          isLimitWarning ? 'hud-panel-amber' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#35E0FF]/15 pb-1.5">
          <div
            className={`flex items-center gap-1.5 font-display text-[10px] font-semibold tracking-[0.14em] uppercase ${
              isLimitWarning ? 'text-[#F5A623]' : 'text-[#35E0FF]'
            }`}
          >
            <Gauge className="h-3.5 w-3.5" />
            <span>API Usage · Local</span>
          </div>
          <button
            type="button"
            onClick={onOpenLimitsSettings}
            className="flex items-center gap-1 font-mono text-[9px] text-[#8BB4CE] uppercase transition-colors hover:text-[#35E0FF]"
            title="Configure plan RPM / RPD / TPM limits in Settings"
          >
            <Settings2 className="h-3 w-3" />
            Limits
          </button>
        </div>

        {usage.cooldownSecondsRemaining > 0 && (
          <div className="border border-[#F5A623]/45 bg-[#F5A623]/12 px-2 py-1 font-mono text-[10px] text-[#FFE0A6]">
            429 rate limit active · retry in {usage.cooldownSecondsRemaining}s
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums">
          <div>
            <div className="flex items-center justify-between text-[9px] text-[#7FA6C0] uppercase">
              <span>RPM (60s)</span>
              <span>
                {usage.rpmRemaining !== null ? `${usage.rpmRemaining} left` : 'No cap set'}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-[#E6F7FF]">
              {usage.rpmUsed}
              {usage.rpmLimit !== null ? ` / ${usage.rpmLimit}` : ' used'}
            </div>
            {rpmPct !== null && (
              <div className="mt-1 h-1 w-full bg-[#35E0FF]/15">
                <div
                  className={`h-full transition-all ${
                    rpmPct >= 90 ? 'bg-[#FF4D5A]' : rpmPct >= 70 ? 'bg-[#F5A623]' : 'bg-[#35E0FF]'
                  }`}
                  style={{ width: `${rpmPct}%` }}
                />
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-[9px] text-[#7FA6C0] uppercase">
              <span>Today</span>
              <span>
                {usage.rpdRemaining !== null ? `${usage.rpdRemaining} left` : `Reset ${dayResetHours}h ${dayResetMins}m`}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-[#E6F7FF]">
              {usage.rpdUsed}
              {usage.rpdLimit !== null ? ` / ${usage.rpdLimit}` : ' req'}
            </div>
            {rpdPct !== null && (
              <div className="mt-1 h-1 w-full bg-[#35E0FF]/15">
                <div
                  className={`h-full transition-all ${
                    rpdPct >= 90 ? 'bg-[#FF4D5A]' : rpdPct >= 70 ? 'bg-[#F5A623]' : 'bg-[#35E0FF]'
                  }`}
                  style={{ width: `${rpdPct}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div
          className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#7FA6C0] tabular-nums"
          title="Gemini API does not return remaining-quota headers. Counts shown here are measured from Tara's real API calls and response token usage."
        >
          <span className="truncate">
            {usage.tokensToday > 0
              ? `${formatNumber(usage.tokensToday)} tok today`
              : '0 tok recorded today'}
            {usage.lastUsage
              ? ` · last ${formatNumber(usage.lastUsage.tokens.totalTokens)}`
              : ''}
          </span>
          <span className="shrink-0 text-[9px] text-[#6E95B0]">
            {usage.rpmLimit === null && usage.rpdLimit === null
              ? 'Set caps'
              : usage.secondsUntilMinuteReset > 0
                ? `${usage.secondsUntilMinuteReset}s`
                : 'Ready'}
          </span>
        </div>
      </section>
    </div>
  );
};
