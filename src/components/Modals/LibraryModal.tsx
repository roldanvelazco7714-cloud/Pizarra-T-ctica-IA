import React, { useState } from 'react';
import { X, BookOpen, Save, Trash2, PlayCircle, Sparkles, FileText } from 'lucide-react';
import { SavedExercise, TeamAppearance } from '../../types/tactical';
import { exportSavedExerciseToPdf } from '../../utils/exportPdf';

interface LibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  exercises: SavedExercise[];
  teamAppearance: TeamAppearance;
  playerPhotos?: Readonly<Record<string, string>>;
  onSaveCurrentBoard: (titulo: string, objetivo: string) => void;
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
  onLoadExercise,
  onDeleteExercise,
}) => {
  const [newTitle, setNewTitle] = useState('');
  const [newObjective, setNewObjective] = useState('');

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onSaveCurrentBoard(newTitle.trim(), newObjective.trim());
    setNewTitle('');
    setNewObjective('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">Biblioteca de Ejercicios</h2>
              <p className="text-xs text-slate-400">
                Guarda tus pizarras y ejercicios IA offline en localStorage
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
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
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Save className="w-4 h-4" /> Guardar
              </button>
            </div>
          </form>

          {/* Saved Exercises List */}
          <div className="space-y-2.5">
            {exercises.length === 0 ? (
              <p className="text-center text-xs text-slate-500 py-8">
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
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-bold text-white">{ex.titulo}</h4>
                        {ex.origen === 'ia' && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                            <Sparkles className="w-2.5 h-2.5" /> IA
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
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" /> Cargar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void exportSavedExerciseToPdf(ex, teamAppearance, playerPhotos);
                        }}
                        title="Exportar Ficha PDF"
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-amber-900/50 text-amber-300 border border-slate-700"
                      >
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteExercise(ex.id)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-900/60 text-slate-400 hover:text-red-300"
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
