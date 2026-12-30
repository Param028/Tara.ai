import React, { useEffect, useMemo, useRef } from 'react';
import type { CoreVisualMode } from '../types/tara';

interface TaraCoreProps {
  mode: CoreVisualMode;
  /** 0..100 level for brightness, volume, and determinate install progress */
  level: number;
  /** Indeterminate spinner mode for install/download ring */
  indeterminate?: boolean;
  /** 0..1 live microphone amplitude from Web Audio API */
  audioLevel: number;
  /** True when live microphone capture is active */
  micActive: boolean;
  /** True when Electron window is minimized/hidden */
  paused: boolean;
  /** True when user prefers reduced motion */
  reducedMotion: boolean;
  /** Compact variant for floating Small Mode orb */
  compact?: boolean;
}

const BAR_COUNT = 72;
const CENTER = 180;
const WAVE_INNER_RADIUS = 108;

function getAccentColor(mode: CoreVisualMode): string {
  if (mode === 'approval') return '#F5A623';
  if (mode === 'failed') return '#FF4D5A';
  return '#35E0FF';
}

function getCoreLabel(
  mode: CoreVisualMode,
  level: number,
  indeterminate?: boolean
): string {
  switch (mode) {
    case 'idle':
      return 'Idle';
    case 'listening':
      return 'Listening';
    case 'speaking':
      return 'Speaking';
    case 'thinking':
      return 'Thinking';
    case 'brightness':
      return `Brightness · ${Math.round(level)}%`;
    case 'volume':
      return level <= 0 ? 'Volume · Muted' : `Volume · ${Math.round(level)}%`;
    case 'open':
      return 'Opening app';
    case 'close':
      return 'Closing app';
    case 'install':
      return indeterminate
        ? 'Installing · Working'
        : `Installing · ${Math.round(level)}%`;
    case 'delete':
      return 'Moving to Recycle Bin';
    case 'code':
      return 'Writing';
    case 'search':
      return 'Scanning';
    case 'approval':
      return 'Approval required';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Failed';
  }
}

