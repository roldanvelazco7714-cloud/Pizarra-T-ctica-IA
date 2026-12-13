import React, { useState } from 'react';
import { X, BookOpen, Save, Trash2, PlayCircle, Sparkles, FileText, Crown, Check } from 'lucide-react';
import { SavedExercise, TeamAppearance } from '../../types/tactical';
import { useAuth } from '../../context/AuthContext';
import { FREE_PLAN_LIMITS } from '../../types/subscription';
import { sanitizeText } from '../../utils/sanitize';

interface LibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  exercises: SavedExercise[];
  teamAppearance: TeamAppearance;
  playerPhotos?: Readonly<Record<string, string>>;
  onSaveCurrentBoard: (titulo: string, objetivo: string) => Promise<boolean> | boolean | void;
  onOverwriteExercise?: (id: string) => void;
  onLoadExercise: (exercise: SavedExercise) => void;
  onDeleteExercise: (id: string) => void;
}

export const LibraryModal: React.FC<LibraryModalProps> = ({
  isOpen,
  onClose,
  exercises,
  teamAppearance,
  playerPhotos,
  onSaveCurrentBoard,
  onOverwriteExercise,
  onLoadExercise,
  onDeleteExercise,
}) => {
  const { account, canUseFeature, consumeFeature, openUpgradeModal } = useAuth();
  const [newTitle, setNewTitle] = useState('');
  const [newObjective, setNewObjective] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [updatedId, setUpdatedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const isPro = account?.plan === 'pro';
  const savedCount = account?.usage.savedCount ?? 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeTitle = sanitizeText(newTitle, 120);
    const safeObjective = sanitizeText(newObjective, 300);
    if (!safeTitle || isSaving) return;
    setIsSaving(true);
    try {
      const saved = await onSaveCurrentBoard(safeTitle, safeObjective);
      if (saved !== false) {
        setNewTitle('');
        setNewObjective('');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExercisePdf = async (ex: SavedExercise) => {
    if (!canUseFeature('pdf')) {
      openUpgradeModal('pdf');
      return;
    }
    const { exportSavedExerciseToPdf } = await import('../../utils/exportPdf');
    await exportSavedExerciseToPdf(ex, teamAppearance, playerPhotos);
    await consumeFeature('pdf');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">Biblioteca de Ejercicios</h2>
                {isPro ? (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-extrabold">
                    <Crown className="w-2.5 h-2.5" /> PRO
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => openUpgradeModal('saved')}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-200 touch-manipulation"
                  >
                    Guardados: {Math.min(savedCount, FREE_PLAN_LIMITS.saved)}/{FREE_PLAN_LIMITS.saved}
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">
                Guarda tus pizarras y ejercicios IA offline en localStorage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar biblioteca de ejercicios"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">
          {/* Save Current Board Form */}
          <form
            onSubmit={handleSave}
            className="p-3 rounded-xl bg-slate-950/80 border border-emerald-500/40 space-y-2"
          >
            <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
              Guardar Pizarra Actual en Biblioteca
            </h3>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Título del ejercicio (ej: Rondo 4v2 con transición)"
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              required
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={newObjective}
                onChange={(e) => setNewObjective(e.target.value)}
                placeholder="Objetivo táctico breve (opcional)"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 touch-manipulation"
              >
                <Save className="w-4 h-4" /> Guardar
              </button>
            </div>
          </form>

          {/* Saved Exercises List */}
          <div className="space-y-2.5">
            {exercises.length === 0 ? (
              <p className="text-center text-xs text-slate-300 py-8">
                Aún no tienes ejercicios guardados.
              </p>
            ) : (
              exercises.map((ex) => (
                <div
                  key={ex.id}
                  className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h4 className="text-sm font-bold text-white">{ex.titulo}</h4>
                        {ex.origen === 'ia' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                            <Sparkles className="w-2.5 h-2.5" /> IA
                          </span>
                        )}
                        {ex.variantes && ex.variantes.length > 0 && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[10px] font-bold">
                            Base + {ex.variantes.length}{' '}
                            {ex.variantes.length === 1 ? 'variante' : 'variantes'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Modalidad: <span className="uppercase text-slate-200 font-semibold">{ex.modalidad}</span> • {ex.fechaCreacion}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadExercise(ex);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 touch-manipulation"
                      >
                        <PlayCircle className="w-3.5 h-3.5" /> Cargar
                      </button>
                      {onOverwriteExercise && (
                        <button
                          type="button"
                          onClick={() => {
                            onOverwriteExercise(ex.id);
                            setUpdatedId(ex.id);
                            window.setTimeout(() => {
                              setUpdatedId((cur) => (cur === ex.id ? null : cur));
                            }, 1600);
                          }}
                          aria-label={`Sobrescribir ${ex.titulo} con pizarra actual`}
                          title="Guardar / Sobrescribir con pizarra actual"
                          className={`min-w-[34px] min-h-[34px] px-2 py-1.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 touch-manipulation transition-colors ${
                            updatedId === ex.id
                              ? 'bg-emerald-600/35 border-emerald-400 text-emerald-200'
                              : 'bg-slate-800 hover:bg-sky-900/60 border-slate-700 hover:border-sky-500/60 text-sky-300'
                          }`}
                        >
                          {updatedId === ex.id ? (
                            <Check className="w-4 h-4 text-emerald-300" />
                          ) : (
                            <Save className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void handleExportExercisePdf(ex);
                        }}
                        aria-label={`Exportar ${ex.titulo} a PDF`}
                        title="Exportar Ficha PDF"
                        className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-amber-900/50 text-amber-300 border border-slate-700 flex items-center justify-center touch-manipulation"
                      >
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteExercise(ex.id)}
                        aria-label={`Eliminar ejercicio ${ex.titulo}`}
                        className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-red-300 flex items-center justify-center touch-manipulation"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {ex.metodologia?.objetivoPrincipal && (
                    <p className="text-xs text-slate-300 bg-slate-900/80 rounded-lg p-2 border border-slate-800/80">
                      {ex.metodologia.objetivoPrincipal}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
