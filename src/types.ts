export type StreamStatus = 'paused' | 'connecting' | 'live' | 'error' | 'offline';

export interface GigEvent {
  id: string;
  date: string;
  dayLabel: string;
  time: string;
  title: string;
  bands: string[];
  genre: string;
  venue: string;
  neighborhood: string;
  address: string;
  price: string;
  flyerUrl: string | null;
  flyerAlt: string;
  note: string;
  featured: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  alias: string;
  text: string;
  timestamp: string;
  kind: 'message' | 'system';
}

export type ChatConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';
