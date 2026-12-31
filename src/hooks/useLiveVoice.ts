import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientContextPayload,
  LiveEventPayload,
  ReplyLanguage,
  TaraBridge,
  UserProfile,
} from '../types/tara';

export type LiveConnectionState =
  | 'idle'
  | 'connecting'
  | 'reconnecting'
  | 'listening'
  | 'speaking';

interface UseLiveVoiceOptions {
  bridge: TaraBridge | null;
  liveModelId: string;
  liveVoiceName: string;
  language: ReplyLanguage;
  getClientContext?: () => ClientContextPayload;
  getProfile?: () => UserProfile;
  onUserTranscript: (chunk: string) => void;
  onTaraTranscript: (chunk: string) => void;
  onTurnComplete: () => void;
  onStatusMessage: (msg: string, isError?: boolean) => void;
}

function float32ToInt16Base64(float32: Float32Array): { base64: string; rms: number } {
  const int16 = new Int16Array(float32.length);
  let sumSq = 0;
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    sumSq += s * s;
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, float32.length));
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { base64: btoa(binary), rms };
}

function base64Int16ToFloat32(base64: string): { samples: Float32Array<ArrayBuffer>; rms: number } {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, 0, Math.floor(len / 2));
  const samples = new Float32Array(int16.length);
  let sumSq = 0;
  for (let i = 0; i < int16.length; i++) {
    const v = int16[i] / 0x8000;
    samples[i] = v;
    sumSq += v * v;
  }
  return { samples, rms: Math.sqrt(sumSq / Math.max(1, int16.length)) };
}

/**
 * Bidirectional Gemini Live voice engine (16 kHz PCM in / 24 kHz gapless PCM out).
 * Works cleanly in both:
 *  - Electron Desktop via typed IPC (safeStorage key stays in main process)
 *  - Browser Preview via server WebSocket proxy (/api/live)
 */
