import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-none border border-[#242424] bg-[#0C0C0C] text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          compact ? 'px-3.5 py-2 text-xs font-mono' : 'px-4 py-2.5 text-xs font-mono'
        }`}
        aria-label="Instalar aplicación Hanoi Radio"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-none border border-[#242424] bg-[#0C0C0C] text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            compact ? 'px-3.5 py-2 text-xs font-mono' : 'px-4 py-2.5 text-xs font-mono'
          }`}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Instalar app</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-none border border-[#242424] bg-[#0C0C0C] p-6">
              <div className="flex items-start justify-between gap-4 border-b border-[#242424] pb-3">
                <h3
                  id="ios-install-title"
                  className="font-display text-2xl font-bold uppercase tracking-wide text-[#E6E2D8]"
                >
                  Instalar en iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-none border border-[#242424] text-[#8A8A8A] hover:text-[#E6E2D8] hover:border-[#FF0055] cursor-pointer"
                  aria-label="Cerrar instrucciones"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-[#E6E2D8] leading-relaxed">
                <li>
                  <span className="font-mono text-[#FF0055] mr-2">01.</span>
                  Tocá el botón <strong className="font-semibold">Compartir</strong> en la barra de Safari.
                </li>
                <li>
                  <span className="font-mono text-[#FF0055] mr-2">02.</span>
                  Elegí <strong className="font-semibold">Agregar a pantalla de inicio</strong>.
                </li>
                <li>
                  <span className="font-mono text-[#FF0055] mr-2">03.</span>
                  Confirmá para abrir Hanoi Radio en pantalla completa.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full min-h-[44px] rounded-none border border-[#242424] bg-black text-xs font-mono uppercase tracking-wider text-[#E6E2D8] hover:border-[#FF0055] hover:text-[#FF0055] transition-colors cursor-pointer"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