export const TaraCore: React.FC<TaraCoreProps> = ({
  mode,
  level,
  indeterminate = false,
  audioLevel,
  micActive,
  paused,
  reducedMotion,
  compact = false,
}) => {
  const accent = getAccentColor(mode);
  const barRefs = useRef<(SVGLineElement | null)[]>([]);
  const livePropsRef = useRef({ mode, level, audioLevel, micActive, reducedMotion, paused });

  useEffect(() => {
    livePropsRef.current = { mode, level, audioLevel, micActive, reducedMotion, paused };
  }, [mode, level, audioLevel, micActive, reducedMotion, paused]);

  const barAngles = useMemo(
    () =>
      Array.from({ length: BAR_COUNT }, (_, i) => {
        const angleRad = ((i / BAR_COUNT) * Math.PI * 2) - Math.PI / 2;
        return {
          index: i,
          cos: Math.cos(angleRad),
          sin: Math.sin(angleRad),
        };
      }),
    []
  );

  const compassTicks = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => {
        const angleRad = ((i / 12) * Math.PI * 2) - Math.PI / 2;
        return {
          index: i,
          x1: CENTER + Math.cos(angleRad) * 164,
          y1: CENTER + Math.sin(angleRad) * 164,
          x2: CENTER + Math.cos(angleRad) * 172,
          y2: CENTER + Math.sin(angleRad) * 172,
        };
      }),
    []
  );

  // Direct SVG mutation loop for smooth 60 fps radial wave bars with zero React re-renders
  useEffect(() => {
    let rafId = 0;
    const smoothHeights = new Float32Array(BAR_COUNT).fill(10);

    const drawStaticFrame = (phase: number) => {
      const state = livePropsRef.current;
      const isVoice = state.mode === 'listening' || state.mode === 'speaking';
      for (let i = 0; i < BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const { cos, sin } = barAngles[i];
        const base =
          state.mode === 'idle'
            ? 8 + Math.sin(i * 0.65) * 3
            : isVoice
              ? 18 + Math.abs(Math.sin(i * 0.45 + phase)) * 18
              : state.mode === 'thinking'
                ? 12 + Math.abs(Math.sin(i * 0.35 + phase)) * 12
                : 14 + Math.sin(i * 0.5) * 5;
        const r2 = WAVE_INNER_RADIUS + base;
        el.setAttribute('x2', (CENTER + cos * r2).toFixed(2));
        el.setAttribute('y2', (CENTER + sin * r2).toFixed(2));
        el.setAttribute('stroke-opacity', state.mode === 'idle' ? '0.42' : '0.82');
      }
    };

    if (paused || reducedMotion) {
      drawStaticFrame(0.8);
      return;
    }

    const startTime = performance.now();
    const render = (now: number) => {
      const t = (now - startTime) * 0.001;
      const state = livePropsRef.current;
      const isListening = state.mode === 'listening';
      const isSpeaking = state.mode === 'speaking';
      const isThinking = state.mode === 'thinking';
      const isDone = state.mode === 'done';
      const isFailed = state.mode === 'failed';
      const isApproval = state.mode === 'approval';

      for (let i = 0; i < BAR_COUNT; i++) {
        const el = barRefs.current[i];
        if (!el) continue;

        const normPos = i / BAR_COUNT;
        let targetLen = 8;
        let opacity = 0.42;

        if (isListening) {
          if (state.micActive) {
            const voiceBoost = state.audioLevel * 44;
            const ripple =
              Math.sin(t * 7.5 + i * 0.55) * 0.55 +
              Math.cos(t * 4.2 - i * 0.9) * 0.45;
            targetLen = 9 + Math.max(2, voiceBoost * (0.6 + 0.5 * Math.abs(ripple)));
            opacity = 0.48 + Math.min(0.52, state.audioLevel * 0.8 + 0.22);
          } else {
            // Demo listening envelope when no mic permission is active
            const envelope =
              0.5 +
              0.3 * Math.sin(t * 4.2 + normPos * Math.PI * 6) +
              0.2 * Math.cos(t * 7.1 - normPos * Math.PI * 10);
            targetLen = 11 + Math.max(0, envelope) * 32;
            opacity = 0.55 + Math.max(0, envelope) * 0.42;
          }
        } else if (isSpeaking) {
          const cadence = 0.55 + 0.45 * Math.sin(t * 3.1) * Math.cos(t * 6.7);
          const harmonic =
            Math.abs(Math.sin(t * 8.4 + i * 0.42)) * 0.65 +
            Math.abs(Math.cos(t * 5.2 - i * 0.78)) * 0.35;
          targetLen = 12 + harmonic * (24 + cadence * 22);
          opacity = 0.62 + harmonic * 0.38;
        } else if (isThinking) {
          const sweepAngle = (t * 0.85) % 1;
          const dist = Math.min(
            Math.abs(normPos - sweepAngle),
            1 - Math.abs(normPos - sweepAngle)
          );
          const wave = Math.exp(-dist * dist * 46);
          targetLen = 8 + wave * 28;
          opacity = 0.32 + wave * 0.68;
        } else if (isApproval) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);
          targetLen = 9 + pulse * 14 + (i % 6 === 0 ? 6 : 0);
          opacity = 0.42 + pulse * 0.48;
        } else if (isDone || isFailed) {
          targetLen = 18 + (i % 3 === 0 ? 6 : 0);
          opacity = 0.92;
        } else if (state.mode === 'idle') {
          const breathe = 0.5 + 0.5 * Math.sin(t * 1.4 + i * 0.25);
          targetLen = 6 + breathe * 6.5 + (i % 6 === 0 ? 3 : 0);
          opacity = 0.28 + breathe * 0.24;
        } else {
          // Task running: subtle rhythmic radial response scaled by level for brightness/volume/install
          const levelFactor =
            state.mode === 'brightness' ||
            state.mode === 'volume' ||
            state.mode === 'install'
              ? state.level / 100
              : 0.62;
          const pulse =
            Math.abs(Math.sin(t * 4.5 + i * 0.38)) * 0.5 +
            Math.abs(Math.cos(t * 2.3 - i * 0.52)) * 0.5;
          targetLen = 9 + pulse * (10 + levelFactor * 22);
          opacity = 0.4 + levelFactor * 0.38 + pulse * 0.2;
        }

        // Smooth damping toward target length
        smoothHeights[i] += (targetLen - smoothHeights[i]) * 0.22;
        const { cos, sin } = barAngles[i];
        const r2 = WAVE_INNER_RADIUS + smoothHeights[i];
        el.setAttribute('x2', (CENTER + cos * r2).toFixed(2));
        el.setAttribute('y2', (CENTER + sin * r2).toFixed(2));
        el.setAttribute('stroke-opacity', opacity.toFixed(2));
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [barAngles, paused, reducedMotion]);

  const clampedLevel = Math.max(0, Math.min(100, level));
  const coreLabel = getCoreLabel(mode, clampedLevel, indeterminate);

  return (
    <div
      className={`relative flex flex-col items-center justify-center select-none ${
        paused ? 'tara-anim-paused' : ''
      } ${compact ? 'h-full w-full' : 'h-full w-full max-w-[500px] max-h-[500px]'}`}
    >
      <div
        className="pointer-events-none absolute inset-0 rounded-full transition-opacity duration-500"
        style={{
          background: `radial-gradient(circle, ${accent}20 0%, ${accent}08 40%, rgba(6,18,31,0) 70%)`,
        }}
      />

      <svg
        viewBox="0 0 360 360"
        className={`relative z-10 h-full w-full overflow-visible ${
          compact ? 'max-h-[168px] max-w-[168px]' : 'max-h-[430px] max-w-[430px]'
        }`}
        role="img"
        aria-label={`Tara core state: ${coreLabel}`}
      >
        <defs>
          <filter id="taraGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="taraGlowSoft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Minimal outer compass ticks (NOT concentric rings) */}
        <g opacity="0.35">
          {compassTicks.map((tick) => (
            <line
              key={tick.index}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={accent}
              strokeWidth={tick.index % 3 === 0 ? 1.8 : 1}
              className="transition-colors duration-300"
            />
          ))}
        </g>

        {/* Radial sound wave bars — primary reactive ring */}
        <g filter="url(#taraGlow)">
          {barAngles.map((bar, idx) => (
            <line
              key={bar.index}
              ref={(el) => {
                barRefs.current[idx] = el;
              }}
              x1={CENTER + bar.cos * WAVE_INNER_RADIUS}
              y1={CENTER + bar.sin * WAVE_INNER_RADIUS}
              x2={CENTER + bar.cos * (WAVE_INNER_RADIUS + 10)}
              y2={CENTER + bar.sin * (WAVE_INNER_RADIUS + 10)}
              stroke={accent}
              strokeWidth={idx % 2 === 0 ? 2.8 : 1.9}
              strokeLinecap="round"
              strokeOpacity="0.48"
              style={{ transition: 'stroke 350ms ease' }}
            />
          ))}
        </g>

        {/* Inner delicate anchor frame around the morphing centre */}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={88}
          fill="#06121F"
          fillOpacity="0.78"
          stroke={accent}
          strokeOpacity="0.28"
          strokeWidth="1"
          style={{ transition: 'stroke 350ms ease' }}
        />

        {/* Morphing centre stage */}
        <g
          className="tara-core-motion"
          style={{
            transformOrigin: `${CENTER}px ${CENTER}px`,
            transition: 'opacity 350ms ease, transform 400ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          {renderCenterGlyph(mode, clampedLevel, indeterminate, accent, paused, reducedMotion)}
        </g>
      </svg>

      {!compact && (
        <div className="relative z-10 mt-1 flex flex-col items-center gap-1 text-center">
          <div
            className="font-display text-sm font-medium tracking-[0.14em] uppercase transition-colors duration-300"
            style={{ color: accent }}
          >
            {coreLabel}
          </div>
          {(mode === 'listening' || mode === 'speaking') && (
            <div className="font-mono text-[11px] text-[#8BB4CE] tabular-nums">
              {mode === 'listening' && micActive
                ? `Live mic level · ${Math.round(audioLevel * 100)}%`
                : 'Reactive wave preview'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

function renderCenterGlyph(
  mode: CoreVisualMode,
  level: number,
  indeterminate: boolean,
  accent: string,
  paused: boolean,
  reducedMotion: boolean
) {
  const canAnimate = !paused && !reducedMotion;

  // Idle, Listening, Speaking, Thinking: plain glowing circle (slowly breathing when idle)
  if (
    mode === 'idle' ||
    mode === 'listening' ||
    mode === 'speaking' ||
    mode === 'thinking'
  ) {
    const breathingStyle: React.CSSProperties =
      canAnimate && mode === 'idle'
        ? {
            transformOrigin: `${CENTER}px ${CENTER}px`,
            animation: 'tara-breathe 3.8s ease-in-out infinite',
          }
        : canAnimate && mode === 'thinking'
          ? {
              transformOrigin: `${CENTER}px ${CENTER}px`,
              animation: 'tara-ring-spin 5s linear infinite',
            }
          : { transformOrigin: `${CENTER}px ${CENTER}px` };

    return (
      <g filter="url(#taraGlowSoft)">
        <g style={breathingStyle}>
          <circle
            cx={CENTER}
            cy={CENTER}
            r={mode === 'idle' ? 46 : 48}
            fill={accent}
            fillOpacity={mode === 'idle' ? 0.08 : 0.14}
            stroke={accent}
            strokeWidth={mode === 'speaking' ? 2.8 : 2}
            strokeDasharray={mode === 'thinking' ? '26 14' : undefined}
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            r={mode === 'idle' ? 22 : 24}
            fill={accent}
            fillOpacity={mode === 'idle' ? 0.18 : 0.3}
            stroke={accent}
            strokeOpacity="0.8"
            strokeWidth="1.2"
          />
          <circle cx={CENTER} cy={CENTER} r={6} fill={accent} />
        </g>
      </g>
    );
  }

  // Brightness: sun whose rays lengthen or shorten with real level
  if (mode === 'brightness') {
    const normalized = level / 100;
    const coreRadius = 17 + normalized * 6;
    const rayStart = coreRadius + 7;
    const rayLen = 8 + normalized * 24;
    const rays = 12;

    return (
      <g filter="url(#taraGlow)">
        <circle
          cx={CENTER}
          cy={CENTER}
          r={coreRadius}
          fill={accent}
          fillOpacity={0.14 + normalized * 0.42}
          stroke={accent}
          strokeWidth="2.2"
          style={{ transition: 'r 180ms ease, fill-opacity 180ms ease' }}
        />
        {Array.from({ length: rays }, (_, i) => {
          const angle = (i / rays) * Math.PI * 2;
          const x1 = CENTER + Math.cos(angle) * rayStart;
          const y1 = CENTER + Math.sin(angle) * rayStart;
          const x2 = CENTER + Math.cos(angle) * (rayStart + rayLen);
          const y2 = CENTER + Math.sin(angle) * (rayStart + rayLen);
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={accent}
              strokeWidth={i % 2 === 0 ? 3 : 2}
              strokeLinecap="round"
              strokeOpacity={0.3 + normalized * 0.7}
              style={{ transition: 'all 180ms ease' }}
            />
          );
        })}
      </g>
    );
  }

  // Volume: speaker, arcs grow or fade with real level
  if (mode === 'volume') {
    const muted = level <= 0;
    const arcs = [
      { threshold: 5, d: 'M 192 164 A 18 18 0 0 1 192 196', stroke: 2.5 },
      { threshold: 35, d: 'M 203 153 A 32 32 0 0 1 203 207', stroke: 2.5 },
      { threshold: 70, d: 'M 215 141 A 47 47 0 0 1 215 219', stroke: 2.5 },
    ];

    return (
      <g filter="url(#taraGlow)">
        <path
          d="M 142 168 H 158 L 179 149 V 211 L 158 192 H 142 Z"
          fill={accent}
          fillOpacity={muted ? 0.12 : 0.24}
          stroke={accent}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {muted ? (
          <g stroke="#FF4D5A" strokeWidth="3" strokeLinecap="round">
            <line x1="194" y1="168" x2="216" y2="192" />
            <line x1="216" y1="168" x2="194" y2="192" />
          </g>
        ) : (
          arcs.map((arc, i) => {
            const active = level >= arc.threshold;
            const span = Math.max(
              0,
              Math.min(1, (level - (arc.threshold - 15)) / 30)
            );
            return (
              <path
                key={i}
                d={arc.d}
                fill="none"
                stroke={accent}
                strokeWidth={arc.stroke}
                strokeLinecap="round"
                opacity={active ? 0.45 + span * 0.55 : 0.1}
                style={{
                  transformOrigin: `${CENTER}px ${CENTER}px`,
                  transform: active ? `scale(${0.92 + span * 0.1})` : 'scale(0.86)',
                  transition: 'opacity 200ms ease, transform 220ms ease',
                }}
              />
            );
          })
        )}
      </g>
    );
  }

  // Open / Close: window zooms in or shrinks
  if (mode === 'open' || mode === 'close') {
    return (
      <g
        filter="url(#taraGlow)"
        style={{
          transformOrigin: `${CENTER}px ${CENTER}px`,
          animation: canAnimate
            ? mode === 'open'
              ? 'tara-window-open 1.8s cubic-bezier(0.16, 1, 0.3, 1) infinite'
              : 'tara-window-close 1.8s cubic-bezier(0.4, 0, 0.2, 1) infinite'
            : undefined,
        }}
      >
        <rect
          x="138"
          y="148"
          width="84"
          height="64"
          rx="4"
          fill={accent}
          fillOpacity="0.1"
          stroke={accent}
          strokeWidth="2.2"
        />
        <line
          x1="138"
          y1="164"
          x2="222"
          y2="164"
          stroke={accent}
          strokeWidth="1.5"
        />
        <circle cx="149" cy="156" r="2.2" fill={accent} />
        <circle cx="158" cy="156" r="2.2" fill={accent} fillOpacity="0.6" />
        <circle cx="167" cy="156" r="2.2" fill={accent} fillOpacity="0.35" />
        <rect
          x="149"
          y="174"
          width="36"
          height="4"
          fill={accent}
          fillOpacity="0.65"
        />
        <rect
          x="149"
          y="185"
          width="58"
          height="4"
          fill={accent}
          fillOpacity="0.35"
        />
        <rect
          x="149"
          y="196"
          width="44"
          height="4"
          fill={accent}
          fillOpacity="0.35"
        />
      </g>
    );
  }

  // Download / Install: arrow inside progress ring (determinate or indeterminate)
  if (mode === 'install') {
    const ringRadius = 46;
    const circumference = 2 * Math.PI * ringRadius;
    const offset = circumference * (1 - level / 100);

    return (
      <g filter="url(#taraGlow)">
        <circle
          cx={CENTER}
          cy={CENTER}
          r={ringRadius}
          fill="none"
          stroke={accent}
          strokeOpacity="0.18"
          strokeWidth="4.5"
        />
        {indeterminate ? (
          <g
            style={{
              transformOrigin: `${CENTER}px ${CENTER}px`,
              animation: canAnimate ? 'tara-dash-spin 1.15s linear infinite' : undefined,
            }}
          >
            <circle
              cx={CENTER}
              cy={CENTER}
              r={ringRadius}
              fill="none"
              stroke={accent}
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={`${circumference * 0.28} ${circumference * 0.72}`}
            />
          </g>
        ) : (
          <circle
            cx={CENTER}
            cy={CENTER}
            r={ringRadius}
            fill="none"
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${CENTER} ${CENTER})`}
            style={{ transition: 'stroke-dashoffset 220ms ease' }}
          />
        )}

        <g
          style={{
            transformOrigin: `${CENTER}px ${CENTER}px`,
            animation: canAnimate ? 'tara-arrow-bob 1.2s ease-in-out infinite' : undefined,
          }}
        >
          <line
            x1={CENTER}
            y1="158"
            x2={CENTER}
            y2="195"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <polyline
            points="166,182 180,196 194,182"
            fill="none"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <line
          x1="164"
          y1="204"
          x2="196"
          y2="204"
          stroke={accent}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>
    );
  }

  // Delete: file slides cleanly into Recycle Bin
  if (mode === 'delete') {
    return (
      <g filter="url(#taraGlow)">
        {/* Sliding file */}
        <g
          style={{
            transformOrigin: `${CENTER}px 148px`,
            animation: canAnimate ? 'tara-file-drop 2.2s ease-in-out infinite' : undefined,
          }}
        >
          <path
            d="M 168 124 H 186 L 194 132 V 158 H 168 Z"
            fill={accent}
            fillOpacity="0.18"
            stroke={accent}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <line x1="173" y1="138" x2="188" y2="138" stroke={accent} strokeWidth="1.5" />
          <line x1="173" y1="145" x2="185" y2="145" stroke={accent} strokeWidth="1.5" />
        </g>

        {/* Recycle bin lid */}
        <g
          style={{
            transformOrigin: '156px 175px',
            animation: canAnimate ? 'tara-bin-lid 2.2s ease-in-out infinite' : undefined,
          }}
        >
          <line
            x1="154"
            y1="175"
            x2="206"
            y2="175"
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <path
            d="M 172 175 V 168 H 188 V 175"
            fill="none"
            stroke={accent}
            strokeWidth="2.2"
          />
        </g>

        {/* Bin body */}
        <path
          d="M 160 179 L 165 218 H 195 L 200 179 Z"
          fill="#06121F"
          fillOpacity="0.92"
          stroke={accent}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        <line x1="173" y1="188" x2="174" y2="210" stroke={accent} strokeOpacity="0.7" strokeWidth="1.8" />
        <line x1="180" y1="188" x2="180" y2="210" stroke={accent} strokeOpacity="0.7" strokeWidth="1.8" />
        <line x1="187" y1="188" x2="186" y2="210" stroke={accent} strokeOpacity="0.7" strokeWidth="1.8" />
      </g>
    );
  }

  // Writing / Code: lines typing
  if (mode === 'code') {
    const lines = [
      { y: 156, w: 58, delay: '0s' },
      { y: 170, w: 46, delay: '0.25s' },
      { y: 184, w: 66, delay: '0.5s' },
      { y: 198, w: 38, delay: '0.75s' },
    ];
    return (
      <g filter="url(#taraGlow)">
        <rect
          x="138"
          y="142"
          width="84"
          height="76"
          rx="4"
          fill={accent}
          fillOpacity="0.08"
          stroke={accent}
          strokeWidth="2"
        />
        {lines.map((line, i) => (
          <line
            key={i}
            x1="148"
            y1={line.y}
            x2={148 + line.w}
            y2={line.y}
            stroke={accent}
            strokeWidth="3"
            strokeLinecap="round"
            style={{
              transformOrigin: `148px ${line.y}px`,
              animation: canAnimate
                ? `tara-type-line 2.1s ${line.delay} ease-in-out infinite`
                : undefined,
            }}
          />
        ))}
        <rect
          x="192"
          y="192"
          width="6"
          height="12"
          fill={accent}
          style={{
            animation: canAnimate ? 'tara-cursor-blink 0.9s steps(2, start) infinite' : undefined,
          }}
        />
      </g>
    );
  }

  // Search: scanning lens sweeping across target grid
  if (mode === 'search') {
    return (
      <g filter="url(#taraGlow)">
        <g stroke={accent} strokeOpacity="0.26" strokeWidth="1">
          <line x1="140" y1="158" x2="220" y2="158" />
          <line x1="140" y1="180" x2="220" y2="180" />
          <line x1="140" y1="202" x2="220" y2="202" />
          <line x1="158" y1="140" x2="158" y2="220" />
          <line x1="180" y1="140" x2="180" y2="220" />
          <line x1="202" y1="140" x2="202" y2="220" />
        </g>

        <g
          style={{
            transformOrigin: `${CENTER}px ${CENTER}px`,
            animation: canAnimate ? 'tara-lens-sweep 3.2s ease-in-out infinite' : undefined,
          }}
        >
          <circle
            cx={CENTER}
            cy={CENTER}
            r="22"
            fill={accent}
            fillOpacity="0.14"
            stroke={accent}
            strokeWidth="2.8"
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            r="6"
            fill="none"
            stroke={accent}
            strokeWidth="1.4"
          />
          <line
            x1="196"
            y1="196"
            x2="213"
            y2="213"
            stroke={accent}
            strokeWidth="3.5"
            strokeLinecap="round"
          />
        </g>
      </g>
    );
  }

  // Approval: Amber shield/alert glyph
  if (mode === 'approval') {
    return (
      <g filter="url(#taraGlow)">
        <polygon
          points="180,136 220,208 140,208"
          fill={accent}
          fillOpacity="0.14"
          stroke={accent}
          strokeWidth="2.8"
          strokeLinejoin="round"
        />
        <line
          x1="180"
          y1="158"
          x2="180"
          y2="185"
          stroke={accent}
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <circle cx="180" cy="197" r="2.8" fill={accent} />
      </g>
    );
  }

  // Done: Tick (returns to idle in 1s via controller)
  if (mode === 'done') {
    return (
      <g
        filter="url(#taraGlowSoft)"
        style={{
          transformOrigin: `${CENTER}px ${CENTER}px`,
          animation: canAnimate ? 'tara-result-pop 320ms cubic-bezier(0.16, 1, 0.3, 1) both' : undefined,
        }}
      >
        <circle
          cx={CENTER}
          cy={CENTER}
          r="46"
          fill={accent}
          fillOpacity="0.12"
          stroke={accent}
          strokeWidth="2.8"
        />
        <polyline
          points="158,182 174,198 206,162"
          fill="none"
          stroke={accent}
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    );
  }

  // Failed: Red cross (returns to idle in 1s via controller)
  return (
    <g
      filter="url(#taraGlowSoft)"
      style={{
        transformOrigin: `${CENTER}px ${CENTER}px`,
        animation: canAnimate ? 'tara-result-pop 320ms cubic-bezier(0.16, 1, 0.3, 1) both' : undefined,
      }}
    >
      <circle
        cx={CENTER}
        cy={CENTER}
        r="46"
        fill={accent}
        fillOpacity="0.12"
        stroke={accent}
        strokeWidth="2.8"
      />
      <line
        x1="160"
        y1="160"
        x2="200"
        y2="200"
        stroke={accent}
        strokeWidth="5"
        strokeLinecap="round"
      />
      <line
        x1="200"
        y1="160"
        x2="160"
        y2="200"
        stroke={accent}
        strokeWidth="5"
        strokeLinecap="round"
      />
    </g>
  );
}
