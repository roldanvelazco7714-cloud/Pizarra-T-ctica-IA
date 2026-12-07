import React, { useState } from 'react';
import { X, UserPlus, Trash2, Upload, Check, RotateCcw, IdCard } from 'lucide-react';
import { SquadPlayer, TeamAppearance, TeamId } from '../../types/tactical';
import { DEFAULT_SQUAD, DEFAULT_TEAM_APPEARANCE } from '../../data/defaultData';
import { PlayerProfileModal } from './PlayerProfileModal';
import { sanitizeText } from '../../utils/sanitize';

interface SquadModalProps {
  isOpen: boolean;
  onClose: () => void;
  squad: SquadPlayer[];
  onUpdateSquad: (squad: SquadPlayer[]) => boolean | void;
  teamAppearance: TeamAppearance;
  onUpdateTeamAppearance: (appearance: TeamAppearance) => void;
}

const JERSEY_COLORS = [
  '#2563eb', // blue
  '#dc2626', // red
  '#16a34a', // green
  '#eab308', // yellow
  '#f97316', // orange
  '#9333ea', // purple
  '#06b6d4', // cyan
  '#0f172a', // black/slate
  '#f8fafc', // white
];

export const SquadModal: React.FC<SquadModalProps> = ({
  isOpen,
  onClose,
  squad,
  onUpdateSquad,
  teamAppearance,
  onUpdateTeamAppearance,
}) => {
  const [activeTab, setActiveTab] = useState<TeamId>('A');
  const [dorsal, setDorsal] = useState('');
  const [nombre, setNombre] = useState('');
  const [posicion, setPosicion] = useState('MC');
  const [esTitular, setEsTitular] = useState(true);
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [profilePlayerId, setProfilePlayerId] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectedProfilePlayer =
    profilePlayerId ? squad.find((p) => p.id === profilePlayerId) || null : null;

  const teamPlayers = squad
    .filter((p) => p.equipo === activeTab && p.rolEntidad !== 'staff')
    .sort((a, b) => {
      if (a.esTitular !== b.esTitular) return a.esTitular ? -1 : 1;
      return a.dorsal - b.dorsal;
    });

  const teamStaff = squad.filter(
    (p) => p.equipo === activeTab && p.rolEntidad === 'staff'
  );

  const handleAddPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(dorsal, 10);
    const safeNombre = sanitizeText(nombre, 14);
    const safePosicion = sanitizeText(posicion, 10).toUpperCase() || 'JUG';
    if (Number.isNaN(num) || !safeNombre) return;

    const newPlayer: SquadPlayer = {
      id: `${activeTab}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dorsal: num,
      nombre: safeNombre,
      posicion: safePosicion,
      equipo: activeTab,
      esTitular,
    };
    onUpdateSquad([...squad, newPlayer]);
    setDorsal('');
    setNombre('');
  };

  const handleToggleStarter = (id: string) => {
    onUpdateSquad(
      squad.map((p) => (p.id === id ? { ...p, esTitular: !p.esTitular } : p))
    );
  };

  const handleDeletePlayer = (id: string) => {
    onUpdateSquad(squad.filter((p) => p.id !== id));
  };

  const handleEditPlayerField = (
    id: string,
    field: 'dorsal' | 'nombre' | 'posicion',
    value: string
  ) => {
    onUpdateSquad(
      squad.map((p) => {
        if (p.id !== id) return p;
        if (field === 'dorsal') {
          const parsed = parseInt(value, 10);
          return { ...p, dorsal: Number.isNaN(parsed) ? 0 : parsed };
        }
        if (field === 'posicion') {
          return {
            ...p,
            posicion: sanitizeText(value, 10, { preserveEdgeSpaces: true }).toUpperCase(),
          };
        }
        return {
          ...p,
          nombre: sanitizeText(value, 24, { preserveEdgeSpaces: true }),
        };
      })
    );
  };

  const handleBulkImport = () => {
    const lines = bulkText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const imported: SquadPlayer[] = [];
    lines.forEach((line, idx) => {
      const parts = line.split(/[-–|,;]/).map((s) => s.trim());
      if (parts.length >= 2) {
        const parsedDorsal = parseInt(parts[0], 10);
        const num = Number.isNaN(parsedDorsal) ? idx + 1 : parsedDorsal;
        const name = sanitizeText(parts[1], 14) || `Jugador ${num}`;
        const pos = sanitizeText(parts[2] || 'JUG', 5).toUpperCase() || 'JUG';
        imported.push({
          id: `${activeTab}-imp-${Date.now()}-${idx}`,
          dorsal: num,
          nombre: name,
          posicion: pos,
          equipo: activeTab,
          esTitular: idx < 11,
        });
      }
    });

    if (imported.length > 0) {
      const others = squad.filter((p) => p.equipo !== activeTab);
      onUpdateSquad([...others, ...imported]);
      setBulkText('');
      setShowBulk(false);
    }
  };

  const handleColorPick = (team: TeamId, hex: string) => {
    const isLight = hex === '#f8fafc' || hex === '#eab308';
    if (team === 'A') {
      onUpdateTeamAppearance({
        ...teamAppearance,
        colorA: hex,
        colorTextoA: isLight ? '#0f172a' : '#ffffff',
      });
    } else {
      onUpdateTeamAppearance({
        ...teamAppearance,
        colorB: hex,
        colorTextoB: isLight ? '#0f172a' : '#ffffff',
      });
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-3">
        <div className="bg-slate-900 border border-slate-700 rounded-2xl w-[95vw] max-w-2xl max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div>
            <h2 className="text-base font-bold text-white">Gestión de Plantel y Camisetas</h2>
            <p className="text-xs text-slate-400">
              Edita jugadores, dorsales, colores o importa listas de texto
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onUpdateSquad(DEFAULT_SQUAD);
                onUpdateTeamAppearance(DEFAULT_TEAM_APPEARANCE);
              }}
              aria-label="Restaurar plantel base"
              title="Restaurar plantel base"
              className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs flex items-center justify-center gap-1 touch-manipulation"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar gestión de plantel"
              className="min-w-[36px] min-h-[36px] p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Team Tabs */}
        <div className="px-4 pt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('A')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-2 ${
              activeTab === 'A'
                ? 'bg-slate-800 border-emerald-500 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            <span
              className="w-3 h-3 rounded-full border border-white"
              style={{ backgroundColor: teamAppearance.colorA }}
            />
            {teamAppearance.nombreA} ({squad.filter((p) => p.equipo === 'A').length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('B')}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-2 ${
              activeTab === 'B'
                ? 'bg-slate-800 border-emerald-500 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            <span
              className="w-3 h-3 rounded-full border border-white"
              style={{ backgroundColor: teamAppearance.colorB }}
            />
            {teamAppearance.nombreB} / Rival ({squad.filter((p) => p.equipo === 'B').length})
          </button>
        </div>

        {/* Team Color & Name Bar */}
        <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400">Nombre:</span>
            <input
              type="text"
              value={activeTab === 'A' ? teamAppearance.nombreA : teamAppearance.nombreB}
              onChange={(e) =>
                onUpdateTeamAppearance({
                  ...teamAppearance,
                  [activeTab === 'A' ? 'nombreA' : 'nombreB']: sanitizeText(
                    e.target.value,
                    24,
                    { preserveEdgeSpaces: true }
                  ),
                })
              }
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white w-32"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-300 mr-1">Camiseta:</span>
            {JERSEY_COLORS.map((hex) => {
              const current = activeTab === 'A' ? teamAppearance.colorA : teamAppearance.colorB;
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => handleColorPick(activeTab, hex)}
                  aria-label={`Color de camiseta ${hex}`}
                  className={`w-6 h-6 rounded-full border-2 touch-manipulation ${
                    current === hex ? 'border-emerald-400 scale-115' : 'border-slate-600'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-3">
          {/* Toggle Bulk Import */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-300">
              Jugadores ({teamPlayers.length})
            </span>
            <button
              type="button"
              onClick={() => setShowBulk((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/50 text-indigo-200 text-xs font-semibold flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Importar Lista por Texto</span>
            </button>
          </div>

          {showBulk && (
            <div className="p-3 rounded-xl bg-slate-950 border border-indigo-500/40 space-y-2">
              <p className="text-[11px] text-slate-300">
                Pega una línea por jugador con formato{' '}
                <code className="text-emerald-400 font-mono">Dorsal - Nombre - Posición</code>:
              </p>
              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                rows={4}
                placeholder={'1 - Martínez - ARQ\n4 - Molina - LD\n10 - Messi - MCO\n9 - Álvarez - DC'}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg p-2 text-xs text-slate-100 font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulk(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleBulkImport}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" /> Reemplazar Plantel {activeTab}
                </button>
              </div>
            </div>
          )}

          {/* Add Single Player Form */}
          <form onSubmit={handleAddPlayer} className="flex flex-wrap gap-2 items-center bg-slate-950/70 p-2.5 rounded-xl border border-slate-800">
            <input
              type="number"
              min={1}
              max={99}
              value={dorsal}
              onChange={(e) => setDorsal(e.target.value)}
              placeholder="#"
              className="w-14 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white text-center"
              required
            />
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre corto"
              className="flex-1 min-w-[120px] bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white"
              required
            />
            <input
              type="text"
              value={posicion}
              onChange={(e) => setPosicion(e.target.value)}
              placeholder="Pos (MC)"
              className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white uppercase text-center"
            />
            <label className="flex items-center gap-1 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={esTitular}
                onChange={(e) => setEsTitular(e.target.checked)}
                className="accent-emerald-500"
              />
              Titular
            </label>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 touch-manipulation"
            >
              <UserPlus className="w-3.5 h-3.5" /> Agregar
            </button>
          </form>

          {/* Player List */}
          <div className="space-y-1.5">
            {teamPlayers.map((p) => {
              const physicalStatus = p.perfilFisico?.estadoFisico;
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 bg-slate-950/80 border border-slate-800 rounded-xl px-2 sm:px-2.5 py-1.5"
                >
                  <input
                    type="number"
                    value={p.dorsal}
                    onChange={(e) => handleEditPlayerField(p.id, 'dorsal', e.target.value)}
                    className="w-11 sm:w-12 bg-slate-900 border border-slate-700 rounded-md px-1 py-1 text-xs font-bold text-center text-white"
                  />
                  <input
                    type="text"
                    value={p.nombre}
                    onChange={(e) => handleEditPlayerField(p.id, 'nombre', e.target.value)}
                    className="flex-1 min-w-[90px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={p.posicion}
                    onChange={(e) => handleEditPlayerField(p.id, 'posicion', e.target.value)}
                    className="w-14 sm:w-16 bg-slate-900 border border-slate-700 rounded-md px-1.5 py-1 text-xs text-slate-300 text-center uppercase"
                  />
                  <button
                    type="button"
                    onClick={() => handleToggleStarter(p.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold border touch-manipulation ${
                      p.esTitular
                        ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    {p.esTitular ? 'Titular' : 'Suplente'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setProfilePlayerId(p.id)}
                    title="Abrir Ficha Individual y Preparación Física"
                    className="px-2 py-1 rounded-md text-[11px] font-semibold border border-sky-500/40 bg-sky-600/15 hover:bg-sky-600/30 text-sky-300 flex items-center gap-1 touch-manipulation shrink-0"
                  >
                    <IdCard className="w-3.5 h-3.5" />
                    <span>Ficha</span>
                    {(p.fotoDataUrl || (physicalStatus && physicalStatus !== 'Apto')) && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          physicalStatus === 'Lesionado'
                            ? 'bg-red-400'
                            : physicalStatus === 'Diferenciado'
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                        }`}
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePlayer(p.id)}
                    aria-label={`Eliminar jugador ${p.nombre}`}
                    className="min-w-[32px] min-h-[32px] p-1.5 rounded-md text-slate-300 hover:text-red-400 hover:bg-slate-800 flex items-center justify-center touch-manipulation"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
          {/* Technical Staff List (Directive 3) */}
          {teamStaff.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-300">
                  Cuerpo Técnico ({teamStaff.length})
                </span>
                <span className="text-[10px] text-slate-400">
                  Fichas diferenciadas para zona técnica / estaciones
                </span>
              </div>
              {teamStaff.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center gap-2 bg-slate-950/90 border border-amber-500/30 rounded-xl px-2.5 py-1.5"
                >
                  <span className="w-12 py-1 rounded-md bg-slate-900 border border-amber-500/50 text-[11px] font-black text-amber-300 text-center">
                    {s.sigla || s.posicion}
                  </span>
                  <input
                    type="text"
                    value={s.nombre}
                    onChange={(e) => handleEditPlayerField(s.id, 'nombre', e.target.value)}
                    className="flex-1 min-w-[90px] bg-slate-900 border border-slate-700 rounded-md px-2 py-1 text-xs text-white"
                  />
                  <span className="px-2 py-1 rounded-md text-[10px] font-bold bg-amber-950/60 border border-amber-500/40 text-amber-300">
                    Staff
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>

    <PlayerProfileModal
      isOpen={Boolean(selectedProfilePlayer)}
      player={selectedProfilePlayer}
      teamAppearance={teamAppearance}
      onClose={() => setProfilePlayerId(null)}
      onSave={(updatedPlayer) =>
        onUpdateSquad(
          squad.map((item) => (item.id === updatedPlayer.id ? updatedPlayer : item))
        )
      }
    />
    </>
  );
};
