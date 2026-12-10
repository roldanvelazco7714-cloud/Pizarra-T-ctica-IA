import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Columns3, FlipHorizontal2, X } from 'lucide-react';
import { PitchMode } from '../types/tactical';
import { isHalfOrAreaMode } from '../utils/pitchOverlays';

interface FieldOption {
  id: PitchMode;
  label: string;
  shortLabel: string;
  description: string;
  renderThumb: () => React.ReactNode;
}

const FIELD_OPTIONS: FieldOption[] = [
  {
    id: 'f11',
    label: 'Fútbol 11',
    shortLabel: 'Fútbol 11',
    description: 'Cancha reglamentaria completa (11 vs 11)',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.4" fill="none" strokeOpacity="0.92">
          <rect x="6" y="6" width="108" height="66" />
          <line x1="60" y1="6" x2="60" y2="72" />
          <circle cx="60" cy="39" r="10" />
          <circle cx="60" cy="39" r="1.2" fill="#ffffff" />
          <rect x="6" y="20" width="18" height="38" />
          <rect x="6" y="29" width="7" height="20" />
          <rect x="96" y="20" width="18" height="38" />
          <rect x="107" y="29" width="7" height="20" />
        </g>
      </svg>
    ),
  },
  {
    id: 'f11_carriles',
    label: 'Fútbol 11 (5 Carriles)',
    shortLabel: 'F11 · 5 Carr.',
    description: 'Cancha completa con 5 carriles tácticos limpios (2 externos y 3 internos)',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.3" fill="none" strokeOpacity="0.9">
          <rect x="6" y="6" width="108" height="66" />
          <line x1="60" y1="6" x2="60" y2="72" />
          <circle cx="60" cy="39" r="10" />
          <rect x="6" y="20" width="18" height="38" />
          <rect x="6" y="29" width="7" height="20" />
          <rect x="96" y="20" width="18" height="38" />
          <rect x="107" y="29" width="7" height="20" />
        </g>
        <g stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5">
          <line x1="6" y1="20" x2="114" y2="20" />
          <line x1="6" y1="29" x2="114" y2="29" />
          <line x1="6" y1="49" x2="114" y2="49" />
          <line x1="6" y1="58" x2="114" y2="58" />
        </g>
      </svg>
    ),
  },
  {
    id: 'f9',
    label: 'Fútbol 9',
    shortLabel: 'Fútbol 9',
    description: 'Cancha reducida formativa / juvenil (9 vs 9)',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.4" fill="none" strokeOpacity="0.92">
          <rect x="12" y="10" width="96" height="58" />
          <line x1="60" y1="10" x2="60" y2="68" />
          <circle cx="60" cy="39" r="8" />
          <rect x="12" y="24" width="14" height="30" />
          <rect x="94" y="24" width="14" height="30" />
        </g>
      </svg>
    ),
  },
  {
    id: 'f9_carriles',
    label: 'Fútbol 9 - 5 Carriles',
    shortLabel: 'F9 · 5 Carr.',
    description: 'Cancha reducida formativa con 5 carriles tácticos limpios (9 vs 9)',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.3" fill="none" strokeOpacity="0.9">
          <rect x="12" y="10" width="96" height="58" />
          <line x1="60" y1="10" x2="60" y2="68" />
          <circle cx="60" cy="39" r="8" />
          <rect x="12" y="24" width="14" height="30" />
          <rect x="12" y="31" width="5" height="16" />
          <rect x="94" y="24" width="14" height="30" />
          <rect x="103" y="31" width="5" height="16" />
        </g>
        <g stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5">
          <line x1="12" y1="24" x2="108" y2="24" />
          <line x1="12" y1="31" x2="108" y2="31" />
          <line x1="12" y1="47" x2="108" y2="47" />
          <line x1="12" y1="54" x2="108" y2="54" />
        </g>
      </svg>
    ),
  },
  {
    id: 'media',
    label: 'Media Cancha',
    shortLabel: 'Media Cancha',
    description: 'Mitad de campo ofensiva/defensiva y transiciones',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.5" fill="none" strokeOpacity="0.92">
          <rect x="8" y="6" width="104" height="66" />
          <path d="M 8 25 A 14 14 0 0 1 8 53" />
          <rect x="78" y="16" width="34" height="46" />
          <rect x="98" y="27" width="14" height="24" />
          <circle cx="90" cy="39" r="1.4" fill="#ffffff" />
          <path d="M 78 29 A 14 14 0 0 0 78 49" />
        </g>
      </svg>
    ),
  },
  {
    id: 'media_carriles',
    label: 'Media Cancha (5 Carriles)',
    shortLabel: 'Media · 5 Carr.',
    description: 'Mitad de campo con 5 carriles tácticos alineados al área grande',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.4" fill="none" strokeOpacity="0.9">
          <rect x="8" y="6" width="104" height="66" />
          <path d="M 8 25 A 14 14 0 0 1 8 53" />
          <rect x="78" y="16" width="34" height="46" />
          <rect x="98" y="27" width="14" height="24" />
        </g>
        <g stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5">
          <line x1="8" y1="16" x2="78" y2="16" />
          <line x1="8" y1="27" x2="112" y2="27" />
          <line x1="8" y1="51" x2="112" y2="51" />
          <line x1="8" y1="62" x2="78" y2="62" />
        </g>
      </svg>
    ),
  },
  {
    id: 'area',
    label: 'Área Grande',
    shortLabel: 'Área Grande',
    description: 'Último tercio y pelota parada (córners / tiros libres)',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <g stroke="#ffffff" strokeWidth="1.5" fill="none" strokeOpacity="0.94">
          <path d="M 6 6 L 110 6 L 110 72 L 6 72" />
          <rect x="46" y="11" width="64" height="56" />
          <rect x="88" y="24" width="22" height="30" />
          <circle cx="67" cy="39" r="1.6" fill="#ffffff" />
          <path d="M 46 25 A 22 22 0 0 0 46 53" />
          <rect x="110" y="30" width="5" height="18" strokeWidth="1.8" />
        </g>
      </svg>
    ),
  },
  {
    id: 'liso',
    label: 'Campo Liso',
    shortLabel: 'Campo Liso',
    description: 'Superficie verde sin marcaciones para ejercicios libres',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <rect
          x="7"
          y="7"
          width="106"
          height="64"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.2"
          strokeOpacity="0.6"
          strokeDasharray="5 4"
        />
        <line x1="60" y1="7" x2="60" y2="71" stroke="#ffffff" strokeWidth="0.8" strokeOpacity="0.25" strokeDasharray="3 4" />
        <line x1="7" y1="39" x2="113" y2="39" stroke="#ffffff" strokeWidth="0.8" strokeOpacity="0.25" strokeDasharray="3 4" />
      </svg>
    ),
  },
  {
    id: 'liso_pasillos_h',
    label: 'Campo Liso - Pasillos Horizontales',
    shortLabel: 'Liso · Pas. H',
    description: 'Césped limpio con 3 pasillos horizontales (presión, apoyo interior y amplitud) para rondos y posesión',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <rect x="7" y="7" width="106" height="64" fill="none" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.6" strokeDasharray="5 4" />
        <line x1="7" y1="28.3" x2="113" y2="28.3" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5" />
        <line x1="7" y1="49.7" x2="113" y2="49.7" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5" />
      </svg>
    ),
  },
  {
    id: 'liso_pasillos_v',
    label: 'Campo Liso - Pasillos Verticales',
    shortLabel: 'Liso · Pas. V',
    description: 'Césped limpio con 3 pasillos verticales para estructurar presión, apoyo interior y amplitud',
    renderThumb: () => (
      <svg viewBox="0 0 120 78" className="w-full h-full rounded-md overflow-hidden">
        <rect width="120" height="78" fill="#0d663f" />
        <rect x="7" y="7" width="106" height="64" fill="none" stroke="#ffffff" strokeWidth="1.2" strokeOpacity="0.6" strokeDasharray="5 4" />
        <line x1="42.3" y1="7" x2="42.3" y2="71" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5" />
        <line x1="77.7" y1="7" x2="77.7" y2="71" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.6" strokeDasharray="3 2.5" />
      </svg>
    ),
  },
];

