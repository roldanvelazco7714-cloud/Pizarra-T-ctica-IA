import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  CheckCircle2,
  X,
} from 'lucide-react';

export const ONBOARDING_MISSIONS_STORAGE_KEY = 'ptia_onboarding_7_missions_done_v1';

export type SpotlightPlacement = 'bottom' | 'top' | 'right' | 'left';

export interface OnboardingMissionStep {
  step: number;
  title: string;
  subtitle: string;
  description: string;
  tip: string;
  preferredPlacement: SpotlightPlacement;
}

export const SEVEN_MISSIONS: ReadonlyArray<OnboardingMissionStep> = [
  {
    step: 1,
    title: 'Elige tu Superficie de Juego',
    subtitle: 'Selector superior "Campos" (2D y 3D)',
    description:
      'Inicias en Fútbol 11 reglamentario. Desde "Campos" puedes alternar entre Fútbol 11, Fútbol 9, 5 Carriles, Media Cancha o Campo Liso sincronizados en 2D y 3D.',
    tip: 'Tus cambios de superficie se guardan automáticamente para tu próxima sesión.',
    preferredPlacement: 'bottom',
  },
  {
    step: 2,
    title: 'Herramientas de Dibujo y Fichas',
    subtitle: 'Barra lateral izquierda de herramientas tácticas',
    description:
      'Traza líneas de pase, desmarques discontinuos, zonas sombreadas, coloca conos, platos, vallas o arcos móviles y accede a Sistemas Tácticos y Plantel.',
    tip: 'Todos los elementos se arrastran con ratón o tacto en tablet y móvil.',
    preferredPlacement: 'right',
  },
  {
    step: 3,
    title: 'Vistas 2D / 3D y Estática / Animación',
    subtitle: 'Conmutadores superiores de visualización y modo',
    description:
      'Alterna en un clic entre pizarra 2D de precisión y estadio 3D interactivo, y elige entre Pizarra Estática (edición libre) o Modo Animación paso a paso.',
    tip: 'En 3D puedes cambiar la cámara a Aérea, Tribuna o Ras de Césped.',
    preferredPlacement: 'bottom',
  },
  {
    step: 4,
    title: 'Anima tu Línea de Tiempo',
    subtitle: 'Barra inferior: Pasos, Grabar Fotograma y Play',
    description:
      'Graba fotogramas (Paso 1, Paso 2, ..., hasta 30 pasos), ajusta la velocidad y reprodúcelos con interpolación fluida y Smart Pass automático.',
    tip: 'Cada paso que grabes se exportará íntegro en tu PDF y en el Vídeo 2D a 60 FPS.',
    preferredPlacement: 'top',
  },
  {
    step: 5,
    title: 'Asistente Metodológico IA',
    subtitle: 'Panel derecho: Parámetros Tácticos Rápidos y Prompt',
    description:
      'Describe tu tarea (rondos, salidas, presión alta o 3 rectángulos), ajusta modalidad y espacio, y personaliza tu metodología con Reglas del DT y Patrones Modelo ⭐.',
    tip: 'Usa 👎 Corregir si deseas enseñar una prohibición táctica permanente a tu IA.',
    preferredPlacement: 'left',
  },
  {
    step: 6,
    title: 'Candado de Base y Variantes 🔒',
    subtitle: 'Botón "Anclar ejercicio actual como Base"',
    description:
      'Ancla el ejercicio activo del tablero como Base fija para generar y mutar una Variante táctica en vivo sin duplicar tarjetas ni perder tu diseño original.',
    tip: 'Al anclar la base puedes pedir progresiones (ej. cambiar de 2 a 6 rondos o sumar comodines).',
    preferredPlacement: 'left',
  },
  {
    step: 7,
    title: 'Exporta PDF, PPTX y Vídeo 2D 60 FPS',
    subtitle: 'Menú superior "Exportar"',
    description:
      'Descarga tu Ficha Metodológica PDF, diapositivas PPTX, imagen PNG en alta resolución o Vídeo 2D fluido a 60 FPS con todos los fotogramas de tu línea de tiempo.',
    tip: 'Puedes volver a abrir este Tour Spotlight cuando quieras desde el botón "Misiones".',
    preferredPlacement: 'bottom',
  },
];

export interface SpotlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotlightCardPosition {
  left: number;
  top: number;
  width: number;
}

const VIEWPORT_MARGIN = 12;
const SPOTLIGHT_GAP = 14;
const DEFAULT_CARD_HEIGHT = 276;

/**
 * Pure dynamic positioning calculator for the spotlight tooltip card.
 * Places the card adjacent to the highlighted control (preferred side first,
 * then fallback sides) and clamps strictly inside the visible viewport on
 * desktop, tablet, and mobile screens.
 */
