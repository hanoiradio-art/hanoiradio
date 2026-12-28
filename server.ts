import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Persistent paths for live hourly agenda & flyer updates
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const AGENDA_FILE = path.resolve(DATA_DIR, 'agenda.json');
const SEED_AGENDA_FILE = path.resolve(__dirname, 'public', 'agenda.json');
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, 'admin.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// --- Agenda types & persistence ---
interface GigEvent {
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

interface AdminCredential {
  salt: string;
  hash: string;
  createdAt: string;
}

interface AdminSession {
  token: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB per flyer
const LOGIN_WINDOW_MS = 60_000;
const MAX_LOGIN_ATTEMPTS = 5;

const adminSessions = new Map<string, AdminSession>();
const loginFailures = new Map<string, number[]>();
const agendaClients = new Map<string, Response>();

function readJsonFile<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath: string, data: unknown) {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadAgenda(): GigEvent[] {
  const saved = readJsonFile<GigEvent[]>(AGENDA_FILE);
  if (Array.isArray(saved)) return saved;

  const seed = readJsonFile<GigEvent[]>(SEED_AGENDA_FILE);
  const initial = Array.isArray(seed) ? seed : [];
  writeJsonAtomic(AGENDA_FILE, initial);
  return initial;
}

let agenda: GigEvent[] = loadAgenda();

function saveAgenda(next: GigEvent[]) {
  agenda = next;
  writeJsonAtomic(AGENDA_FILE, agenda);
  broadcastAgenda();
}

function sendSseEvent(res: Response, event: string, data: unknown) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcastAgenda() {
  const payload = { events: agenda, updatedAt: new Date().toISOString() };
  for (const [id, clientRes] of agendaClients) {
    try {
      sendSseEvent(clientRes, 'agenda', payload);
    } catch {
      agendaClients.delete(id);
    }
  }
}

function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return stripControlChars(raw).replace(/\s+/g, ' ').slice(0, maxLen);
}

function isSafeFlyerUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (
    trimmed.startsWith('/uploads/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/src/assets/images/')
  ) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function deleteLocalUploadIfUnused(url: string | null) {
  if (!url || !url.startsWith('/uploads/')) return;
  if (agenda.some((g) => g.flyerUrl === url)) return;
  const filename = path.basename(url);
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) return;
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) fs.unlinkSync(resolved);
  } catch {
    // Non-fatal cleanup error
  }
}

function detectImageExtension(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length < 12) return null;
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'png';
  }
  // JPEG signature: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // WebP signature: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

// --- Admin authentication helpers (zero cookies, Bearer tokens in JS memory) ---
function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function readAdminCred(): AdminCredential | null {
  const cred = readJsonFile<AdminCredential>(ADMIN_AUTH_FILE);
  if (cred && typeof cred.salt === 'string' && typeof cred.hash === 'string') {
    return cred;
  }
  return null;
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifySecretEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = getEnvPasscode();
  if (envPass) {
    return verifySecretEqual(candidate, envPass);
  }
  const stored = readAdminCred();
  if (!stored) return false;
  const computed = hashPassword(candidate, stored.salt);
  return verifySecretEqual(computed.hash, stored.hash);
}

function issueSessionToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { token, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getLoginBucketKey(req: Request): string {
  return req.socket.remoteAddress ?? 'local';
}

function isLoginRateLimited(req: Request): boolean {
  const key = getLoginBucketKey(req);
  const now = Date.now();
  const attempts = (loginFailures.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  loginFailures.set(key, attempts);
  return attempts.length >= MAX_LOGIN_ATTEMPTS;
}

function recordLoginFailure(req: Request) {
  const key = getLoginBucketKey(req);
  const now = Date.now();
  const attempts = (loginFailures.get(key) ?? []).filter((t) => now - t < LOGIN_WINDOW_MS);
  attempts.push(now);
  loginFailures.set(key, attempts);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sesión requerida.' });
    return;
  }
  const session = adminSessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    adminSessions.delete(token);
    res.status(401).json({ error: 'Sesión expirada. Volvé a iniciar sesión.' });
    return;
  }
  next();
}

