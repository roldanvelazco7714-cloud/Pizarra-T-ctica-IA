import React, { useState } from 'react';
import {
  X,
  WifiOff,
  RotateCcw,
  UserCheck,
  Plus,
  Trash2,
  Crown,
  LogOut,
  User as UserIcon,
  Sparkles,
} from 'lucide-react';
import { TrainerProfile } from '../../types/tactical';
import { FREE_PLAN_LIMITS } from '../../types/subscription';
import { useAuth } from '../../context/AuthContext';
import { sanitizeMultilineText, sanitizeText } from '../../utils/sanitize';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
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
  onResetBoardToDefault,
  onTotalDeterministicReset,
  profiles,
  activeProfile,
  onSwitchProfile,
  onCreateProfile,
  onUpdateProfileContext,
}) => {
  const { user, account, signOutUser, openUpgradeModal } = useAuth();
  const [newName, setNewName] = useState('');
  const [newClub, setNewClub] = useState('');
  const [contextNotes, setContextNotes] = useState(
    activeProfile.preferences.aiContextualMemory || ''
  );

  if (!isOpen) return null;

  const isPro = account?.plan === 'pro';
  const usage = account?.usage;

  const handleCreateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const safeName = sanitizeText(newName, 60);
    const safeClub = sanitizeText(newClub, 60) || 'Club';
    if (!safeName) return;
    onCreateProfile(safeName, 'Entrenador', safeClub);
    setNewName('');
    setNewClub('');
  };

  const handleSignOut = async () => {
    onClose();
    await signOutUser();
  };

  const usageSummary: Array<{ label: string; value: number; limit: number }> = usage
    ? [
        { label: 'IA + Voz', value: usage.iaCount, limit: FREE_PLAN_LIMITS.ia },
        { label: 'Biblioteca', value: usage.savedCount, limit: FREE_PLAN_LIMITS.saved },
        { label: 'Video MP4', value: usage.mp4Count, limit: FREE_PLAN_LIMITS.mp4 },
        { label: 'PDF', value: usage.pdfCount, limit: FREE_PLAN_LIMITS.pdf },
        { label: 'PNG', value: usage.pngCount, limit: FREE_PLAN_LIMITS.png },
        { label: 'PPTX', value: usage.pptCount, limit: FREE_PLAN_LIMITS.ppt },
        {
          label: 'Ficha PF',
          value: usage.playerSheetDownloadCount,
          limit: FREE_PLAN_LIMITS.playerSheetDownload,
        },
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-lg max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <UserIcon className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Ajustes, Cuenta y Perfil</h2>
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
          {/* Account & Plan Status */}
          <div className="p-3.5 rounded-xl bg-slate-950/90 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Cuenta conectada
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {user?.email || account?.email || 'Sesión activa'}
                </div>
              </div>
              {isPro ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-[11px] font-black shrink-0">
                  <Crown className="w-3.5 h-3.5" />
                  Plan Pro
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold shrink-0">
                  Plan Gratis
                </span>
              )}
            </div>

            {!isPro && usageSummary.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {usageSummary.map((item) => (
                  <div
                    key={item.label}
                    className="px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800"
                  >
                    <div className="text-[10px] text-slate-400 truncate">{item.label}</div>
                    <div className="text-xs font-mono font-bold text-emerald-300">
                      {Math.min(item.value, item.limit)}/{item.limit}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {!isPro && (
                <button
                  type="button"
                  onClick={() => openUpgradeModal('ia')}
                  className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-xs font-black flex items-center justify-center gap-1.5 touch-manipulation"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Actualizar a Plan Pro</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[38px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-red-950/70 border border-slate-700 hover:border-red-700/70 text-slate-200 hover:text-red-200 text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>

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
                onBlur={() =>
                  onUpdateProfileContext(sanitizeMultilineText(contextNotes, 600))
                }
                placeholder="Ej: Modelo de juego posicional 1-4-3-3, presión tras pérdida en bloque alto, categorías Sub-19..."
                className="w-full bg-slate-950 border border-slate-700 rounded-xl p-2 text-xs text-white resize-none"
              />
            </div>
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
