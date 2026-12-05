import React, { useState } from 'react';
import {
  X,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  WifiOff,
  RotateCcw,
  Cpu,
  UserCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import { TrainerProfile } from '../../types/tactical';
import { GEMINI_MODEL_ID, validateGeminiApiKey } from '../../services/geminiService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  onResetBoardToDefault: () => void;
  onTotalDeterministicReset: () => void;
  profiles: TrainerProfile[];
  activeProfile: TrainerProfile;
  onSwitchProfile: (profileId: string) => void;
  onCreateProfile: (nombre: string, rol: string, club: string) => void;
  onUpdateProfileContext: (aiContextualMemory: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  apiKey,
  onSaveApiKey,
  onResetBoardToDefault,
  onTotalDeterministicReset,
  profiles,
  activeProfile,
  onSwitchProfile,
  onCreateProfile,
  onUpdateProfileContext,
}) => {
  const [draftKey, setDraftKey] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [newName, setNewName] = useState('');
  const [newClub, setNewClub] = useState('');
  const [contextNotes, setContextNotes] = useState(
    activeProfile.preferences.aiContextualMemory || ''
  );

  if (!isOpen) return null;

  const handleSave = () => {
    onSaveApiKey(draftKey.trim());
    setValidationResult({
      ok: true,
      message: 'API Key guardada en el navegador (localStorage).',
    });
  };

  const handleValidate = async () => {
    setValidating(true);
    setValidationResult(null);
    onSaveApiKey(draftKey.trim());
    const res = await validateGeminiApiKey(draftKey.trim());
    setValidationResult(res);
    setValidating(false);
  };

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateProfile(newName.trim(), 'Entrenador', newClub.trim() || 'Club');
    setNewName('');
    setNewClub('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-lg max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Ajustes, Perfil y API Key</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ajustes"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-5">
          {/* Trainer Profile Management (Directive 11) */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <UserCheck className="w-4 h-4" />
              <span>Perfil de Entrenador y Memoria Contextual</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {profiles.map((prof) => {
                const isActive = prof.id === activeProfile.id;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => {
                      onSwitchProfile(prof.id);
                      setContextNotes(prof.preferences.aiContextualMemory || '');
                    }}
                    className={`p-2 rounded-xl border text-left transition-all ${
                      isActive
                        ? 'bg-emerald-950/60 border-emerald-500 text-white'
                        : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-xs font-bold truncate">{prof.nombre}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {prof.rol} • {prof.club}
                    </div>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleCreateProfile} className="flex gap-1.5">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nuevo entrenador..."
                className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={newClub}
                onChange={(e) => setNewClub(e.target.value)}
                placeholder="Categoría / Club"
                className="w-28 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 touch-manipulation"
              >
                <Plus className="w-3.5 h-3.5" /> Crear
              </button>
            </form>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Preferencias metodológicas / Memoria del Asistente IA
              </label>
              <textarea
                rows={2}
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                onBlur={() => onUpdateProfileContext(contextNotes)}
                placeholder="Ej: Modelo de juego posicional 1-4-3-3, presión tras pérdida en bloque alto, categorías Sub-19..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
              />
            </div>
          </div>

          {/* Gemini API Key */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <label className="block text-xs font-bold text-slate-200">
              Google Gemini API Key
            </label>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Se almacena exclusivamente en el <code className="text-emerald-300">localStorage</code> de tu dispositivo y se conecta directamente con el modelo fijo <code className="text-emerald-300">{GEMINI_MODEL_ID}</code> (<code className="text-emerald-300">v1beta</code>).
            </p>
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/80 border border-slate-800 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-400 font-semibold">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                Modelo activo:
              </span>
              <span className="font-mono font-bold text-emerald-300">
                {GEMINI_MODEL_ID}
              </span>
            </div>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="AIzaSy..."
                className="w-full bg-slate-950 border border-slate-700 focus:border-emerald-500 focus:outline-none rounded-xl pl-3 pr-10 py-2.5 text-xs text-white font-mono"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Ocultar API Key' : 'Mostrar API Key'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-300 hover:text-white touch-manipulation"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleSave}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-white touch-manipulation"
              >
                Guardar Key
              </button>
              <button
                type="button"
                onClick={handleValidate}
                disabled={validating}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-xs font-bold text-white flex items-center justify-center gap-1.5 touch-manipulation"
              >
                {validating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Validar Conexión</span>
              </button>
            </div>

            {validationResult && (
              <div
                className={`p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                  validationResult.ok
                    ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200'
                    : 'bg-red-950/60 border-red-600/60 text-red-200'
                }`}
              >
                {validationResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                )}
                <span>{validationResult.message}</span>
              </div>
            )}
          </div>

          {/* Offline & Deterministic Reset Controls */}
          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <WifiOff className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                <strong>Modo PWA Offline:</strong> La pizarra, tus sistemas tácticos, plantel y biblioteca funcionan sin internet.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetBoardToDefault();
                  onClose();
                }}
                className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Parado Inicial 1-4-3-3
              </button>

              <button
                type="button"
                onClick={() => {
                  onTotalDeterministicReset();
                  onClose();
                }}
                className="py-2 px-3 rounded-xl bg-red-950/60 hover:bg-red-900/80 border border-red-700/70 text-xs font-bold text-red-200 flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Reset Total (Vaciar)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