// --- Ephemeral in-memory community chat (zero PII, zero cookies, zero DB) ---
const MAX_BUFFER = 60;
const COOLDOWN_MS = 3000;
const WINDOW_MS = 30_000;
const MAX_PER_WINDOW = 6;
const MAX_TEXT_LENGTH = 280;
const MAX_ALIAS_LENGTH = 20;
const MAX_SSE_CLIENTS = 200;

interface ChatMessage {
  id: string;
  senderId: string;
  alias: string;
  text: string;
  timestamp: string;
  kind: 'message' | 'system';
}

interface SenderRateState {
  lastSentAt: number;
  recentTimestamps: number[];
  lastText: string;
}

interface SseClient {
  id: string;
  senderId: string;
  alias: string;
  res: Response;
}

const messages: ChatMessage[] = [
  {
    id: 'sys_boot',
    senderId: 'system',
    alias: 'HANOI',
    text: 'Canal efímero de texto plano.',
    timestamp: new Date().toISOString(),
    kind: 'system',
  },
];

const rateLimits = new Map<string, SenderRateState>();
const sseClients = new Map<string, SseClient>();

function sanitizeAlias(raw: unknown, fallbackSeed: string): string {
  if (typeof raw !== 'string') {
    return `oyente-${fallbackSeed.slice(0, 4).toLowerCase()}`;
  }
  const cleaned = stripControlChars(raw)
    .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ_\- ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_ALIAS_LENGTH);
  if (!cleaned) {
    return `oyente-${fallbackSeed.slice(0, 4).toLowerCase()}`;
  }
  return cleaned;
}

function sanitizeSenderId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(cleaned)) return null;
  return cleaned;
}

function containsSpamOrLink(text: string): string | null {
  const lower = text.toLowerCase();
  const linkPattern =
    /(https?:\/\/|www\.|ftp:\/\/|t\.me\/|wa\.me\/|discord\.gg\/|bit\.ly\/|tinyurl\.com\/|\b[a-z0-9-]{2,}\.(com|ar|net|org|io|xyz|ru|tk|gg|ly|me|info|biz|shop|club|online|site|app|link)\b)/i;
  if (linkPattern.test(lower)) {
    return 'No se permiten enlaces ni direcciones web en el terminal.';
  }
  if (/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(lower)) {
    return 'Por privacidad, no compartas correos electrónicos.';
  }
  if (/(\+?\d[\d\s\-().]{8,}\d)/.test(text)) {
    return 'Por privacidad, no compartas números de teléfono.';
  }
  if (/(.)\1{9,}/.test(text)) {
    return 'Mensaje bloqueado por repetición excesiva de caracteres.';
  }
  return null;
}

function pushMessage(msg: ChatMessage) {
  messages.push(msg);
  if (messages.length > MAX_BUFFER) {
    messages.splice(0, messages.length - MAX_BUFFER);
  }
}

function broadcastEvent(event: string, data: unknown) {
  for (const [id, client] of sseClients) {
    try {
      sendSseEvent(client.res, event, data);
    } catch {
      sseClients.delete(id);
    }
  }
}

function uniqueOnlineCount(): number {
  const ids = new Set<string>();
  for (const c of sseClients.values()) {
    ids.add(c.senderId);
  }
  return ids.size;
}

// Periodic cleanup of stale rate-limit records & expired admin sessions
setInterval(() => {
  const now = Date.now();
  const cutoff = now - WINDOW_MS * 4;
  for (const [senderId, state] of rateLimits) {
    if (state.lastSentAt < cutoff) rateLimits.delete(senderId);
  }
  for (const [token, session] of adminSessions) {
    if (session.expiresAt < now) adminSessions.delete(token);
  }
  for (const [key, list] of loginFailures) {
    const filtered = list.filter((t) => now - t < LOGIN_WINDOW_MS);
    if (filtered.length === 0) loginFailures.delete(key);
    else loginFailures.set(key, filtered);
  }
}, 60_000).unref();

const app = express();
app.disable('x-powered-by');

// Default strict JSON parser for public routes
const smallJson = express.json({ limit: '16kb' });
const uploadJson = express.json({ limit: '5mb' });

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), interest-cohort=()'
  );
  next();
});

