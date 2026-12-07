import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  isFirebaseConfigured,
  missingFirebaseEnvVars,
} from '../services/firebaseClient';
import { sanitizeEmailInput, sanitizeText } from '../utils/sanitize';
import { DeviceLimitModal } from './Modals/DeviceLimitModal';

type AuthTab = 'login' | 'register';

interface AccessGateProps {
  isSplashActive?: boolean;
  children: React.ReactNode;
}

export const AccessGate: React.FC<AccessGateProps> = ({
  isSplashActive = false,
  children,
}) => {
  const {
    user,
    authLoading,
    authError,
    deviceStatus,
    deviceFingerprint,
    userDevices,
    blockedByDevice,
    deviceError,
    deviceRetrying,
    clearAuthError,
    signInWithEmail,
    registerWithEmail,
    signInWithGoogle,
    resetPassword,
    retryDeviceVerification,
    signOutUser,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!authLoading && isFirebaseConfigured && !user && !isSplashActive) {
      emailInputRef.current?.focus();
    }
  }, [authLoading, user, isSplashActive]);

  if (authLoading) {
    return (
      <main className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
          <p className="text-xs font-semibold text-slate-300">
            Verificando sesión de usuario...
          </p>
        </div>
      </main>
    );
  }

  if (!isFirebaseConfigured) {
    return (
      <main className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-amber-500/50 rounded-2xl p-6 space-y-4 shadow-2xl">
          <div className="flex items-center gap-2.5 text-amber-300">
            <Wrench className="w-5 h-5 shrink-0" />
            <h1 className="text-base font-bold text-white">
              Configuración de Firebase pendiente
            </h1>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Agrega las siguientes variables de entorno en <code className="text-emerald-300">.env.local</code> (o en Vercel) para habilitar el inicio de sesión obligatorio:
          </p>
          <ul className="space-y-1 bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-amber-200">
            {missingFirebaseEnvVars.map((envName) => (
              <li key={envName}>{envName}</li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  if (user) {
    if (deviceStatus === 'idle' || deviceStatus === 'checking') {
      return (
        <main className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
          <div className="flex flex-col items-center gap-3 text-center">
            <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
            <p className="text-xs font-semibold text-slate-300">
              Verificando sesión y dispositivo autorizado...
            </p>
          </div>
        </main>
      );
    }

    if (deviceStatus === 'blocked' && deviceFingerprint && blockedByDevice) {
      return (
        <DeviceLimitModal
          userEmail={user.email || ''}
          currentFingerprint={deviceFingerprint}
          occupyingDevice={blockedByDevice}
          userDevices={userDevices}
          retrying={deviceRetrying}
          onRetry={() => {
            void retryDeviceVerification();
          }}
          onSignOut={() => {
            void signOutUser();
          }}
        />
      );
    }

    if (deviceStatus !== 'authorized') {
      return (
        <main
          role="alertdialog"
          aria-modal="true"
          className="min-h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-slate-900 border border-amber-500/50 rounded-2xl p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-amber-300">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-bold text-white">
                No se pudo validar el dispositivo
              </h1>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {deviceError ||
                'No se pudo confirmar la autorización de este dispositivo. Comprueba tu conexión e intenta nuevamente.'}
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  void retryDeviceVerification();
                }}
                disabled={deviceRetrying}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 touch-manipulation"
              >
                {deviceRetrying ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>Reintentar verificación</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void signOutUser();
                }}
                disabled={deviceRetrying}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-red-950/70 disabled:opacity-60 border border-slate-700 hover:border-red-700/70 text-slate-200 hover:text-red-200 text-xs font-bold flex items-center justify-center gap-2 touch-manipulation"
              >
                <LogOut className="w-4 h-4" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </main>
      );
    }

    return <>{children}</>;
  }

  const switchTab = (nextTab: AuthTab) => {
    setTab(nextTab);
    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || googleSubmitting) return;

    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();

    const cleanEmail = sanitizeEmailInput(email);
    const cleanDisplayName = sanitizeText(displayName, 60);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Ingresa un correo electrónico válido.');
      return;
    }
    if (password.length < 6 || password.length > 128) {
      setLocalError('La contraseña debe tener entre 6 y 128 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      if (tab === 'register') {
        await registerWithEmail(cleanEmail, password, cleanDisplayName);
      } else {
        await signInWithEmail(cleanEmail, password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (submitting || googleSubmitting) return;
    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();
    setGoogleSubmitting(true);
    try {
      await signInWithGoogle();
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    if (submitting || googleSubmitting) return;
    setLocalError(null);
    setInfoMsg(null);
    clearAuthError();

    const cleanEmail = sanitizeEmailInput(email);
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setLocalError('Escribe un correo electrónico válido arriba para enviarte el enlace de recuperación.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = await resetPassword(cleanEmail);
      if (ok) {
        setInfoMsg(
          `Te enviamos un enlace para restablecer tu contraseña a ${cleanEmail}.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const visibleError = localError || authError;

  return (
    <main className="min-h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-3 sm:p-4 relative overflow-y-auto">
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.14)_0%,rgba(2,6,23,0.97)_68%)]" />

      <div className="relative z-10 w-full max-w-md bg-slate-900/95 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-6 pt-5 pb-4 text-center space-y-2.5 border-b border-slate-800/80 bg-slate-950/50">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600/15 border border-emerald-500/50 flex items-center justify-center shadow-lg shadow-emerald-950/60">
            <img
              src="/icon.svg"
              alt="Escudo de acceso a Pizarra Táctica IA"
              width={40}
              height={40}
              fetchPriority="high"
              decoding="sync"
              className="w-10 h-10"
            />
          </div>
          <div>
            <h1 className="text-xl font-black tracking-tight text-white">
              Pizarra Táctica <span className="text-emerald-400">IA</span>
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              Inicia sesión o regístrate para sincronizar tu cuenta y cupos en cualquier dispositivo
            </p>
          </div>
        </div>

        {/* Auth Mode Tabs */}
        <div className="grid grid-cols-2 p-1.5 mx-5 mt-4 rounded-xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => switchTab('login')}
            className={`min-h-[38px] rounded-lg text-xs font-bold transition-all touch-manipulation ${
              tab === 'login'
                ? 'bg-emerald-700 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Iniciar Sesión
          </button>
          <button
            type="button"
            onClick={() => switchTab('register')}
            className={`min-h-[38px] rounded-lg text-xs font-bold transition-all touch-manipulation ${
              tab === 'register'
                ? 'bg-emerald-700 text-white shadow'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Crear Cuenta Gratis
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          {tab === 'register' && (
            <div className="space-y-1">
              <label
                htmlFor="auth-name-input"
                className="block text-xs font-bold text-slate-200"
              >
                Nombre del Entrenador (opcional)
              </label>
              <input
                id="auth-name-input"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                placeholder="Ej: DT Martín Pérez"
                className="w-full min-h-[42px] bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl px-3.5 py-2 text-sm text-white"
              />
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="auth-email-input"
              className="flex items-center gap-1.5 text-xs font-bold text-slate-200"
            >
              <Mail className="w-3.5 h-3.5 text-emerald-400" />
              <span>Correo electrónico</span>
            </label>
            <input
              ref={emailInputRef}
              id="auth-email-input"
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (localError || authError) {
                  setLocalError(null);
                  clearAuthError();
                }
              }}
              autoComplete="email"
              placeholder="dt@clubfutbol.com"
              className="w-full min-h-[42px] bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl px-3.5 py-2 text-sm text-white"
              required
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="auth-password-input"
                className="flex items-center gap-1.5 text-xs font-bold text-slate-200"
              >
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>Contraseña</span>
              </label>
              {tab === 'login' && (
                <button
                  type="button"
                  onClick={handlePasswordReset}
                  className="text-[11px] font-semibold text-emerald-300 hover:text-emerald-200 underline underline-offset-2 touch-manipulation py-0.5"
                >
                  Olvidé mi contraseña
                </button>
              )}
            </div>
            <div className="relative">
              <input
                id="auth-password-input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (localError || authError) {
                    setLocalError(null);
                    clearAuthError();
                  }
                }}
                autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                placeholder="Mínimo 6 caracteres"
                className="w-full min-h-[42px] bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl pl-3.5 pr-11 py-2 text-sm text-white"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white touch-manipulation"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {visibleError && (
            <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-700/70 text-red-200 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{visibleError}</span>
            </div>
          )}

          {infoMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-600/60 text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || googleSubmitting}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-700 to-teal-700 hover:from-emerald-600 hover:to-teal-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/50 transition-all touch-manipulation"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : tab === 'register' ? (
              <UserPlus className="w-4 h-4" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>
              {tab === 'register' ? 'Crear Cuenta y Entrar' : 'Ingresar a la Pizarra'}
            </span>
          </button>

          <div className="relative flex items-center py-1">
            <div className="flex-1 border-t border-slate-800" />
            <span className="px-3 text-[11px] font-semibold text-slate-400">
              o continúa con
            </span>
            <div className="flex-1 border-t border-slate-800" />
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={submitting || googleSubmitting}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-60 border border-slate-600 text-white text-xs font-bold flex items-center justify-center gap-2.5 transition-all touch-manipulation"
          >
            {googleSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.22 7.21 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.02 14.03c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.17H1.01A11.98 11.98 0 0 0 0 11.67c0 1.93.46 3.75 1.01 5.5l4.01-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.79 0 3.4.62 4.67 1.82l3.5-3.5C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.78 1.01 6.17l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
                />
              </svg>
            )}
            <span>Continuar con Google</span>
          </button>
        </form>
      </div>
    </main>
  );
};
