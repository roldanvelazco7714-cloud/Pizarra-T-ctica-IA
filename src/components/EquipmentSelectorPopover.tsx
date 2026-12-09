import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Boxes, Plus, X, MousePointerClick } from 'lucide-react';
import { EquipmentType } from '../types/tactical';

interface EquipmentOption {
  type: EquipmentType;
  label: string;
  description: string;
  renderThumb: () => React.ReactNode;
}

export const EQUIPMENT_CATALOG: EquipmentOption[] = [
  {
    type: 'pelota',
    label: 'Balón de Fútbol',
    description: 'Esférico reglamentario para circulación y definición',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <circle cx="18" cy="18" r="12" fill="#ffffff" stroke="#0f172a" strokeWidth="2" />
        <polygon points="18,12 23.5,16 21.4,22.2 14.6,22.2 12.5,16" fill="#0f172a" />
        <line x1="18" y1="12" x2="18" y2="6" stroke="#0f172a" strokeWidth="1.2" />
        <line x1="23.5" y1="16" x2="29.5" y2="14" stroke="#0f172a" strokeWidth="1.2" />
        <line x1="12.5" y1="16" x2="6.5" y2="14" stroke="#0f172a" strokeWidth="1.2" />
      </svg>
    ),
  },
  {
    type: 'cono',
    label: 'Cono Alto',
    description: 'Delimitación de espacios, circuitos y referencias',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <ellipse cx="18" cy="27" rx="11" ry="4" fill="#f97316" stroke="#ffffff" strokeWidth="1.2" />
        <polygon points="10,26 16,7 20,7 26,26" fill="#f97316" />
        <polygon points="13.5,18 15.2,13 20.8,13 22.5,18" fill="#ffffff" fillOpacity="0.9" />
      </svg>
    ),
  },
  {
    type: 'plato',
    label: 'Plato / Tortuguita',
    description: 'Marcación de zonas, apoyos y perfiles',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <ellipse cx="18" cy="20" rx="12" ry="6" fill="#facc15" stroke="#ffffff" strokeWidth="1.4" />
        <ellipse cx="18" cy="18" rx="4.5" ry="2.2" fill="#0f172a" fillOpacity="0.5" />
      </svg>
    ),
  },
  {
    type: 'valla',
    label: 'Valla de Salto',
    description: 'Trabajo pliométrico, coordinación y obstáculos',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <line x1="7" y1="27" x2="10" y2="12" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="29" y1="27" x2="26" y2="12" stroke="#e2e8f0" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="9" y1="12" x2="27" y2="12" stroke="#38bdf8" strokeWidth="4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    type: 'escalera',
    label: 'Escalera de Coordinación',
    description: 'Frecuencia de apoyos, agilidad y velocidad',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <line x1="4" y1="12" x2="32" y2="12" stroke="#facc15" strokeWidth="2.2" />
        <line x1="4" y1="24" x2="32" y2="24" stroke="#facc15" strokeWidth="2.2" />
        {[8, 14.5, 21.5, 28].map((rx) => (
          <line key={rx} x1={rx} y1="12" x2={rx} y2="24" stroke="#ffffff" strokeWidth="2.2" />
        ))}
      </svg>
    ),
  },
  {
    type: 'arco',
    label: 'Arco Móvil / Mini-Arco',
    description: 'Finalizaciones, juegos reducidos y transiciones',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <rect x="6" y="10" width="24" height="16" rx="2" fill="rgba(255,255,255,0.14)" stroke="#cbd5e1" strokeWidth="1.2" />
        <line x1="12" y1="10" x2="12" y2="26" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <line x1="18" y1="10" x2="18" y2="26" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <line x1="24" y1="10" x2="24" y2="26" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <line x1="6" y1="18" x2="30" y2="18" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <path d="M 6 26 L 6 10 L 30 10 L 30 26" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    type: 'estaca',
    label: 'Estaca / Muñeco de Barrera',
    description: 'Referencia posicional, desmarques y pelota parada',
    renderThumb: () => (
      <svg viewBox="0 0 36 36" className="w-9 h-9">
        <rect x="10" y="27" width="16" height="3.2" rx="1.5" fill="#cbd5e1" stroke="#0f172a" strokeWidth="1" />
        <path
          d="M 12 27 L 10.5 16 Q 10.5 13 14.5 13 L 21.5 13 Q 25.5 13 25.5 16 L 24 27 Z"
          fill="#facc15"
          stroke="#0f172a"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <circle cx="18" cy="8.5" r="3.8" fill="#facc15" stroke="#0f172a" strokeWidth="1.4" />
        <line x1="13" y1="19" x2="23" y2="19" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
];

interface EquipmentSelectorPopoverProps {
  activePlacementType: EquipmentType | null;
  onSelectForPlacement: (type: EquipmentType) => void;
  onAddToCenter: (type: EquipmentType) => void;
}

export const EquipmentSelectorPopover: React.FC<EquipmentSelectorPopoverProps> = ({
  activePlacementType,
  onSelectForPlacement,
  onAddToCenter,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 96, left: 86 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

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
    const panelW = Math.min(390, window.innerWidth - 24);
    const panelH = Math.min(520, window.innerHeight - 24);
    const left = Math.max(12, Math.min(rect.right + 10, window.innerWidth - panelW - 12));
    const desiredTop = rect.top - 140;
    const top = Math.max(12, Math.min(desiredTop, window.innerHeight - panelH - 12));
    setCoords({ top, left });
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

  const hasActivePlacement = activePlacementType !== null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label="Abrir galería de materiales de entrenamiento"
        title="Materiales de entrenamiento (toca para abrir galería 2D/3D)"
        className={`relative min-w-[44px] min-h-[48px] lg:min-h-[36px] lg:py-1 w-full rounded-xl lg:rounded-lg flex flex-col items-center justify-center gap-0.5 px-1 border transition-all touch-manipulation ${
          isOpen || hasActivePlacement
            ? 'bg-amber-600/25 border-amber-400 text-amber-200 shadow-lg shadow-amber-950/50'
            : 'bg-slate-800/85 hover:bg-slate-800 border-slate-700 hover:border-slate-500 text-slate-200'
        }`}
      >
        {hasActivePlacement && (
          <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
        )}
        <Boxes className="w-5 h-5 lg:w-4 lg:h-4 text-amber-400" />
        <span className="text-[9px] font-bold leading-none">Materiales</span>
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
              aria-label="Selector de materiales de entrenamiento"
              onPointerDown={(e) => e.stopPropagation()}
              style={
                isMobile
                  ? undefined
                  : {
                      position: 'fixed',
                      top: `${coords.top}px`,
                      left: `${coords.left}px`,
                      width: `${Math.min(390, window.innerWidth - 24)}px`,
                    }
              }
              className={`pointer-events-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-2xl shadow-2xl shadow-black/75 overflow-hidden touch-manipulation ${
                isMobile ? 'w-[95vw] max-w-md max-h-[90dvh] flex flex-col' : 'max-h-[82vh] flex flex-col'
              }`}
            >
              <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60 shrink-0">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                    Materiales de Entrenamiento
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Toca una tarjeta para ubicar en cancha o usa + Al centro
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeAndRestoreFocus}
                  aria-label="Cerrar galería de materiales"
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2.5 space-y-1.5 overflow-y-auto custom-scrollbar">
                {EQUIPMENT_CATALOG.map((item) => {
                  const isActive = activePlacementType === item.type;
                  return (
                    <div
                      key={item.type}
                      className={`p-2 rounded-xl border flex items-center gap-2.5 transition-all ${
                        isActive
                          ? 'bg-emerald-600/20 border-emerald-400 ring-1 ring-emerald-400/40'
                          : 'bg-slate-950/75 hover:bg-slate-800/80 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectForPlacement(item.type);
                          closeAndRestoreFocus();
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2.5 text-left touch-manipulation"
                      >
                        <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-700/80 flex items-center justify-center shrink-0">
                          {item.renderThumb()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold text-white truncate">
                              {item.label}
                            </span>
                            {isActive && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-300">
                                <MousePointerClick className="w-3 h-3" /> Ubicar
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 leading-snug line-clamp-1">
                            {item.description}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAddToCenter(item.type);
                          closeAndRestoreFocus();
                        }}
                        title={`Agregar ${item.label} al centro del campo`}
                        className="shrink-0 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-emerald-600 border border-slate-700 hover:border-emerald-400 text-slate-200 hover:text-white text-[10px] font-bold flex items-center gap-0.5 whitespace-nowrap touch-manipulation transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Al centro</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