// --- Uploaded flyer static route (strictly confined to UPLOADS_DIR) ---
app.get('/uploads/:filename', (req: Request, res: Response) => {
  const filename = String(req.params.filename ?? '');
  if (!/^[a-zA-Z0-9_-]+\.(jpg|png|webp)$/.test(filename)) {
    res.status(404).end();
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(resolved);
});

// --- Public live agenda routes (instant updates via SSE) ---
app.get('/api/agenda', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ events: agenda, updatedAt: new Date().toISOString() });
});

app.get('/api/agenda/stream', (req: Request, res: Response) => {
  if (agendaClients.size >= MAX_SSE_CLIENTS * 2) {
    res.status(503).end();
    return;
  }

  const clientId = crypto.randomUUID();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  agendaClients.set(clientId, res);
  sendSseEvent(res, 'agenda', {
    events: agenda,
    updatedAt: new Date().toISOString(),
  });

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      agendaClients.delete(clientId);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    agendaClients.delete(clientId);
  });
});

// --- Admin authentication routes ---
app.get('/api/admin/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const envManaged = Boolean(getEnvPasscode());
  const hasStored = Boolean(readAdminCred());
  res.json({
    needsSetup: !envManaged && !hasStored,
    envManaged,
  });
});

app.post('/api/admin/setup', smallJson, (req: Request, res: Response) => {
  if (getEnvPasscode()) {
    res.status(403).json({ error: 'El acceso se administra mediante ADMIN_PASSCODE.' });
    return;
  }
  if (readAdminCred()) {
    res.status(409).json({ error: 'La clave de editor ya fue configurada.' });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const password = typeof body?.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'La clave debe tener entre 8 y 128 caracteres.' });
    return;
  }

  const { salt, hash } = hashPassword(password);
  writeJsonAtomic(ADMIN_AUTH_FILE, {
    salt,
    hash,
    createdAt: new Date().toISOString(),
  } satisfies AdminCredential);

  const token = issueSessionToken();
  res.status(201).json({ token });
});

app.post('/api/admin/login', smallJson, (req: Request, res: Response) => {
  if (isLoginRateLimited(req)) {
    res.status(429).json({ error: 'Demasiados intentos. Esperá un minuto.' });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!password || !verifyAdminPassword(password)) {
    recordLoginFailure(req);
    res.status(401).json({ error: 'Clave incorrecta.' });
    return;
  }

  loginFailures.delete(getLoginBucketKey(req));
  const token = issueSessionToken();
  res.json({ token });
});

app.post('/api/admin/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) adminSessions.delete(token);
  res.json({ ok: true });
});

