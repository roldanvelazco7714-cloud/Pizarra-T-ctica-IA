import React, { useRef } from 'react';
import { Eye, EyeOff, UserMinus } from 'lucide-react';
import { PitchMode, PitchPlayer, SquadPlayer, TeamAppearance, TeamId } from '../types/tactical';
import { JokerColorOption, JokersPopover } from './JokersPopover';

/**
 * Resolves the maximum squad cap per team (11, 9, 7, or 5) dynamically from the active modality
 * and pitch mode so both smooth and 5-lane half-pitches show exact counters (e.g. X/9, X/7, X/5).
 */
export function resolveMaxTeamPlayersForModality(
  pitchMode?: PitchMode,
  activeModality?: string
): number {
  const normMod = (activeModality || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/\b(?:futbol\s*5|f5)\b/.test(normMod)) return 5;
  if (/\b(?:futbol\s*7|f7)\b/.test(normMod)) return 7;
  if (/\b(?:futbol\s*9|f9)\b/.test(normMod)) return 9;
  if (pitchMode === 'f9' || pitchMode === 'f9_carriles') return 9;
  return 11;
}

interface PlayerDockProps {
  variant: 'top' | 'bottom';
  pitchMode?: PitchMode;
  activeModality?: string;
  squad: SquadPlayer[];
  playersOnPitch: PitchPlayer[];
  teamAppearance: TeamAppearance;
  showPlayerNames: boolean;
  onToggleShowPlayerNames: () => void;
  onRemoveTeamFromPitch: (team: TeamId) => void;
  onStartDragPlayer: (
    player: SquadPlayer,
    clientX: number,
    clientY: number,
    pointerId?: number,
    releaseCapture?: () => void
  ) => void;
  onTogglePlayerOnPitch: (player: SquadPlayer) => void;
  onOpenSquadModal: () => void;
  activeJokerColor?: JokerColorOption;
  onChangeJokerColor?: (color: JokerColorOption) => void;
  onRecolorJokersOnPitch?: (indices: number[], color: JokerColorOption) => void;
  onToggleJokerOnPitch?: (index: number, color: JokerColorOption) => void;
  onClearJokersFromPitch?: () => void;
}

type GestureState = 'undecided' | 'scroll' | 'drag' | 'cancelled';

const DIRECTION_THRESHOLD_PX = 10;

