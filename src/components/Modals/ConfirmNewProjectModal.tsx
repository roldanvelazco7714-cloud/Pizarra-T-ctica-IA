import React from 'react';
import { AlertTriangle, FilePlus2, X } from 'lucide-react';

interface ConfirmNewProjectModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmNewProjectModal: React.FC<ConfirmNewProjectModalProps> = ({
  isOpen,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-md max-h-[90dvh] overflow-y-auto shadow-2xl">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 border border-amber-500/50 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
            </div>
            <h2 className="text-sm font-bold text-white">Nuevo Proyecto</h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar nuevo proyecto"
            className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
            title="Cancelar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
            Se perderán todos los cambios no guardados. ¿Deseas continuar?
          </p>
          <p className="text-[11px] text-slate-400">
            Se restablecerán jugadores, rivales, equipamiento, zonas, textos y fotogramas a un lienzo limpio.
          </p>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 shadow"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span>Crear Nuevo Proyecto</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
