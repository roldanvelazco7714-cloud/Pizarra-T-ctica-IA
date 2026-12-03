import React, { useRef } from 'react';
import { PitchPlayer, SquadPlayer, TeamAppearance, TeamId } from '../types/tactical';

interface PlayerDockProps {
  variant: 'top' | 'bottom';
  squad: SquadPlayer[];
  playersOnPitch: PitchPlayer[];
  teamAppearance: TeamAppearance;
  onStartDragPlayer: (
    player: SquadPlayer,
    clientX: number,
    clientY: number
  ) => void;
  onTogglePlayerOnPitch: (player: SquadPlayer) => void;
  onOpenSquadModal: () => void;
}

const PlayerDockInner: React.FC<PlayerDockProps> = ({
  variant,
  squad,
  playersOnPitch,
  teamAppearance,
  onStartDragPlayer,
  onTogglePlayerOnPitch,
  onOpenSquadModal,
}) => {
  const dragStartRef = useRef<{
    x: number;
    y: number;
    player: SquadPlayer;
    moved: boolean;
  } | null>(null);

  const onPitchIds = new Set(playersOnPitch.map((p) => p.id));
  const teamACountOnPitch = playersOnPitch.filter(
    (p) => p.equipo === 'A' && p.rolEntidad !== 'staff'
  ).length;

  // Top bar: Titulares Equipo A + Staff Técnico A
  // Bottom bar: Suplentes Equipo A + Equipo B / Rival + Staff Técnico B
  const startersA = squad
    .filter((p) => p.equipo === 'A' && p.rolEntidad !== 'staff' && p.esTitular)
    .sort((a, b) => a.dorsal - b.dorsal);
  const staffA = squad.filter((p) => p.equipo === 'A' && p.rolEntidad === 'staff');
  const subsA = squad
    .filter((p) => p.equipo === 'A' && p.rolEntidad !== 'staff' && !p.esTitular)
    .sort((a, b) => a.dorsal - b.dorsal);
  const teamB = squad
    .filter((p) => p.equipo === 'B' && p.rolEntidad !== 'staff')
    .sort((a, b) => a.dorsal - b.dorsal);
  const staffB = squad.filter((p) => p.equipo === 'B' && p.rolEntidad === 'staff');

  const handlePointerDown = (e: React.PointerEvent, player: SquadPlayer) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      player,
      moved: false,
    };

    const handleMove = (mv: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dist = Math.hypot(
        mv.clientX - dragStartRef.current.x,
        mv.clientY - dragStartRef.current.y
      );
      if (dist > 6 && !dragStartRef.current.moved) {
        dragStartRef.current.moved = true;
        onStartDragPlayer(dragStartRef.current.player, mv.clientX, mv.clientY);
        cleanup();
      }
    };

    const handleUp = () => {
      if (dragStartRef.current && !dragStartRef.current.moved) {
        onTogglePlayerOnPitch(dragStartRef.current.player);
      }
      cleanup();
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      dragStartRef.current = null;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const renderChip = (player: SquadPlayer, team: TeamId) => {
    const isOnPitch = onPitchIds.has(player.id);
    const isStaff = player.rolEntidad === 'staff';
    const bg = team === 'A' ? teamAppearance.colorA : teamAppearance.colorB;
    const fg = team === 'A' ? teamAppearance.colorTextoA : teamAppearance.colorTextoB;
    const badgeText = isStaff ? player.sigla || player.posicion : String(player.dorsal);

    return (
      <button
        key={player.id}
        type="button"
        onPointerDown={(e) => handlePointerDown(e, player)}
        title={`${isStaff ? `${badgeText} · ` : `${player.dorsal} `}${player.nombre} (${player.posicion}) — Arrastra a la cancha o toca para ${isOnPitch ? 'quitar' : 'colocar'}`}
        className={`group shrink-0 flex items-center gap-1.5 px-2 py-1 ${
          isStaff ? 'rounded-lg' : 'rounded-full'
        } border transition-all touch-none ${
          isOnPitch
            ? 'bg-slate-800/90 border-emerald-500/70 ring-1 ring-emerald-500/30 opacity-95'
            : isStaff
              ? 'bg-slate-950/95 border-amber-500/40 hover:border-amber-400'
              : 'bg-slate-900/90 border-slate-700 hover:border-slate-500'
        }`}
      >
        {isStaff ? (
          <span
            className="w-7 h-7 rounded-md flex items-center justify-center text-[10px] font-black border-2 shadow-sm shrink-0 bg-slate-900 text-amber-300"
            style={{ borderColor: bg }}
          >
            {badgeText}
          </span>
        ) : (
          <span
            className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold border-2 border-white/90 shadow-sm shrink-0"
            style={{ backgroundColor: bg, color: fg }}
          >
            {badgeText}
          </span>
        )}
        <span className="text-xs font-semibold text-slate-100 max-w-[78px] truncate">
          {player.nombre}
        </span>
        {isOnPitch && (
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
        )}
      </button>
    );
  };

  if (variant === 'top') {
    return (
      <div className="shrink-0 h-11 bg-slate-900/95 border-b border-slate-800 px-2 flex items-center gap-2 overflow-hidden">
        <button
          type="button"
          onClick={onOpenSquadModal}
          className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200"
          title="Gestionar Plantel"
        >
          <span
            className="w-2.5 h-2.5 rounded-full border border-white/70"
            style={{ backgroundColor: teamAppearance.colorA }}
          />
          <span className="hidden sm:inline">{teamAppearance.nombreA}</span>
          <span className="text-emerald-400 font-mono">{teamACountOnPitch}/11</span>
        </button>

        <div className="flex-1 flex items-center gap-1.5 overflow-x-auto custom-scrollbar py-0.5">
          {startersA.map((p) => renderChip(p, 'A'))}
          {staffA.length > 0 && (
            <>
              <div className="w-px h-5 bg-slate-700 shrink-0 mx-1" />
              <span className="text-[10px] uppercase tracking-wider text-amber-400 font-bold shrink-0 px-1">
                Staff A
              </span>
              {staffA.map((s) => renderChip(s, 'A'))}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="shrink-0 h-11 bg-slate-900/95 border-t border-slate-800 px-2 flex items-center gap-2 overflow-hidden">
      <div className="shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-800/80 border border-slate-700 text-[11px] font-bold text-slate-300">
        <span
          className="w-2.5 h-2.5 rounded-full border border-white/70"
          style={{ backgroundColor: teamAppearance.colorB }}
        />
        <span className="hidden sm:inline">Suplentes / {teamAppearance.nombreB}</span>
        <span className="sm:hidden">Banco / B</span>
      </div>

      <div className="flex-1 flex items-center gap-1.5 overflow-x-auto custom-scrollbar py-0.5">
        {subsA.length > 0 && (
          <>
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold shrink-0 px-1">
              Sup. A
            </span>
            {subsA.map((p) => renderChip(p, 'A'))}
            <div className="w-px h-5 bg-slate-700 shrink-0 mx-1" />
          </>
        )}
        <span className="text-[10px] uppercase tracking-wider text-red-400 font-bold shrink-0 px-1">
          Rival
        </span>
        {teamB.map((p) => renderChip(p, 'B'))}
        {staffB.length > 0 && (
          <>
            <div className="w-px h-5 bg-slate-700 shrink-0 mx-1" />
            <span className="text-[10px] uppercase tracking-wider text-amber-400 font-bold shrink-0 px-1">
              Staff B
            </span>
            {staffB.map((s) => renderChip(s, 'B'))}
          </>
        )}
      </div>
    </div>
  );
};

export const PlayerDock = React.memo(PlayerDockInner);
PlayerDock.displayName = 'PlayerDock';