export function computeSpotlightCardPosition(
  targetRect: SpotlightRect | null,
  viewportW: number,
  viewportH: number,
  preferredPlacement: SpotlightPlacement = 'bottom',
  cardHeight = DEFAULT_CARD_HEIGHT
): SpotlightCardPosition {
  const safeVw = Math.max(300, viewportW);
  const safeVh = Math.max(360, viewportH);
  const width = Math.min(372, Math.max(264, safeVw - VIEWPORT_MARGIN * 2));
  const estH = Math.min(cardHeight, safeVh - VIEWPORT_MARGIN * 2);

  if (!targetRect || targetRect.width <= 0 || targetRect.height <= 0) {
    return {
      left: Math.round((safeVw - width) / 2),
      top: Math.max(VIEWPORT_MARGIN, Math.round(safeVh - estH - 20)),
      width,
    };
  }

  const targetRight = targetRect.left + targetRect.width;
  const targetBottom = targetRect.top + targetRect.height;
  const targetCenterX = targetRect.left + targetRect.width / 2;
  const targetCenterY = targetRect.top + targetRect.height / 2;

  const isCompactViewport = safeVw < 640;

  const order: SpotlightPlacement[] = isCompactViewport
    ? preferredPlacement === 'top'
      ? ['top', 'bottom']
      : ['bottom', 'top']
    : (() => {
        const all: SpotlightPlacement[] = ['bottom', 'top', 'right', 'left'];
        return [preferredPlacement, ...all.filter((p) => p !== preferredPlacement)];
      })();

  const fitsPlacement = (placement: SpotlightPlacement): boolean => {
    if (placement === 'bottom') {
      return targetBottom + SPOTLIGHT_GAP + estH + VIEWPORT_MARGIN <= safeVh;
    }
    if (placement === 'top') {
      return targetRect.top - SPOTLIGHT_GAP - estH >= VIEWPORT_MARGIN;
    }
    if (placement === 'right') {
      return targetRight + SPOTLIGHT_GAP + width + VIEWPORT_MARGIN <= safeVw;
    }
    return targetRect.left - SPOTLIGHT_GAP - width >= VIEWPORT_MARGIN;
  };

  const chosen = order.find(fitsPlacement) ?? order[0];

  let rawLeft = targetCenterX - width / 2;
  let rawTop = targetBottom + SPOTLIGHT_GAP;

  if (chosen === 'bottom') {
    rawLeft = targetCenterX - width / 2;
    rawTop = targetBottom + SPOTLIGHT_GAP;
  } else if (chosen === 'top') {
    rawLeft = targetCenterX - width / 2;
    rawTop = targetRect.top - SPOTLIGHT_GAP - estH;
  } else if (chosen === 'right') {
    rawLeft = targetRight + SPOTLIGHT_GAP;
    rawTop = targetCenterY - estH / 2;
  } else {
    rawLeft = targetRect.left - SPOTLIGHT_GAP - width;
    rawTop = targetCenterY - estH / 2;
  }

  // On narrow mobile screens where target is very tall (e.g. full-height AI drawer),
  // anchor the card cleanly at the bottom edge so controls remain readable.
  if (isCompactViewport && targetRect.height > safeVh * 0.55) {
    rawLeft = (safeVw - width) / 2;
    rawTop = safeVh - estH - VIEWPORT_MARGIN;
  }

  const clampedLeft = Math.min(
    Math.max(VIEWPORT_MARGIN, Math.round(rawLeft)),
    Math.max(VIEWPORT_MARGIN, Math.round(safeVw - width - VIEWPORT_MARGIN))
  );
  const clampedTop = Math.min(
    Math.max(VIEWPORT_MARGIN, Math.round(rawTop)),
    Math.max(VIEWPORT_MARGIN, Math.round(safeVh - estH - VIEWPORT_MARGIN))
  );

  return {
    left: clampedLeft,
    top: clampedTop,
    width,
  };
}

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
  onStepChange?: (step: number) => void;
}

