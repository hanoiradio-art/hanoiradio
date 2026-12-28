import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  LogOut,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type { GigEvent } from '../types';

interface AdminPanelProps {
  open: boolean;
  onClose: () => void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

async function compressFlyerToDataUrl(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Formato no soportado. Usá JPG, PNG o WebP.');
  }
  const rawUrl = await readFileAsDataUrl(file);
  if (file.size <= 1.2 * 1024 * 1024) {
    return rawUrl;
  }
  // Client-side resize so hourly mobile uploads stay ultra-fast and crisp
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/webp', 0.85));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export function AdminPanel({ open, onClose }: AdminPanelProps) {
  // Token lives purely in JS memory (zero cookies, zero localStorage tokens)
  const [token, setToken] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [events, setEvents] = useState<GigEvent[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    title: '',
    dayLabel: '',
    time: '',
    address: '',
    price: '',
  });

  const [newGig, setNewGig] = useState({
    title: '',
    dayLabel: '',
    time: '22:00',
    address: '',
    price: '',
  });
  const [newFlyerUrl, setNewFlyerUrl] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const newFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setCheckingStatus(true);
    setErrorMsg(null);

    fetch('/api/admin/status', { cache: 'no-store' })
      .then((res) => res.json() as Promise<{ needsSetup: boolean }>)
      .then((data) => {
        if (active) {
          setNeedsSetup(Boolean(data.needsSetup));
          setCheckingStatus(false);
        }
      })
      .catch(() => {
        if (active) {
          setErrorMsg('No se pudo verificar el estado del editor.');
          setCheckingStatus(false);
        }
      });

    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !token) return;
    fetch('/api/agenda', { cache: 'no-store' })
      .then((res) => res.json() as Promise<{ events: GigEvent[] }>)
      .then((data) => setEvents(data.events ?? []))
      .catch(() => setErrorMsg('No se pudo cargar la cartelera.'));
  }, [open, token]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const authHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token ?? ''}`,
  });

  const flashOk = (msg: string) => {
    setErrorMsg(null);
    setStatusMsg(msg);
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password.length < 8) {
      setErrorMsg('Usá una clave de al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Las claves no coinciden.');
      return;
    }
    setBusyId('auth');
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setErrorMsg(data.error ?? 'No se pudo configurar la clave.');
        return;
      }
      setNeedsSetup(false);
      setToken(data.token);
      setPassword('');
      setConfirmPassword('');
      flashOk('Acceso de editor configurado.');
    } catch {
      setErrorMsg('Error de red al configurar la clave.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusyId('auth');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setErrorMsg(data.error ?? 'Clave incorrecta.');
        return;
      }
      setToken(data.token);
      setPassword('');
      flashOk('Sesión iniciada. Los cambios se publican al instante.');
    } catch {
      setErrorMsg('Error de red al iniciar sesión.');
    } finally {
      setBusyId(null);
    }
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => undefined);
    }
    setToken(null);
    setEditingId(null);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const uploadImage = async (file: File): Promise<string | null> => {
    const dataUrl = await compressFlyerToDataUrl(file);
    const res = await fetch('/api/admin/upload', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ dataUrl }),
    });
    const data = (await res.json()) as { url?: string; error?: string };
    if (res.status === 401) {
      setToken(null);
      throw new Error('Sesión expirada. Volvé a entrar.');
    }
    if (!res.ok || !data.url) {
      throw new Error(data.error ?? 'No se pudo subir la imagen.');
    }
    return data.url;
  };

  const handleQuickFlyerReplace = async (gigId: string, file: File) => {
    setBusyId(gigId);
    setErrorMsg(null);
    try {
      const url = await uploadImage(file);
      if (!url) return;
      const res = await fetch(`/api/admin/agenda/${encodeURIComponent(gigId)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ flyerUrl: url }),
      });
      const data = (await res.json()) as { events?: GigEvent[]; error?: string };
      if (!res.ok || !data.events) {
        setErrorMsg(data.error ?? 'No se pudo guardar el flyer.');
        return;
      }
      setEvents(data.events);
      flashOk('Flyer actualizado en vivo.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir flyer.');
    } finally {
      setBusyId(null);
    }
  };

  const handleNewFlyerSelect = async (file: File) => {
    setBusyId('new-upload');
    setErrorMsg(null);
    try {
      const url = await uploadImage(file);
      if (url) {
        setNewFlyerUrl(url);
        flashOk('Flyer listo para publicar.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir flyer.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateGig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/agenda', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          ...newGig,
          flyerUrl: newFlyerUrl,
        }),
      });
      const data = (await res.json()) as { events?: GigEvent[]; error?: string };
      if (res.status === 401) {
        setToken(null);
        setErrorMsg('Sesión expirada.');
        return;
      }
      if (!res.ok || !data.events) {
        setErrorMsg(data.error ?? 'No se pudo crear el recital.');
        return;
      }
      setEvents(data.events);
      setNewGig({ title: '', dayLabel: '', time: '22:00', address: '', price: '' });
      setNewFlyerUrl(null);
      if (newFileRef.current) newFileRef.current.value = '';
      setShowCreateForm(false);
      flashOk('Recital publicado en vivo.');
    } catch {
      setErrorMsg('Error de red al crear el recital.');
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (gig: GigEvent) => {
    setEditingId(gig.id);
    setDraft({
      title: gig.title,
      dayLabel: gig.dayLabel,
      time: gig.time,
      address: gig.address,
      price: gig.price,
    });
  };

  const handleSaveEdit = async (gigId: string) => {
    setBusyId(gigId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/agenda/${encodeURIComponent(gigId)}`, {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify(draft),
      });
      const data = (await res.json()) as { events?: GigEvent[]; error?: string };
      if (res.status === 401) {
        setToken(null);
        setErrorMsg('Sesión expirada.');
        return;
      }
      if (!res.ok || !data.events) {
        setErrorMsg(data.error ?? 'No se pudo guardar.');
        return;
      }
      setEvents(data.events);
      setEditingId(null);
      flashOk('Cambios publicados en vivo.');
    } catch {
      setErrorMsg('Error de red al guardar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= events.length) return;
    const reordered = [...events];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setBusyId(moved.id);
    try {
      const res = await fetch('/api/admin/agenda-order', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ ids: reordered.map((g) => g.id) }),
      });
      const data = (await res.json()) as { events?: GigEvent[]; error?: string };
      if (res.ok && data.events) {
        setEvents(data.events);
        flashOk('Orden actualizado en vivo.');
      } else {
        setErrorMsg(data.error ?? 'No se pudo reordenar.');
      }
    } catch {
      setErrorMsg('Error de red al reordenar.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (gigId: string) => {
    setBusyId(gigId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/agenda/${encodeURIComponent(gigId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { events?: GigEvent[]; error?: string };
      if (res.ok && data.events) {
        setEvents(data.events);
        flashOk('Recital eliminado en vivo.');
      } else {
        setErrorMsg(data.error ?? 'No se pudo eliminar.');
      }
    } catch {
      setErrorMsg('Error de red al eliminar.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/95 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-heading"
    >
      <div className="sticky top-0 z-10 border-b border-[#242424] bg-[#0C0C0C]">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 md:px-6">
          <h2
            id="editor-heading"
            className="font-display text-2xl font-bold uppercase tracking-wide text-[#E6E2D8]"
          >
            Editor de flyers
          </h2>
          <div className="flex items-center gap-2">
            {token && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="min-h-[36px] inline-flex items-center gap-1.5 border border-[#242424] bg-black px-3 font-mono text-xs text-[#8A8A8A] hover:border-[#FF0055] hover:text-[#E6E2D8] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Salir</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar editor"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-[#242424] bg-black text-[#E6E2D8] hover:border-[#FF0055] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl flex-1 p-4 md:p-6">
        {errorMsg && (
          <div
            role="alert"
            className="mb-4 border border-[#FF0055] bg-[#0C0C0C] px-4 py-2.5 font-mono text-xs text-[#FF0055]"
          >
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div
            role="status"
            className="mb-4 border border-[#00FF87]/60 bg-[#0C0C0C] px-4 py-2.5 font-mono text-xs text-[#00FF87]"
          >
            {statusMsg}
          </div>
        )}

        {checkingStatus && (
          <p className="font-mono text-xs text-[#8A8A8A]">Verificando acceso...</p>
        )}

        {!checkingStatus && !token && needsSetup && (
          <form
            onSubmit={(e) => void handleSetup(e)}
            className="mx-auto mt-10 max-w-md border border-[#242424] bg-[#0C0C0C] p-6 space-y-4"
          >
            <h3 className="font-display text-3xl font-bold uppercase text-[#E6E2D8]">
              Crear clave de editor
            </h3>
            <p className="font-mono text-xs text-[#8A8A8A]">
              Primera configuración: elegí tu clave personal (mínimo 8 caracteres).
              Solo se puede configurar una vez.
            </p>
            <div>
              <label
                htmlFor="setup-pass"
                className="block font-mono text-[11px] uppercase text-[#8A8A8A]"
              >
                Nueva clave
              </label>
              <input
                id="setup-pass"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className="mt-1.5 w-full min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="setup-confirm"
                className="block font-mono text-[11px] uppercase text-[#8A8A8A]"
              >
                Confirmar clave
              </label>
              <input
                id="setup-confirm"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                className="mt-1.5 w-full min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busyId === 'auth'}
              className="w-full min-h-[44px] border border-[#FF0055] bg-[#FF0055] font-mono text-xs uppercase tracking-wider text-[#E6E2D8] hover:bg-[#d90048] cursor-pointer disabled:opacity-50"
            >
              {busyId === 'auth' ? 'Guardando...' : 'Guardar y entrar'}
            </button>
          </form>
        )}

        {!checkingStatus && !token && !needsSetup && (
          <form
            onSubmit={(e) => void handleLogin(e)}
            className="mx-auto mt-10 max-w-md border border-[#242424] bg-[#0C0C0C] p-6 space-y-4"
          >
            <h3 className="font-display text-3xl font-bold uppercase text-[#E6E2D8]">
              Acceso privado
            </h3>
            <div>
              <label
                htmlFor="login-pass"
                className="block font-mono text-[11px] uppercase text-[#8A8A8A]"
              >
                Clave de editor
              </label>
              <input
                id="login-pass"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="mt-1.5 w-full min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={busyId === 'auth'}
              className="w-full min-h-[44px] border border-[#FF0055] bg-[#FF0055] font-mono text-xs uppercase tracking-wider text-[#E6E2D8] hover:bg-[#d90048] cursor-pointer disabled:opacity-50"
            >
              {busyId === 'auth' ? 'Entrando...' : 'Entrar'}
            </button>
          </form>
        )}

        {token && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242424] pb-4">
              <p className="font-mono text-xs text-[#8A8A8A]">
                Cada cambio se actualiza al instante en todos los oyentes.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="min-h-[40px] inline-flex items-center gap-2 border border-[#FF0055] bg-[#FF0055] px-4 font-mono text-xs uppercase tracking-wider text-[#E6E2D8] hover:bg-[#d90048] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showCreateForm ? 'Cancelar' : 'Nuevo recital'}</span>
              </button>
            </div>

            {showCreateForm && (
              <form
                onSubmit={(e) => void handleCreateGig(e)}
                className="border border-[#242424] bg-[#0C0C0C] p-5 space-y-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    required
                    maxLength={80}
                    placeholder="Nombre del recital"
                    value={newGig.title}
                    onChange={(e) => setNewGig((s) => ({ ...s, title: e.target.value }))}
                    className="min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      maxLength={24}
                      placeholder="Fecha (ej. VIE 20 FEB)"
                      value={newGig.dayLabel}
                      onChange={(e) => setNewGig((s) => ({ ...s, dayLabel: e.target.value }))}
                      className="min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                    />
                    <input
                      type="text"
                      maxLength={12}
                      placeholder="Hora (22:00)"
                      value={newGig.time}
                      onChange={(e) => setNewGig((s) => ({ ...s, time: e.target.value }))}
                      className="min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    placeholder="Dirección (ej. Güemes 2808, Rosario)"
                    value={newGig.address}
                    onChange={(e) => setNewGig((s) => ({ ...s, address: e.target.value }))}
                    className="min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    maxLength={40}
                    placeholder="Precio (ej. AR$ 6.000)"
                    value={newGig.price}
                    onChange={(e) => setNewGig((s) => ({ ...s, price: e.target.value }))}
                    className="min-h-[42px] border border-[#242424] bg-black px-3 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="min-h-[40px] inline-flex items-center gap-2 border border-[#242424] bg-black px-4 font-mono text-xs text-[#E6E2D8] hover:border-[#FF0055] cursor-pointer">
                    <ImagePlus className="w-4 h-4 text-[#FF0055]" aria-hidden="true" />
                    <span>
                      {busyId === 'new-upload'
                        ? 'Subiendo...'
                        : newFlyerUrl
                          ? 'Cambiar flyer elegido'
                          : 'Subir flyer (JPG/PNG/WebP)'}
                    </span>
                    <input
                      ref={newFileRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleNewFlyerSelect(f);
                      }}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={busyId === 'create' || busyId === 'new-upload'}
                    className="min-h-[40px] border border-[#E6E2D8] bg-[#E6E2D8] px-5 font-mono text-xs font-medium uppercase tracking-wider text-black hover:border-[#FF0055] hover:bg-[#FF0055] hover:text-[#E6E2D8] cursor-pointer disabled:opacity-50"
                  >
                    {busyId === 'create' ? 'Publicando...' : 'Publicar ahora'}
                  </button>
                </div>

                {newFlyerUrl && (
                  <img
                    src={newFlyerUrl}
                    alt="Vista previa del flyer"
                    className="h-32 w-24 object-cover border border-[#242424]"
                  />
                )}
              </form>
            )}

            <div className="space-y-3">
              {events.map((gig, index) => {
                const isEditing = editingId === gig.id;
                const isBusy = busyId === gig.id;
                return (
                  <div
                    key={gig.id}
                    className="flex flex-col gap-4 border border-[#242424] bg-[#0C0C0C] p-4 sm:flex-row sm:items-center"
                  >
                    {/* Flyer thumbnail + instant 1-click replacement */}
                    <div className="flex flex-col gap-2 shrink-0 sm:w-28">
                      <div className="aspect-[4/5] w-24 sm:w-full overflow-hidden border border-[#242424] bg-black">
                        {gig.flyerUrl ? (
                          <img
                            src={gig.flyerUrl}
                            alt={gig.flyerAlt}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center p-2 text-center font-mono text-[10px] text-[#8A8A8A]">
                            Sin flyer
                          </div>
                        )}
                      </div>
                      <label className="min-h-[34px] flex items-center justify-center gap-1 border border-[#242424] bg-black px-2 font-mono text-[10px] uppercase text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] cursor-pointer">
                        <ImagePlus className="w-3 h-3" aria-hidden="true" />
                        <span>{isBusy ? 'Subiendo...' : 'Cambiar'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          disabled={isBusy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleQuickFlyerReplace(gig.id, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    {/* Editable fields */}
                    <div className="flex-1 min-w-0">
                      {isEditing ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            maxLength={80}
                            value={draft.title}
                            onChange={(e) => setDraft((s) => ({ ...s, title: e.target.value }))}
                            placeholder="Nombre"
                            className="min-h-[38px] border border-[#242424] bg-black px-2.5 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              maxLength={24}
                              value={draft.dayLabel}
                              onChange={(e) => setDraft((s) => ({ ...s, dayLabel: e.target.value }))}
                              placeholder="Fecha"
                              className="min-h-[38px] border border-[#242424] bg-black px-2.5 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                            />
                            <input
                              type="text"
                              maxLength={12}
                              value={draft.time}
                              onChange={(e) => setDraft((s) => ({ ...s, time: e.target.value }))}
                              placeholder="Hora"
                              className="min-h-[38px] border border-[#242424] bg-black px-2.5 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                            />
                          </div>
                          <input
                            type="text"
                            maxLength={100}
                            value={draft.address}
                            onChange={(e) => setDraft((s) => ({ ...s, address: e.target.value }))}
                            placeholder="Dirección"
                            className="min-h-[38px] border border-[#242424] bg-black px-2.5 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                          />
                          <input
                            type="text"
                            maxLength={40}
                            value={draft.price}
                            onChange={(e) => setDraft((s) => ({ ...s, price: e.target.value }))}
                            placeholder="Precio"
                            className="min-h-[38px] border border-[#242424] bg-black px-2.5 font-mono text-xs text-[#E6E2D8] focus:border-[#FF0055] focus:outline-none"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <h4 className="font-display text-2xl font-bold uppercase text-[#E6E2D8]">
                            {gig.title}
                          </h4>
                          <p className="font-mono text-xs text-[#FF0055]">
                            {gig.dayLabel} · {gig.time}
                          </p>
                          <p className="font-mono text-xs text-[#E6E2D8]">{gig.address}</p>
                          <p className="font-mono text-xs text-[#8A8A8A]">{gig.price}</p>
                        </div>
                      )}
                    </div>

                    {/* Row actions */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveEdit(gig.id)}
                            className="min-h-[36px] inline-flex items-center gap-1 border border-[#FF0055] bg-[#FF0055] px-3 font-mono text-[11px] uppercase text-[#E6E2D8] cursor-pointer"
                          >
                            <Save className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Guardar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[36px] border border-[#242424] bg-black px-3 font-mono text-[11px] text-[#8A8A8A] hover:text-[#E6E2D8] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(gig)}
                            className="min-h-[36px] border border-[#242424] bg-black px-3 font-mono text-[11px] uppercase text-[#E6E2D8] hover:border-[#FF0055] cursor-pointer"
                          >
                            Editar
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMove(index, -1)}
                            disabled={index === 0 || isBusy}
                            aria-label="Mover arriba"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-[#242424] bg-black text-[#8A8A8A] hover:text-[#E6E2D8] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleMove(index, 1)}
                            disabled={index === events.length - 1 || isBusy}
                            aria-label="Mover abajo"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-[#242424] bg-black text-[#8A8A8A] hover:text-[#E6E2D8] disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(gig.id)}
                            disabled={isBusy}
                            aria-label={`Eliminar ${gig.title}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-[#242424] bg-black text-[#8A8A8A] hover:border-[#FF0055] hover:text-[#FF0055] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
