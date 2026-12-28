import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatConnectionState, ChatMessage } from '../types';

const MAX_LOCAL_BUFFER = 60;
const SESSION_SENDER_KEY = 'hr_ephemeral_sender_id';
const SESSION_ALIAS_KEY = 'hr_ephemeral_alias';
const BASE_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 20000;

function generateEphemeralId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function getOrCreateEphemeralId(): string {
  try {
    const existing = window.sessionStorage.getItem(SESSION_SENDER_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = generateEphemeralId();
    window.sessionStorage.setItem(SESSION_SENDER_KEY, created);
    return created;
  } catch {
    return generateEphemeralId();
  }
}

function readStoredAlias(): string {
  try {
    return window.sessionStorage.getItem(SESSION_ALIAS_KEY) ?? '';
  } catch {
    return '';
  }
}

function writeStoredAlias(alias: string) {
  try {
    if (alias) {
      window.sessionStorage.setItem(SESSION_ALIAS_KEY, alias);
    } else {
      window.sessionStorage.removeItem(SESSION_ALIAS_KEY);
    }
  } catch {
    // Ignore storage unavailability (strict private browsing)
  }
}

export interface CommunityChatHook {
  senderId: string;
  alias: string;
  setAlias: (val: string) => void;
  connectionState: ChatConnectionState;
  messages: ChatMessage[];
  onlineCount: number;
  maxLength: number;
  cooldownSec: number;
  isSending: boolean;
  notice: string | null;
  mutedAliases: string[];
  connect: () => void;
  disconnect: () => void;
  sendMessage: (text: string) => Promise<boolean>;
  toggleMuteAlias: (targetAlias: string) => void;
  clearBuffer: () => void;
  clearNotice: () => void;
}

export function useCommunityChat(): CommunityChatHook {
  const [senderId] = useState<string>(() => getOrCreateEphemeralId());
  const [alias, setAliasState] = useState<string>(() => readStoredAlias());
  const [connectionState, setConnectionState] = useState<ChatConnectionState>('disconnected');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [maxLength, setMaxLength] = useState(280);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [mutedAliases, setMutedAliases] = useState<string[]>([]);

  const eventSourceRef = useRef<EventSource | null>(null);
  const wantConnectedRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const aliasRef = useRef(alias);
  aliasRef.current = alias;

  const setAlias = useCallback((val: string) => {
    const cleaned = val
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
      .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ_\- ]/g, '')
      .slice(0, 20);
    setAliasState(cleaned);
    writeStoredAlias(cleaned);
  }, []);

  // Live cooldown countdown timer
  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setCooldownSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSec(rem);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [cooldownUntil]);

  const closeStream = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  const openStream = useCallback(() => {
    closeStream();
    if (!wantConnectedRef.current) return;

    const params = new URLSearchParams({
      senderId,
      alias: aliasRef.current.trim(),
    });

    const isRetry = reconnectAttemptRef.current > 0;
    setConnectionState(isRetry ? 'reconnecting' : 'connecting');

    const es = new EventSource(`/api/chat/stream?${params.toString()}`);
    eventSourceRef.current = es;

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent<string>).data) as {
          messages: ChatMessage[];
          online: number;
          maxLength?: number;
        };
        reconnectAttemptRef.current = 0;
        setConnectionState('connected');
        setNotice(null);
        setOnlineCount(data.online ?? 1);
        if (typeof data.maxLength === 'number') setMaxLength(data.maxLength);
        setMessages((prev) => {
          const map = new Map<string, ChatMessage>();
          for (const m of prev) map.set(m.id, m);
          for (const m of data.messages) map.set(m.id, m);
          return Array.from(map.values())
            .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
            .slice(-MAX_LOCAL_BUFFER);
        });
      } catch {
        // Ignore malformed event frame
      }
    });

    es.addEventListener('message', (ev) => {
      try {
        const incoming = JSON.parse((ev as MessageEvent<string>).data) as ChatMessage;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev, incoming].slice(-MAX_LOCAL_BUFFER);
        });
      } catch {
        // Ignore malformed message frame
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent<string>).data) as { online: number };
        setOnlineCount(data.online ?? 0);
      } catch {
        // Ignore
      }
    });

    es.onerror = () => {
      es.close();
      eventSourceRef.current = null;
      if (!wantConnectedRef.current) return;

      const attempt = reconnectAttemptRef.current + 1;
      reconnectAttemptRef.current = attempt;
      const delay = Math.min(BASE_RECONNECT_MS * Math.pow(1.6, attempt - 1), MAX_RECONNECT_MS);
      setConnectionState('reconnecting');
      setNotice(`Conexión de chat perdida. Reintentando en ${Math.ceil(delay / 1000)}s (el audio sigue activo).`);

      reconnectTimerRef.current = window.setTimeout(() => {
        if (wantConnectedRef.current) {
          openStream();
        }
      }, delay);
    };
  }, [closeStream, senderId]);

  const connect = useCallback(() => {
    wantConnectedRef.current = true;
    reconnectAttemptRef.current = 0;
    setNotice(null);
    openStream();
  }, [openStream]);

  const disconnect = useCallback(() => {
    wantConnectedRef.current = false;
    reconnectAttemptRef.current = 0;
    closeStream();
    setConnectionState('disconnected');
    setOnlineCount(0);
    setNotice(null);
  }, [closeStream]);

  useEffect(() => {
    return () => {
      wantConnectedRef.current = false;
      closeStream();
    };
  }, [closeStream]);

  const sendMessage = useCallback(
    async (rawText: string): Promise<boolean> => {
      const text = rawText.trim();
      if (!text) return false;
      if (connectionState !== 'connected') {
        setNotice('Conectate al canal antes de enviar mensajes.');
        return false;
      }
      if (Date.now() < cooldownUntil) {
        return false;
      }

      setIsSending(true);
      setNotice(null);

      try {
        const res = await fetch('/api/chat/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            senderId,
            alias: aliasRef.current.trim(),
            text,
          }),
        });
        const data = (await res.json()) as {
          message?: ChatMessage;
          cooldownMs?: number;
          retryAfterMs?: number;
          error?: string;
        };

        if (!res.ok) {
          if (res.status === 429 && typeof data.retryAfterMs === 'number') {
            setCooldownUntil(Date.now() + data.retryAfterMs);
          }
          setNotice(data.error ?? 'No se pudo enviar el mensaje.');
          return false;
        }

        if (data.message) {
          const confirmed = data.message;
          setMessages((prev) => {
            if (prev.some((m) => m.id === confirmed.id)) return prev;
            return [...prev, confirmed].slice(-MAX_LOCAL_BUFFER);
          });
        }
        setCooldownUntil(Date.now() + (data.cooldownMs ?? 3000));
        return true;
      } catch {
        setNotice('Error de red al enviar. Verificá tu conexión.');
        return false;
      } finally {
        setIsSending(false);
      }
    },
    [connectionState, cooldownUntil, senderId]
  );

  const toggleMuteAlias = useCallback((targetAlias: string) => {
    const key = targetAlias.trim().toLowerCase();
    if (!key) return;
    setMutedAliases((prev) =>
      prev.includes(key) ? prev.filter((a) => a !== key) : [...prev, key]
    );
  }, []);

  const clearBuffer = useCallback(() => {
    setMessages([]);
    setNotice('Buffer local limpiado.');
  }, []);

  const clearNotice = useCallback(() => setNotice(null), []);

  return {
    senderId,
    alias,
    setAlias,
    connectionState,
    messages,
    onlineCount,
    maxLength,
    cooldownSec,
    isSending,
    notice,
    mutedAliases,
    connect,
    disconnect,
    sendMessage,
    toggleMuteAlias,
    clearBuffer,
    clearNotice,
  };
}
