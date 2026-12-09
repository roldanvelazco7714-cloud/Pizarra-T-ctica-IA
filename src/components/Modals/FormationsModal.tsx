import React, { useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Save,
  LayoutGrid,
  CheckCircle2,
  Eye,
  EyeOff,
  UserMinus,
} from 'lucide-react';
import { PitchMode, PitchPlayer, TacticalSystem, TeamId } from '../../types/tactical';
import { BASE_TACTICAL_SYSTEMS } from '../../data/defaultData';
import { parseFormationString, shouldMirrorFormation } from '../../utils/formations';

interface FormationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  pitchMode: PitchMode;
  isPitchFlipped: boolean;
  showPlayerNames: boolean;
  customSystems: TacticalSystem[];
  playersOnPitch: PitchPlayer[];
  onApplySystem: (system: TacticalSystem, team: TeamId) => void;
  onToggleShowPlayerNames: () => void;
  onRemoveTeamFromPitch: (team: TeamId) => void;
  onSaveCustomSystem: (system: TacticalSystem) => void;
  onDeleteCustomSystem: (id: string) => void;
}

export const FormationsModal: React.FC<FormationsModalProps> = ({
  isOpen,
  onClose,
  pitchMode,
  isPitchFlipped,
  showPlayerNames,
  customSystems,
  playersOnPitch,
  onApplySystem,
  onToggleShowPlayerNames,
  onRemoveTeamFromPitch,
  onSaveCustomSystem,
  onDeleteCustomSystem,
}) => {
  const [targetTeam, setTargetTeam] = useState<TeamId>('A');
  const [customName, setCustomName] = useState('');
  const [customScheme, setCustomScheme] = useState('1-3-4-2-1');
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!isOpen) return null;

  const f11Systems = BASE_TACTICAL_SYSTEMS.filter((s) => s.modalidad === 'f11');
  const f9Systems = BASE_TACTICAL_SYSTEMS.filter((s) => s.modalidad === 'f9');
  const countA = playersOnPitch.filter((p) => p.equipo === 'A').length;
  const countB = playersOnPitch.filter((p) => p.equipo === 'B').length;

  const handleApplyFreeScheme = () => {
    const positions = parseFormationString(customScheme, pitchMode, {
      isPitchFlipped,
      team: targetTeam,
      numberingStyle: 'ARG',
    });
    if (positions.length === 0) return;

    const tempSystem: TacticalSystem = {
      id: `free-${Date.now()}`,
      nombre: customName.trim() || `Esquema ${customScheme}`,
      esquema: customScheme.trim(),
      modalidad: 'custom',
      esPersonalizado: false,
      numberingStyle: 'ARG',
      posiciones: positions,
    };
    onApplySystem(tempSystem, targetTeam);
    setFeedback(
      `Esquema ${customScheme} con numeración argentina aplicado a Equipo ${targetTeam}.`
    );
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleRemoveTeam = (team: TeamId) => {
    onRemoveTeamFromPitch(team);
    setFeedback(
      `Equipo ${team} retirado de la cancha. Puedes revertirlo con Deshacer.`
    );
    setTimeout(() => setFeedback(null), 3500);
  };

  const handleSaveCurrentBoardAsSystem = () => {
    const teamPlayers = playersOnPitch.filter((p) => p.equipo === targetTeam);
    if (teamPlayers.length === 0) {
      setFeedback(`No hay jugadores del Equipo ${targetTeam} en cancha para guardar.`);
      return;
    }

    const wasMirrored = shouldMirrorFormation(pitchMode, targetTeam, isPitchFlipped);
    const name = customName.trim() || `Mi ${customScheme.trim() || 'Parado'} (${targetTeam})`;
    const normalizedPositions = teamPlayers
      .slice()
      .sort((a, b) => (wasMirrored ? b.x - a.x : a.x - b.x))
      .map((p) => ({
        dorsal: p.dorsal,
        posicion: p.posicion || 'JUG',
        // Store canonical left-to-right coordinates
        x: wasMirrored ? Number((100 - p.x).toFixed(1)) : p.x,
        y: wasMirrored ? Number((100 - p.y).toFixed(1)) : p.y,
      }));

    const newSys: TacticalSystem = {
      id: `custom-${Date.now()}`,
      nombre: name,
      esquema: customScheme.trim() || `${teamPlayers.length} jug.`,
      modalidad: 'custom',
      esPersonalizado: true,
      numberingStyle: 'ARG',
      posiciones: normalizedPositions,
    };

    onSaveCustomSystem(newSys);
    setCustomName('');
    setFeedback(`Sistema "${newSys.nombre}" guardado en tu biblioteca local.`);
    setTimeout(() => setFeedback(null), 3000);
  };

  const renderSystemCard = (sys: TacticalSystem, deletable = false) => (
    <div
      key={sys.id}
      className="bg-slate-950 border border-slate-800 hover:border-slate-600 rounded-xl p-2.5 flex items-center justify-between gap-2"
    >
      <div className="min-w-0">
        <div className="text-xs font-bold text-white truncate">{sys.nombre}</div>
        <div className="text-[11px] text-emerald-400 font-mono">
          {sys.esquema} • {sys.posiciones.length} jug.
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onApplySystem(sys, targetTeam);
            onClose();
          }}
          className="px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold touch-manipulation"
        >
          Aplicar ({targetTeam})
        </button>
        {deletable && (
          <button
            type="button"
            onClick={() => onDeleteCustomSystem(sys.id)}
            aria-label={`Eliminar sistema ${sys.nombre}`}
            className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-red-300 flex items-center justify-center touch-manipulation"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-5 h-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-bold text-white">Sistemas Tácticos y Creador Libre</h2>
              <p className="text-xs text-slate-400">
                Plantillas Fútbol 11, Fútbol 9, numeración argentina (ARG) y creador libre
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar sistemas tácticos"
            className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Target Team Selector */}
        <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/40">
          <span className="text-xs font-semibold text-slate-300">Aplicar o capturar sobre:</span>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setTargetTeam('A')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                targetTeam === 'A'
                  ? 'bg-blue-600 border-blue-400 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              Equipo A (Local)
            </button>
            <button
              type="button"
              onClick={() => setTargetTeam('B')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                targetTeam === 'B'
                  ? 'bg-red-600 border-red-400 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              Equipo B (Rival)
            </button>
          </div>
        </div>

        {/* Independent Team & Name Label Controls */}
        <div className="px-4 py-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-900/80">
          <button
            type="button"
            onClick={onToggleShowPlayerNames}
            aria-pressed={showPlayerNames}
            className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold border flex items-center gap-1.5 touch-manipulation transition-colors ${
              showPlayerNames
                ? 'bg-emerald-700/35 hover:bg-emerald-700/50 border-emerald-500 text-emerald-200'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
          >
            {showPlayerNames ? (
              <Eye className="w-3.5 h-3.5 text-emerald-300" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>Nombres en cancha: {showPlayerNames ? 'ON' : 'OFF'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={countA === 0}
              onClick={() => handleRemoveTeam('A')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 touch-manipulation transition-colors ${
                countA === 0
                  ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-slate-800 hover:bg-red-950/70 border-slate-700 hover:border-red-600/60 text-slate-200 hover:text-red-200'
              }`}
            >
              <UserMinus className="w-3.5 h-3.5" />
              <span>Quitar A ({countA})</span>
            </button>
            <button
              type="button"
              disabled={countB === 0}
              onClick={() => handleRemoveTeam('B')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 touch-manipulation transition-colors ${
                countB === 0
                  ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-slate-800 hover:bg-red-950/70 border-slate-700 hover:border-red-600/60 text-slate-200 hover:text-red-200'
              }`}
            >
              <UserMinus className="w-3.5 h-3.5" />
              <span>Quitar B ({countB})</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-4">
          {feedback && (
            <div className="p-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/60 text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Free Custom Formation Creator */}
          <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/40 space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-300">
              Creador Libre de Sistemas Personalizados
            </h3>
            <p className="text-[11px] text-slate-300">
              Escribe cualquier esquema (ej. <code className="text-emerald-300">1-3-4-2-1</code> o{' '}
              <code className="text-emerald-300">1-2-3-3</code>) para distribuirlo en cancha, o acomoda las fichas libremente y guarda tu parado táctico con nombre propio.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={customScheme}
                onChange={(e) => setCustomScheme(e.target.value)}
                placeholder="Esquema (ej: 1-3-4-2-1)"
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-mono"
              />
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Nombre propio (ej: Salida Lavolpiana)"
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleApplyFreeScheme}
                className="flex-1 min-w-[160px] py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Colocar "{customScheme || '...'}" en Cancha
              </button>
              <button
                type="button"
                onClick={handleSaveCurrentBoardAsSystem}
                className="flex-1 min-w-[180px] py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <Save className="w-4 h-4" />
                Guardar Parado Actual ({targetTeam})
              </button>
            </div>
          </div>

          {/* Saved Custom Systems */}
          {customSystems.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Mis Sistemas Guardados ({customSystems.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {customSystems.map((s) => renderSystemCard(s, true))}
              </div>
            </div>
          )}

          {/* Fútbol 11 Templates */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Plantillas Base — Fútbol 11
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {f11Systems.map((s) => renderSystemCard(s))}
            </div>
          </div>

          {/* Fútbol 9 Templates */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Plantillas Base — Fútbol 9
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {f9Systems.map((s) => renderSystemCard(s))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
