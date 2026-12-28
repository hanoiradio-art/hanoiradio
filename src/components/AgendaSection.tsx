import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { GigEvent } from '../types';

const OFFLINE_CACHE_KEY = 'hr_agenda_snapshot_v1';

function readCachedAgenda(): GigEvent[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GigEvent[]) : [];
  } catch {
    return [];
  }
}

function writeCachedAgenda(events: GigEvent[]) {
  try {
    window.localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(events));
  } catch {
    // Ignore storage quota / strict private mode
  }
}

export function AgendaSection() {
  const [events, setEvents] = useState<GigEvent[]>(() => readCachedAgenda());
  const [error, setError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;

    const applyEvents = (next: GigEvent[]) => {
      if (!active || !Array.isArray(next)) return;
      setEvents(next);
      setError(null);
      writeCachedAgenda(next);
    };

    // Fast initial fetch (always fresh, never stale-cached)
    fetch('/api/agenda', { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('err');
        return res.json() as Promise<{ events: GigEvent[] }>;
      })
      .then((data) => applyEvents(data.events))
      .catch(() => {
        if (active && readCachedAgenda().length === 0) {
          setError('No se pudo cargar la cartelera.');
        }
      });

    // Real-time SSE push so hourly flyer changes appear instantly on all listeners
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/agenda/stream');
      es.addEventListener('agenda', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent<string>).data) as {
            events: GigEvent[];
          };
          applyEvents(payload.events);
        } catch {
          // Ignore malformed event
        }
      });
    }

    return () => {
      active = false;
      es?.close();
    };
  }, []);

  const scrollByCard = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(280, Math.floor(el.clientWidth * 0.8));
    el.scrollBy({ left: dir * step, behavior: 'smooth' });
  };

  return (
    <section
      id="agenda"
      aria-labelledby="agenda-heading"
      className="border-t border-[#242424] bg-black"
    >
      <div className="mx-auto max-w-[1440px] px-4 py-14 md:px-8 md:py-16">
        <div className="flex items-end justify-between gap-4 border-b border-[#242424] pb-5">
          <h2
            id="agenda-heading"
            className="font-display text-3xl md:text-5xl font-bold uppercase leading-none tracking-tight text-[#E6E2D8]"
          >
            Recitales
          </h2>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollByCard(-1)}
              aria-label="Recital anterior"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-none border border-[#242424] bg-[#0C0C0C] text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollByCard(1)}
              aria-label="Siguiente recital"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-none border border-[#242424] bg-[#0C0C0C] text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {error && events.length === 0 && (
          <p className="mt-6 font-mono text-xs text-[#FF0055]">{error}</p>
        )}

        {events.length > 0 && (
          <div
            ref={trackRef}
            className="no-scrollbar mt-6 flex gap-4 overflow-x-auto snap-x snap-mandatory pb-2"
          >
            {events.map((gig) => {
              const showImg = gig.flyerUrl && !failedImages[gig.id];
              return (
                <article
                  key={gig.id}
                  className="snap-start flex w-[280px] sm:w-[320px] shrink-0 flex-col rounded-none border border-[#242424] bg-[#0C0C0C]"
                >
                  <div className="aspect-[4/5] w-full overflow-hidden border-b border-[#242424] bg-black">
                    {showImg ? (
                      <img
                        src={gig.flyerUrl!}
                        alt={gig.flyerAlt}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [gig.id]: true }))
                        }
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center p-6 text-center font-display text-3xl font-bold uppercase text-[#E6E2D8]">
                        {gig.title}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <h3 className="font-display text-2xl font-bold uppercase leading-tight text-[#E6E2D8]">
                      {gig.title}
                    </h3>

                    <dl className="space-y-1.5 border-t border-[#242424] pt-3 font-mono text-xs tabular-nums">
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[#8A8A8A]">Fecha</dt>
                        <dd className="text-[#FF0055] text-right">
                          {gig.dayLabel} · {gig.time}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[#8A8A8A]">Dirección</dt>
                        <dd className="text-[#E6E2D8] text-right truncate">
                          {gig.address}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <dt className="text-[#8A8A8A]">Precio</dt>
                        <dd className="text-[#E6E2D8] text-right">{gig.price}</dd>
                      </div>
                    </dl>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
