import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Lock, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AgendaSection } from './components/AgendaSection';
import { OfflineBanner } from './components/OfflineBanner';
import { PersistentPlayerBar } from './components/PersistentPlayerBar';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RadialEqualizer } from './components/RadialEqualizer';
import { TerminalChat } from './components/TerminalChat';
import { STREAM_URL, useRadioStream } from './hooks/useRadioStream';

const HERO_ART = '/assets/aistudio/HANOIRADIO.AR_-_copia_14a15309.png';
const SEAL_ART = '/assets/aistudio/HANOI_2_6f22d657.png';

export default function App() {
  const stream = useRadioStream();
  const playerStageRef = useRef<HTMLElement | null>(null);
  const [showFloatingDock, setShowFloatingDock] = useState(false);
  const [adminOpen, setAdminOpen] = useState(
    () => typeof window !== 'undefined' && window.location.hash === '#admin'
  );

  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === '#admin') setAdminOpen(true);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const scrollToPlayerStage = () => {
    playerStageRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  };

  // Smoothly auto-center the single round play button on load
  useEffect(() => {
    if (window.location.hash && window.location.hash !== '#inicio') return;
    const raf = window.requestAnimationFrame(() => {
      playerStageRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  // Toggle compact bottom bar only when the central button leaves viewport
  useEffect(() => {
    const target = playerStageRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') {
      setShowFloatingDock(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setShowFloatingDock(!entry.isIntersecting);
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen bg-black text-[#E6E2D8] pb-20">
      <OfflineBanner />

      <main>
        {/* Central Round Play Button Broadcast Stage */}
        <section
          id="inicio"
          ref={playerStageRef}
          aria-label="Reproductor en vivo"
          className="snap-stage relative overflow-hidden border-b border-[#242424] bg-black"
        >
          {/* Uploaded violet brick / HanoiRadio backdrop (darkened for contrast, no GPU blur) */}
          <div className="pointer-events-none absolute inset-0" aria-hidden="true">
            <img
              src={HERO_ART}
              alt=""
              decoding="async"
              className="h-full w-full object-cover object-center opacity-25"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/85 via-black/55 to-black" />
          </div>

          <div className="relative mx-auto flex min-h-[100svh] max-w-[1440px] flex-col items-center justify-center px-4 py-12 text-center md:px-8">
            <h1 className="font-display text-[clamp(4.4rem,13vw,10rem)] font-bold uppercase leading-[0.86] tracking-tight text-[#00FF87] text-balance">
              Hanoi Radio
            </h1>

            {/* THE ONLY CIRCULAR ELEMENT — Large Central Play/Pause Button with Real-Time Radial Equalizer */}
            <div className="relative mt-6 flex h-[300px] w-[300px] sm:h-[340px] sm:w-[340px] md:h-[380px] md:w-[380px] items-center justify-center">
              <RadialEqualizer
                analyserRef={stream.analyserRef}
                status={stream.status}
              />

              <div className="relative z-10 rounded-full p-[3px] hr-dial-ring">
                <button
                  type="button"
                  onClick={stream.togglePlay}
                  aria-label={
                    stream.isPlaying
                      ? 'Pausar Hanoi Radio'
                      : 'Reproducir Hanoi Radio en vivo'
                  }
                  aria-pressed={stream.isPlaying}
                  className="flex h-44 w-44 md:h-52 md:w-52 flex-col items-center justify-center gap-2 rounded-full bg-[#0C0C0C] text-[#E6E2D8] transition-transform duration-150 hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                >
                  <span className="flex h-16 w-16 md:h-20 md:w-20 items-center justify-center rounded-full border border-[#242424] bg-black">
                    {stream.status === 'live' || stream.status === 'connecting' ? (
                      <Pause
                        className="h-8 w-8 md:h-9 md:w-9 fill-[#FF0055] text-[#FF0055]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Play
                        className="h-8 w-8 md:h-9 md:w-9 fill-[#FF0055] text-[#FF0055] ml-1"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#E6E2D8]">
                    {stream.status === 'live'
                      ? 'Pausar'
                      : stream.status === 'connecting'
                        ? 'Conectando'
                        : 'Escuchar'}
                  </span>
                </button>
              </div>
            </div>

            {/* Sharp 0px inline volume control directly under the dial */}
            <div className="mt-2 flex items-center gap-3 border border-[#242424] bg-[#0C0C0C] px-3 py-2">
              <button
                type="button"
                onClick={stream.toggleMute}
                aria-label={
                  stream.isMuted || stream.volume === 0
                    ? 'Activar sonido'
                    : 'Silenciar radio'
                }
                aria-pressed={stream.isMuted || stream.volume === 0}
                className="flex h-8 w-8 items-center justify-center border border-[#242424] bg-black text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
              >
                {stream.isMuted || stream.volume === 0 ? (
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={stream.isMuted ? 0 : stream.volume}
                onChange={(e) => stream.setVolume(Number(e.target.value))}
                aria-label="Volumen de la radio"
                className="hr-slider w-36 sm:w-44"
              />
              <span className="w-9 text-right font-mono text-[11px] text-[#8A8A8A] tabular-nums">
                {Math.round((stream.isMuted ? 0 : stream.volume) * 100)}%
              </span>
            </div>

            {stream.blockedByBrowser && (
              <p className="mt-6 border border-[#FF0055] bg-[#0C0C0C] px-4 py-1.5 font-mono text-xs text-[#FF0055]">
                Tocá el dial central para iniciar el audio.
              </p>
            )}

            {stream.errorMessage && (
              <p
                role="status"
                className="mt-6 border border-[#FF0055] bg-[#0C0C0C] px-4 py-1.5 font-mono text-xs text-[#E6E2D8]"
              >
                {stream.errorMessage}
              </p>
            )}
          </div>
        </section>

        {/* Single Horizontal Carousel of Gigs (Name, Date, Address, Price) */}
        <AgendaSection />

        {/* On-Demand Terminal Chat */}
        <TerminalChat />
      </main>

      {/* Quiet Footer with THE SINGLE privacy mention and uploaded Hanoi Radio seal */}
      <footer className="border-t border-[#242424] bg-[#0C0C0C]">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5 px-4 py-8 md:flex-row md:items-center md:justify-between md:px-8">
          <div className="flex items-center gap-4">
            <img
              src={SEAL_ART}
              alt="Sello Hanoi Radio la radio de las alcantarillas"
              loading="lazy"
              decoding="async"
              className="h-12 w-auto bg-[#E6E2D8] p-1 border border-[#242424]"
            />
            <p className="font-mono text-xs text-[#8A8A8A]">
              Mantenemos tu privacidad: sin registro, cookies ni rastreadores.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="inline-flex items-center gap-1.5 font-mono text-xs text-[#8A8A8A] hover:text-[#FF0055] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3 h-3" aria-hidden="true" />
              <span>Editor</span>
            </button>
            <a
              href={STREAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-[#E6E2D8] hover:text-[#FF0055] transition-colors whitespace-nowrap shrink-0"
            >
              <span>Zeno.FM</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </footer>

      {showFloatingDock && (
        <PersistentPlayerBar
          stream={stream}
          onJumpToPlayer={scrollToPlayerStage}
        />
      )}

      <AdminPanel
        open={adminOpen}
        onClose={() => {
          setAdminOpen(false);
          if (window.location.hash === '#admin') {
            window.history.replaceState(null, '', window.location.pathname);
          }
        }}
      />
    </div>
  );
}
