import React from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Tablet,
} from 'lucide-react';
import {
  DEVICE_CATEGORY_META,
  DeviceCategory,
  DeviceFingerprint,
} from '../../utils/deviceFingerprint';
import { DeviceSlot, UserDevicesDoc } from '../../services/deviceLockService';

interface DeviceLimitModalProps {
  userEmail: string;
  currentFingerprint: DeviceFingerprint;
  occupyingDevice: DeviceSlot;
  userDevices: UserDevicesDoc | null;
  retrying: boolean;
  onRetry: () => void;
  onSignOut: () => void;
}

const ORDERED_CATEGORIES: DeviceCategory[] = ['desktop', 'tablet', 'mobile'];

function formatDateTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(new Date(timestamp));
  } catch {
    return '-';
  }
}

function getBlockedHeadlineMessage(deviceType: DeviceCategory): string {
  if (deviceType === 'mobile') {
    return 'Ya existe un Teléfono vinculado a esta cuenta. El plan permite máximo 1 PC, 1 Tablet y 1 Teléfono.';
  }
  const meta = DEVICE_CATEGORY_META[deviceType];
  return `Ya existe ${meta.articleLabel} vinculada a esta cuenta. El plan permite máximo 1 PC, 1 Tablet y 1 Teléfono.`;
}

function renderCategoryIcon(category: DeviceCategory, className: string) {
  if (category === 'desktop') return <Monitor className={className} />;
  if (category === 'tablet') return <Tablet className={className} />;
  return <Smartphone className={className} />;
}

export const DeviceLimitModal: React.FC<DeviceLimitModalProps> = ({
  userEmail,
  currentFingerprint,
  occupyingDevice,
  userDevices,
  retrying,
  onRetry,
  onSignOut,
}) => {
  const activeCategoryMeta = DEVICE_CATEGORY_META[currentFingerprint.deviceType];

  return (
    <main
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="device-limit-title"
      className="min-h-[100dvh] w-screen bg-slate-950 text-slate-100 flex items-center justify-center p-3 sm:p-4 relative overflow-y-auto"
    >
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,rgba(239,68,68,0.14)_0%,rgba(2,6,23,0.98)_68%)]" />

      <div className="relative z-10 w-full max-w-lg bg-slate-900/95 border border-red-500/40 rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-slate-800 bg-slate-950/70 flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6 text-red-400" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-red-300 mb-0.5">
              <Lock className="w-3.5 h-3.5" />
              <span>Control de seguridad por dispositivo</span>
            </div>
            <h1
              id="device-limit-title"
              className="text-base sm:text-lg font-black text-white leading-snug"
            >
              Acceso bloqueado: cupo de dispositivo ocupado
            </h1>
            {userEmail && (
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                Cuenta: <span className="text-slate-200 font-semibold">{userEmail}</span>
              </p>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="p-3.5 rounded-xl bg-red-950/45 border border-red-700/60 text-xs sm:text-sm text-red-100 leading-relaxed">
            {getBlockedHeadlineMessage(currentFingerprint.deviceType)}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-600/40 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  Equipo vinculado ({activeCategoryMeta.label})
                </span>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                {renderCategoryIcon(
                  currentFingerprint.deviceType,
                  'w-4 h-4 text-emerald-400 shrink-0'
                )}
                <span className="truncate">{occupyingDevice.deviceName}</span>
              </div>
              <div className="text-[11px] text-slate-400 space-y-0.5">
                <div>Vinculado: {formatDateTime(occupyingDevice.linkedAt)}</div>
                <div>Última actividad: {formatDateTime(occupyingDevice.lastActive)}</div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-950 border border-red-600/40 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-red-300">
                  Este equipo — Bloqueado
                </span>
                <Lock className="w-3.5 h-3.5 text-red-400 shrink-0" />
              </div>
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                {renderCategoryIcon(
                  currentFingerprint.deviceType,
                  'w-4 h-4 text-red-400 shrink-0'
                )}
                <span className="truncate">{currentFingerprint.deviceName}</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Categoría detectada: <span className="text-slate-200 font-semibold">{activeCategoryMeta.slotTitle}</span>. No coincide con el hardware autorizado.
              </p>
            </div>
          </div>

          {userDevices && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Estado de los 3 cupos de la cuenta
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {ORDERED_CATEGORIES.map((category) => {
                  const slot = userDevices[category];
                  const meta = DEVICE_CATEGORY_META[category];
                  const isCurrentCategory = category === currentFingerprint.deviceType;
                  return (
                    <div
                      key={category}
                      className={`p-2.5 rounded-xl border text-xs ${
                        isCurrentCategory
                          ? 'bg-red-950/25 border-red-700/50'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-slate-200">
                        {renderCategoryIcon(category, 'w-3.5 h-3.5 text-slate-400 shrink-0')}
                        <span>{meta.label}</span>
                      </div>
                      {slot ? (
                        <div className="mt-1 text-[11px] text-amber-300 font-semibold truncate">
                          {slot.deviceName}
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-emerald-400 font-semibold">
                          Disponible
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 leading-relaxed">
            Para utilizar este equipo, ingresa desde uno de tus dispositivos ya autorizados, abre{' '}
            <strong className="text-white">Ajustes, Cuenta y Perfil → Dispositivos vinculados</strong>{' '}
            y desvincula el cupo de <strong className="text-white">{activeCategoryMeta.label}</strong>{' '}
            (límite de seguridad: máximo 2 desvinculaciones cada 30 días).
          </div>
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-slate-800 bg-slate-950/70 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all touch-manipulation"
          >
            {retrying ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>Reintentar verificación</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            disabled={retrying}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-red-950/70 disabled:opacity-60 border border-slate-700 hover:border-red-700/70 text-slate-200 hover:text-red-200 text-xs font-bold flex items-center justify-center gap-2 transition-all touch-manipulation"
          >
            <LogOut className="w-4 h-4" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>
    </main>
  );
};
