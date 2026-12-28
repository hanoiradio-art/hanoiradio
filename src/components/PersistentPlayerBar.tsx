import { ArrowUp, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import type { RadioStreamState } from '../hooks/useRadioStream';

interface PersistentPlayerBarProps {
  stream: RadioStreamState;
  onJumpToPlayer: () => void;
}

export function PersistentPlayerBar({
  stream,
  onJumpToPlayer,
}: PersistentPlayerBarProps) {
  const {
    status,
    volume,
    isMuted,
    errorMessage,
    retryNow,
    setVolume,
    toggleMute,
  } = stream;

  const statusMeta = {
    live: { label: 'EN VIVO', tone: 'text-[#FF0055]' },
    connecting: { label: 'CONECTANDO', tone: 'text-[#A855F7]' },
    paused: { label: 'PAUSADO', tone: 'text-[#8A8A8A]' },
    error: { label: 'SIN SEÑAL', tone: 'text-[#FF0055]' },
    offline: { label: 'SIN RED', tone: 'text-[#8A8A8A]' },
  }[status];

  const effectiveVolume = isMuted ? 0 : volume;

  return (
    <aside
      aria-label="Estado y volumen de Hanoi Radio"
      className="fixed bottom-0 left-0 right-0 z-40 rounded-none border-t border-[#242424] bg-[#0C0C0C] pb-safe"
    >
      {errorMessage && (
        <div
          role="status"
          aria-live="polite"
          className="border-b border-[#242424] bg-black px-4 py-1.5 flex items-center justify-between gap-4 text-[11px] font-mono text-[#E6E2D8]"
        >
          <span className="truncate">{errorMessage}</span>
          {(status === 'error' || status === 'offline') && (
            <button
              type="button"
              onClick={retryNow}
              className="inline-flex items-center gap-1.5 text-[#FF0055] hover:text-[#E6E2D8] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              <span>Reintentar</span>
            </button>
          )}
        </div>
      )}

      <div className="mx-auto flex h-[54px] max-w-[1440px] items-center justify-between gap-3 px-4 md:px-8">
        <button
          type="button"
          onClick={onJumpToPlayer}
          className="flex min-w-0 items-center gap-3 text-left group cursor-pointer"
          aria-label="Volver al dial central"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none border border-[#242424] bg-black text-[#E6E2D8] group-hover:border-[#FF0055] group-hover:text-[#FF0055] transition-colors">
            <ArrowUp className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="font-display text-lg font-bold uppercase tracking-wide text-[#E6E2D8] whitespace-nowrap">
            Hanoi Radio
          </span>
          <span className={`font-mono text-[11px] tracking-wider whitespace-nowrap ${statusMeta.tone}`}>
            {statusMeta.label}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted || volume === 0 ? 'Activar sonido' : 'Silenciar radio'}
            aria-pressed={isMuted || volume === 0}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-none border border-[#242424] bg-black text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <div className="hidden sm:flex items-center gap-2 w-28">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volumen"
              className="hr-slider w-full"
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
