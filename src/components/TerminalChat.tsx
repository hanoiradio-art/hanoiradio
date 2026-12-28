import { useEffect, useMemo, useRef, useState } from 'react';
import { Power, Send, Trash2, VolumeX } from 'lucide-react';
import { useCommunityChat } from '../hooks/useCommunityChat';

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(new Date(iso));
  } catch {
    return '--:--';
  }
}

export function TerminalChat() {
  const chat = useCommunityChat();
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);

  const visibleMessages = useMemo(() => {
    return chat.messages.filter((m) => {
      if (m.kind === 'system') return true;
      return !chat.mutedAliases.includes(m.alias.trim().toLowerCase());
    });
  }, [chat.messages, chat.mutedAliases]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [visibleMessages.length]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || chat.isSending || chat.cooldownSec > 0) return;
    const ok = await chat.sendMessage(draft);
    if (ok) setDraft('');
  };

  const stateMeta = {
    disconnected: { text: 'DESCONECTADO', color: 'text-[#8A8A8A]' },
    connecting: { text: 'CONECTANDO', color: 'text-[#A855F7]' },
    connected: { text: 'CONECTADO', color: 'text-[#00FF87]' },
    reconnecting: { text: 'RECONECTANDO', color: 'text-[#FF0055]' },
    error: { text: 'ERROR', color: 'text-[#FF0055]' },
  }[chat.connectionState];

  const isOnline = chat.connectionState === 'connected';
  const isActive =
    chat.connectionState === 'connected' ||
    chat.connectionState === 'connecting' ||
    chat.connectionState === 'reconnecting';

  return (
    <section
      id="terminal"
      aria-labelledby="terminal-heading"
      className="border-t border-[#242424] bg-black"
    >
      <div className="mx-auto max-w-[1440px] px-4 py-14 md:px-8 md:py-16">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#242424] pb-5">
          <div className="flex items-baseline gap-4">
            <h2
              id="terminal-heading"
              className="font-display text-3xl md:text-5xl font-bold uppercase leading-none tracking-tight text-[#E6E2D8]"
            >
              Terminal
            </h2>
            <span className={`font-mono text-[11px] uppercase ${stateMeta.color}`}>
              {stateMeta.text}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              id="hr-alias-input"
              type="text"
              value={chat.alias}
              onChange={(e) => chat.setAlias(e.target.value)}
              maxLength={20}
              placeholder="Alias opcional"
              aria-label="Alias opcional"
              autoComplete="off"
              spellCheck={false}
              className="min-h-[40px] w-36 rounded-none border border-[#242424] bg-[#0C0C0C] px-3 font-mono text-xs text-[#E6E2D8] placeholder:text-[#8A8A8A]/70 focus:border-[#FF0055] focus:outline-none"
            />
            {!isActive ? (
              <button
                type="button"
                onClick={chat.connect}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-none border border-[#FF0055] bg-[#FF0055] px-4 font-mono text-xs uppercase tracking-wider text-[#E6E2D8] hover:bg-[#d90048] transition-colors cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Conectar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={chat.disconnect}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-none border border-[#242424] bg-[#0C0C0C] px-4 font-mono text-xs uppercase tracking-wider text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Desconectar</span>
              </button>
            )}
            <button
              type="button"
              onClick={chat.clearBuffer}
              aria-label="Limpiar mensajes"
              title="Limpiar mensajes"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-none border border-[#242424] bg-[#0C0C0C] text-[#8A8A8A] hover:border-[#E6E2D8] hover:text-[#E6E2D8] transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="mt-6 rounded-none border border-[#242424] bg-[#0C0C0C]">
          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            className="h-[260px] md:h-[300px] overflow-y-auto p-4 space-y-2.5 font-mono text-xs leading-relaxed"
          >
            {chat.connectionState === 'disconnected' && visibleMessages.length === 0 ? (
              <p className="text-[#8A8A8A]">
                Canal en espera. Pulsá <span className="text-[#E6E2D8]">Conectar</span> para entrar.
              </p>
            ) : (
              <>
                {visibleMessages.map((msg) => {
                  const isSelf = msg.senderId === chat.senderId;
                  const isSystem = msg.kind === 'system';
                  return (
                    <div
                      key={msg.id}
                      className="flex items-start justify-between gap-3 border-b border-[#242424]/40 pb-2 last:border-b-0"
                    >
                      <div className="min-w-0 break-words">
                        <span className="text-[#8A8A8A] tabular-nums mr-2">
                          {formatTimestamp(msg.timestamp)}
                        </span>
                        <span
                          className={`mr-2 font-medium ${
                            isSystem
                              ? 'text-[#8A8A8A]'
                              : isSelf
                                ? 'text-[#FF0055]'
                                : 'text-[#E6E2D8]'
                          }`}
                        >
                          {msg.alias}:
                        </span>
                        <span className={isSystem ? 'text-[#8A8A8A]' : 'text-[#E6E2D8]'}>
                          {msg.text}
                        </span>
                      </div>
                      {!isSystem && !isSelf && (
                        <button
                          type="button"
                          onClick={() => chat.toggleMuteAlias(msg.alias)}
                          aria-label={`Silenciar ${msg.alias}`}
                          className="shrink-0 p-1 text-[#8A8A8A] hover:text-[#FF0055] cursor-pointer"
                        >
                          <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
                <div ref={endRef} />
              </>
            )}
          </div>

          {chat.mutedAliases.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#242424] bg-black px-4 py-2 font-mono text-[11px] text-[#8A8A8A]">
              <span>Silenciados:</span>
              {chat.mutedAliases.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => chat.toggleMuteAlias(m)}
                  className="border border-[#242424] px-2 py-0.5 text-[#E6E2D8] hover:border-[#FF0055] cursor-pointer"
                >
                  {m} ×
                </button>
              ))}
            </div>
          )}

          {chat.notice && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 border-t border-[#242424] bg-black px-4 py-2 font-mono text-[11px] text-[#FF0055]"
            >
              <span>{chat.notice}</span>
              <button
                type="button"
                onClick={chat.clearNotice}
                className="text-[#8A8A8A] hover:text-[#E6E2D8] cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex flex-col gap-2 border-t border-[#242424] bg-black p-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={chat.maxLength}
              disabled={!isOnline || chat.isSending}
              placeholder={
                isOnline ? 'Mensaje en texto plano...' : 'Conectate para escribir...'
              }
              aria-label="Mensaje para el terminal"
              className="min-h-[42px] flex-1 rounded-none border border-[#242424] bg-[#0C0C0C] px-3 font-mono text-xs text-[#E6E2D8] placeholder:text-[#8A8A8A]/70 disabled:opacity-50 focus:border-[#FF0055] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isOnline || chat.isSending || chat.cooldownSec > 0 || !draft.trim()}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-none border border-[#E6E2D8] bg-[#E6E2D8] px-5 font-mono text-xs font-medium uppercase tracking-wider text-black hover:border-[#FF0055] hover:bg-[#FF0055] hover:text-[#E6E2D8] disabled:border-[#242424] disabled:bg-[#0C0C0C] disabled:text-[#8A8A8A] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed tabular-nums"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{chat.cooldownSec > 0 ? `${chat.cooldownSec}s` : 'Enviar'}</span>
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
