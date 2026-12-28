import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-[#FF0055] bg-[#0C0C0C] px-4 py-2 text-center font-mono text-[11px] text-[#E6E2D8]"
    >
      <span className="inline-flex items-center gap-2">
        <WifiOff className="w-3.5 h-3.5 text-[#FF0055]" aria-hidden="true" />
        <span>Sin conexión a internet — mostrando interfaz y agenda en caché local.</span>
      </span>
    </div>
  );
}
