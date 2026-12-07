import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Presentation,
  Video,
  X,
} from 'lucide-react';
import { BoardWorkMode } from '../types/tactical';

interface ExportMenuPopoverProps {
  viewMode: '2d' | '3d';
  boardWorkMode: BoardWorkMode;
  framesCount: number;
  isExportingVideo: boolean;
  videoExportProgress: number;
  isExportingPptx: boolean;
  onExportPng: () => void;
  onOpenPdfModal: () => void;
  onExportVideo: () => void;
  onExportPptx: () => void;
}

export const ExportMenuPopover: React.FC<ExportMenuPopoverProps> = ({
  viewMode,
  boardWorkMode,
  framesCount,
  isExportingVideo,
  videoExportProgress,
  isExportingPptx,
  onExportPng,
  onOpenPdfModal,
  onExportVideo,
  onExportPptx,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 56,
    left: 16,
  });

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
    const panelWidth = Math.min(340, window.innerWidth - 24);
    const panelHeight = Math.min(390, window.innerHeight - 24);
    const preferredLeft = rect.right - panelWidth;
    const clampedLeft = Math.max(
      12,
      Math.min(preferredLeft, window.innerWidth - panelWidth - 12)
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

  const isBusy = isExportingVideo || isExportingPptx;
  const pptxSubtitle =
    boardWorkMode !== 'static' && framesCount > 1
      ? `Modo Animación: ${framesCount} diapositivas (1 por paso)`
      : 'Modo Estático: 1 diapositiva 16:9 limpia';

  const handleTriggerClick = () => {
    if (isExportingVideo) {
      // Allow clicking trigger directly to cancel ongoing video recording
      onExportVideo();
      return;
    }
    if (isExportingPptx) return;
    setIsOpen((v) => !v);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleTriggerClick}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        title={
          isExportingVideo
            ? 'Cancelar grabación de video'
            : isExportingPptx
              ? 'Generando presentación PPTX...'
              : 'Exportar pizarra (PNG, PDF, Video, PPTX)'
        }
        className={`shrink-0 whitespace-nowrap touch-manipulation min-h-[32px] md:min-h-[36px] px-2 md:px-3 py-1 md:py-1.5 rounded-xl border text-[11px] md:text-xs font-bold flex items-center gap-1 md:gap-1.5 transition-all ${
          isExportingVideo
            ? 'bg-red-950/80 hover:bg-red-900 border-red-500 text-red-200 animate-pulse'
            : isExportingPptx
              ? 'bg-emerald-950/70 border-emerald-500/70 text-emerald-200'
              : isOpen
                ? 'bg-sky-600/25 border-sky-400 text-white shadow-lg shadow-sky-950/50'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-100'
        }`}
      >
        {isExportingVideo ? (
          <>
            <Loader2 className="w-3.5 h-3.5 md:w-4 md:h-4 text-red-400 animate-spin shrink-0" />
            <span>Grabando {videoExportProgress}%</span>
          </>
        ) : isExportingPptx ? (
          <>
            <Loader2 className="w-3.5 h-3.5 md:w-4 md:h-4 text-emerald-400 animate-spin shrink-0" />
            <span>PPTX...</span>
          </>
        ) : (
          <>
            <Download className="w-3.5 h-3.5 md:w-4 md:h-4 text-sky-400 shrink-0" />
            <span>Exportar</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
                isOpen ? 'rotate-180 text-sky-300' : ''
              }`}
            />
          </>
        )}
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
              aria-label="Opciones de exportación"
              onPointerDown={(e) => e.stopPropagation()}
              style={
                isMobile
                  ? undefined
                  : {
                      position: 'fixed',
                      top: `${coords.top}px`,
                      left: `${coords.left}px`,
                      width: `${Math.min(340, window.innerWidth - 24)}px`,
                    }
              }
              className={`pointer-events-auto bg-slate-900/95 backdrop-blur-md border border-slate-700/90 rounded-2xl shadow-2xl shadow-black/75 overflow-hidden touch-manipulation ${
                isMobile
                  ? 'w-[95vw] max-w-md max-h-[90dvh] flex flex-col'
                  : 'max-h-[82vh] flex flex-col'
              }`}
            >
              <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60 shrink-0">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-sky-300">
                    Exportar Pizarra
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Selecciona el formato de salida para tu cuerpo técnico
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeAndRestoreFocus}
                  aria-label="Cerrar menú de exportaciones"
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 touch-manipulation"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-2.5 space-y-1.5 overflow-y-auto custom-scrollbar">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setIsOpen(false);
                    onExportPng();
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-800 hover:border-sky-500/60 bg-slate-950/75 hover:bg-slate-800/80 disabled:opacity-50 text-left flex items-center gap-3 transition-all touch-manipulation"
                >
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-center shrink-0">
                    <ImageIcon className="w-5 h-5 text-sky-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-white">Exportar PNG</div>
                    <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      Imagen limpia en alta resolución ({viewMode === '3d' ? 'vista 3D' : 'diagrama 2D'})
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setIsOpen(false);
                    onOpenPdfModal();
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-800 hover:border-amber-500/60 bg-slate-950/75 hover:bg-slate-800/80 disabled:opacity-50 text-left flex items-center gap-3 transition-all touch-manipulation"
                >
                  <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-white">Exportar PDF</div>
                    <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      Ficha metodológica y diagramas A4 con jsPDF
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isExportingPptx}
                  onClick={() => {
                    setIsOpen(false);
                    onExportVideo();
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-800 hover:border-rose-500/60 bg-slate-950/75 hover:bg-slate-800/80 disabled:opacity-50 text-left flex items-center gap-3 transition-all touch-manipulation"
                >
                  <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center justify-center shrink-0">
                    <Video className="w-5 h-5 text-rose-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-white">Exportar Video</div>
                    <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      Grabación animada {viewMode === '3d' ? 'WebGL 3D' : 'Canvas 2D'} con MediaRecorder
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setIsOpen(false);
                    onExportPptx();
                  }}
                  className="w-full p-2.5 rounded-xl border border-slate-800 hover:border-emerald-500/60 bg-slate-950/75 hover:bg-slate-800/80 disabled:opacity-50 text-left flex items-center gap-3 transition-all touch-manipulation"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center shrink-0">
                    <Presentation className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-white">
                      Exportar Presentación (.pptx)
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug mt-0.5">
                      PowerPoint / Google Slides — {pptxSubtitle}
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
