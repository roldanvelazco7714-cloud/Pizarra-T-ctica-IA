import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  CheckCircle2,
  Minus,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';

export const ONBOARDING_MISSIONS_STORAGE_KEY = 'ptia_onboarding_7_missions_done_v1';
export const SAMPLE_MISSION_5_PROMPT =
  'Rondo 4v1 en cuadrado sobre campo liso con 4 apoyos exteriores y 1 recuperador central';

/**
 * Strictly identifies phone viewports (portrait or landscape) so desktop (>= 1024)
 * and tablet (>= 640 && height >= 500) layouts remain 100% untouched.
 */
export function isMobileTourViewport(viewportW: number, viewportH: number): boolean {
  return viewportW < 640 || viewportH < 500;
}

export type SpotlightPlacement = 'bottom' | 'top' | 'right' | 'left' | 'corner-top-right';

export interface OnboardingMissionStep {
  step: number;
  title: string;
  subtitle: string;
  description: string;
  tip: string;
  preferredPlacement: SpotlightPlacement;
  targetSelectors: ReadonlyArray<string>;
  accentSelectors?: ReadonlyArray<string>;
  fallbackSelector?: string;
}

export const SEVEN_MISSIONS: ReadonlyArray<OnboardingMissionStep> = [
  {
    step: 1,
    title: 'Elige tu Superficie de Juego',
    subtitle: 'Selector superior "Campos" (2D y 3D)',
    description:
      'Haz clic en "Campos" para explorar Fútbol 11, Fútbol 9, 5 Carriles, Media Cancha o Campo Liso. Todo el menú desplegable queda visible y operativo en 2D y 3D.',
    tip: 'Tus cambios de superficie se guardan automáticamente para tu próxima sesión.',
    preferredPlacement: 'right',
    targetSelectors: ['[data-tour-step="1"]'],
  },
  {
    step: 2,
    title: 'Herramientas, Sistemas y Plantel',
    subtitle: 'Barra lateral izquierda abierta con foco en Sistemas y Plantel',
    description:
      'Usa líneas de pase, desmarques, zonas y materiales. Abre "Sistemas" para cargar formaciones tácticas y "Plantel" para importar fichas individuales de jugadores y generar informes de Preparación Física (PF).',
    tip: 'Puedes abrir Sistemas o Plantel ahora mismo sin cerrar el tour para comprobarlo.',
    preferredPlacement: 'right',
    targetSelectors: [
      'aside[aria-label="Barra de herramientas tácticas"]',
      '[data-tour-step="2"]',
    ],
    accentSelectors: [
      'button[title="Sistemas Tácticos y Creador Libre"]',
      'button[title="Gestión de Plantel"]',
    ],
  },
  {
    step: 3,
    title: 'Vistas 2D / 3D y Estática / Animación',
    subtitle: 'Conmutadores superiores de visualización y modo',
    description:
      'Alterna libremente entre pizarra 2D de precisión y estadio 3D interactivo, y elige entre Pizarra Estática (edición libre) o Modo Animación paso a paso.',
    tip: 'En 3D puedes cambiar la cámara a Aérea, Tribuna o Ras de Césped.',
    preferredPlacement: 'bottom',
    targetSelectors: ['[data-tour-step="3"]'],
  },
  {
    step: 4,
    title: 'Arrastra Equipos y Graba tu Animación',
    subtitle: 'Equipo A + Equipo B (Rivales) + Cancha + Línea de Tiempo',
    description:
      'Arrastra jugadores de Equipo A (arriba) y Equipo B / Rivales (abajo) sobre el campo, traza pases o movimientos y pulsa "+ Grabar Fotograma" para crear el Paso 2 y reproducir con Play.',
    tip: 'Puedes grabar hasta 30 pasos con interpolación fluida y Smart Pass automático.',
    preferredPlacement: 'corner-top-right',
    targetSelectors: [
      '[data-tour-step="4-teamA"]',
      '[data-tour-step="4-pitch"]',
      '[data-tour-step="4-teamB"]',
      '[data-tour-step="4"]',
    ],
  },
  {
    step: 5,
    title: 'Crea con IA y Entrena tus Reglas del DT',
    subtitle: 'Asistente Metodológico IA · Guardar Patrón ⭐ y Corregir 👎',
    description:
      'Escribe tu consigna o carga el ejemplo rápido y pulsa "Generar Ejercicio con IA". Luego usa "⭐ Guardar Patrón" para memorizar lo que te gustó o "👎 No es así / Corregir" para enseñar reglas permanentes a tu IA.',
    tip: 'Tus patrones y prohibiciones quedan guardados como memoria exclusiva de tu metodología.',
    preferredPlacement: 'left',
    targetSelectors: ['[data-tour-step="5-prompt"]', '[data-tour-step="5-dt-learning"]'],
    accentSelectors: ['[data-tour-step="5-dt-learning"]'],
    fallbackSelector: '[data-tour-step="5"], [data-tour-fallback="5"]',
  },
  {
    step: 6,
    title: 'Ancla tu Ejercicio Base y Crea 1 Variante 🔒',
    subtitle: 'Botón "Anclar ejercicio actual como Base"',
    description:
      'Activa el candado sobre el ejercicio recién creado para fijar su Base y pide una progresión (ej. sumar comodines o cambiar cantidad de rondos) para generar tu primera Variante en el sistema de 2 tarjetas únicas.',
    tip: 'El candado protege siempre tu Base original mientras mutas la Variante en vivo.',
    preferredPlacement: 'left',
    targetSelectors: ['[data-tour-step="6"]'],
    fallbackSelector: '[data-tour-step="5"], [data-tour-fallback="5"]',
  },
  {
    step: 7,
    title: 'Exporta tu Ejercicio Terminado',
    subtitle: 'Menú superior "Exportar" (PDF, PPTX y Vídeo 2D 60 FPS)',
    description:
      'Abre "Exportar" para descargar la Ficha Metodológica PDF o el Vídeo 2D a 60 FPS del ejercicio que acabas de crear antes de finalizar el tour.',
    tip: 'Puedes relanzar estas 7 Misiones cuando quieras desde el botón "Misiones".',
    preferredPlacement: 'left',
    targetSelectors: ['[data-tour-step="7"]'],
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
const DEFAULT_CARD_HEIGHT = 286;

/**
 * Pure dynamic positioning calculator for the spotlight tooltip card.
 * Keeps dropdowns (Mission 1 "Campos" and Mission 7 "Exportar") completely clear
 * by displacing the card laterally on PC & Tablet and clamping cleanly on Mobile.
 */
export function computeSpotlightCardPosition(
  targetRect: SpotlightRect | null,
  viewportW: number,
  viewportH: number,
  preferredPlacement: SpotlightPlacement = 'bottom',
  cardHeight = DEFAULT_CARD_HEIGHT,
  stepNumber?: number
): SpotlightCardPosition {
  const safeVw = Math.max(300, viewportW);
  const safeVh = Math.max(300, viewportH);
  const isMobileViewport = isMobileTourViewport(viewportW, viewportH);

  // Mobile-Only compact card geometry (max-w-[275px]), leaving PC & Tablet 100% untouched
  if (isMobileViewport) {
    const mobileMargin = 8;
    const isAiPanelStep = stepNumber === 5 || stepNumber === 6;
    const maxMobileW = isAiPanelStep
      ? Math.min(275, Math.max(196, Math.floor(safeVw * 0.43)))
      : Math.min(275, Math.max(220, safeVw - mobileMargin * 2));
    const estH = Math.min(cardHeight, safeVh - mobileMargin * 2);

    // Missions 5 & 6 on mobile: compact card pinned bottom-left next to the 54vw right AI panel
    if (isAiPanelStep) {
      return {
        left: mobileMargin,
        top: Math.max(mobileMargin, Math.round(safeVh - estH - mobileMargin)),
        width: maxMobileW,
      };
    }

    // Mission 2 on mobile: keep left <aside> completely clear by pinning card right/bottom-right
    if (stepNumber === 2) {
      return {
        left: Math.max(mobileMargin, Math.round(safeVw - maxMobileW - mobileMargin)),
        top: Math.max(mobileMargin, Math.round(safeVh - estH - mobileMargin)),
        width: maxMobileW,
      };
    }

    // Mission 4 (Multi-Spotlight) or landscape phone: bottom-right compact corner to keep pitch & teams clear
    if (preferredPlacement === 'corner-top-right' || safeVh < 500) {
      return {
        left: Math.max(mobileMargin, Math.round(safeVw - maxMobileW - mobileMargin)),
        top: Math.max(mobileMargin, Math.round(safeVh - estH - mobileMargin)),
        width: maxMobileW,
      };
    }

    // Portrait mobile default: place cleanly below header targets or bottom center clamped
    const rawTop =
      targetRect && targetRect.top < safeVh * 0.45
        ? targetRect.top + targetRect.height + 10
        : safeVh - estH - mobileMargin;
    const clampedTop = Math.min(
      Math.max(mobileMargin, Math.round(rawTop)),
      Math.max(mobileMargin, Math.round(safeVh - estH - mobileMargin))
    );
    return {
      left: Math.max(mobileMargin, Math.round((safeVw - maxMobileW) / 2)),
      top: clampedTop,
      width: maxMobileW,
    };
  }

  const isCompactViewport = safeVw < 640;
  const maxCardW = preferredPlacement === 'corner-top-right' && safeVw >= 640 ? 336 : 368;
  const width = Math.min(maxCardW, Math.max(260, safeVw - VIEWPORT_MARGIN * 2));
  const estH = Math.min(cardHeight, safeVh - VIEWPORT_MARGIN * 2);

  // Mission 4 (Multi-Spotlight): keep Team A, Pitch, Team B, and Timeline unobstructed
  if (preferredPlacement === 'corner-top-right') {
    const rawLeft = isCompactViewport
      ? (safeVw - width) / 2
      : safeVw - width - VIEWPORT_MARGIN - 4;
    const rawTop = isCompactViewport ? VIEWPORT_MARGIN + 44 : 62;
    return {
      left: Math.min(
        Math.max(VIEWPORT_MARGIN, Math.round(rawLeft)),
        Math.max(VIEWPORT_MARGIN, Math.round(safeVw - width - VIEWPORT_MARGIN))
      ),
      top: Math.min(
        Math.max(VIEWPORT_MARGIN, Math.round(rawTop)),
        Math.max(VIEWPORT_MARGIN, Math.round(safeVh - estH - VIEWPORT_MARGIN))
      ),
      width,
    };
  }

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

  const order: Array<'bottom' | 'top' | 'right' | 'left'> = isCompactViewport
    ? preferredPlacement === 'top'
      ? ['top', 'bottom']
      : ['bottom', 'top']
    : (() => {
        const all: Array<'bottom' | 'top' | 'right' | 'left'> = [
          'bottom',
          'top',
          'right',
          'left',
        ];
        const pref = preferredPlacement as 'bottom' | 'top' | 'right' | 'left';
        return [pref, ...all.filter((p) => p !== pref)];
      })();

  const fitsPlacement = (placement: 'bottom' | 'top' | 'right' | 'left'): boolean => {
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
    // For top-header controls (e.g. Mission 1 "Campos"), clear the full 440px dropdown footprint
    // on PC (1440px) & Tablet (1024px) so the open dropdown and tour card never overlap.
    if (targetRect.top < 80 && safeVw >= 900) {
      const dropdownClearLeft = targetRect.left + 452;
      rawLeft =
        dropdownClearLeft + width + VIEWPORT_MARGIN <= safeVw
          ? dropdownClearLeft
          : targetRight + SPOTLIGHT_GAP;
      rawTop = Math.max(64, targetRect.top);
    } else {
      rawLeft = targetRight + SPOTLIGHT_GAP;
      rawTop = targetRect.top < 80 ? Math.max(64, targetRect.top) : targetCenterY - estH / 2;
    }
  } else {
    // For top-header right controls (e.g. Mission 7 "Exportar"), clear the 340px right-aligned
    // dropdown footprint on PC (1440px) & Tablet (1024px) so both stay 100% unobstructed.
    if (targetRect.top < 80 && safeVw >= 900) {
      const dropdownClearLeft = targetRight - 356 - width;
      rawLeft =
        dropdownClearLeft >= VIEWPORT_MARGIN
          ? dropdownClearLeft
          : targetRect.left - SPOTLIGHT_GAP - width;
      rawTop = Math.max(64, targetRect.top);
    } else {
      rawLeft = targetRect.left - SPOTLIGHT_GAP - width;
      rawTop = targetRect.top < 80 ? Math.max(64, targetRect.top) : targetCenterY - estH / 2;
    }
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

function clampRectToViewport(
  rect: DOMRect,
  vw: number,
  vh: number
): SpotlightRect | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const left = Math.max(2, Math.min(rect.left, vw - 4));
  const top = Math.max(2, Math.min(rect.top, vh - 4));
  const right = Math.min(vw - 2, rect.right);
  const bottom = Math.min(vh - 2, rect.bottom);
  if (right - left < 8 || bottom - top < 8) return null;
  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

interface OnboardingMissionsTourProps {
  isOpen: boolean;
  onClose: () => void;
  onStepChange?: (step: number) => void;
  onInsertSamplePrompt?: (promptText: string) => void;
}

export const OnboardingMissionsTour: React.FC<OnboardingMissionsTourProps> = ({
  isOpen,
  onClose,
  onStepChange,
  onInsertSamplePrompt,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRects, setTargetRects] = useState<SpotlightRect[]>([]);
  const [accentRects, setAccentRects] = useState<SpotlightRect[]>([]);
  const [sampleLoadedFeedback, setSampleLoadedFeedback] = useState(false);
  const [isMobileMinimized, setIsMobileMinimized] = useState(false);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [measuredCardH, setMeasuredCardH] = useState<number>(DEFAULT_CARD_HEIGHT);

  const current = SEVEN_MISSIONS[stepIdx] ?? SEVEN_MISSIONS[0];
  const isMobileViewport = isMobileTourViewport(viewport.w, viewport.h);

  const measureTargets = useCallback(
    (scrollIntoViewIfNeeded = false) => {
      if (!isOpen || typeof window === 'undefined' || typeof document === 'undefined') {
        return;
      }
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });

      const foundElements: HTMLElement[] = [];
      for (const selector of current.targetSelectors) {
        const el = document.querySelector<HTMLElement>(selector);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            foundElements.push(el);
            // Mission 2: once the expanded <aside> is found, don't duplicate its wrapper
            if (current.step === 2 && el.tagName === 'ASIDE') {
              break;
            }
          }
        }
      }

      if (foundElements.length === 0 && current.fallbackSelector) {
        const fallbackEl = document.querySelector<HTMLElement>(current.fallbackSelector);
        if (fallbackEl) {
          const r = fallbackEl.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            foundElements.push(fallbackEl);
          }
        }
      }

      if (scrollIntoViewIfNeeded && foundElements[0] && current.targetSelectors.length <= 2) {
        const initialRect = foundElements[0].getBoundingClientRect();
        const isOutOfView =
          initialRect.top < 8 ||
          initialRect.bottom > vh - 8 ||
          initialRect.left < 8 ||
          initialRect.right > vw - 8;
        if (isOutOfView) {
          foundElements[0].scrollIntoView({
            behavior: 'smooth',
            block: 'nearest',
            inline: 'nearest',
          });
        }
      }

      const nextTargets: SpotlightRect[] = [];
      for (const el of foundElements) {
        const clamped = clampRectToViewport(el.getBoundingClientRect(), vw, vh);
        if (clamped) nextTargets.push(clamped);
      }
      setTargetRects(nextTargets);

      const nextAccents: SpotlightRect[] = [];
      if (current.accentSelectors) {
        for (const selector of current.accentSelectors) {
          const el = document.querySelector<HTMLElement>(selector);
          if (el) {
            const clamped = clampRectToViewport(el.getBoundingClientRect(), vw, vh);
            if (clamped) nextAccents.push(clamped);
          }
        }
      }
      setAccentRects(nextAccents);
    },
    [current, isOpen]
  );

  // Mission 2: auto-expand LeftToolbar immediately on Tablet/Mobile + mobile auto-scroll to Sistemas/Plantel
  // Missions 5 & 6 (Mobile-Only): auto-scroll inside AI panel to reveal DT learning, prompt & lock button
  useEffect(() => {
    if (!isOpen) return;
    setSampleLoadedFeedback(false);
    onStepChange?.(current.step);

    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const mobileNow = isMobileTourViewport(window.innerWidth, window.innerHeight);
    const timers: number[] = [];

    if (current.step === 2) {
      const openToolsBtn = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Abrir barra de herramientas tácticas"]'
      );
      if (openToolsBtn) {
        openToolsBtn.click();
      }
      if (mobileNow) {
        timers.push(
          window.setTimeout(() => {
            const leftAside = document.querySelector<HTMLElement>(
              'aside[aria-label="Barra de herramientas tácticas"]'
            );
            if (leftAside) {
              leftAside.scrollTo({ top: leftAside.scrollHeight, behavior: 'smooth' });
            }
          }, 120)
        );
      }
    }

    if (mobileNow && (current.step === 5 || current.step === 6)) {
      timers.push(
        window.setTimeout(() => {
          const targetSelector =
            current.step === 5 ? '[data-tour-step="5-prompt"]' : '[data-tour-step="6"]';
          const el =
            document.querySelector<HTMLElement>(targetSelector) ??
            document.querySelector<HTMLElement>('[data-tour-step="5-dt-learning"]');
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
          }
        }, 180)
      );
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [current.step, isOpen, onStepChange]);

  // Measure card height after render so vertical clamping is exact
  useLayoutEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const h = cardRef.current.getBoundingClientRect().height;
    if (h > 32) {
      setMeasuredCardH(Math.ceil(h));
    }
  }, [isOpen, stepIdx, viewport.w, viewport.h, sampleLoadedFeedback, isMobileMinimized]);

  // Measure target rects on open/step change + retries for lazy-loaded panels + resize/scroll tracking
  useEffect(() => {
    if (!isOpen) {
      setTargetRects([]);
      setAccentRects([]);
      return;
    }

    measureTargets(true);

    const retryTimers = [
      window.setTimeout(() => measureTargets(true), 80),
      window.setTimeout(() => measureTargets(false), 260),
      window.setTimeout(() => measureTargets(false), 540),
    ];

    const handleViewportChange = () => measureTargets(false);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    const observers: ResizeObserver[] = [];
    if (typeof ResizeObserver !== 'undefined') {
      for (const selector of current.targetSelectors) {
        const el = document.querySelector<HTMLElement>(selector);
        if (el) {
          const ro = new ResizeObserver(() => measureTargets(false));
          ro.observe(el);
          observers.push(ro);
        }
      }
    }

    return () => {
      retryTimers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
      observers.forEach((ro) => ro.disconnect());
    };
  }, [current, isOpen, measureTargets]);

  if (!isOpen) return null;

  const isFirst = stepIdx === 0;
  const isLast = stepIdx === SEVEN_MISSIONS.length - 1;

  const handleDismiss = () => {
    markOnboardingMissionsDismissed();
    setStepIdx(0);
    onClose();
  };

  const handleInsertSample = () => {
    onInsertSamplePrompt?.(SAMPLE_MISSION_5_PROMPT);
    setSampleLoadedFeedback(true);
    window.setTimeout(() => measureTargets(false), 120);
  };

  const primaryRect = targetRects[0] ?? null;
  const cardPos = computeSpotlightCardPosition(
    primaryRect,
    viewport.w,
    viewport.h,
    current.preferredPlacement,
    measuredCardH,
    current.step
  );

  const pad = 4;
  const isMobileAiStep = isMobileViewport && (current.step === 5 || current.step === 6);
  const effectiveMinimized = isMobileViewport && isMobileMinimized;

  return (
    <>
      {/* Elevate open Campos/Exportar portal dropdowns and Sistemas/Plantel/PDF modals to z-[75] */}
      <style>{`
        div:has(> [aria-label="Selector de superficies de campo"]),
        div:has(> [aria-label="Opciones de exportación"]),
        [data-tour-elevated-modal="true"] > div {
          z-index: 75 !important;
        }
        ${
          isMobileAiStep
            ? `[data-tour-step="5"] { max-width: 54vw !important; width: 54vw !important; }`
            : ''
        }
      `}</style>

      {/* Multi-Spotlight SVG Mask Backdrop (z-[60], pointer-events-none so real UI stays interactive) */}
      <svg
        aria-hidden="true"
        data-tour-spotlight-backdrop={current.step}
        className="fixed inset-0 w-full h-full z-[60] pointer-events-none"
        width={viewport.w}
        height={viewport.h}
        viewBox={`0 0 ${viewport.w} ${viewport.h}`}
        preserveAspectRatio="none"
      >
        <defs>
          <mask id="ptia-tour-multi-spotlight-mask">
            <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
            {targetRects.map((r, idx) => (
              <rect
                key={`cut-${idx}`}
                x={Math.max(0, r.left - pad)}
                y={Math.max(0, r.top - pad)}
                width={Math.min(viewport.w, r.width + pad * 2)}
                height={Math.min(viewport.h, r.height + pad * 2)}
                rx="12"
                ry="12"
                fill="black"
              />
            ))}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={viewport.w}
          height={viewport.h}
          fill="rgba(2, 6, 23, 0.70)"
          mask="url(#ptia-tour-multi-spotlight-mask)"
        />
      </svg>

      {/* Glowing Pulsing Spotlight Rings over every illuminated target */}
      {targetRects.map((r, idx) => (
        <div
          key={`ring-${idx}`}
          aria-hidden="true"
          data-tour-spotlight-ring={`${current.step}-${idx}`}
          className="fixed z-[61] rounded-xl border-2 border-emerald-400 pointer-events-none transition-all duration-300 ease-out"
          style={{
            left: Math.max(2, r.left - pad),
            top: Math.max(2, r.top - pad),
            width: Math.min(viewport.w - 4, r.width + pad * 2),
            height: Math.min(viewport.h - 4, r.height + pad * 2),
            boxShadow:
              '0 0 0 2px rgba(52, 211, 153, 0.85), 0 0 22px 4px rgba(16, 185, 129, 0.55)',
          }}
        >
          <span className="absolute -inset-1 rounded-xl border-2 border-emerald-300/75 animate-pulse pointer-events-none" />
        </div>
      ))}

      {/* Secondary High-Contrast Accent Rings (e.g. Sistemas & Plantel in Misión 2, DT Learning in Misión 5) */}
      {accentRects.map((r, idx) => (
        <div
          key={`accent-${idx}`}
          aria-hidden="true"
          data-tour-accent-ring={`${current.step}-${idx}`}
          className="fixed z-[62] rounded-xl border-2 border-amber-300 pointer-events-none transition-all duration-300 ease-out"
          style={{
            left: Math.max(2, r.left - 3),
            top: Math.max(2, r.top - 3),
            width: Math.min(viewport.w - 4, r.width + 6),
            height: Math.min(viewport.h - 4, r.height + 6),
            boxShadow:
              '0 0 0 2px rgba(251, 191, 36, 0.9), 0 0 18px 4px rgba(245, 158, 11, 0.65)',
          }}
        >
          <span className="absolute -inset-1 rounded-xl border-2 border-amber-200/80 animate-pulse pointer-events-none" />
        </div>
      ))}

      {/* Floating Positioned Mission Card (z-[65], strictly below z-[75] dropdowns & modals) */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-label="Tour Guiado de las 7 Misiones"
        data-tour-mobile-compact={isMobileViewport ? 'true' : 'false'}
        className={`fixed z-[65] pointer-events-auto transition-all duration-300 ease-out ${
          isMobileViewport ? 'max-w-[275px]' : ''
        }`}
        style={{
          left: `${cardPos.left}px`,
          top: `${cardPos.top}px`,
          width: `${cardPos.width}px`,
          maxWidth: isMobileViewport ? 'min(275px, calc(100vw - 16px))' : 'calc(100vw - 24px)',
        }}
      >
        <div
          className={`bg-slate-900/98 backdrop-blur-md border border-emerald-400/75 rounded-2xl shadow-2xl shadow-black/90 overflow-hidden ${
            isMobileViewport ? 'p-2.5 space-y-1.5' : ''
          }`}
        >
          {/* Header */}
          <div
            className={
              isMobileViewport
                ? 'flex items-center justify-between gap-1.5 pb-1 border-b border-slate-800/80'
                : 'px-3.5 py-2.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2'
            }
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              {!isMobileViewport && (
                <div className="w-7 h-7 rounded-lg bg-emerald-600/25 border border-emerald-500/50 flex items-center justify-center shrink-0">
                  <Compass className="w-4 h-4 text-emerald-400" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 truncate">
                  {isMobileViewport
                    ? `Misión ${current.step}/${SEVEN_MISSIONS.length}`
                    : `Tour Spotlight • Misión ${current.step} de ${SEVEN_MISSIONS.length}`}
                </p>
                <h3
                  className={
                    isMobileViewport
                      ? 'text-[11px] font-extrabold text-white truncate'
                      : 'text-xs sm:text-sm font-extrabold text-white truncate'
                  }
                >
                  {current.title}
                </h3>
              </div>
            </div>

            <div className="shrink-0 flex items-center gap-1">
              {isMobileViewport && (
                <button
                  type="button"
                  onClick={() => setIsMobileMinimized((v) => !v)}
                  aria-label={
                    effectiveMinimized
                      ? 'Expandir tarjeta del tour'
                      : 'Minimizar tarjeta del tour'
                  }
                  title={effectiveMinimized ? 'Expandir' : 'Minimizar'}
                  className="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 text-xs font-black flex items-center justify-center touch-manipulation"
                >
                  {effectiveMinimized ? (
                    <Plus className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                </button>
              )}

              {effectiveMinimized && !isLast && (
                <button
                  type="button"
                  onClick={() =>
                    setStepIdx((i) => Math.min(SEVEN_MISSIONS.length - 1, i + 1))
                  }
                  aria-label="Siguiente misión"
                  className="min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center touch-manipulation"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Saltar y cerrar tour de las 7 misiones"
                className={
                  isMobileViewport
                    ? 'min-w-[28px] min-h-[28px] px-1.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[10px] font-bold flex items-center justify-center touch-manipulation'
                    : 'shrink-0 min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-1 touch-manipulation'
                }
              >
                {!isMobileViewport && <span>Saltar</span>}
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {!effectiveMinimized && (
            <>
              {/* Progress pills */}
              <div
                className={
                  isMobileViewport
                    ? 'flex items-center gap-1'
                    : 'px-3.5 pt-2.5 flex items-center gap-1'
                }
              >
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
              <div className={isMobileViewport ? 'space-y-1.5' : 'px-3.5 py-3 space-y-2'}>
                {!isMobileViewport && (
                  <p className="text-[11px] font-bold text-sky-300">{current.subtitle}</p>
                )}
                <p
                  className={
                    isMobileViewport
                      ? 'text-[11px] text-slate-200 leading-snug line-clamp-2'
                      : 'text-xs text-slate-200 leading-relaxed'
                  }
                >
                  {current.description}
                </p>

                {/* Mission 5 Quick-Action Sample Prompt Button */}
                {current.step === 5 && onInsertSamplePrompt && (
                  <button
                    type="button"
                    onClick={handleInsertSample}
                    className={
                      isMobileViewport
                        ? 'w-full min-h-[32px] px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 text-[10px] font-extrabold flex items-center justify-center gap-1 transition-colors touch-manipulation'
                        : 'w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-colors touch-manipulation'
                    }
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">
                      {sampleLoadedFeedback
                        ? '✓ Consigna cargada — Pulsa Generar'
                        : 'Cargar ejemplo: Rondo 4v1'}
                    </span>
                  </button>
                )}

                {!isMobileViewport && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-800/60 text-[11px] text-emerald-200">
                    <strong className="font-bold">Consejo:</strong> {current.tip}
                  </div>
                )}
              </div>

              {/* Footer Controls */}
              <div
                className={
                  isMobileViewport
                    ? 'pt-1 border-t border-slate-800/80 flex items-center justify-between gap-1.5'
                    : 'px-3.5 py-2.5 bg-slate-950/75 border-t border-slate-800 flex items-center justify-between gap-2'
                }
              >
                <button
                  type="button"
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                  disabled={isFirst}
                  className={
                    isMobileViewport
                      ? 'min-h-[32px] px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 text-[11px] font-bold flex items-center gap-0.5 touch-manipulation'
                      : 'min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 touch-manipulation'
                  }
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{isMobileViewport ? 'Ant.' : 'Anterior'}</span>
                </button>

                {isLast ? (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className={
                      isMobileViewport
                        ? 'flex-1 min-h-[32px] px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 touch-manipulation'
                        : 'flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 touch-manipulation'
                    }
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Finalizar Tour</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setStepIdx((i) => Math.min(SEVEN_MISSIONS.length - 1, i + 1))
                    }
                    className={
                      isMobileViewport
                        ? 'flex-1 min-h-[32px] px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center justify-center gap-0.5 touch-manipulation'
                        : 'flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1 touch-manipulation'
                    }
                  >
                    <span>{isMobileViewport ? 'Siguiente' : 'Siguiente Misión'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
};
