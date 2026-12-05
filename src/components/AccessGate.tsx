import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';

const ACCESS_SESSION_KEY = 'pizarra_tactica_access_granted_v1';
const DEFAULT_ACCESS_CODES = 'ROLDAN2026,AMIGO1-2026,AMIGO2-2026';

function getAuthorizedCodes(): Set<string> {
  const raw =
    (import.meta.env?.VITE_ACCESS_CODES as string | undefined) || DEFAULT_ACCESS_CODES;
  const list = raw
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  return new Set(list.length > 0 ? list : DEFAULT_ACCESS_CODES.split(','));
}

export function isAccessSessionAuthorized(): boolean {
  try {
    const stored = sessionStorage.getItem(ACCESS_SESSION_KEY);
    if (!stored) return false;
    return getAuthorizedCodes().has(stored.trim().toUpperCase());
  } catch {
    return false;
  }
}

export function clearAccessSession(): void {
  try {
    sessionStorage.removeItem(ACCESS_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface AccessGateProps {
  isAuthorized: boolean;
  isSplashActive?: boolean;
  onAuthorized: () => void;
  children: React.ReactNode;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  isAuthorized,
  isSplashActive = false,
  onAuthorized,
  children,
}) => {
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input smoothly only after SplashScreen finishes to prevent mobile/tablet keyboard flicker
  useEffect(() => {
    if (!isAuthorized && !isSplashActive) {
      inputRef.current?.focus();
    }
  }, [isAuthorized, isSplashActive]);

  if (isAuthorized) {
    return <>{children}</>;
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      setErrorMsg('Ingresa un Código de Acceso para continuar.');
      return;
    }

    const authorized = getAuthorizedCodes();
    if (!authorized.has(normalized)) {
      setErrorMsg('Código de Acceso inválido. Verifica tus credenciales con el administrador.');
      return;
    }

    try {
      sessionStorage.setItem(ACCESS_SESSION_KEY, normalized);
    } catch {
      // Ignore storage errors
    }
    setErrorMsg(null);
    setCode('');
    onAuthorized();
  };

  return (
    <main className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.14)_0%,rgba(2,6,23,0.97)_68%)]" />

      <div className="relative z-10 w-full max-w-sm bg-slate-900/95 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-6 pt-6 pb-4 text-center space-y-3 border-b border-slate-800/80 bg-slate-950/50">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-600/15 border border-emerald-500/50 flex items-center justify-center shadow-lg shadow-emerald-950/60">
            <img
              src="/icon.svg"
              alt="Escudo de acceso a Pizarra Táctica IA"
              width={44}
              height={44}
              fetchPriority="high"
              decoding="sync"
              className="w-11 h-11"
            />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-white">
              Pizarra Táctica <span className="text-emerald-400">IA</span>
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Acceso restringido a cuerpo técnico autorizado
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="access-code-input"
              className="block text-xs font-bold text-slate-200 flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
              <span>Código de Acceso</span>
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                id="access-code-input"
                type={showCode ? 'text' : 'password'}
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                autoComplete="off"
                placeholder="Ingresa tu código..."
                className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl pl-3.5 pr-11 py-2.5 text-sm text-white font-mono tracking-wider"
              />
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                aria-label={showCode ? 'Ocultar código de acceso' : 'Mostrar código de acceso'}
                title={showCode ? 'Ocultar código' : 'Mostrar código'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white touch-manipulation"
              >
                {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-700/70 text-red-200 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 transition-all touch-manipulation"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Ingresar a la Pizarra</span>
          </button>
        </form>
      </div>
    </main>
  );
};
