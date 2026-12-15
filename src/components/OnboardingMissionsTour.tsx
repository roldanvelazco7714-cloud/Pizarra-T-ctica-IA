import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  CheckCircle2,
  X,
} from 'lucide-react';

export const ONBOARDING_MISSIONS_STORAGE_KEY = 'ptia_onboarding_7_missions_done_v1';

export interface OnboardingMissionStep {
  step: number;
  title: string;
  subtitle: string;
  description: string;
  tip: string;
}

export const SEVEN_MISSIONS: ReadonlyArray<OnboardingMissionStep> = [
  {
    step: 1,
    title: 'Elige tu Superficie de Juego',
    subtitle: 'Botón superior "Campos" (2D y 3D)',
    description:
      'Inicias en Fútbol 11 reglamentario. Desde "Campos" puedes alternar entre Fútbol 11, Fútbol 9, 5 Carriles, Media Cancha o Campo Liso sincronizados en 2D y 3D.',
    tip: 'Tus cambios de superficie se guardan automáticamente para tu próxima sesión.',
  },
  {
    step: 2,
    title: 'Gestiona tu Plantel y Comodines',
    subtitle: 'Barras superior (Equipo A), inferior (Equipo B) y Comodines',
    description:
      'Arrastra o toca dorsales para sumar o quitar jugadores en cancha. Usa el selector "Comodines" para insertar C1..C8 con colores individuales.',
    tip: 'Activa el ícono de ojo para mostrar u ocultar los nombres de tus jugadores.',
  },
  {
    step: 3,
    title: 'Carga Sistemas Tácticos en un Clic',
    subtitle: 'Botón "Sistemas" en la barra lateral',
    description:
      'Aplica formaciones preconfiguradas (1-4-3-3, 1-4-2-3-1, 1-3-2-3, etc.) o guarda tus propios sistemas personalizados.',
    tip: 'Funciona tanto para Fútbol 11 como para Fútbol 9.',
  },
  {
    step: 4,
    title: 'Dibuja Pases, Zonas y Materiales',
    subtitle: 'Barra izquierda de herramientas tácticas',
    description:
      'Traza líneas de pase, desmarques discontinuos, zonas sombreadas y coloca conos, platos, vallas o arcos móviles directamente sobre el césped.',
    tip: 'Todos los elementos se arrastran con ratón o tacto en tablet y móvil.',
  },
  {
    step: 5,
    title: 'Anima Secuencias Paso a Paso',
    subtitle: 'Línea de tiempo inferior (Timeline)',
    description:
      'Graba fotogramas (Paso 1, Paso 2, ..., hasta 30 pasos) y reprodúcelos con interpolación continua y Smart Pass automático.',
    tip: 'Alterna entre "Estática" y "Animación" cuando necesites diseñar sin pasos intermedios.',
  },
  {
    step: 6,
    title: 'Asistente Metodológico IA y Candado 🔒',
    subtitle: 'Panel derecho con Reglas del DT',
    description:
      'Describe tu tarea (rondos, salidas, presión alta o 3 rectángulos). Ancla tu ejercicio con el Candado 🔒 para crear y mutar variantes sin perder la Base.',
    tip: 'Guarda Patrones Modelo ⭐ y enseña correcciones 👎 para personalizar tu IA.',
  },
  {
    step: 7,
    title: 'Exporta Fichas PDF, PPTX y Vídeo Fluido',
    subtitle: 'Menú superior "Exportar" y botón PDF del Asistente',
    description:
      'Descarga tu Ficha Metodológica en PDF con Base + Variante, diapositivas PPTX, imagen PNG o Vídeo 2D/3D fluido listo para compartir con tu plantel.',
    tip: 'Puedes volver a abrir estas 7 Misiones cuando quieras desde el botón "Misiones".',
  },
];

export function shouldAutoOpenOnboardingMissions(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(ONBOARDING_MISSIONS_STORAGE_KEY) !== 'true';
  } catch {
    return false;
  }
}

export function markOnboardingMissionsDismissed(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(ONBOARDING_MISSIONS_STORAGE_KEY, 'true');
  } catch {
    // Ignore private-mode / quota errors cleanly
  }
}

interface OnboardingMissionsTourProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OnboardingMissionsTour: React.FC<OnboardingMissionsTourProps> = ({
  isOpen,
  onClose,
}) => {
  const [stepIdx, setStepIdx] = useState(0);

  if (!isOpen) return null;

  const current = SEVEN_MISSIONS[stepIdx] ?? SEVEN_MISSIONS[0];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === SEVEN_MISSIONS.length - 1;

  const handleDismiss = () => {
    markOnboardingMissionsDismissed();
    setStepIdx(0);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Tour Guiado de las 7 Misiones"
      className="fixed inset-x-2 bottom-3 sm:inset-auto sm:bottom-5 sm:right-5 z-50 w-auto sm:w-[390px] max-w-[96vw] pointer-events-auto"
    >
      <div className="bg-slate-900/98 backdrop-blur-md border border-emerald-500/60 rounded-2xl shadow-2xl shadow-black/80 overflow-hidden">
        {/* Header */}
        <div className="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-600/25 border border-emerald-500/50 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                Tour Guiado • Misión {current.step} de {SEVEN_MISSIONS.length}
              </p>
              <h3 className="text-xs sm:text-sm font-extrabold text-white truncate">
                {current.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Saltar y cerrar tour de las 7 misiones"
            className="shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 touch-manipulation"
          >
            <span>Saltar</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Progress pills */}
        <div className="px-3.5 pt-2.5 flex items-center gap-1">
          {SEVEN_MISSIONS.map((m, idx) => (
            <button
              key={m.step}
              type="button"
              onClick={() => setStepIdx(idx)}
              aria-label={`Ir a misión ${m.step}`}
              className={`h-1.5 flex-1 rounded-full transition-all touch-manipulation ${
                idx === stepIdx
                  ? 'bg-emerald-400'
                  : idx < stepIdx
                    ? 'bg-emerald-700'
                    : 'bg-slate-800 hover:bg-slate-700'
              }`}
            />
          ))}
        </div>

        {/* Body */}
        <div className="px-3.5 py-3 space-y-2">
          <p className="text-[11px] font-bold text-sky-300">{current.subtitle}</p>
          <p className="text-xs text-slate-200 leading-relaxed">{current.description}</p>
          <div className="px-2.5 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-[11px] text-emerald-200">
            <strong className="font-bold">Consejo:</strong> {current.tip}
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-3.5 py-2.5 bg-slate-950/75 border-t border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            disabled={isFirst}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 touch-manipulation"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Anterior</span>
          </button>

          {isLast ? (
            <button
              type="button"
              onClick={handleDismiss}
              className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>¡Empezar a Diseñar!</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(SEVEN_MISSIONS.length - 1, i + 1))}
              className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1 touch-manipulation"
            >
              <span>Siguiente Misión</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
