import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { StreamStatus } from '../types';

export const STREAM_URL = 'https://stream.zeno.fm/hkvjd6xjst5uv';
const MAX_BACKOFF_MS = 30_000;
const BASE_BACKOFF_MS = 1_500;
const MAX_RETRIES = 6;

export interface RadioStreamState {
  status: StreamStatus;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  retryAttempt: number;
  nextRetryInSec: number;
  blockedByBrowser: boolean;
  errorMessage: string | null;
  analyserRef: MutableRefObject<AnalyserNode | null>;
  togglePlay: () => void;
  retryNow: () => void;
  setVolume: (next: number) => void;
  toggleMute: () => void;
}

export function useRadioStream(): RadioStreamState {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const wantPlayingRef = useRef(false);
  const retryTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const autoStartAttemptedRef = useRef(false);

  const [status, setStatus] = useState<StreamStatus>('paused');
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [nextRetryInSec, setNextRetryInSec] = useState(0);
  const [blockedByBrowser, setBlockedByBrowser] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const volumeRef = useRef(volume);
  const mutedRef = useRef(isMuted);
  volumeRef.current = volume;
  mutedRef.current = isMuted;

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setNextRetryInSec(0);
  }, []);

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'none';
    audio.setAttribute('playsinline', 'true');
    audio.volume = volumeRef.current;
    audio.muted = mutedRef.current;
    audioRef.current = audio;
    return audio;
  }, []);

  const ensureWebAudio = useCallback(() => {
    const audio = ensureAudio();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!audioCtxRef.current) {
        const ctx = new AudioCtx();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.78;
        const gain = ctx.createGain();
        gain.gain.value = mutedRef.current ? 0 : volumeRef.current;

        const source = ctx.createMediaElementSource(audio);
        source.connect(analyser);
        analyser.connect(gain);
        gain.connect(ctx.destination);

        // Let GainNode handle smooth volume when Web Audio graph is connected
        audio.volume = 1;

        audioCtxRef.current = ctx;
        sourceNodeRef.current = source;
        analyserRef.current = analyser;
        gainNodeRef.current = gain;
      }

      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => undefined);
      }
    } catch {
      // Fallback safely to plain HTML5 audio if Web Audio graph is unavailable
    }
  }, [ensureAudio]);

  const scheduleReconnect = useCallback(() => {
    if (!wantPlayingRef.current) return;
    clearTimers();

    if (!navigator.onLine) {
      setStatus('offline');
      setErrorMessage('Sin conexión de red. Reconectando cuando vuelva la señal.');
      return;
    }

    if (retryAttemptRef.current >= MAX_RETRIES) {
      setStatus('error');
      setErrorMessage('No se pudo conectar con la señal de Zeno.FM. Podés reintentar manualmente.');
      return;
    }

    const attempt = retryAttemptRef.current + 1;
    retryAttemptRef.current = attempt;
    setRetryAttempt(attempt);

    const delayMs = Math.min(BASE_BACKOFF_MS * Math.pow(2, attempt - 1), MAX_BACKOFF_MS);
    const delaySec = Math.ceil(delayMs / 1000);
    setStatus('error');
    setErrorMessage(`Señal interrumpida. Reintento ${attempt}/${MAX_RETRIES} en ${delaySec}s.`);
    setNextRetryInSec(delaySec);

    let remaining = delaySec;
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setNextRetryInSec(remaining);
        setErrorMessage(`Señal interrumpida. Reintento ${attempt}/${MAX_RETRIES} en ${remaining}s.`);
      } else if (countdownTimerRef.current !== null) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setNextRetryInSec(0);
      }
    }, 1000);

    retryTimerRef.current = window.setTimeout(() => {
      if (wantPlayingRef.current) {
        void startPlayback(true);
      }
    }, delayMs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearTimers]);

  const startPlayback = useCallback(
    async (isReconnect = false) => {
      clearTimers();
      if (!navigator.onLine) {
        setStatus('offline');
        setErrorMessage('Sin conexión a internet. Esperando señal para reanudar.');
        return;
      }

      const audio = ensureAudio();
      wantPlayingRef.current = true;
      setBlockedByBrowser(false);
      setErrorMessage(null);
      setStatus('connecting');

      try {
        ensureWebAudio();
        const src = isReconnect ? `${STREAM_URL}?t=${Date.now()}` : STREAM_URL;
        if (audio.src !== src) {
          audio.src = src;
          audio.load();
        }
        await audio.play();
        if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
          await audioCtxRef.current.resume().catch(() => undefined);
        }
      } catch (err) {
        if (!wantPlayingRef.current) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError') {
          setBlockedByBrowser(true);
          setStatus('paused');
          wantPlayingRef.current = false;
          return;
        }
        if (name === 'AbortError') {
          return;
        }
        scheduleReconnect();
      }
    },
    [clearTimers, ensureAudio, ensureWebAudio, scheduleReconnect]
  );

  const pausePlayback = useCallback(() => {
    wantPlayingRef.current = false;
    clearTimers();
    retryAttemptRef.current = 0;
    setRetryAttempt(0);
    setBlockedByBrowser(false);
    setErrorMessage(null);
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setStatus('paused');
  }, [clearTimers]);

  // Wire audio element events once
  useEffect(() => {
    const audio = ensureAudio();

    const onPlaying = () => {
      clearTimers();
      retryAttemptRef.current = 0;
      setRetryAttempt(0);
      setBlockedByBrowser(false);
      setErrorMessage(null);
      setStatus('live');
    };

    const onWaiting = () => {
      if (wantPlayingRef.current) setStatus('connecting');
    };

    const onPause = () => {
      if (!wantPlayingRef.current) setStatus('paused');
    };

    const onError = () => {
      if (wantPlayingRef.current) scheduleReconnect();
    };

    const onStalled = () => {
      if (wantPlayingRef.current) setStatus('connecting');
    };

    const onEnded = () => {
      if (wantPlayingRef.current) scheduleReconnect();
    };

    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);
    audio.addEventListener('stalled', onStalled);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('stalled', onStalled);
      audio.removeEventListener('ended', onEnded);
    };
  }, [clearTimers, ensureAudio, scheduleReconnect]);

  // Media Session API: background & lock-screen playback controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: 'Hanoi Radio',
        artist: 'En vivo · Rosario, AR',
        album: 'La radio de las alcantarillas',
        artwork: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
        ],
      });
      ms.setActionHandler('play', () => {
        retryAttemptRef.current = 0;
        setRetryAttempt(0);
        void startPlayback(false);
      });
      ms.setActionHandler('pause', () => pausePlayback());
      ms.setActionHandler('stop', () => pausePlayback());
    } catch {
      // Ignore unsupported MediaSession implementations
    }

    return () => {
      try {
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('stop', null);
      } catch {
        // Ignore
      }
    };
  }, [pausePlayback, startPlayback]);

  // Sync lock-screen playback state
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState =
        status === 'live' || status === 'connecting' ? 'playing' : 'paused';
    } catch {
      // Ignore
    }
  }, [status]);

  // Auto-start playback when entering the site
  useEffect(() => {
    if (autoStartAttemptedRef.current) return;
    autoStartAttemptedRef.current = true;
    void startPlayback(false);
  }, [startPlayback]);

  // If browser blocked initial autoplay, start on the very first interaction
  useEffect(() => {
    if (!blockedByBrowser) return;
    const resumeOnGesture = () => {
      if (!wantPlayingRef.current) {
        retryAttemptRef.current = 0;
        setRetryAttempt(0);
        void startPlayback(false);
      }
    };
    window.addEventListener('pointerdown', resumeOnGesture, { once: true });
    window.addEventListener('touchstart', resumeOnGesture, { once: true, passive: true });
    window.addEventListener('keydown', resumeOnGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', resumeOnGesture);
      window.removeEventListener('touchstart', resumeOnGesture);
      window.removeEventListener('keydown', resumeOnGesture);
    };
  }, [blockedByBrowser, startPlayback]);

  // Respond to network changes cleanly
  useEffect(() => {
    const handleOnline = () => {
      if (wantPlayingRef.current) {
        retryAttemptRef.current = 0;
        setRetryAttempt(0);
        void startPlayback(true);
      } else if (status === 'offline') {
        setStatus('paused');
        setErrorMessage(null);
      }
    };

    const handleOffline = () => {
      clearTimers();
      if (wantPlayingRef.current) {
        setStatus('offline');
        setErrorMessage('Sin conexión. La radio se reanudará automáticamente al volver la red.');
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [clearTimers, startPlayback, status]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      }
      if (sourceNodeRef.current) {
        try {
          sourceNodeRef.current.disconnect();
        } catch {
          // Ignore
        }
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close().catch(() => undefined);
      }
    };
  }, [clearTimers]);

  const applyGain = useCallback((nextVolume: number, nextMuted: boolean) => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = nextMuted ? 0 : nextVolume;
    } else if (audioRef.current) {
      audioRef.current.volume = nextVolume;
      audioRef.current.muted = nextMuted;
    }
  }, []);

  const togglePlay = useCallback(() => {
    if (wantPlayingRef.current && (status === 'live' || status === 'connecting')) {
      pausePlayback();
    } else {
      retryAttemptRef.current = 0;
      setRetryAttempt(0);
      void startPlayback(false);
    }
  }, [pausePlayback, startPlayback, status]);

  const retryNow = useCallback(() => {
    retryAttemptRef.current = 0;
    setRetryAttempt(0);
    void startPlayback(true);
  }, [startPlayback]);

  const setVolume = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(1, next));
      setVolumeState(clamped);
      const nextMuted = clamped === 0 ? mutedRef.current : false;
      if (clamped > 0 && mutedRef.current) {
        setIsMuted(false);
      }
      applyGain(clamped, nextMuted);
    },
    [applyGain]
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      applyGain(volumeRef.current, next);
      return next;
    });
  }, [applyGain]);

  return {
    status,
    isPlaying: status === 'live' || status === 'connecting',
    volume,
    isMuted,
    retryAttempt,
    nextRetryInSec,
    blockedByBrowser,
    errorMessage,
    analyserRef,
    togglePlay,
    retryNow,
    setVolume,
    toggleMute,
  };
}
