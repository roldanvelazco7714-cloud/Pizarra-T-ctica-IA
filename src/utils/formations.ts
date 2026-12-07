import { PitchMode, PitchPlayer, SquadPlayer, TacticalSystem, TeamId } from '../types/tactical';

/**
 * Generates normalized (0..100) coordinates for a tactical formation string
 * such as "1-4-3-3", "1-4-2-3-1", "1-3-3-2", "1-2-3-2-1", etc.
 * Coordinates assume Team A attacking left-to-right (GK near x=8, forwards near x=44..72 depending on pitchMode).
 */
export function parseFormationString(
  esquema: string,
  modalidad: PitchMode = 'f11'
): Array<{ dorsal: number; posicion: string; x: number; y: number }> {
  const cleaned = esquema
    .trim()
    .replace(/[^0-9-]/g, '')
    .split('-')
    .map((n) => parseInt(n, 10))
    .filter((n) => !Number.isNaN(n) && n > 0);

  if (cleaned.length === 0) {
    return [];
  }

  const lines = cleaned;
  const totalLines = lines.length;
  // Determine horizontal span based on pitch mode
  const isHalfPitch = modalidad === 'media' || modalidad === 'media_carriles';
  const minX = isHalfPitch ? 12 : 7;
  const maxX = isHalfPitch ? 85 : 46;
  const spanX = maxX - minX;

  const positions: Array<{ dorsal: number; posicion: string; x: number; y: number }> = [];
  let dorsalCounter = 1;

  lines.forEach((countInLine, lineIdx) => {
    const x =
      totalLines === 1
        ? minX + spanX / 2
        : Number((minX + (lineIdx / (totalLines - 1)) * spanX).toFixed(1));

    const labelPrefix =
      lineIdx === 0 && countInLine === 1
        ? 'ARQ'
        : lineIdx === 1 || (lineIdx === 0 && countInLine > 1)
          ? 'DEF'
          : lineIdx === totalLines - 1
            ? 'DEL'
            : 'MED';

    for (let i = 0; i < countInLine; i++) {
      // Spread vertically between y=14 and y=86
      const y =
        countInLine === 1
          ? 50
          : Number((15 + (i / (countInLine - 1)) * 70).toFixed(1));

      positions.push({
        dorsal: dorsalCounter,
        posicion: countInLine === 1 && lineIdx === 0 ? 'ARQ' : `${labelPrefix}`,
        x,
        y,
      });
      dorsalCounter++;
    }
  });

  return positions;
}

/**
 * Applies a TacticalSystem to a team ('A' or 'B'), mapping players from the squad
 * (matching starters first, then others) or generating fallback tokens.
 */
export function applySystemToTeam(
  system: TacticalSystem,
  team: TeamId,
  squad: SquadPlayer[],
  pitchMode: PitchMode
): PitchPlayer[] {
  const teamRoster = squad
    .filter((p) => p.equipo === team && p.rolEntidad !== 'staff')
    .sort((a, b) => {
      if (a.esTitular !== b.esTitular) return a.esTitular ? -1 : 1;
      return a.dorsal - b.dorsal;
    });

  return system.posiciones.map((slot, index) => {
    const matched = teamRoster[index];
    // Mirror X for Team B (attacking right-to-left) unless it's half-pitch where Team B defends right side
    const rawX = team === 'A' ? slot.x : Number((100 - slot.x).toFixed(1));
    const isHalfPitch = pitchMode === 'media' || pitchMode === 'media_carriles';
    const adjustedX =
      isHalfPitch && team === 'B'
        ? Number(Math.max(54, Math.min(93, 100 - slot.x * 0.65)).toFixed(1))
        : rawX;

    return {
      id: matched ? matched.id : `${team}-sys-${slot.dorsal}-${index}`,
      dorsal: matched ? matched.dorsal : slot.dorsal,
      nombre: matched ? matched.nombre : `${slot.posicion} ${slot.dorsal}`,
      posicion: matched ? matched.posicion : slot.posicion,
      equipo: team,
      x: adjustedX,
      y: team === 'A' ? slot.y : Number((100 - slot.y).toFixed(1)),
    };
  });
}