// --- Protected admin flyer upload & agenda CRUD ---
app.post('/api/admin/upload', requireAdmin, uploadJson, (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : '';
  const match = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Formato inválido. Usá JPG, PNG o WebP.' });
    return;
  }

  const buf = Buffer.from(match[2], 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    res.status(400).json({ error: 'La imagen debe pesar menos de 3 MB.' });
    return;
  }

  const ext = detectImageExtension(buf);
  if (!ext) {
    res.status(400).json({ error: 'El archivo no corresponde a una imagen válida.' });
    return;
  }

  const filename = `flyer_${crypto.randomUUID().replace(/-/g, '')}.${ext}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Nombre de archivo inválido.' });
    return;
  }

  fs.writeFileSync(target, buf);
  res.status(201).json({ url: `/uploads/${filename}` });
});

app.post('/api/admin/agenda', requireAdmin, smallJson, (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Datos inválidos.' });
    return;
  }

  const title = cleanText(body.title, 80);
  const dayLabel = cleanText(body.dayLabel, 24).toUpperCase();
  const time = cleanText(body.time, 12);
  const address = cleanText(body.address, 100);
  const price = cleanText(body.price, 40);

  if (!title || !dayLabel || !address || !price) {
    res.status(400).json({ error: 'Completá nombre, fecha, dirección y precio.' });
    return;
  }

  let flyerUrl: string | null = null;
  if (body.flyerUrl !== null && body.flyerUrl !== undefined && body.flyerUrl !== '') {
    if (!isSafeFlyerUrl(body.flyerUrl)) {
      res.status(400).json({ error: 'URL de flyer inválida.' });
      return;
    }
    flyerUrl = body.flyerUrl.trim();
  }

  const newGig: GigEvent = {
    id: `rec_${crypto.randomBytes(6).toString('hex')}`,
    date: new Date().toISOString().slice(0, 10),
    dayLabel,
    time: time || '22:00',
    title,
    bands: [],
    genre: '',
    venue: '',
    neighborhood: '',
    address,
    price,
    flyerUrl,
    flyerAlt: `Flyer ${title}`,
    note: '',
    featured: false,
  };

  saveAgenda([newGig, ...agenda]);
  res.status(201).json({ event: newGig, events: agenda });
});

app.put('/api/admin/agenda-order', requireAdmin, smallJson, (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (!Array.isArray(body?.ids)) {
    res.status(400).json({ error: 'Lista de orden inválida.' });
    return;
  }
  const byId = new Map(agenda.map((g) => [g.id, g]));
  const ordered: GigEvent[] = [];
  for (const rawId of body.ids) {
    if (typeof rawId === 'string' && byId.has(rawId)) {
      ordered.push(byId.get(rawId)!);
      byId.delete(rawId);
    }
  }
  for (const leftover of byId.values()) ordered.push(leftover);
  saveAgenda(ordered);
  res.json({ events: agenda });
});

app.put('/api/admin/agenda/:id', requireAdmin, smallJson, (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const idx = agenda.findIndex((g) => g.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Recital no encontrado.' });
    return;
  }

  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Datos inválidos.' });
    return;
  }

  const current = agenda[idx];
  const nextTitle = body.title !== undefined ? cleanText(body.title, 80) : current.title;
  const nextDayLabel =
    body.dayLabel !== undefined ? cleanText(body.dayLabel, 24).toUpperCase() : current.dayLabel;
  const nextTime = body.time !== undefined ? cleanText(body.time, 12) : current.time;
  const nextAddress =
    body.address !== undefined ? cleanText(body.address, 100) : current.address;
  const nextPrice = body.price !== undefined ? cleanText(body.price, 40) : current.price;

  if (!nextTitle || !nextDayLabel || !nextAddress || !nextPrice) {
    res.status(400).json({ error: 'Nombre, fecha, dirección y precio son obligatorios.' });
    return;
  }

  let nextFlyerUrl = current.flyerUrl;
  if (body.flyerUrl !== undefined) {
    if (body.flyerUrl === null || body.flyerUrl === '') {
      nextFlyerUrl = null;
    } else if (isSafeFlyerUrl(body.flyerUrl)) {
      nextFlyerUrl = body.flyerUrl.trim();
    } else {
      res.status(400).json({ error: 'URL de flyer inválida.' });
      return;
    }
  }

  const previousFlyerUrl = current.flyerUrl;
  const updated: GigEvent = {
    ...current,
    title: nextTitle,
    dayLabel: nextDayLabel,
    time: nextTime || current.time,
    address: nextAddress,
    price: nextPrice,
    flyerUrl: nextFlyerUrl,
    flyerAlt: `Flyer ${nextTitle}`,
  };

  const nextAgenda = [...agenda];
  nextAgenda[idx] = updated;
  saveAgenda(nextAgenda);

  if (previousFlyerUrl && previousFlyerUrl !== nextFlyerUrl) {
    deleteLocalUploadIfUnused(previousFlyerUrl);
  }

  res.json({ event: updated, events: agenda });
});

app.delete('/api/admin/agenda/:id', requireAdmin, (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  const idx = agenda.findIndex((g) => g.id === id);
  if (idx === -1) {
    res.status(404).json({ error: 'Recital no encontrado.' });
    return;
  }

  const removed = agenda[idx];
  saveAgenda(agenda.filter((g) => g.id !== id));
  deleteLocalUploadIfUnused(removed.flyerUrl);
  res.json({ ok: true, events: agenda });
});

// --- Community Chat SSE + POST routes ---
app.get('/api/chat/stream', (req: Request, res: Response) => {
  const senderId = sanitizeSenderId(req.query.senderId);
  if (!senderId) {
    res.status(400).json({ error: 'Identificador efímero inválido.' });
    return;
  }

  if (sseClients.size >= MAX_SSE_CLIENTS) {
    res.status(503).json({ error: 'Canal completo. Intentá nuevamente en unos segundos.' });
    return;
  }

  const alias = sanitizeAlias(req.query.alias, senderId);
  const clientId = crypto.randomUUID();

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();

  sseClients.set(clientId, { id: clientId, senderId, alias, res });

  sendSseEvent(res, 'init', {
    messages,
    online: uniqueOnlineCount(),
    cooldownMs: COOLDOWN_MS,
    maxLength: MAX_TEXT_LENGTH,
    bufferLimit: MAX_BUFFER,
  });

  broadcastEvent('presence', { online: uniqueOnlineCount() });

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(clientId);
    broadcastEvent('presence', { online: uniqueOnlineCount() });
  });
});

app.post('/api/chat/messages', smallJson, (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object') {
    res.status(400).json({ error: 'Solicitud inválida.' });
    return;
  }

  const senderId = sanitizeSenderId(body.senderId);
  if (!senderId) {
    res.status(400).json({ error: 'Identificador efímero inválido.' });
    return;
  }

  const rawText = typeof body.text === 'string' ? stripControlChars(body.text) : '';
  if (!rawText) {
    res.status(400).json({ error: 'Escribí un mensaje antes de enviar.' });
    return;
  }
  if (rawText.length > MAX_TEXT_LENGTH) {
    res.status(400).json({ error: `Máximo ${MAX_TEXT_LENGTH} caracteres por mensaje.` });
    return;
  }

  const now = Date.now();
  const state: SenderRateState = rateLimits.get(senderId) ?? {
    lastSentAt: 0,
    recentTimestamps: [],
    lastText: '',
  };

  state.recentTimestamps = state.recentTimestamps.filter((t) => now - t < WINDOW_MS);

  const elapsed = now - state.lastSentAt;
  if (state.lastSentAt > 0 && elapsed < COOLDOWN_MS) {
    res.status(429).json({
      error: 'Esperá unos segundos antes de volver a escribir.',
      retryAfterMs: COOLDOWN_MS - elapsed,
    });
    return;
  }

  if (state.recentTimestamps.length >= MAX_PER_WINDOW) {
    const oldest = state.recentTimestamps[0] ?? now;
    const retryAfterMs = Math.max(1000, WINDOW_MS - (now - oldest));
    res.status(429).json({
      error: 'Límite temporal alcanzado. Aguardá un momento.',
      retryAfterMs,
    });
    return;
  }

  const normalized = rawText.replace(/\s+/g, ' ');
  if (state.lastText && state.lastText.toLowerCase() === normalized.toLowerCase()) {
    res.status(400).json({ error: 'Mensaje duplicado bloqueado.' });
    return;
  }

  const moderationReason = containsSpamOrLink(normalized);
  if (moderationReason) {
    res.status(400).json({ error: moderationReason });
    return;
  }

  const alias = sanitizeAlias(body.alias, senderId);
  const newMessage: ChatMessage = {
    id: `msg_${crypto.randomUUID()}`,
    senderId,
    alias,
    text: normalized,
    timestamp: new Date(now).toISOString(),
    kind: 'message',
  };

  state.lastSentAt = now;
  state.recentTimestamps.push(now);
  state.lastText = normalized;
  rateLimits.set(senderId, state);

  pushMessage(newMessage);
  broadcastEvent('message', newMessage);

  res.status(201).json({
    message: newMessage,
    cooldownMs: COOLDOWN_MS,
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, buffer: messages.length, online: uniqueOnlineCount(), gigs: agenda.length });
});

app.get('/manifest.webmanifest', (_req, res, next) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  next();
});

app.get('/sw.js', (_req, res, next) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  next();
});

async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.endsWith('manifest.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
        },
      })
    );

    const indexPath = path.resolve(distDir, 'index.html');
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build missing');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hanoi Radio server listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start Hanoi Radio server:', err);
  process.exit(1);
});
