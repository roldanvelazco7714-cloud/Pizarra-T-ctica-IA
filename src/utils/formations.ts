import {
  NumberingStyle,
  PitchMode,
  PitchPlayer,
  SquadPlayer,
  TacticalSystem,
  TeamId,
} from '../types/tactical';
import {
  TacticalFullbackMode,
  TacticalPivotAlignment,
  TacticalWingerMode,
  detectTacticalIntentFromPrompt,
  validateFormationCoordinates,
} from '../engine/tacticalValidationLayer';

export type { NumberingStyle };

export const DEFAULT_NUMBERING_STYLE: NumberingStyle = 'ARG';

export interface FormationSlot {
  dorsal: number;
  posicion: string;
  x: number;
  y: number;
}

export interface ParseFormationOptions {
  numberingStyle?: NumberingStyle;
  isPitchFlipped?: boolean;
  team?: TeamId;
  systemModalidad?: 'f11' | 'f9' | 'custom';
  wingerMode?: TacticalWingerMode;
  fullbackMode?: TacticalFullbackMode;
  pivotAlignment?: TacticalPivotAlignment;
}

interface RoleSlot {
  dorsal: number;
  posicion: string;
}

interface NumberingPalette {
  gk: RoleSlot;
  def4: RoleSlot[];
  def3F11: RoleSlot[];
  def3F9: RoleSlot[];
  def5: RoleSlot[];
  def2: RoleSlot[];
  def1: RoleSlot[];
  fwd1: RoleSlot[];
  fwd2: RoleSlot[];
  fwd3: RoleSlot[];
  fwd4: RoleSlot[];
  midFallbackPool: RoleSlot[];
}

const NUMBERING_PALETTES: Record<NumberingStyle, NumberingPalette> = {
  ARG: {
    gk: { dorsal: 1, posicion: 'ARQ' },
    def4: [
      { dorsal: 4, posicion: 'LD' },
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
      { dorsal: 3, posicion: 'LI' },
    ],
    def3F11: [
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
    ],
    def3F9: [
      { dorsal: 4, posicion: 'LD' },
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 3, posicion: 'LI' },
    ],
    def5: [
      { dorsal: 7, posicion: 'CD' },
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 3, posicion: 'CI' },
    ],
    def2: [
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
    ],
    def1: [{ dorsal: 2, posicion: 'DFC' }],
    fwd1: [{ dorsal: 9, posicion: 'DC' }],
    fwd2: [
      { dorsal: 7, posicion: 'DEL' },
      { dorsal: 9, posicion: 'DC' },
    ],
    fwd3: [
      { dorsal: 7, posicion: 'ED' },
      { dorsal: 9, posicion: 'DC' },
      { dorsal: 11, posicion: 'EI' },
    ],
    fwd4: [
      { dorsal: 7, posicion: 'ED' },
      { dorsal: 9, posicion: 'DC' },
      { dorsal: 10, posicion: 'DEL' },
      { dorsal: 11, posicion: 'EI' },
    ],
    midFallbackPool: [
      { dorsal: 5, posicion: 'MCD' },
      { dorsal: 8, posicion: 'MC' },
      { dorsal: 10, posicion: 'MCO' },
      { dorsal: 7, posicion: 'MD' },
      { dorsal: 11, posicion: 'MI' },
      { dorsal: 3, posicion: 'CI' },
      { dorsal: 6, posicion: 'MCD' },
      { dorsal: 4, posicion: 'MD' },
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 9, posicion: 'DC' },
    ],
  },
  ESP: {
    gk: { dorsal: 1, posicion: 'ARQ' },
    def4: [
      { dorsal: 2, posicion: 'LD' },
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 5, posicion: 'DFC' },
      { dorsal: 3, posicion: 'LI' },
    ],
    def3F11: [
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 5, posicion: 'DFC' },
    ],
    def3F9: [
      { dorsal: 2, posicion: 'LD' },
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 3, posicion: 'LI' },
    ],
    def5: [
      { dorsal: 2, posicion: 'CD' },
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 5, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
      { dorsal: 3, posicion: 'CI' },
    ],
    def2: [
      { dorsal: 4, posicion: 'DFC' },
      { dorsal: 5, posicion: 'DFC' },
    ],
    def1: [{ dorsal: 4, posicion: 'DFC' }],
    fwd1: [{ dorsal: 9, posicion: 'DC' }],
    fwd2: [
      { dorsal: 7, posicion: 'DEL' },
      { dorsal: 9, posicion: 'DC' },
    ],
    fwd3: [
      { dorsal: 7, posicion: 'ED' },
      { dorsal: 9, posicion: 'DC' },
      { dorsal: 11, posicion: 'EI' },
    ],
    fwd4: [
      { dorsal: 7, posicion: 'ED' },
      { dorsal: 9, posicion: 'DC' },
      { dorsal: 10, posicion: 'DEL' },
      { dorsal: 11, posicion: 'EI' },
    ],
    midFallbackPool: [
      { dorsal: 6, posicion: 'MCD' },
      { dorsal: 8, posicion: 'MC' },
      { dorsal: 10, posicion: 'MCO' },
      { dorsal: 7, posicion: 'MD' },
      { dorsal: 11, posicion: 'MI' },
      { dorsal: 3, posicion: 'CI' },
      { dorsal: 5, posicion: 'MCD' },
      { dorsal: 4, posicion: 'MC' },
      { dorsal: 2, posicion: 'MD' },
      { dorsal: 9, posicion: 'DC' },
    ],
  },
};

function isHalfPitchMode(mode: PitchMode): boolean {
  return mode === 'media' || mode === 'media_carriles';
}

export function isFullPitchMode(mode: PitchMode): boolean {
  return (
    mode === 'f11' ||
    mode === 'f11_carriles' ||
    mode === 'f9' ||
    mode === 'f9_carriles'
  );
}