interface FieldSelectorPopoverProps {
  value: PitchMode;
  isPitchFlipped: boolean;
  showThirdsZones: boolean;
  onChange: (mode: PitchMode) => void;
  onTogglePitchFlip: () => void;
  onToggleThirdsZones: () => void;
}

export const FieldSelectorPopover: React.FC<FieldSelectorPopoverProps> = ({
  value,
  isPitchFlipped,
  showThirdsZones,
  onChange,
  onTogglePitchFlip,
  onToggleThirdsZones,
}) => {
  const canFlip = isHalfOrAreaMode(value);
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 56, left: 16 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const activeField = FIELD_OPTIONS.find((f) => f.id === value) || FIELD_OPTIONS[0];

  const closeAndRestoreFocus = useCallback(() => {
    setIsOpen(false);
    requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  const updatePosition = useCallback(() => {
    const mobile = window.innerWidth < 768;
    setIsMobile(mobile);
    if (mobile || !triggerRef.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const panelWidth = Math.min(440, window.innerWidth - 24);
    const panelHeight = Math.min(500, window.innerHeight - 24);
    const clampedLeft = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - panelWidth - 12)
    );
    const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - panelHeight - 12));
    setCoords({ top, left: clampedLeft });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    const scheduleUpdate = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(updatePosition);
    };
    scheduleUpdate();
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('scroll', scheduleUpdate, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndRestoreFocus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, closeAndRestoreFocus]);

  const handleSelect = (mode: PitchMode) => {
    onChange(mode);
    closeAndRestoreFocus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={`Seleccionar campo. Activo: ${activeField.label}`}
        className={`shrink-0 min-h-[32px] md:min-h-[38px] px-2 md:px-3 py-1 md:py-1.5 rounded-xl border text-[11px] md:text-xs font-bold flex items-center gap-1 md:gap-1.5 whitespace-nowrap touch-manipulation transition-all ${
          isOpen
            ? 'bg-emerald-600/25 border-emerald-400 text-white shadow-lg shadow-emerald-950/50'
            : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
        }`}
      >
        <svg viewBox="0 0 20 14" className="w-3.5 h-3 md:w-4 md:h-3.5 shrink-0 text-emerald-400" fill="none">
          <rect x="1" y="1" width="18" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
          <line x1="10" y1="1" x2="10" y2="13" stroke="currentColor" strokeWidth="1.3" />
          <circle cx="10" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.3" />
        </svg>
        <span className="shrink-0 whitespace-nowrap">Campos</span>
        <span className="inline-flex items-center px-1 md:px-1.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] md:text-[10px] font-extrabold whitespace-nowrap shrink-0">
          {activeField.shortLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
            isOpen ? 'rotate-180 text-emerald-300' : ''
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={
              isMobile
                ? 'fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2.5 touch-manipulation'
                : 'fixed inset-0 z-50 pointer-events-none'
            }
            onPointerDown={(e) => {
              if (isMobile && e.target === e.currentTarget) {
                e.preventDefault();
                e.stopPropagation();
                setIsOpen(false);
              }
            }}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Selector de superficies de campo"
              onPointerDown={(e) => e.stopPropagation()}
              style={
                isMobile
                  ? undefined
                  : {
                      position: 'fixed',
                      top: `${coords.top}px`,
                      left: `${coords.left}px`,
                      width: `${Math.min(440, window.innerWidth - 16)}px`,
                    }
              }
              className={`pointer-events-auto bg-slate-900/95 backdrop-blur-md border border-emerald-500/40 rounded-2xl shadow-2xl shadow-black/70 overflow-hidden touch-manipulation ${
                isMobile ? 'w-[95vw] max-w-md max-h-[90dvh] flex flex-col' : 'max-h-[78vh] flex flex-col'
              }`}
            >
              <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60 shrink-0">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                    Superficie de Juego
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Sincronizado en tiempo real con vista 2D y 3D
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeAndRestoreFocus}
                  aria-label="Cerrar selector de campos"
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2.5 space-y-1.5 overflow-y-auto custom-scrollbar">
                {FIELD_OPTIONS.map((opt) => {
                  const selected = opt.id === value;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelect(opt.id)}
                      className={`w-full p-2 rounded-xl border text-left flex items-center gap-3 transition-all touch-manipulation ${
                        selected
                          ? 'bg-emerald-600/20 border-emerald-400 ring-1 ring-emerald-400/40'
                          : 'bg-slate-950/70 hover:bg-slate-800/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div
                        className={`w-20 h-[52px] shrink-0 rounded-lg border border-emerald-700/60 overflow-hidden shadow transition-transform ${
                          isPitchFlipped && isHalfOrAreaMode(opt.id)
                            ? '-scale-x-100'
                            : ''
                        }`}
                      >
                        {opt.renderThumb()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-white">
                            {opt.label}
                          </span>
                          {selected && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 text-[10px] font-bold">
                              <Check className="w-3 h-3" /> Activo
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                          {opt.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="p-2.5 border-t border-slate-800 bg-slate-950/75 shrink-0 space-y-2">
                <button
                  type="button"
                  onClick={onToggleThirdsZones}
                  aria-pressed={showThirdsZones}
                  aria-label="Activar o desactivar división en 3 zonas tácticas iguales (tercios)"
                  title="Divide la superficie jugable en 3 zonas iguales (Zona 1, Zona 2 y Zona 3)"
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-all touch-manipulation ${
                    showThirdsZones
                      ? 'bg-amber-600/25 hover:bg-amber-600/35 border-amber-400 text-amber-100 shadow'
                      : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Columns3 className="w-4 h-4 text-amber-300 shrink-0" />
                    <span>División en 3 Zonas (Tercios)</span>
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-950/75 border border-white/15">
                    {showThirdsZones ? 'Activo: Z1 · Z2 · Z3' : 'Desactivado'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!canFlip}
                  onClick={onTogglePitchFlip}
                  aria-label={
                    canFlip
                      ? `Invertir campo horizontalmente. Arco actual a la ${
                          isPitchFlipped ? 'izquierda' : 'derecha'
                        }`
                      : 'Invertir campo disponible únicamente en Media Cancha y Área Grande'
                  }
                  aria-pressed={canFlip ? isPitchFlipped : false}
                  title={
                    canFlip
                      ? 'Invierte la orientación del arco (izquierda / derecha) sin mover las fichas'
                      : 'Disponible solo en Media Cancha y Área Grande (los campos completos son simétricos)'
                  }
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 transition-all touch-manipulation ${
                    !canFlip
                      ? 'bg-slate-900/50 border-slate-800 text-slate-400 opacity-65 cursor-not-allowed'
                      : isPitchFlipped
                        ? 'bg-sky-700 hover:bg-sky-600 border-sky-400 text-white shadow'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <FlipHorizontal2 className="w-4 h-4 shrink-0" />
                    <span>Invertir campo</span>
                  </span>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-950/75 border border-white/15">
                    {canFlip
                      ? isPitchFlipped
                        ? 'Arco: Izquierda'
                        : 'Arco: Derecha'
                      : 'Solo Media / Área'}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