const PlayerDockInner: React.FC<PlayerDockProps> = ({
  variant,
  pitchMode,
  activeModality,
  squad,
  playersOnPitch,
  teamAppearance,
  showPlayerNames,
  onToggleShowPlayerNames,
  onRemoveTeamFromPitch,
  onStartDragPlayer,
  onTogglePlayerOnPitch,
  onOpenSquadModal,
  activeJokerColor,
  onChangeJokerColor,
  onRecolorJokersOnPitch,
  onToggleJokerOnPitch,
  onClearJokersFromPitch,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastScrollLeft: number;
    player: SquadPlayer;
    targetEl: HTMLButtonElement;
    gesture: GestureState;
  } | null>(null);

  const team: TeamId = variant === 'top' ? 'A' : 'B';
  const onPitchIds = new Set(playersOnPitch.map((p) => p.id));

  const teamOnPitchCount = playersOnPitch.filter(
    (p) => p.equipo === team && p.rolEntidad !== 'staff'
  ).length;
  const teamAnyOnPitchCount = playersOnPitch.filter((p) => p.equipo === team).length;

  const teamPlayers = squad.filter((p) => p.equipo === team && p.rolEntidad !== 'staff');
  const starters = teamPlayers
    .filter((p) => p.esTitular)
    .sort((a, b) => a.dorsal - b.dorsal);
  const subs = teamPlayers
    .filter((p) => !p.esTitular)
    .sort((a, b) => a.dorsal - b.dorsal);
  const staff = squad.filter((p) => p.equipo === team && p.rolEntidad === 'staff');

  const handlePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    player: SquadPlayer
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const targetEl = e.currentTarget;
    const pointerId = e.pointerId;
    const pointerType = e.pointerType;
    const startScrollLeft = scrollRef.current?.scrollLeft ?? 0;

    gestureRef.current = {
      pointerId,
      pointerType,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastScrollLeft: startScrollLeft,
      player,
      targetEl,
      gesture: 'undecided',
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      gestureRef.current = null;
    };

    const handleMove = (mv: PointerEvent) => {
      const state = gestureRef.current;
      if (!state || mv.pointerId !== state.pointerId) return;

      const dx = mv.clientX - state.startX;
      const dy = mv.clientY - state.startY;

      if (state.gesture === 'undecided') {
        if (Math.hypot(dx, dy) < DIRECTION_THRESHOLD_PX) return;

        if (Math.abs(dx) >= Math.abs(dy)) {
          state.gesture = 'scroll';
          state.lastX = mv.clientX;
          if (state.pointerType !== 'touch' && scrollRef.current) {
            scrollRef.current.scrollLeft -= dx;
            state.lastScrollLeft = scrollRef.current.scrollLeft;
          }
          return;
        }

        // Vertical gesture: only initiate pitch drag if moving toward the pitch
        const towardPitch = variant === 'top' ? dy > 0 : dy < 0;
        if (!towardPitch) {
          state.gesture = 'cancelled';
          return;
        }

        state.gesture = 'drag';
        try {
          state.targetEl.setPointerCapture(state.pointerId);
        } catch {
          // Ignore if pointer capture is unsupported on target
        }
        const releaseCapture = () => {
          try {
            if (state.targetEl.hasPointerCapture(state.pointerId)) {
              state.targetEl.releasePointerCapture(state.pointerId);
            }
          } catch {
            // Ignore already released capture
          }
        };
        const draggedPlayer = state.player;
        const capturedId = state.pointerId;
        cleanup();
        onStartDragPlayer(draggedPlayer, mv.clientX, mv.clientY, capturedId, releaseCapture);
        return;
      }

      if (state.gesture === 'scroll' && state.pointerType !== 'touch' && scrollRef.current) {
        const currentScrollLeft = scrollRef.current.scrollLeft;
        // Only apply manual delta if browser did not natively pan on pen
        if (currentScrollLeft === state.lastScrollLeft) {
          scrollRef.current.scrollLeft = currentScrollLeft - (mv.clientX - state.lastX);
        }
        state.lastScrollLeft = scrollRef.current.scrollLeft;
        state.lastX = mv.clientX;
      }
    };

    const handleUp = (up: PointerEvent) => {
      const state = gestureRef.current;
      if (!state || up.pointerId !== state.pointerId) return;
      if (state.gesture === 'undecided') {
        onTogglePlayerOnPitch(state.player);
      }
      cleanup();
    };

    const handleCancel = (cancel: PointerEvent) => {
      const state = gestureRef.current;
      if (!state || cancel.pointerId !== state.pointerId) return;
      cleanup();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const renderChip = (player: SquadPlayer) => {
    const isOnPitch = onPitchIds.has(player.id);
    const isStaff = player.rolEntidad === 'staff';
    const bg = team === 'A' ? teamAppearance.colorA : teamAppearance.colorB;
    const fg = team === 'A' ? teamAppearance.colorTextoA : teamAppearance.colorTextoB;
    const badgeText = isStaff ? player.sigla || player.posicion : String(player.dorsal);
    const hasPhoto = !isStaff && Boolean(player.fotoDataUrl);

    return (
      <button
        key={player.id}
        type="button"
        onPointerDown={(e) => handlePointerDown(e, player)}
        title={`${isStaff ? `${badgeText} · ` : `${player.dorsal} `}${player.nombre} (${player.posicion}) — Desliza horizontalmente para navegar, arrastra hacia la cancha para ubicar o toca para ${isOnPitch ? 'quitar' : 'colocar'}`}
        className={`group shrink-0 min-h-[32px] md:min-h-[36px] flex items-center gap-1 md:gap-1.5 px-1.5 py-0.5 md:px-2 md:py-1 ${
          isStaff ? 'rounded-lg' : 'rounded-full'
        } border transition-all touch-pan-x select-none ${
          isOnPitch
            ? 'bg-slate-800/90 border-emerald-500/70 ring-1 ring-emerald-500/30 opacity-95'
            : isStaff
              ? 'bg-slate-950/95 border-amber-500/40 hover:border-amber-400'
              : 'bg-slate-900/90 border-slate-700 hover:border-slate-500'
        }`}
      >
        {isStaff ? (
          <span
            className="w-6 h-6 md:w-7 md:h-7 rounded-md flex items-center justify-center text-[9px] md:text-[10px] font-black border-2 shadow-sm shrink-0 bg-slate-900 text-amber-300"
            style={{ borderColor: bg }}
          >
            {badgeText}
          </span>
        ) : hasPhoto ? (
          <span className="relative w-6 h-6 md:w-7 md:h-7 shrink-0">
            <img
              src={player.fotoDataUrl}
              alt={`Foto de ${player.nombre}, dorsal ${player.dorsal}`}
              width={28}
              height={28}
              decoding="async"
              draggable={false}
              className="w-6 h-6 md:w-7 md:h-7 rounded-full object-cover border-2 shadow-sm pointer-events-none"
              style={{ borderColor: bg }}
            />
            <span
              className="absolute -bottom-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full flex items-center justify-center text-[8px] font-black border border-white leading-none"
              style={{ backgroundColor: bg, color: fg }}
            >
              {player.dorsal}
            </span>
          </span>
        ) : (
          <span
            className="w-6 h-6 md:w-7 md:h-7 rounded-full flex items-center justify-center text-[11px] md:text-xs font-extrabold border-2 border-white/90 shadow-sm shrink-0"
            style={{ backgroundColor: bg, color: fg }}
          >
            {badgeText}
          </span>
        )}
        <span className="text-[11px] md:text-xs font-semibold text-slate-100 max-w-[68px] md:max-w-[82px] truncate">
          {player.nombre}
        </span>
        {isOnPitch && (
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
        )}
      </button>
    );
  };

  const isTop = variant === 'top';
  const teamColor = isTop ? teamAppearance.colorA : teamAppearance.colorB;
  const fixedTeamLabel = isTop ? 'Equipo A' : 'Equipo B';
  const customTeamName = isTop ? teamAppearance.nombreA : teamAppearance.nombreB;
  const maxTeamPlayers = resolveMaxTeamPlayersForModality(pitchMode, activeModality);

  return (
    <div
      className={`shrink-0 h-9 md:h-11 bg-slate-900/95 ${
        isTop ? 'border-b' : 'border-t'
      } border-slate-800 px-1.5 md:px-2 flex items-center gap-1.5 md:gap-2 overflow-hidden`}
    >
      <button
        type="button"
        onClick={onOpenSquadModal}
        title={`Gestionar Plantel — ${customTeamName} (${fixedTeamLabel})`}
        className="shrink-0 flex items-center gap-1 md:gap-1.5 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] md:text-[11px] font-bold text-slate-200 whitespace-nowrap touch-manipulation"
      >
        <span
          className="w-2.5 h-2.5 rounded-full border border-white/70 shrink-0"
          style={{ backgroundColor: teamColor }}
        />
        <span>{fixedTeamLabel}</span>
        <span
          className={`font-mono ${
            isTop ? 'text-emerald-400' : 'text-rose-300'
          }`}
        >
          {teamOnPitchCount}/{maxTeamPlayers}
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleShowPlayerNames}
        aria-pressed={showPlayerNames}
        aria-label={
          showPlayerNames
            ? 'Ocultar etiquetas de nombre en cancha'
            : 'Mostrar etiquetas de nombre en cancha'
        }
        title={
          showPlayerNames
            ? 'Ocultar nombres de jugadores en cancha'
            : 'Mostrar nombres de jugadores en cancha'
        }
        className={`shrink-0 min-h-[28px] md:min-h-[32px] px-1.5 md:px-2 py-0.5 rounded-lg border text-[10px] md:text-[11px] font-bold flex items-center gap-1 whitespace-nowrap touch-manipulation transition-colors ${
          showPlayerNames
            ? 'bg-emerald-700/35 hover:bg-emerald-700/50 border-emerald-500/70 text-emerald-200'
            : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-300'
        }`}
      >
        {showPlayerNames ? (
          <Eye className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        ) : (
          <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
        <span className="hidden sm:inline">Nombres:</span>
        <span>{showPlayerNames ? 'ON' : 'OFF'}</span>
      </button>

      <button
        type="button"
        disabled={teamAnyOnPitchCount === 0}
        onClick={() => onRemoveTeamFromPitch(team)}
        aria-label={`Quitar ${fixedTeamLabel} de la cancha`}
        title={
          teamAnyOnPitchCount === 0
            ? `No hay fichas de ${fixedTeamLabel} en cancha`
            : `Quitar ${fixedTeamLabel} de la cancha (deshacible con Deshacer)`
        }
        className={`shrink-0 min-h-[28px] md:min-h-[32px] px-1.5 md:px-2 py-0.5 rounded-lg border text-[10px] md:text-[11px] font-bold flex items-center gap-1 whitespace-nowrap touch-manipulation transition-colors ${
          teamAnyOnPitchCount === 0
            ? 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed'
            : 'bg-slate-800/90 hover:bg-red-950/70 border-slate-700 hover:border-red-600/60 text-slate-200 hover:text-red-200'
        }`}
      >
        <UserMinus className="w-3.5 h-3.5 shrink-0" />
        <span>Quitar {team}</span>
      </button>

      {isTop &&
        activeJokerColor &&
        onChangeJokerColor &&
        onToggleJokerOnPitch &&
        onClearJokersFromPitch && (
          <JokersPopover
            playersOnPitch={playersOnPitch}
            activeColor={activeJokerColor}
            onChangeColor={onChangeJokerColor}
            onRecolorJokers={onRecolorJokersOnPitch}
            onToggleJoker={onToggleJokerOnPitch}
            onClearJokers={onClearJokersFromPitch}
          />
        )}

      <div
        ref={scrollRef}
        onWheel={handleWheel}
        className="flex-1 min-w-0 flex items-center gap-1.5 md:gap-2 overflow-x-auto custom-scrollbar touch-pan-x py-0.5"
      >
        {starters.map((p) => renderChip(p))}
        {subs.length > 0 && (
          <>
            <div className="w-px h-4 md:h-5 bg-slate-700 shrink-0 mx-0.5 md:mx-1" />
            <span className="text-[9px] md:text-[10px] uppercase tracking-wider text-slate-400 font-bold shrink-0 px-0.5">
              Sup.
            </span>
            {subs.map((p) => renderChip(p))}
          </>
        )}
        {staff.length > 0 && (
          <>
            <div className="w-px h-4 md:h-5 bg-slate-700 shrink-0 mx-0.5 md:mx-1" />
            <span className="text-[9px] md:text-[10px] uppercase tracking-wider text-amber-400 font-bold shrink-0 px-0.5">
              Staff {team}
            </span>
            {staff.map((s) => renderChip(s))}
          </>
        )}
      </div>
    </div>
  );
};

export const PlayerDock = React.memo(PlayerDockInner);
PlayerDock.displayName = 'PlayerDock';