export const FULL_PITCH_TEAM_X_BOUNDS = {
  A: { minX: 5.0, maxX: 48.0 },
  B: { minX: 52.0, maxX: 95.0 },
} as const;

export function lockFullPitchSlotToTeamHalf(
  slot: FormationSlot,
  team: TeamId,
  pitchMode: PitchMode
): FormationSlot {
  if (!isFullPitchMode(pitchMode)) {
    return slot;
  }
  const bounds = FULL_PITCH_TEAM_X_BOUNDS[team];
  const clampedX = Math.max(bounds.minX, Math.min(bounds.maxX, slot.x));
  return {
    ...slot,
    x: Number(clampedX.toFixed(1)),
  };
}

/**
 * Returns the exact normalized (0..100) penalty box bounds for Media Cancha
 * matching PitchSVG (`1000x650` viewBox).
 */
export function getMediaPenaltyBoxBounds(isPitchFlipped = false): {
  goalLineX: number;
  boxMinX: number;
  boxMaxX: number;
  frontLineX: number;
  arcApexX: number;
  outfieldMinX: number;
  outfieldMaxX: number;
} {
  return isPitchFlipped
    ? {
        goalLineX: 4.5,
        boxMinX: 4.5,
        boxMaxX: 32.0,
        frontLineX: 32.0,
        arcApexX: 35.0,
        outfieldMinX: 50.0,
        outfieldMaxX: 90.0,
      }
    : {
        goalLineX: 95.5,
        boxMinX: 68.0,
        boxMaxX: 95.5,
        frontLineX: 68.0,
        arcApexX: 65.0,
        outfieldMinX: 10.0,
        outfieldMaxX: 50.0,
      };
}

/**
 * Single authoritative orientation check separating half-pitch vs full-pitch modes:
 * - In Media Cancha & Área Grande, `isPitchFlipped=false` places the active goal on the RIGHT,
 *   so canonical left-to-right formations mirror horizontally (`x -> 100 - x, y -> 100 - y`).
 * - In full pitches (`f11`, `f11_carriles`, `f9`), Team A ALWAYS defends left (`5%..48%`)
 *   and Team B ALWAYS defends right (`52%..95%`).
 */
export function shouldMirrorFormation(
  pitchMode: PitchMode,
  team: TeamId,
  isPitchFlipped = false
): boolean {
  if (isHalfPitchMode(pitchMode) || pitchMode === 'area') {
    return !isPitchFlipped;
  }
  if (isFullPitchMode(pitchMode)) {
    return team === 'B';
  }
  return (team === 'B') !== Boolean(isPitchFlipped);
}

function takeUniqueSlot(
  candidates: ReadonlyArray<RoleSlot>,
  used: Set<number>,
  fallbackPool: ReadonlyArray<RoleSlot>,
  defaultPos: string
): RoleSlot {
  for (const cand of candidates) {
    if (!used.has(cand.dorsal)) {
      used.add(cand.dorsal);
      return cand;
    }
  }
  for (const fb of fallbackPool) {
    if (!used.has(fb.dorsal)) {
      used.add(fb.dorsal);
      return { dorsal: fb.dorsal, posicion: defaultPos || fb.posicion };
    }
  }
  let next = 12;
  while (used.has(next)) next++;
  used.add(next);
  return { dorsal: next, posicion: defaultPos };
}

function buildLineFromPreferred(
  preferred: ReadonlyArray<RoleSlot>,
  used: Set<number>,
  fallbackPool: ReadonlyArray<RoleSlot>,
  defaultPos: string
): RoleSlot[] {
  return preferred.map((slot) =>
    takeUniqueSlot([slot], used, fallbackPool, defaultPos || slot.posicion)
  );
}

