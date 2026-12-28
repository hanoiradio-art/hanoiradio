import { useEffect, useRef, type MutableRefObject } from 'react';
import type { StreamStatus } from '../types';

interface RadialEqualizerProps {
  analyserRef: MutableRefObject<AnalyserNode | null>;
  status: StreamStatus;
}

const BAR_COUNT = 72;

export function RadialEqualizer({ analyserRef, status }: RadialEqualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId: number | null = null;
    let freqData = new Uint8Array(128);
    let waveData = new Uint8Array(128);
    const smoothed = new Float32Array(BAR_COUNT);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = Math.max(240, Math.round(rect.width));
      canvas.width = size * dpr;
      canvas.height = size * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const size = Math.max(240, rect.width);
      const cx = size / 2;
      const cy = size / 2;
      // Leave clean margin around the circular play button
      const baseRadius = size * 0.345;
      const maxBarLen = size * 0.135;

      ctx.clearRect(0, 0, size, size);

      const analyser = analyserRef.current;
      const isLive = status === 'live' && analyser !== null;

      if (isLive) {
        if (freqData.length !== analyser.frequencyBinCount) {
          freqData = new Uint8Array(analyser.frequencyBinCount);
          waveData = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(waveData);
      }

      // Draw subtle circular time-domain waveform ring when live
      ctx.beginPath();
      for (let i = 0; i <= BAR_COUNT; i++) {
        const idx = i % BAR_COUNT;
        const angle = (idx / BAR_COUNT) * Math.PI * 2 - Math.PI / 2;
        const waveSample = isLive
          ? (waveData[Math.floor((idx / BAR_COUNT) * waveData.length)] - 128) / 128
          : 0;
        const r = baseRadius - 6 + waveSample * 10;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isLive ? 'rgba(0, 255, 135, 0.5)' : 'rgba(36, 36, 36, 0.7)';
      ctx.lineWidth = isLive ? 1.5 : 1;
      ctx.stroke();

      // Draw sharp brutalist radial frequency bars
      for (let i = 0; i < BAR_COUNT; i++) {
        const angle = (i / BAR_COUNT) * Math.PI * 2 - Math.PI / 2;
        // Mirror lower/mid bins around the circle for balanced post-punk symmetry
        const sym = i < BAR_COUNT / 2 ? i : BAR_COUNT - 1 - i;
        const binIndex = Math.min(
          freqData.length - 1,
          Math.floor((sym / (BAR_COUNT / 2)) * (freqData.length * 0.72))
        );
        const raw = isLive ? freqData[binIndex] / 255 : 0;
        smoothed[i] = smoothed[i] + (raw - smoothed[i]) * (isLive ? 0.35 : 0.14);

        const amp = smoothed[i];
        const barLen = 4 + amp * maxBarLen;
        const x0 = cx + Math.cos(angle) * baseRadius;
        const y0 = cy + Math.sin(angle) * baseRadius;
        const x1 = cx + Math.cos(angle) * (baseRadius + barLen);
        const y1 = cy + Math.sin(angle) * (baseRadius + barLen);

        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineWidth = size > 340 ? 2.5 : 2;
        if (!isLive) {
          ctx.strokeStyle = 'rgba(36, 36, 36, 0.9)';
        } else if (amp > 0.68) {
          ctx.strokeStyle = '#00FF87';
        } else if (amp > 0.4) {
          ctx.strokeStyle = '#A855F7';
        } else {
          ctx.strokeStyle = '#FF0055';
        }
        ctx.stroke();
      }

      if (
        status === 'live' &&
        !prefersReduced &&
        document.visibilityState === 'visible'
      ) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const startOrStop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      drawFrame();
    };

    startOrStop();
    document.addEventListener('visibilitychange', startOrStop);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', startOrStop);
    };
  }, [analyserRef, status]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
