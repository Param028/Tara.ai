import { useCallback, useEffect, useState } from 'react';
import type { ClientContextPayload } from '../types/tara';

interface GeoCoords {
  lat: number;
  lon: number;
  accuracyM?: number;
}

function formatUtcOffset(date: Date): string {
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function useLaptopContext(savedCity: string) {
  const [now, setNow] = useState(() => new Date());
  const [coords, setCoords] = useState<GeoCoords | null>(null);
  const [geoStatus, setGeoStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied' | 'unavailable'>('idle');
  const [geoError, setGeoError] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const timeZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    } catch {
      return 'Local';
    }
  })();

  const locale = typeof navigator !== 'undefined' ? navigator.language || 'en-IN' : 'en-IN';
  const utcOffset = formatUtcOffset(now);

  const timeLabel = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const dateLabel = now.toLocaleDateString([], {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const localDateTime = `${dateLabel} ${timeLabel} (${timeZone}, ${utcOffset})`;

  const cityClean = savedCity.trim();
  const locationLabel = cityClean
    ? coords
      ? `${cityClean} (${coords.lat.toFixed(3)}, ${coords.lon.toFixed(3)})`
      : cityClean
    : coords
      ? `${coords.lat.toFixed(3)}, ${coords.lon.toFixed(3)}`
      : timeZone;

  const requestExactLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('unavailable');
      setGeoError('Geolocation is not available in this environment.');
      return;
    }
    setGeoStatus('requesting');
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: Math.round(pos.coords.accuracy),
        });
        setGeoStatus('granted');
      },
      (err) => {
        setGeoStatus('denied');
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Set your city in Memory → My Profile instead.'
            : err.message || 'Could not determine coordinates.'
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    );
  }, []);

  const buildPayload = useCallback((): ClientContextPayload => {
    return {
      localDateTime,
      dateLabel,
      timeLabel,
      timeZone,
      utcOffset,
      locale,
      locationLabel,
      ...(coords ? { coordinates: { lat: coords.lat, lon: coords.lon } } : {}),
    };
  }, [coords, dateLabel, localDateTime, locale, locationLabel, timeLabel, timeZone, utcOffset]);

  return {
    now,
    timeLabel,
    dateLabel,
    timeZone,
    utcOffset,
    locale,
    locationLabel,
    coords,
    geoStatus,
    geoError,
    requestExactLocation,
    buildPayload,
  };
}