function resolveArgMidfieldLine(
  count: number,
  midIdx: number,
  totalMidLines: number,
  defCount: number,
  fwdCount: number,
  isF9Like: boolean,
  used: Set<number>,
  fallbackPool: ReadonlyArray<RoleSlot>
): RoleSlot[] {
  const isDeepLine = midIdx === 0 && totalMidLines > 1;
  const isAttackingLine = totalMidLines > 1 && midIdx === totalMidLines - 1;
  const isThreeBackF11 = defCount === 3 && !isF9Like;

  // Exact canonical patterns for two-line midfields
  if (totalMidLines === 2) {
    if (midIdx === 0 && count === 2) {
      return buildLineFromPreferred(
        [
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 8, posicion: 'MC' },
        ],
        used,
        fallbackPool,
        'MCD'
      );
    }
    if (midIdx === 1 && count === 3) {
      return buildLineFromPreferred(
        [
          { dorsal: 7, posicion: 'ED' },
          { dorsal: 10, posicion: 'MCO' },
          { dorsal: 11, posicion: 'EI' },
        ],
        used,
        fallbackPool,
        'MCO'
      );
    }
    if (midIdx === 0 && count === 1) {
      return buildLineFromPreferred(
        [{ dorsal: 5, posicion: 'MCD' }],
        used,
        fallbackPool,
        'MCD'
      );
    }
    if (midIdx === 1 && count === 4) {
      return buildLineFromPreferred(
        [
          { dorsal: 7, posicion: 'ED' },
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 10, posicion: 'MCO' },
          { dorsal: 11, posicion: 'EI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (midIdx === 0 && count === 4 && isThreeBackF11) {
      return buildLineFromPreferred(
        [
          { dorsal: 7, posicion: 'CD' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 3, posicion: 'CI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (midIdx === 1 && count === 2) {
      if (isThreeBackF11) {
        return buildLineFromPreferred(
          [
            { dorsal: 11, posicion: 'MP' },
            { dorsal: 10, posicion: 'MCO' },
          ],
          used,
          fallbackPool,
          'MCO'
        );
      }
      if (!used.has(7) && !used.has(11)) {
        return buildLineFromPreferred(
          [
            { dorsal: 7, posicion: 'MP' },
            { dorsal: 11, posicion: 'MP' },
          ],
          used,
          fallbackPool,
          'MP'
        );
      }
      if (!used.has(7) && !used.has(10)) {
        return buildLineFromPreferred(
          [
            { dorsal: 7, posicion: 'MP' },
            { dorsal: 10, posicion: 'MCO' },
          ],
          used,
          fallbackPool,
          'MCO'
        );
      }
      return buildLineFromPreferred(
        [
          { dorsal: 10, posicion: 'MCO' },
          { dorsal: 11, posicion: 'MI' },
        ],
        used,
        fallbackPool,
        'MCO'
      );
    }
    if (midIdx === 0 && count === 3 && fwdCount === 1) {
      // e.g. 1-2-3-2-1 F9
      return buildLineFromPreferred(
        [
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 11, posicion: 'MI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (midIdx === 0 && count === 3) {
      // e.g. 1-4-3-1-2 diamond
      return buildLineFromPreferred(
        [
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 11, posicion: 'MI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
  }

  // Exact canonical patterns for single midfield line
  if (totalMidLines === 1) {
    if (count === 3 && defCount === 5) {
      return buildLineFromPreferred(
        [
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 10, posicion: 'MCO' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 3) {
      return buildLineFromPreferred(
        [
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 10, posicion: 'MCO' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 4 && isThreeBackF11) {
      // 1-3-4-3: doble cinco paralelo (#5 y #8) en eje central, carrileros #10 (der) y #3 (izq)
      return buildLineFromPreferred(
        [
          { dorsal: 10, posicion: 'CD' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 3, posicion: 'CI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 4) {
      if (fwdCount === 1) {
        return buildLineFromPreferred(
          [
            { dorsal: 7, posicion: 'MD' },
            { dorsal: 5, posicion: 'MCD' },
            { dorsal: 10, posicion: 'MCO' },
            { dorsal: 11, posicion: 'MI' },
          ],
          used,
          fallbackPool,
          'MC'
        );
      }
      // Doble cinco (5 contención + 8 mixto/recorrido) y volantes de banda (7 derecha, 11 izquierda)
      return buildLineFromPreferred(
        [
          { dorsal: 7, posicion: 'MD' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 11, posicion: 'MI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 5) {
      return buildLineFromPreferred(
        [
          { dorsal: 7, posicion: 'CD' },
          { dorsal: 8, posicion: 'MC' },
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 10, posicion: 'MCO' },
          { dorsal: 3, posicion: 'CI' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 2) {
      // Doble pivote argentino (5 contención + 8 mixto/recorrido)
      return buildLineFromPreferred(
        [
          { dorsal: 5, posicion: 'MCD' },
          { dorsal: 8, posicion: 'MC' },
        ],
        used,
        fallbackPool,
        'MC'
      );
    }
    if (count === 1) {
      return buildLineFromPreferred(
        [{ dorsal: 5, posicion: 'MCD' }],
        used,
        fallbackPool,
        'MCD'
      );
    }
  }

  // Generic dynamic solver for arbitrary multi-line custom formations
  const result: RoleSlot[] = [];
  for (let i = 0; i < count; i++) {
    const isRight = count > 1 && i === 0;
    const isLeft = count > 1 && i === count - 1;
    let candidates: RoleSlot[];
    if (count === 1) {
      candidates = isAttackingLine
        ? [
            { dorsal: 10, posicion: 'MCO' },
            { dorsal: 8, posicion: 'MC' },
            { dorsal: 5, posicion: 'MCD' },
          ]
        : [
            { dorsal: 5, posicion: 'MCD' },
            { dorsal: 8, posicion: 'MC' },
            { dorsal: 10, posicion: 'MCO' },
          ];
    } else if (isRight) {
      candidates = isAttackingLine
        ? [
            { dorsal: 7, posicion: 'ED' },
            { dorsal: 8, posicion: 'MD' },
            { dorsal: 10, posicion: 'MP' },
          ]
        : isDeepLine
          ? [
              { dorsal: 5, posicion: 'MCD' },
              { dorsal: 8, posicion: 'MC' },
              { dorsal: 7, posicion: 'MD' },
            ]
          : [
              { dorsal: 8, posicion: 'MD' },
              { dorsal: 7, posicion: 'MD' },
              { dorsal: 10, posicion: 'MC' },
            ];
    } else if (isLeft) {
      candidates = isAttackingLine
        ? [
            { dorsal: 11, posicion: 'EI' },
            { dorsal: 10, posicion: 'MCO' },
            { dorsal: 3, posicion: 'CI' },
          ]
        : [
            { dorsal: 10, posicion: 'MC' },
            { dorsal: 11, posicion: 'MI' },
            { dorsal: 3, posicion: 'CI' },
            { dorsal: 8, posicion: 'MC' },
          ];
    } else {
      candidates = isAttackingLine
        ? [
            { dorsal: 10, posicion: 'MCO' },
            { dorsal: 8, posicion: 'MC' },
            { dorsal: 5, posicion: 'MCD' },
          ]
        : [
            { dorsal: 5, posicion: 'MCD' },
            { dorsal: 10, posicion: 'MC' },
            { dorsal: 8, posicion: 'MC' },
          ];
    }
    result.push(takeUniqueSlot(candidates, used, fallbackPool, 'MC'));
  }
  return result;
}

function assignRolesAndDorsals(
  lines: ReadonlyArray<number>,
  isF9Like: boolean,
  numberingStyle: NumberingStyle
): RoleSlot[][] {
  const palette = NUMBERING_PALETTES[numberingStyle];
  const hasGk = lines.length >= 1 && lines[0] === 1;
  const outfieldLines = hasGk ? lines.slice(1) : lines.slice();
  const used = new Set<number>();
  const lineRoles: RoleSlot[][] = lines.map(() => []);

  if (hasGk) {
    used.add(palette.gk.dorsal);
    lineRoles[0] = [palette.gk];
  }

  if (outfieldLines.length === 0) {
    return lineRoles;
  }

  const lineOffset = hasGk ? 1 : 0;
  const defCount = outfieldLines[0];
  const hasFwd = outfieldLines.length >= 2;
  const fwdCount = hasFwd ? outfieldLines[outfieldLines.length - 1] : 0;
  const midCounts = outfieldLines.slice(1, hasFwd ? -1 : undefined);

  // 1. Defense (right-to-left tactical order)
  const is352Or3421 =
    numberingStyle === 'ARG' &&
    !isF9Like &&
    defCount === 3 &&
    ((midCounts.length === 1 && midCounts[0] === 5 && fwdCount === 2) ||
      (midCounts.length === 2 &&
        midCounts[0] === 4 &&
        midCounts[1] === 2 &&
        fwdCount === 1));

  let defCandidates: RoleSlot[];
  if (defCount === 4) defCandidates = palette.def4;
  else if (is352Or3421) {
    defCandidates = [
      { dorsal: 2, posicion: 'DFC' },
      { dorsal: 6, posicion: 'DFC' },
      { dorsal: 4, posicion: 'DFC' },
    ];
  } else if (defCount === 3) defCandidates = isF9Like ? palette.def3F9 : palette.def3F11;
  else if (defCount === 5) defCandidates = palette.def5;
  else if (defCount === 2) defCandidates = palette.def2;
  else if (defCount === 1) defCandidates = palette.def1;
  else {
    defCandidates = [
      ...palette.def5,
      { dorsal: 13, posicion: 'DFC' },
      { dorsal: 14, posicion: 'DFC' },
    ].slice(0, defCount);
  }
  lineRoles[lineOffset] = buildLineFromPreferred(
    defCandidates,
    used,
    palette.midFallbackPool,
    'DFC'
  );

  // 2. Forwards (assign before midfield so 9, 7, 11 stay reserved for attackers)
  if (hasFwd) {
    const is1442 =
      numberingStyle === 'ARG' &&
      !isF9Like &&
      defCount === 4 &&
      midCounts.length === 1 &&
      midCounts[0] === 4;
    const is352Or532 =
      numberingStyle === 'ARG' &&
      !isF9Like &&
      ((defCount === 3 && midCounts.length === 1 && midCounts[0] === 5) ||
        (defCount === 5 && midCounts.length === 1 && midCounts[0] === 3));
    const isOtherDoublePivotTwoFwd =
      numberingStyle === 'ARG' &&
      fwdCount === 2 &&
      !is1442 &&
      ((midCounts.length === 1 && midCounts[0] === 4) ||
        (midCounts.length === 2 && midCounts[0] === 2 && midCounts[1] === 2));

    let fwdCandidates: RoleSlot[];
    if (fwdCount === 1) fwdCandidates = palette.fwd1;
    else if (fwdCount === 2) {
      fwdCandidates = is1442
        ? [
            { dorsal: 9, posicion: 'DC' },
            { dorsal: 10, posicion: 'MP' },
          ]
        : is352Or532
          ? [
              { dorsal: 9, posicion: 'DC' },
              { dorsal: 11, posicion: 'DEL' },
            ]
          : isOtherDoublePivotTwoFwd
            ? [
                { dorsal: 10, posicion: 'MP' },
                { dorsal: 9, posicion: 'DC' },
              ]
            : palette.fwd2;
    } else if (fwdCount === 3) fwdCandidates = palette.fwd3;
    else if (fwdCount === 4) fwdCandidates = palette.fwd4;
    else {
      fwdCandidates = [
        ...palette.fwd4,
        { dorsal: 19, posicion: 'DEL' },
        { dorsal: 18, posicion: 'DEL' },
      ].slice(0, fwdCount);
    }
    const fwdLineIndex = lineOffset + outfieldLines.length - 1;
    lineRoles[fwdLineIndex] = buildLineFromPreferred(
      fwdCandidates,
      used,
      palette.midFallbackPool,
      'DEL'
    );
  }

  // 3. Midfield lines (deep to attacking)
  midCounts.forEach((count, mIdx) => {
    const lineIndex = lineOffset + 1 + mIdx;
    if (numberingStyle === 'ESP') {
      const espCandidates = [
        { dorsal: 6, posicion: 'MCD' },
        { dorsal: 8, posicion: 'MC' },
        { dorsal: 10, posicion: 'MCO' },
        { dorsal: 7, posicion: 'MD' },
        { dorsal: 11, posicion: 'MI' },
      ];
      lineRoles[lineIndex] = Array.from({ length: count }, () =>
        takeUniqueSlot(espCandidates, used, palette.midFallbackPool, 'MC')
      );
      return;
    }

    lineRoles[lineIndex] = resolveArgMidfieldLine(
      count,
      mIdx,
      midCounts.length,
      defCount,
      fwdCount,
      isF9Like,
      used,
      palette.midFallbackPool
    );
  });

  return lineRoles;
}

interface LineLayout {
  yValues: number[];
  dxValues: number[];
}

function buildSpreadY(count: number, minY = 14, maxY = 86): number[] {
  if (count <= 1) return [50];
  // Ordered descending (Right -> Left in canonical left-to-right attack)
  return Array.from({ length: count }, (_, idx) =>
    Number((maxY - (idx / (count - 1)) * (maxY - minY)).toFixed(1))
  );
}

function resolveLineStagger(
  roleKind: 'gk' | 'def' | 'mid' | 'fwd',
  countInLine: number,
  midIdx: number,
  totalMidLines: number,
  fwdCount: number,
  defCount: number
): LineLayout {
  if (roleKind === 'gk') {
    return { yValues: [50], dxValues: [0] };
  }

  if (roleKind === 'def') {
    if (countInLine === 4) {
      return { yValues: [85, 62, 38, 15], dxValues: [3.8, 0, 0, 3.8] };
    }
    if (countInLine === 3) {
      return { yValues: [74, 50, 26], dxValues: [2.5, 0, 2.5] };
    }
    if (countInLine === 5) {
      return { yValues: [88, 69, 50, 31, 12], dxValues: [5.0, 2.0, 0, 2.0, 5.0] };
    }
    if (countInLine === 2) {
      return { yValues: [62, 38], dxValues: [0.6, -0.6] };
    }
    return {
      yValues: buildSpreadY(countInLine, 14, 86),
      dxValues: Array.from({ length: countInLine }, (_, i) =>
        i === 0 || i === countInLine - 1 ? 2.4 : 0
      ),
    };
  }

  if (roleKind === 'fwd') {
    if (countInLine === 1) {
      return { yValues: [50], dxValues: [0] };
    }
    if (countInLine === 2) {
      if (defCount === 4 && totalMidLines === 1) {
        // 1-4-4-2: #9 en eje derecho y #10 en eje izquierdo
        return { yValues: [59, 41], dxValues: [1.0, -1.2] };
      }
      if ((defCount === 3 || defCount === 5) && totalMidLines === 1) {
        // 1-3-5-2 y 1-5-3-2: #9 a la derecha y #11 a la izquierda
        return { yValues: [60, 40], dxValues: [0.8, -0.8] };
      }
      return { yValues: [60, 40], dxValues: [-1.2, 1.0] };
    }
    if (countInLine === 3) {
      if (defCount === 3 && totalMidLines === 1) {
        // 1-3-4-3: extremos cerrados a half-spaces liberando bandas exteriores
        return { yValues: [70.5, 50, 29.5], dxValues: [-2.2, 1.6, -2.2] };
      }
      return { yValues: [86, 50, 14], dxValues: [-2.4, 1.6, -2.4] };
    }
    if (countInLine === 4) {
      return { yValues: [86, 61, 39, 14], dxValues: [-2.2, 1.4, 1.4, -2.2] };
    }
    return {
      yValues: buildSpreadY(countInLine, 14, 86),
      dxValues: Array.from({ length: countInLine }, (_, i) =>
        i === 0 || i === countInLine - 1 ? -1.8 : 1.2
      ),
    };
  }

  // Midfield lines
  if (totalMidLines === 1) {
    if (countInLine === 3) {
      // Real triangle: 5 deep axis, interiors advanced in inner corridors
      return { yValues: [69, 50, 31], dxValues: [3.0, -3.0, 3.2] };
    }
    if (countInLine === 4) {
      // Diamond (e.g. 1-3-4-1) vs double pivot (#5 y #8 estrictamente paralelos)
      if (fwdCount === 1) {
        return { yValues: [78, 50, 50, 22], dxValues: [0, -4.5, 4.8, 0] };
      }
      if (defCount === 4 && fwdCount === 2) {
        // 1-4-4-2: #7 y #11 cerrados a half-spaces liberando bandas; #5 y #8 paralelos
        return { yValues: [71.5, 57.5, 42.5, 28.5], dxValues: [2.8, -1.0, -1.0, 2.8] };
      }
      return {
        yValues: [defCount === 3 ? 88 : 86, 57.5, 42.5, defCount === 3 ? 12 : 14],
        dxValues: [2.8, -1.0, -1.0, 2.8],
      };
    }
    if (countInLine === 5) {
      // 1-3-5-2: #7 y #3 carrileros abiertos en banda; triángulo central #8 (der), #5 (eje), #10 (izq)
      return { yValues: [88, 67, 50, 33, 12], dxValues: [2.4, 2.8, -3.0, 2.8, 2.4] };
    }
    if (countInLine === 2) {
      return { yValues: [57.5, 42.5], dxValues: [0, 0] };
    }
    if (countInLine === 1) {
      return { yValues: [50], dxValues: [0] };
    }
  }

  const isAttackingMid = totalMidLines > 1 && midIdx === totalMidLines - 1;
  if (!isAttackingMid) {
    if (countInLine === 1) return { yValues: [50], dxValues: [-1.2] };
    if (countInLine === 2) return { yValues: [57.5, 42.5], dxValues: [0, 0] };
    if (countInLine === 3) return { yValues: [72, 50, 28], dxValues: [2.0, -2.2, 2.0] };
    if (countInLine === 4) return { yValues: [88, 57.5, 42.5, 12], dxValues: [3.0, -1.0, -1.0, 3.0] };
  } else {
    if (countInLine === 1) return { yValues: [50], dxValues: [0.8] };
    if (countInLine === 2) {
      return defCount === 3
        ? { yValues: [70.5, 29.5], dxValues: [0.8, 0.8] }
        : { yValues: [67, 33], dxValues: [1.0, -0.8] };
    }
    if (countInLine === 3) return { yValues: [70.5, 50, 29.5], dxValues: [2.0, -1.0, 2.0] };
    if (countInLine === 4) return { yValues: [86, 63, 37, 14], dxValues: [2.6, -1.2, -0.4, 2.6] };
  }

  return {
    yValues: buildSpreadY(countInLine, 14, 86),
    dxValues: Array.from({ length: countInLine }, (_, i) => (i % 2 === 0 ? 1.2 : -1.2)),
  };
}

function getCanonicalPitchEnvelope(modalidad: PitchMode): {
  gkX: number;
  defBaseX: number;
  fwdMaxX: number;
  minOutfieldX: number;
  maxOutfieldX: number;
  staggerScale: number;
} {
  if (isHalfPitchMode(modalidad)) {
    // Canonical half-pitch has active goal at LEFT (gkX=8.0 -> mirrored 92.0 when goal is RIGHT).
    // All outfield players stay strictly ahead of the penalty box and arc:
    // canonical [50.0..90.0] -> normal orientation (goal RIGHT) [10.0..50.0],
    // flipped orientation (goal LEFT) [50.0..90.0].
    return {
      gkX: 8.0,
      defBaseX: 50.8,
      fwdMaxX: 87.0,
      minOutfieldX: 50.0,
      maxOutfieldX: 90.0,
      staggerScale: 1.0,
    };
  }
  if (modalidad === 'area') {
    return {
      gkX: 10.5,
      defBaseX: 63.5,
      fwdMaxX: 88.0,
      minOutfieldX: 62.0,
      maxOutfieldX: 91.0,
      staggerScale: 0.85,
    };
  }
  if (modalidad === 'f9' || modalidad === 'f9_carriles') {
    return {
      gkX: 8.4,
      defBaseX: 20.5,
      fwdMaxX: 46.2,
      minOutfieldX: 19.0,
      maxOutfieldX: 48.0,
      staggerScale: 1.0,
    };
  }
  // f11, f11_carriles, liso
  return {
    gkX: 6.8,
    defBaseX: 20.8,
    fwdMaxX: 46.0,
    minOutfieldX: 19.8,
    maxOutfieldX: 48.0,
    staggerScale: 1.0,
  };
}

const CANONICAL_F9_FORMATIONS: Readonly<Record<string, ReadonlyArray<FormationSlot>>> = {
  '1-3-3-2': [
    { dorsal: 1, posicion: 'ARQ', x: 6, y: 50 },
    { dorsal: 3, posicion: 'LI', x: 22, y: 22 },
    { dorsal: 2, posicion: 'DFC', x: 22, y: 50 },
    { dorsal: 4, posicion: 'LD', x: 22, y: 78 },
    { dorsal: 10, posicion: 'MCO', x: 33, y: 26 },
    { dorsal: 5, posicion: 'MCD', x: 33, y: 50 },
    { dorsal: 8, posicion: 'MC', x: 33, y: 74 },
    { dorsal: 9, posicion: 'DC', x: 43, y: 40 },
    { dorsal: 7, posicion: 'DEL', x: 43, y: 60 },
  ],
  '1-2-4-2': [
    { dorsal: 1, posicion: 'ARQ', x: 6, y: 50 },
    { dorsal: 6, posicion: 'DFC', x: 22, y: 43 },
    { dorsal: 2, posicion: 'DFC', x: 22, y: 57 },
    { dorsal: 3, posicion: 'MI', x: 33, y: 13 },
    { dorsal: 5, posicion: 'MCD', x: 33, y: 43 },
    { dorsal: 8, posicion: 'MC', x: 33, y: 57 },
    { dorsal: 4, posicion: 'MD', x: 33, y: 87 },
    { dorsal: 9, posicion: 'DC', x: 43, y: 40 },
    { dorsal: 7, posicion: 'DEL', x: 43, y: 60 },
  ],
  '1-2-3-2-1': [
    { dorsal: 1, posicion: 'ARQ', x: 6, y: 50 },
    { dorsal: 6, posicion: 'DFC', x: 21, y: 43 },
    { dorsal: 2, posicion: 'DFC', x: 21, y: 57 },
    { dorsal: 5, posicion: 'MCD', x: 27, y: 50 },
    { dorsal: 10, posicion: 'MCO', x: 34, y: 35 },
    { dorsal: 8, posicion: 'MC', x: 34, y: 65 },
    { dorsal: 11, posicion: 'EI', x: 41, y: 29 },
    { dorsal: 7, posicion: 'ED', x: 41, y: 71 },
    { dorsal: 9, posicion: 'DC', x: 46, y: 50 },
  ],
  '1-3-4-1': [
    { dorsal: 1, posicion: 'ARQ', x: 6, y: 50 },
    { dorsal: 3, posicion: 'LI', x: 22, y: 22 },
    { dorsal: 2, posicion: 'DFC', x: 22, y: 50 },
    { dorsal: 4, posicion: 'LD', x: 22, y: 78 },
    { dorsal: 11, posicion: 'MI', x: 33, y: 13 },
    { dorsal: 5, posicion: 'MCD', x: 32, y: 43 },
    { dorsal: 8, posicion: 'MC', x: 32, y: 57 },
    { dorsal: 7, posicion: 'MD', x: 33, y: 87 },
    { dorsal: 9, posicion: 'DC', x: 45, y: 50 },
  ],
};

function applyMirrorToSlot(slot: FormationSlot, mirror: boolean): FormationSlot {
  if (!mirror) return slot;
  return {
    ...slot,
    x: Number((100 - slot.x).toFixed(1)),
    y: Number((100 - slot.y).toFixed(1)),
  };
}

/**
 * Generates normalized (0..100) coordinates, Argentine/Spanish dorsal numbering,
 * and organic staggered lines for a tactical formation string such as "1-4-3-3",
 * "1-4-2-3-1", "1-3-3-2", "1-3-4-2-1", etc.
 */
export function parseFormationString(
  esquema: string,
  modalidad: PitchMode = 'f11',
  options: ParseFormationOptions = {}
): FormationSlot[] {
  const cleaned = esquema
    .trim()
    .replace(/[^0-9-]/g, '')
    .split('-')
    .map((n) => parseInt(n, 10))
    .filter((n) => !Number.isNaN(n) && n > 0);

  if (cleaned.length === 0) {
    return [];
  }

  const numberingStyle = options.numberingStyle ?? DEFAULT_NUMBERING_STYLE;
  const totalPlayers = cleaned.reduce((acc, n) => acc + n, 0);
  const isF9Pitch = modalidad === 'f9' || modalidad === 'f9_carriles';
  const isF9Like =
    options.systemModalidad === 'f9' ||
    (options.systemModalidad !== 'f11' && (isF9Pitch || totalPlayers <= 9));

  const team: TeamId = options.team ?? 'A';
  const mirror = shouldMirrorFormation(
    modalidad,
    team,
    Boolean(options.isPitchFlipped)
  );

  const schemeKey = cleaned.join('-');
  const exactF9Template = CANONICAL_F9_FORMATIONS[schemeKey];
  if (isF9Like && numberingStyle === 'ARG' && exactF9Template) {
    const baseSlots = exactF9Template.map((s) => ({ ...s }));
    const projectedSlots =
      isHalfPitchMode(modalidad) || modalidad === 'area'
        ? projectCanonicalSlotsToPitchMode(baseSlots, modalidad)
        : baseSlots;
    return projectedSlots
      .map((slot) => applyMirrorToSlot(slot, mirror))
      .map((slot) => lockFullPitchSlotToTeamHalf(slot, team, modalidad));
  }

  const rolesByLine = assignRolesAndDorsals(cleaned, isF9Like, numberingStyle);
  const envelope = getCanonicalPitchEnvelope(modalidad);

  const hasGk = cleaned.length >= 1 && cleaned[0] === 1;
  const outfieldStart = hasGk ? 1 : 0;
  const outfieldCount = cleaned.length - outfieldStart;
  const defCount = outfieldCount >= 1 ? cleaned[outfieldStart] : 0;
  const totalMidLines = Math.max(0, outfieldCount - 2);
  const fwdCount = outfieldCount >= 2 ? cleaned[cleaned.length - 1] : 0;

  const canonicalSlots: FormationSlot[] = [];

  cleaned.forEach((countInLine, lineIdx) => {
    const isGk = hasGk && lineIdx === 0;
    const outfieldIdx = lineIdx - outfieldStart;
    const roleKind: 'gk' | 'def' | 'mid' | 'fwd' = isGk
      ? 'gk'
      : outfieldIdx === 0
        ? 'def'
        : outfieldIdx === outfieldCount - 1 && outfieldCount >= 2
          ? 'fwd'
          : 'mid';

    const baseX = isGk
      ? envelope.gkX
      : outfieldCount <= 1
        ? envelope.defBaseX
        : envelope.defBaseX +
          (outfieldIdx / (outfieldCount - 1)) * (envelope.fwdMaxX - envelope.defBaseX);

    const midIdx = roleKind === 'mid' ? outfieldIdx - 1 : 0;
    const layout = resolveLineStagger(
      roleKind,
      countInLine,
      midIdx,
      totalMidLines,
      fwdCount,
      defCount
    );
    const lineRoles = rolesByLine[lineIdx] || [];

    for (let i = 0; i < countInLine; i++) {
      const role = lineRoles[i] || { dorsal: canonicalSlots.length + 1, posicion: 'JUG' };
      const dx = (layout.dxValues[i] ?? 0) * envelope.staggerScale;
      const rawX = isGk ? baseX : baseX + dx;
      const clampedX = isGk
        ? rawX
        : Math.max(envelope.minOutfieldX, Math.min(envelope.maxOutfieldX, rawX));
      const y = layout.yValues[i] ?? 50;

      canonicalSlots.push({
        dorsal: role.dorsal,
        posicion: role.posicion,
        x: Number(clampedX.toFixed(1)),
        y: Number(y.toFixed(1)),
      });
    }
  });

  const intent = detectTacticalIntentFromPrompt(esquema);
  const validatedCanonicalSlots = validateFormationCoordinates(canonicalSlots, {
    esquema,
    attackingLeft: false,
    xBounds: { minX: envelope.minOutfieldX, maxX: envelope.maxOutfieldX },
    wingerMode: options.wingerMode,
    fullbackMode: options.fullbackMode ?? intent.fullbackMode,
    pivotAlignment: options.pivotAlignment ?? intent.pivotAlignment,
  });

  return validatedCanonicalSlots
    .map((slot) => applyMirrorToSlot(slot, mirror))
    .map((slot) => lockFullPitchSlotToTeamHalf(slot, team, modalidad));
}

function projectCanonicalSlotsToPitchMode(
  slots: ReadonlyArray<FormationSlot>,
  pitchMode: PitchMode
): FormationSlot[] {
  const envelope = getCanonicalPitchEnvelope(pitchMode);
  if (isFullPitchMode(pitchMode)) {
    const bounds = FULL_PITCH_TEAM_X_BOUNDS.A; // Canonical half [5.0..48.0] before team mirroring
    const outfield = slots.filter((s) => s.dorsal !== 1 && s.posicion !== 'ARQ');
    const minOutX = outfield.reduce((min, s) => Math.min(min, s.x), Infinity);
    const maxOutX = outfield.reduce((max, s) => Math.max(max, s.x), -Infinity);
    const needsProjection =
      outfield.length > 0 &&
      (minOutX < bounds.minX || maxOutX > bounds.maxX);

    return slots.map((slot) => {
      const isGk = slot.dorsal === 1 || slot.posicion === 'ARQ';
      if (!needsProjection) {
        const clampedX = Math.max(bounds.minX, Math.min(bounds.maxX, slot.x));
        return { ...slot, x: Number(clampedX.toFixed(1)) };
      }
      if (isGk) {
        return { ...slot, x: envelope.gkX };
      }
      const span = maxOutX - minOutX;
      const t = span > 0.5 ? (slot.x - minOutX) / span : 0;
      const projectedX =
        envelope.defBaseX + t * (envelope.fwdMaxX - envelope.defBaseX);
      return {
        ...slot,
        x: Number(
          Math.max(bounds.minX, Math.min(bounds.maxX, projectedX)).toFixed(1)
        ),
      };
    });
  }

  if (!isHalfPitchMode(pitchMode) && pitchMode !== 'area') {
    return slots.map((s) => ({ ...s }));
  }

  const outfield = slots.filter((s) => s.dorsal !== 1 && s.posicion !== 'ARQ');
  const minOutX = outfield.reduce((min, s) => Math.min(min, s.x), Infinity);
  const maxOutX = outfield.reduce((max, s) => Math.max(max, s.x), -Infinity);
  const needsProjection =
    outfield.length > 0 &&
    (minOutX < envelope.minOutfieldX || maxOutX > envelope.maxOutfieldX);

  return slots.map((slot) => {
    const isGk = slot.dorsal === 1 || slot.posicion === 'ARQ';
    if (isGk) {
      return { ...slot, x: envelope.gkX };
    }
    if (!needsProjection) {
      return {
        ...slot,
        x: Number(
          Math.max(envelope.minOutfieldX, Math.min(envelope.maxOutfieldX, slot.x)).toFixed(1)
        ),
      };
    }
    const span = maxOutX - minOutX;
    const t = span > 0.5 ? (slot.x - minOutX) / span : 0;
    const projectedX =
      envelope.defBaseX + t * (envelope.fwdMaxX - envelope.defBaseX);
    return {
      ...slot,
      x: Number(
        Math.max(envelope.minOutfieldX, Math.min(envelope.maxOutfieldX, projectedX)).toFixed(1)
      ),
    };
  });
}

/**
 * Applies a TacticalSystem to a team ('A' or 'B'), projecting coordinates cleanly
 * onto the active pitch surface (including Media Cancha out-of-box, strict Full Pitch halves,
 * and Invertir campo) and matching squad players primarily by exact dorsal number.
 */
export function applySystemToTeam(
  system: TacticalSystem,
  team: TeamId,
  squad: SquadPlayer[],
  pitchMode: PitchMode,
  isPitchFlipped = false,
  numberingStyle: NumberingStyle = DEFAULT_NUMBERING_STYLE
): PitchPlayer[] {
  const mirror = shouldMirrorFormation(pitchMode, team, isPitchFlipped);
  const effectiveStyle = system.numberingStyle ?? numberingStyle;

  let resolvedSlots: FormationSlot[];
  if (!system.esPersonalizado && system.esquema.trim().length > 0) {
    const parsed = parseFormationString(system.esquema, pitchMode, {
      numberingStyle: effectiveStyle,
      isPitchFlipped,
      team,
      systemModalidad: system.modalidad,
    });
    resolvedSlots =
      parsed.length > 0
        ? parsed
        : projectCanonicalSlotsToPitchMode(system.posiciones, pitchMode).map((s) =>
            applyMirrorToSlot(s, mirror)
          );
  } else {
    resolvedSlots = projectCanonicalSlotsToPitchMode(system.posiciones, pitchMode).map((s) =>
      applyMirrorToSlot(s, mirror)
    );
  }

  resolvedSlots = resolvedSlots.map((slot) =>
    lockFullPitchSlotToTeamHalf(slot, team, pitchMode)
  );

  if (
    (pitchMode === 'f9' || pitchMode === 'f9_carriles' || system.modalidad === 'f9') &&
    resolvedSlots.length > 9
  ) {
    const gkSlot = resolvedSlots.find((s) => s.dorsal === 1 || s.posicion === 'ARQ');
    const outfieldSlots = resolvedSlots.filter((s) => s !== gkSlot);
    resolvedSlots = gkSlot
      ? [gkSlot, ...outfieldSlots.slice(0, 8)]
      : outfieldSlots.slice(0, 9);
  }

  const teamRoster = squad
    .filter((p) => p.equipo === team && p.rolEntidad !== 'staff')
    .sort((a, b) => {
      if (a.esTitular !== b.esTitular) return a.esTitular ? -1 : 1;
      return a.dorsal - b.dorsal;
    });

  // Two-pass match: exact dorsal matches first, then unused roster fallbacks
  const usedSquadIds = new Set<string>();
  const matchedPerSlot: Array<SquadPlayer | undefined> = resolvedSlots.map((slot) => {
    const exact = teamRoster.find(
      (p) => !usedSquadIds.has(p.id) && p.dorsal === slot.dorsal
    );
    if (exact) {
      usedSquadIds.add(exact.id);
      return exact;
    }
    return undefined;
  });

  return resolvedSlots.map((slot, index) => {
    let matched = matchedPerSlot[index];
    if (!matched) {
      matched = teamRoster.find((p) => !usedSquadIds.has(p.id));
      if (matched) {
        usedSquadIds.add(matched.id);
      }
    }

    const defaultLabel = team === 'A' ? `Jugador ${slot.dorsal}` : `Rival ${slot.dorsal}`;
    return {
      id: matched ? matched.id : `${team}-sys-${slot.dorsal}-${index}`,
      dorsal: matched ? matched.dorsal : slot.dorsal,
      nombre: matched ? matched.nombre : defaultLabel,
      posicion: slot.posicion || matched?.posicion,
      equipo: team,
      rolEntidad: 'jugador',
      x: slot.x,
      y: slot.y,
      ...(matched?.fotoDataUrl ? { fotoDataUrl: matched.fotoDataUrl } : {}),
    };
  });
}