export function useLiveVoice(options: UseLiveVoiceOptions) {
  const [state, setState] = useState<LiveConnectionState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const activeRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextPlayTimeRef = useRef(0);
  const scheduledNodesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const speakingTimerRef = useRef<number | null>(null);

  const clearScheduledPlayback = useCallback(() => {
    for (const node of scheduledNodesRef.current) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-ended buffer nodes
      }
    }
    scheduledNodesRef.current.clear();
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextPlayTimeRef.current = 0;
    }
    if (speakingTimerRef.current !== null) {
      window.clearTimeout(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
  }, []);

  const stopAudioResources = useCallback(() => {
    clearScheduledPlayback();
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      sourceRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => undefined);
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => undefined);
      outputCtxRef.current = null;
    }
  }, [clearScheduledPlayback]);

  const stop = useCallback(() => {
    activeRef.current = false;
    stopAudioResources();
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    if (optionsRef.current.bridge) {
      void optionsRef.current.bridge.liveStop();
    }
    setAudioLevel(0);
    setState('idle');
  }, [stopAudioResources]);

  const playPcm24k = useCallback((base64: string) => {
    if (!activeRef.current) return;
    if (!outputCtxRef.current) {
      outputCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    }
    const ctx = outputCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const { samples, rms } = base64Int16ToFloat32(base64);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.copyToChannel(samples, 0);

    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
    node.start(startAt);
    nextPlayTimeRef.current = startAt + buffer.duration;
    scheduledNodesRef.current.add(node);

    setState('speaking');
    setAudioLevel(Math.min(1, rms * 3.8));

    node.onended = () => {
      scheduledNodesRef.current.delete(node);
      if (scheduledNodesRef.current.size === 0 && activeRef.current) {
        if (speakingTimerRef.current !== null) {
          window.clearTimeout(speakingTimerRef.current);
        }
        speakingTimerRef.current = window.setTimeout(() => {
          if (scheduledNodesRef.current.size === 0 && activeRef.current) {
            setState('listening');
            setAudioLevel(0);
          }
        }, 160);
      }
    };
  }, []);

  const handleEvent = useCallback(
    (evt: LiveEventPayload) => {
      if (evt.type === 'status') {
        setState(evt.state);
        optionsRef.current.onStatusMessage(evt.message, false);
        return;
      }
      if (evt.type === 'ready') {
        setError(null);
        setState('listening');
        optionsRef.current.onStatusMessage(
          evt.reconnected
            ? `Reconnected to ${evt.model} with conversation context kept.`
            : `Live voice active (${evt.model} · ${evt.voiceName}). Speak in English, Hindi, or Marathi.`,
          false
        );
        return;
      }
      if (evt.type === 'audio') {
        playPcm24k(evt.data);
        return;
      }
      if (evt.type === 'inputTranscript') {
        optionsRef.current.onUserTranscript(evt.text);
        return;
      }
      if (evt.type === 'outputTranscript') {
        optionsRef.current.onTaraTranscript(evt.text);
        return;
      }
      if (evt.type === 'interrupted') {
        // Immediate barge-in stop
        clearScheduledPlayback();
        if (activeRef.current) {
          setState('listening');
        }
        return;
      }
      if (evt.type === 'turnComplete') {
        optionsRef.current.onTurnComplete();
        return;
      }
      if (evt.type === 'error') {
        setError(evt.message);
        optionsRef.current.onStatusMessage(evt.message, true);
        stop();
        return;
      }
      if (evt.type === 'closed') {
        if (activeRef.current) {
          activeRef.current = false;
          stopAudioResources();
          setAudioLevel(0);
          setState('idle');
        }
      }
    },
    [clearScheduledPlayback, playPcm24k, stop, stopAudioResources]
  );

  // Subscribe to Electron IPC Live events
  useEffect(() => {
    const { bridge } = options;
    if (!bridge) return;
    return bridge.onLiveEvent((evt) => {
      handleEvent(evt);
    });
  }, [options.bridge, handleEvent]);

  const startMicPipeline = useCallback(async (sendChunk: (base64: string) => void) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    mediaStreamRef.current = stream;

    const inputCtx = new AudioContext({ sampleRate: 16000 });
    inputCtxRef.current = inputCtx;
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    outputCtxRef.current = outputCtx;
    nextPlayTimeRef.current = outputCtx.currentTime;

    const source = inputCtx.createMediaStreamSource(stream);
    const processor = inputCtx.createScriptProcessor(4096, 1, 1);
    sourceRef.current = source;
    processorRef.current = processor;

    processor.onaudioprocess = (e) => {
      if (!activeRef.current) return;
      const channel = e.inputBuffer.getChannelData(0);
      const { base64, rms } = float32ToInt16Base64(channel);
      if (scheduledNodesRef.current.size === 0) {
        setAudioLevel(Math.min(1, rms * 4.5));
      }
      sendChunk(base64);
    };

    source.connect(processor);
    processor.connect(inputCtx.destination);
  }, []);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    setError(null);
    activeRef.current = true;
    setState('connecting');

    const { bridge, liveModelId, liveVoiceName, language, getClientContext, getProfile } =
      optionsRef.current;
    const clientContext = getClientContext?.();
    const profile = getProfile?.();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const msg = 'Microphone capture is unavailable in this environment.';
      setError(msg);
      optionsRef.current.onStatusMessage(msg, true);
      activeRef.current = false;
      setState('idle');
      return;
    }

    try {
      if (bridge) {
        await startMicPipeline((base64) => {
          bridge.liveSendAudio(base64);
        });
        const res = await bridge.liveStart({
          model: liveModelId,
          voiceName: liveVoiceName,
          language,
          clientContext,
          profile,
        });
        if (!res.ok) {
          stop();
        }
        return;
      }

      // Browser Preview mode via server WebSocket proxy (/api/live)
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/api/live`);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (!activeRef.current) {
          ws.close();
          return;
        }
        ws.send(
          JSON.stringify({
            type: 'start',
            model: liveModelId,
            voiceName: liveVoiceName,
            language,
            clientContext,
            profile,
          })
        );
        try {
          await startMicPipeline((base64) => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'audio', data: base64 }));
            }
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Microphone permission denied.';
          setError(msg);
          optionsRef.current.onStatusMessage(msg, true);
          stop();
        }
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as LiveEventPayload;
          handleEvent(payload);
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (activeRef.current) {
          const msg = 'Unable to connect to Gemini Live WebSocket. Local text rules still work.';
          setError(msg);
          optionsRef.current.onStatusMessage(msg, true);
          stop();
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        if (activeRef.current) {
          activeRef.current = false;
          stopAudioResources();
          setAudioLevel(0);
          setState('idle');
        }
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not start Live voice session.';
      setError(msg);
      optionsRef.current.onStatusMessage(msg, true);
      stop();
    }
  }, [handleEvent, startMicPipeline, stop, stopAudioResources]);

  const sendTextTurn = useCallback((text: string) => {
    if (!activeRef.current) return false;
    const { bridge } = optionsRef.current;
    if (bridge) {
      bridge.liveSendText(text);
      return true;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    return () => {
      stop();
    };
  }, [stop]);

  return {
    state,
    active: state !== 'idle',
    audioLevel,
    error,
    start,
    stop,
    interrupt: clearScheduledPlayback,
    sendTextTurn,
  };
}