export const OnboardingMissionsTour: React.FC<OnboardingMissionsTourProps> = ({
  isOpen,
  onClose,
  onStepChange,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [measuredCardH, setMeasuredCardH] = useState<number>(DEFAULT_CARD_HEIGHT);

  const current = SEVEN_MISSIONS[stepIdx] ?? SEVEN_MISSIONS[0];

  const findTargetElement = useCallback((step: number): HTMLElement | null => {
    if (typeof document === 'undefined') return null;
    const primary = document.querySelector<HTMLElement>(`[data-tour-step="${step}"]`);
    if (primary) {
      const r = primary.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return primary;
    }
    const fallback = document.querySelector<HTMLElement>(`[data-tour-fallback="${step}"]`);
    if (fallback) {
      const r = fallback.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return fallback;
    }
    return primary;
  }, []);

  const measureTarget = useCallback(
    (scrollIntoViewIfNeeded = false) => {
      if (!isOpen || typeof window === 'undefined') return;
      setViewport({ w: window.innerWidth, h: window.innerHeight });

      const el = findTargetElement(current.step);
      if (!el) {
        setTargetRect(null);
        return;
      }

      if (scrollIntoViewIfNeeded) {
        const initialRect = el.getBoundingClientRect();
        const isOutOfView =
          initialRect.top < 8 ||
          initialRect.bottom > window.innerHeight - 8 ||
          initialRect.left < 8 ||
          initialRect.right > window.innerWidth - 8;
        if (isOutOfView) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
        }
      }

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        setTargetRect(null);
        return;
      }

      // Clamp highlight box inside viewport so oversized containers stay crisp
      const left = Math.max(2, Math.min(rect.left, window.innerWidth - 4));
      const top = Math.max(2, Math.min(rect.top, window.innerHeight - 4));
      const right = Math.min(window.innerWidth - 2, rect.right);
      const bottom = Math.min(window.innerHeight - 2, rect.bottom);

      setTargetRect({
        left,
        top,
        width: Math.max(16, right - left),
        height: Math.max(16, bottom - top),
      });
    },
    [current.step, findTargetElement, isOpen]
  );

  // Notify parent workspace when active step changes (e.g. to open AI drawer for steps 5 & 6)
  useEffect(() => {
    if (!isOpen) return;
    onStepChange?.(current.step);
  }, [current.step, isOpen, onStepChange]);

  // Measure card height after render so vertical clamping is exact
  useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const h = cardRef.current.getBoundingClientRect().height;
    if (h > 40) {
      setMeasuredCardH(Math.ceil(h));
    }
  }, [isOpen, stepIdx, viewport.w]);

  // Measure target rect on open/step change + retries for lazy-loaded panels + resize/scroll tracking
  useEffect(() => {
    if (!isOpen) {
      setTargetRect(null);
      return;
    }

    measureTarget(true);

    const retryTimers = [
      window.setTimeout(() => measureTarget(true), 80),
      window.setTimeout(() => measureTarget(false), 260),
      window.setTimeout(() => measureTarget(false), 520),
    ];

    const handleViewportChange = () => measureTarget(false);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    let resizeObserver: ResizeObserver | null = null;
    const el = findTargetElement(current.step);
    if (el && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => measureTarget(false));
      resizeObserver.observe(el);
    }

    return () => {
      retryTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      resizeObserver?.disconnect();
    };
  }, [current.step, findTargetElement, isOpen, measureTarget]);

  if (!isOpen) return null;

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === SEVEN_MISSIONS.length - 1;

  const handleDismiss = () => {
    markOnboardingMissionsDismissed();
    setStepIdx(0);
    onClose();
  };

  const cardPos = computeSpotlightCardPosition(
    targetRect,
    viewport.w,
    viewport.h,
    current.preferredPlacement,
    measuredCardH
  );

  const pad = 5;
  const spotlightStyle: React.CSSProperties | null = targetRect
    ? {
        left: Math.max(2, targetRect.left - pad),
        top: Math.max(2, targetRect.top - pad),
        width: Math.min(viewport.w - 4, targetRect.width + pad * 2),
        height: Math.min(viewport.h - 4, targetRect.height + pad * 2),
        boxShadow:
          '0 0 0 9999px rgba(2, 6, 23, 0.72), 0 0 0 3px rgba(52, 211, 153, 0.95), 0 0 26px 6px rgba(16, 185, 129, 0.65)',
      }
    : null;

  return (
    <>
      {/* Dimmed Backdrop / Spotlight Cutout Overlay */}
      {spotlightStyle ? (
        <div
          aria-hidden="true"
          data-tour-spotlight-ring={current.step}
          className="fixed z-[60] rounded-xl border-2 border-emerald-400 pointer-events-none transition-all duration-300 ease-out"
          style={spotlightStyle}
        >
          <span className="absolute -inset-1 rounded-xl border-2 border-emerald-300/80 animate-pulse pointer-events-none" />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[60] bg-slate-950/65 pointer-events-none transition-opacity duration-200"
        />
      )}

      {/* Floating Positioned Mission Card */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-label="Tour Guiado de las 7 Misiones"
        className="fixed z-[70] pointer-events-auto transition-all duration-300 ease-out"
        style={{
          left: `${cardPos.left}px`,
          top: `${cardPos.top}px`,
          width: `${cardPos.width}px`,
          maxWidth: 'calc(100vw - 24px)',
        }}
      >
        <div className="bg-slate-900/98 backdrop-blur-md border border-emerald-400/75 rounded-2xl shadow-2xl shadow-black/90 overflow-hidden">
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-600/25 border border-emerald-500/50 flex items-center justify-center shrink-0">
                <Compass className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                  Tour Spotlight • Misión {current.step} de {SEVEN_MISSIONS.length}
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
    </>
  );
};
