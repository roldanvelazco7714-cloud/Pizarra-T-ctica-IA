import React from 'react';
import {
  CheckCircle2,
  Crown,
  ExternalLink,
  Sparkles,
  X,
} from 'lucide-react';
import {
  FEATURE_METADATA,
  FREE_PLAN_LIMITS,
  QuotaFeatureKey,
  UserAccountDoc,
} from '../../types/subscription';

interface UpgradeProModalProps {
  isOpen: boolean;
  feature: QuotaFeatureKey | null;
  account: UserAccountDoc | null;
  onClose: () => void;
}

const PRO_BENEFITS: string[] = [
  'Asistente Metodológico IA + Dictado por Voz ilimitados',
  'Biblioteca en tu cuenta sin límite de ejercicios guardados',
  'Exportación ilimitada en Video MP4, PDF Metodológico, PNG HD y PowerPoint (.pptx)',
  'Descargas ilimitadas de fichas individuales y preparación física de todo el plantel',
];

export const UpgradeProModal: React.FC<UpgradeProModalProps> = ({
  isOpen,
  feature,
  account,
  onClose,
}) => {
  if (!isOpen) return null;

  const checkoutUrl =
    (import.meta.env.VITE_PRO_CHECKOUT_URL as string | undefined)?.trim() || '';
  const featureMeta = feature ? FEATURE_METADATA[feature] : null;
  const usage = account?.usage;

  const usageBadges: Array<{ label: string; used: number; limit: number }> = usage
    ? [
        { label: 'IA + Voz', used: usage.iaCount, limit: FREE_PLAN_LIMITS.ia },
        { label: 'Biblioteca', used: usage.savedCount, limit: FREE_PLAN_LIMITS.saved },
        { label: 'Video MP4', used: usage.mp4Count, limit: FREE_PLAN_LIMITS.mp4 },
        { label: 'PDF', used: usage.pdfCount, limit: FREE_PLAN_LIMITS.pdf },
        { label: 'PNG', used: usage.pngCount, limit: FREE_PLAN_LIMITS.png },
        { label: 'PPTX', used: usage.pptCount, limit: FREE_PLAN_LIMITS.ppt },
        {
          label: 'Ficha PF',
          used: usage.playerSheetDownloadCount,
          limit: FREE_PLAN_LIMITS.playerSheetDownload,
        },
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upgrade-pro-title"
        onPointerDown={(e) => e.stopPropagation()}
        className="w-[95vw] max-w-lg max-h-[92dvh] bg-slate-900 border border-amber-500/50 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-amber-950/30">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h2
                id="upgrade-pro-title"
                className="text-base font-black text-white truncate"
              >
                Pizarra Táctica IA — Plan Pro
              </h2>
              <p className="text-[11px] text-amber-200/90 truncate">
                Desbloqueo total para tu cuerpo técnico en cualquier dispositivo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de Plan Pro"
            className="min-w-[36px] min-h-[36px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-5 space-y-4">
          {featureMeta ? (
            <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/40 space-y-1">
              <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                Límite alcanzado: {featureMeta.label}
              </div>
              <p className="text-xs text-slate-100 leading-relaxed">
                {featureMeta.limitDescription}
              </p>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-emerald-950/35 border border-emerald-500/40 text-xs text-emerald-100 leading-relaxed">
              Estás utilizando el <strong>Plan Gratis</strong>. Pasa al <strong>Plan Pro</strong> para eliminar todos los topes por cuenta.
            </div>
          )}

          {usageBadges.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Consumo actual de tu cuenta ({account?.email || 'Usuario'})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {usageBadges.map((item) => {
                  const exhausted = item.used >= item.limit;
                  return (
                    <div
                      key={item.label}
                      className={`px-2.5 py-2 rounded-xl border text-xs ${
                        exhausted
                          ? 'bg-red-950/40 border-red-700/60 text-red-200'
                          : 'bg-slate-950 border-slate-800 text-slate-200'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400 font-semibold truncate">
                        {item.label}
                      </div>
                      <div className="font-mono font-bold text-xs">
                        {Math.min(item.used, item.limit)} / {item.limit}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-950/85 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Sparkles className="w-4 h-4" />
              <span>Todo lo que desbloquea el Plan Pro</span>
            </div>
            <ul className="space-y-2">
              {PRO_BENEFITS.map((benefit) => (
                <li
                  key={benefit}
                  className="flex items-start gap-2 text-xs text-slate-200 leading-snug"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="shrink-0 p-4 border-t border-slate-800 bg-slate-950/70 flex flex-col sm:flex-row gap-2">
          {checkoutUrl ? (
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-black flex items-center justify-center gap-2 shadow-lg touch-manipulation"
            >
              <Crown className="w-4 h-4" />
              <span>Pasar al Plan Pro</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <div className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-amber-950/50 border border-amber-600/50 text-amber-200 text-[11px] font-semibold flex items-center justify-center text-center">
              Configura <code className="mx-1 text-white">VITE_PRO_CHECKOUT_URL</code> para habilitar el enlace de pago externo.
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold touch-manipulation"
          >
            Seguir en Plan Gratis
          </button>
        </div>
      </div>
    </div>
  );
};
