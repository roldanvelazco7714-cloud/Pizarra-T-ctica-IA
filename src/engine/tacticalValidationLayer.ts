import {
  AnimationFrame,
  BoardState,
  GeminiScenario,
  GeminiScenarioBaseInheritance,
  GeminiZone,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchZone,
  TeamId,
} from '../types/tactical';

export type TacticalLaneId =
  | 'exterior_izq'
  | 'interior_izq'
  | 'central'
  | 'interior_der'
  | 'exterior_der';

export type TacticalLaneNumber = 1 | 2 | 3 | 4 | 5;

export type TacticalStructureKind =
  | 'generic'
  | '4-3-3'
  | '4-2-3-1'
  | '4-4-2'
  | '3-4-3'
  | '3-5-2'
  | '3-4-2-1'
  | '5-3-2'
  | '4-1-4-1'
  | '4-2-2-2';

export type TacticalWingerMode = 'amplitud' | 'interno';
export type TacticalFullbackMode = 'externo' | 'interno';
export type TacticalPivotAlignment = 'paralelo' | 'escalonado';

export interface TacticalIntentAnalysis {
  structure: TacticalStructureKind;
  wingerMode: TacticalWingerMode;
  wingerModeExplicit: boolean;
  fullbackMode: TacticalFullbackMode;
  fullbackModeExplicit: boolean;
  pivotAlignment: TacticalPivotAlignment;
  isThreeBack: boolean;
  isDoublePivot: boolean;
}

export interface TacticalLaneBand {
  id: TacticalLaneId;
  label: string;
  yMin: number;
  yMax: number;
}

export interface ResolvedTacticalLaneSpec {
  laneNumber: TacticalLaneNumber;
  id: TacticalLaneId;
  label: string;
  yMin: number;
  yMax: number;
  yCenter: number;
}

export const MIN_PLAYER_SEPARATION = 6.5;

export const TACTICAL_FIVE_LANES: readonly TacticalLaneBand[] = [
  { id: 'exterior_izq', label: 'Carril Exterior Izquierdo (Superior)', yMin: 4, yMax: 18 },
  { id: 'interior_izq', label: 'Carril Interior Izquierdo (Half-space)', yMin: 21, yMax: 38 },
  { id: 'central', label: 'Carril Central', yMin: 41, yMax: 59 },
  { id: 'interior_der', label: 'Carril Interior Derecho (Half-space)', yMin: 62, yMax: 79 },
  { id: 'exterior_der', label: 'Carril Exterior Derecho (Inferior)', yMin: 82, yMax: 96 },
] as const;

const LANE_SPECS_LEFT_TO_RIGHT: readonly ResolvedTacticalLaneSpec[] = [
  {
    laneNumber: 1,
    id: 'exterior_der',
    label: 'Carril 1 (Exterior Derecho)',
    yMin: 82,
    yMax: 96,
    yCenter: 89,
  },
  {
    laneNumber: 2,
    id: 'interior_der',
    label: 'Carril 2 (Interior Derecho / Half-space derecho)',
    yMin: 62,
    yMax: 79,
    yCenter: 70.5,
  },
  {
    laneNumber: 3,
    id: 'central',
    label: 'Carril 3 (Central)',
    yMin: 41,
    yMax: 59,
    yCenter: 50,
  },
  {
    laneNumber: 4,
    id: 'interior_izq',
    label: 'Carril 4 (Interior Izquierdo / Half-space izquierdo)',
    yMin: 21,
    yMax: 38,
    yCenter: 29.5,
  },
  {
    laneNumber: 5,
    id: 'exterior_izq',
    label: 'Carril 5 (Exterior Izquierdo)',
    yMin: 4,
    yMax: 18,
    yCenter: 11,
  },
] as const;

function isHalfOrAreaPitchMode(mode: PitchMode): boolean {
  return mode === 'media' || mode === 'media_carriles' || mode === 'area';
}

function isF9PitchMode(mode: PitchMode): boolean {
  return mode === 'f9' || mode === 'f9_carriles';
}

export type F9StructureKind =
  | '1-3-3-2'
  | '1-2-4-2'
  | '1-2-3-2-1'
  | '1-3-4-1'
  | '1-3-2-3';

const ORDERED_F9_STRUCTURE_PATTERNS: ReadonlyArray<{
  kind: F9StructureKind;
  regex: RegExp;
}> = [
  { kind: '1-2-3-2-1', regex: /(?<!\d)(?:1\s*-\s*)?2\s*-\s*3\s*-\s*2\s*-\s*1(?!\d)/i },
  { kind: '1-3-3-2', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*3\s*-\s*2(?!\d)/i },
  { kind: '1-2-4-2', regex: /(?<!\d)(?:1\s*-\s*)?2\s*-\s*4\s*-\s*2(?!\d)/i },
  { kind: '1-3-4-1', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*1(?!\d)/i },
  { kind: '1-3-2-3', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*2\s*-\s*3(?!\d)/i },
];

export function resolveF9StructureKindFromCode(
  codeText?: string
): F9StructureKind | null {
  const text = (codeText || '').trim();
  if (!text) return null;

  let bestKind: F9StructureKind | null = null;
  let bestIndex = Infinity;
  for (const entry of ORDERED_F9_STRUCTURE_PATTERNS) {
    const match = entry.regex.exec(text);
    if (match && match.index < bestIndex) {
      bestIndex = match.index;
      bestKind = entry.kind;
    }
  }
  return bestKind;
}

function clampCoordinate(value: number, min: number, max: number): number {
  const safe = Number.isFinite(value) ? value : (min + max) / 2;
  return Number(Math.max(min, Math.min(max, safe)).toFixed(2));
}

/**
 * Resolves a normalized Y coordinate (0..100) to one of the 5 longitudinal tactical corridors.
 */
export function getTacticalLaneForY(y: number): TacticalLaneBand {
  const ny = Number.isFinite(y) ? Math.max(0, Math.min(100, y)) : 50;
  for (const lane of TACTICAL_FIVE_LANES) {
    if (ny >= lane.yMin && ny <= lane.yMax) {
      return lane;
    }
  }
  if (ny < 19.5) return TACTICAL_FIVE_LANES[0];
  if (ny < 39.5) return TACTICAL_FIVE_LANES[1];
  if (ny < 60.5) return TACTICAL_FIVE_LANES[2];
  if (ny < 80.5) return TACTICAL_FIVE_LANES[3];
  return TACTICAL_FIVE_LANES[4];
}

/**
 * Enforces clean generic player labels ("Jugador <dorsal>" / "Rival <dorsal>")
 * and prohibits tactical role titles on AI-generated players.
 */
export function sanitizeAiPlayerName(
  _rawName: unknown,
  equipo: TeamId,
  dorsal: number
): string {
  const safeDorsal =
    typeof dorsal === 'number' && Number.isFinite(dorsal)
      ? Math.max(1, Math.min(99, Math.round(dorsal)))
      : 1;
  return equipo === 'B' ? `Rival ${safeDorsal}` : `Jugador ${safeDorsal}`;
}

export function isTeamAAttackingLeft(
  _pitchMode: PitchMode,
  isPitchFlipped = false
): boolean {
  return Boolean(isPitchFlipped);
}

/**
 * Returns normalized Y corridor specs for Tactical Lanes 1..5 (Right-to-Left
 * relative to Team A's attack direction, inverting automatically when `attackingLeft=true`).
 */
export function getTacticalLaneSpec(
  laneNumber: TacticalLaneNumber,
  attackingLeft = false
): ResolvedTacticalLaneSpec {
  const base =
    LANE_SPECS_LEFT_TO_RIGHT[laneNumber - 1] ?? LANE_SPECS_LEFT_TO_RIGHT[2];
  if (!attackingLeft) {
    return base;
  }
  const invertedId: TacticalLaneId =
    base.id === 'exterior_der'
      ? 'exterior_izq'
      : base.id === 'interior_der'
        ? 'interior_izq'
        : base.id === 'central'
          ? 'central'
          : base.id === 'interior_izq'
            ? 'interior_der'
            : 'exterior_der';

  return {
    laneNumber: base.laneNumber,
    id: invertedId,
    label: base.label,
    yMin: Number((100 - base.yMax).toFixed(1)),
    yMax: Number((100 - base.yMin).toFixed(1)),
    yCenter: Number((100 - base.yCenter).toFixed(1)),
  };
}

export function getTacticalLaneNumberForY(
  y: number,
  attackingLeft = false
): TacticalLaneNumber {
  const ny = Number.isFinite(y) ? Math.max(0, Math.min(100, y)) : 50;
  const canonicalY = attackingLeft ? 100 - ny : ny;
  const band = getTacticalLaneForY(canonicalY);
  switch (band.id) {
    case 'exterior_der':
      return 1;
    case 'interior_der':
      return 2;
    case 'central':
      return 3;
    case 'interior_izq':
      return 4;
    case 'exterior_izq':
      return 5;
  }
}

export function isDoublePivotStructure(structure: TacticalStructureKind): boolean {
  return (
    structure === '4-2-3-1' ||
    structure === '4-4-2' ||
    structure === '3-4-3' ||
    structure === '3-4-2-1' ||
    structure === '4-2-2-2'
  );
}

export function isThreeBackStructure(structure: TacticalStructureKind): boolean {
  return (
    structure === '3-4-3' ||
    structure === '3-5-2' ||
    structure === '3-4-2-1'
  );
}

export function resolveStructureKindFromCode(codeText?: string): TacticalStructureKind {
  const text = (codeText || '').trim();
  if (!text) return 'generic';

  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*3\s*-\s*1(?!\d)/i.test(text)) return '4-2-3-1';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*2\s*-\s*2(?!\d)/i.test(text)) return '4-2-2-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*1\s*-\s*4\s*-\s*1(?!\d)/i.test(text)) return '4-1-4-1';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*2\s*-\s*1(?!\d)/i.test(text)) return '3-4-2-1';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*3(?!\d)/i.test(text)) return '3-4-3';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*5\s*-\s*2(?!\d)/i.test(text)) return '3-5-2';
  if (/(?<!\d)(?:1\s*-\s*)?5\s*-\s*3\s*-\s*2(?!\d)/i.test(text)) return '5-3-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*4\s*-\s*2(?!\d)/i.test(text)) return '4-4-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*3\s*-\s*3(?!\d)/i.test(text)) return '4-3-3';
  return 'generic';
}

const FULLBACK_CLAUSE_HINT_REGEX =
  /\b(?:#?(?:3\s*(?:y|e)\s*#?4|4\s*(?:y|e)\s*#?3)|laterales?)\b/i;

/**
 * Parses exact tactical nomenclature and dynamic lane inversion commands
 * ("7 y 11 a carriles internos/abiertos", "3 y 4 a carriles internos", etc.)
 * without conflating fullback directives with winger directives.
 */
export function detectTacticalIntentFromPrompt(
  promptText?: string
): TacticalIntentAnalysis {
  const text = (promptText || '').trim();
  let structure = resolveStructureKindFromCode(text);

  if (structure === 'generic') {
    if (/\bdoble\s*(?:cinco|5|pivote)\b/i.test(text)) {
      structure = '4-2-3-1';
    } else if (/\btrivote\b|\binteriores\b/i.test(text)) {
      structure = '4-3-3';
    }
  }

  // Split cautiously around player-group connectors so "3 y 4 a carriles internos y 7 y 11 abiertos" stay independent
  const clauses = text
    .split(
      /[,.;\n]+|\s+(?:y|e|con)\s+(?=(?:#?3\s*y\s*#?4|#?4\s*y\s*#?3|#?7\s*y\s*#?11|#?11\s*y\s*#?7|laterales?|extremos?)\b)/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  let fullbackMode: TacticalFullbackMode = 'externo';
  let fullbackModeExplicit = false;

  for (const clause of clauses) {
    if (!FULLBACK_CLAUSE_HINT_REGEX.test(clause)) continue;
    if (
      /(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|intern[oa]s?|cerrad[oa]s?|invertid[oa]s?|half[\s-]*spaces?|interior(?:es|izar)?)/i.test(
        clause
      ) ||
      /\binvertir\s+(?:a\s+los\s+)?laterales?\b/i.test(clause)
    ) {
      fullbackMode = 'interno';
      fullbackModeExplicit = true;
    } else if (
      /(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|amplitud|banda)/i.test(
        clause
      )
    ) {
      fullbackMode = 'externo';
      fullbackModeExplicit = true;
    }
  }

  let wingerModeExplicit = false;
  let explicitWingerValue: TacticalWingerMode | null = null;

  for (const clause of clauses) {
    const isExplicitWingerClause =
      /\b(?:#?(?:7\s*(?:y|e)\s*#?11|11\s*(?:y|e)\s*#?7)|extremos?)\b/i.test(clause);
    const hasFullbackAndNotWinger =
      FULLBACK_CLAUSE_HINT_REGEX.test(clause) && !isExplicitWingerClause;

    if (hasFullbackAndNotWinger) continue;

    if (
      isExplicitWingerClause &&
      /(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|pegad[oa]s?\s+a\s+(?:la\s+)?banda|amplitud)/i.test(
        clause
      )
    ) {
      explicitWingerValue = 'amplitud';
      wingerModeExplicit = true;
    } else if (
      isExplicitWingerClause &&
      /(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|cerrad[oa]s?|entre\s+l[ií]neas|half[\s-]*spaces?|interior(?:es|izar)?)/i.test(
        clause
      )
    ) {
      explicitWingerValue = 'interno';
      wingerModeExplicit = true;
    }
  }

  if (!wingerModeExplicit) {
    const nonFullbackText = clauses
      .filter((c) => !FULLBACK_CLAUSE_HINT_REGEX.test(c))
      .join(' ');
    if (
      /\b(?:juego\s+interior|cierre\s+de\s+extremos?|extremos?\s+cerrad[oa]s?|half[\s-]*spaces?|carril(?:es)?\s*intern[oa]s?)\b/i.test(
        nonFullbackText
      ) ||
      (/\bcierre\b/i.test(nonFullbackText) &&
        /\b(?:extremos?|#?7|#?11|carril|banda)\b/i.test(nonFullbackText))
    ) {
      explicitWingerValue = 'interno';
      wingerModeExplicit = true;
    } else if (
      /\b(?:pegad[oa]s?\s+a\s+(?:la\s+)?banda|carriles?\s+extern[oa]s?\s+para\s+extremos?)\b/i.test(
        nonFullbackText
      )
    ) {
      explicitWingerValue = 'amplitud';
      wingerModeExplicit = true;
    }
  }

  const defaultWingerMode: TacticalWingerMode =
    structure === '3-4-3' ? 'interno' : 'amplitud';
  const wingerMode: TacticalWingerMode = explicitWingerValue ?? defaultWingerMode;

  const pivotAlignment: TacticalPivotAlignment =
    /escalon[ae]r\s+(?:a\s+)?(?:(?:el\s+)?#?5|#?8|doble\s*(?:cinco|pivote)|mediocentros?)|#?(?:5\s*(?:y|e)\s*#?8|8\s*(?:y|e)\s*#?5)\s*(?:escalonad[oa]s?|en\s+escal[oó]n)|(?:5|cinco)\s+(?:por\s+)?detr[aá]s\s+de(?:l)?\s+(?:8|ocho)|(?:8|ocho)\s+(?:por\s+)?detr[aá]s\s+de(?:l)?\s+(?:5|cinco)|mediocentros?\s+escalonados?|doble\s*(?:cinco|pivote)\s+escalonad[oa]s?/i.test(
      text
    )
      ? 'escalonado'
      : 'paralelo';

  return {
    structure,
    wingerMode,
    wingerModeExplicit,
    fullbackMode,
    fullbackModeExplicit,
    pivotAlignment,
    isThreeBack: isThreeBackStructure(structure),
    isDoublePivot: isDoublePivotStructure(structure),
  };
}

export function detectTacticalStructureFromPrompt(promptText?: string): {
  structure: TacticalStructureKind;
  wingerMode: TacticalWingerMode;
} {
  const intent = detectTacticalIntentFromPrompt(promptText);
  return {
    structure: intent.structure,
    wingerMode: intent.wingerMode,
  };
}

export function resolveExpectedLaneForDorsal(
  dorsal: number,
  structure: TacticalStructureKind = 'generic',
  wingerMode: TacticalWingerMode = 'amplitud',
  fullbackMode: TacticalFullbackMode = 'externo'
): TacticalLaneNumber | null {
  const threeBack = isThreeBackStructure(structure);
  const doublePivot = isDoublePivotStructure(structure);

  switch (dorsal) {
    case 1:
    case 9:
      return 3;
    case 4:
      if (threeBack) return 2;
      return fullbackMode === 'interno' ? 2 : 1;
    case 2:
      return threeBack ? 3 : 2;
    case 6:
      return 4;
    case 3:
      if (threeBack) return 5;
      return fullbackMode === 'interno' ? 4 : 5;
    case 5:
      return 3;
    case 8:
      if (doublePivot) return 3;
      if (structure === '4-3-3') {
        return fullbackMode === 'interno' ? 3 : 2;
      }
      return 2;
    case 10:
      if (structure === '4-3-3') return 4;
      if (structure === '3-4-3') return 1;
      if (structure === '4-4-2' || structure === '4-2-2-2' || structure === '4-2-3-1') {
        return 3;
      }
      return 3;
    case 7:
      return wingerMode === 'interno' ? 2 : 1;
    case 11:
      return wingerMode === 'interno' ? 4 : 5;
    default:
      return null;
  }
}

interface CollisionParticipant {
  dorsal: number;
  x: number;
  y: number;
}

function getAnchorPriority(
  dorsal: number,
  fullbackMode: TacticalFullbackMode
): number {
  if (dorsal === 1) return 0; // GK immutable
  if (dorsal === 5 || dorsal === 8 || dorsal === 9) return 1; // Central axis priority
  if (dorsal === 2 || dorsal === 6 || dorsal === 10) return 2; // Spine priority
  if ((dorsal === 3 || dorsal === 4) && fullbackMode === 'interno') return 4; // Yield to #5/#8/#10/#2/#6
  return 3;
}

function resolvePairCollisionPositions<T extends CollisionParticipant>(
  players: T[],
  attackingLeft: boolean,
  xBounds: { minX: number; maxX: number },
  structure: TacticalStructureKind,
  wingerMode: TacticalWingerMode,
  fullbackMode: TacticalFullbackMode,
  pivotAlignment: TacticalPivotAlignment
): Map<T, { dx: number; dy: number }> {
  const deltas = new Map<T, { dx: number; dy: number }>();
  const outfield = players.filter((p) => p.dorsal !== 1);
  if (outfield.length < 2) return deltas;

  const sorted = outfield.slice().sort((a, b) => {
    const prioDiff =
      getAnchorPriority(a.dorsal, fullbackMode) -
      getAnchorPriority(b.dorsal, fullbackMode);
    if (prioDiff !== 0) return prioDiff;
    return a.dorsal - b.dorsal;
  });

  const placed: Array<{ item: T; x: number; y: number }> = [];
  const doublePivot = isDoublePivotStructure(structure);

  for (const player of sorted) {
    const origX = player.x;
    const origY = player.y;

    const collides = (cx: number, cy: number): boolean =>
      placed.some(
        (other) => Math.hypot(cx - other.x, cy - other.y) < MIN_PLAYER_SEPARATION
      );

    let finalX = origX;
    let finalY = origY;

    if (collides(origX, origY)) {
      const expectedLane =
        resolveExpectedLaneForDorsal(
          player.dorsal,
          structure,
          wingerMode,
          fullbackMode
        ) ?? getTacticalLaneNumberForY(origY, attackingLeft);
      const laneSpec = getTacticalLaneSpec(expectedLane, attackingLeft);

      const xOffsets =
        doublePivot &&
        pivotAlignment === 'paralelo' &&
        (player.dorsal === 5 || player.dorsal === 8)
          ? [0]
          : [0, 6.8, -6.8, 9.5, -9.5, 13.0, -13.0, 16.5, -16.5];

      const yOffsets =
        player.dorsal === 5 || player.dorsal === 8
          ? [0, 4.5, -4.5, 7.0, -7.0]
          : [0, 4.0, -4.0, 7.5, -7.5, 11.0, -11.0];

      const candidates: Array<{ x: number; y: number; distCost: number }> = [];
      for (const ox of xOffsets) {
        const directedOx = attackingLeft ? -ox : ox;
        const cx = clampCoordinate(origX + directedOx, xBounds.minX, xBounds.maxX);
        for (const oy of yOffsets) {
          const cy = clampCoordinate(
            origY + oy,
            Math.max(4, laneSpec.yMin),
            Math.min(96, laneSpec.yMax)
          );
          if (!collides(cx, cy)) {
            candidates.push({
              x: cx,
              y: cy,
              distCost: Math.hypot(cx - origX, (cy - origY) * 1.35),
            });
          }
        }
      }

      if (candidates.length > 0) {
        candidates.sort((a, b) => a.distCost - b.distCost);
        finalX = candidates[0].x;
        finalY = candidates[0].y;
      } else {
        // Fallback radial scan inside safe outfield bounds
        const fallbackScans: Array<{ x: number; y: number; distCost: number }> = [];
        for (let ox = -18; ox <= 18; ox += 4.5) {
          const cx = clampCoordinate(origX + ox, xBounds.minX, xBounds.maxX);
          for (let oy = -14; oy <= 14; oy += 4.5) {
            const cy = clampCoordinate(origY + oy, 4, 96);
            if (!collides(cx, cy)) {
              fallbackScans.push({
                x: cx,
                y: cy,
                distCost: Math.hypot(cx - origX, cy - origY),
              });
            }
          }
        }
        if (fallbackScans.length > 0) {
          fallbackScans.sort((a, b) => a.distCost - b.distCost);
          finalX = fallbackScans[0].x;
          finalY = fallbackScans[0].y;
        }
      }
    }

    const dx = Number((finalX - origX).toFixed(2));
    const dy = Number((finalY - origY).toFixed(2));
    if (dx !== 0 || dy !== 0) {
      deltas.set(player, { dx, dy });
    }
    placed.push({ item: player, x: finalX, y: finalY });
  }

  return deltas;
}

export interface ValidateFormationCoordinatesOptions {
  esquema: string;
  attackingLeft?: boolean;
  xBounds: { minX: number; maxX: number };
  wingerMode?: TacticalWingerMode;
  fullbackMode?: TacticalFullbackMode;
  pivotAlignment?: TacticalPivotAlignment;
}

/**
 * Validates and normalizes quick-template / custom-creator formation coordinates
 * prior to rendering: enforces double-pivot X parallelism, central-axis ownership,
 * winger closure in 1-3-4-3, optional fullback inversion, and anti-collision separation.
 */
export function validateFormationCoordinates<
  T extends { dorsal: number; posicion: string; x: number; y: number }
>(
  slots: ReadonlyArray<T>,
  options: ValidateFormationCoordinatesOptions
): T[] {
  const f9Structure = resolveF9StructureKindFromCode(options.esquema);
  if (
    f9Structure === '1-3-3-2' ||
    f9Structure === '1-2-4-2' ||
    f9Structure === '1-2-3-2-1' ||
    f9Structure === '1-3-4-1'
  ) {
    return slots.map((s) => ({ ...s }));
  }

  const attackingLeft = Boolean(options.attackingLeft);
  const structure = resolveStructureKindFromCode(options.esquema);
  const defaultWingerMode: TacticalWingerMode =
    structure === '3-4-3' ? 'interno' : 'amplitud';
  const wingerMode = options.wingerMode ?? defaultWingerMode;
  const fullbackMode = options.fullbackMode ?? 'externo';
  const pivotAlignment = options.pivotAlignment ?? 'paralelo';

  const nextSlots = slots.map((s) => ({ ...s }));
  const findSlot = (dorsal: number): T | undefined =>
    nextSlots.find((s) => s.dorsal === dorsal);

  const p5 = findSlot(5);
  const p8 = findSlot(8);
  const doublePivot = isDoublePivotStructure(structure);

  if (doublePivot && p5 && p8) {
    const rightCenterY = attackingLeft ? 42.5 : 57.5;
    const leftCenterY = attackingLeft ? 57.5 : 42.5;
    if (
      getTacticalLaneNumberForY(p5.y, attackingLeft) !== 3 ||
      getTacticalLaneNumberForY(p8.y, attackingLeft) !== 3 ||
      Math.abs(p5.y - p8.y) < 10
    ) {
      p5.y = rightCenterY;
      p8.y = leftCenterY;
    }
    if (pivotAlignment === 'paralelo' && p5.x !== p8.x) {
      const alignedX = clampCoordinate(
        (p5.x + p8.x) / 2,
        options.xBounds.minX,
        options.xBounds.maxX
      );
      p5.x = alignedX;
      p8.x = alignedX;
    }
  }

  // Winger half-space closure or full width
  const p7 = findSlot(7);
  const p11 = findSlot(11);
  if (wingerMode === 'interno') {
    if (p7 && getTacticalLaneNumberForY(p7.y, attackingLeft) !== 2) {
      p7.y = getTacticalLaneSpec(2, attackingLeft).yCenter;
    }
    if (p11 && getTacticalLaneNumberForY(p11.y, attackingLeft) !== 4) {
      p11.y = getTacticalLaneSpec(4, attackingLeft).yCenter;
    }
  } else if (options.wingerMode === 'amplitud') {
    if (p7 && getTacticalLaneNumberForY(p7.y, attackingLeft) !== 1) {
      p7.y = getTacticalLaneSpec(1, attackingLeft).yCenter;
    }
    if (p11 && getTacticalLaneNumberForY(p11.y, attackingLeft) !== 5) {
      p11.y = getTacticalLaneSpec(5, attackingLeft).yCenter;
    }
  }

  // Inverted fullbacks (#3 and #4 move inside to half-spaces without colliding with #5/#8)
  if (fullbackMode === 'interno' && !isThreeBackStructure(structure)) {
    const p4 = findSlot(4);
    const p3 = findSlot(3);
    const p2 = findSlot(2);
    const p6 = findSlot(6);
    const dir = attackingLeft ? -1 : 1;
    const cbAvgX =
      p2 && p6 ? (p2.x + p6.x) / 2 : p2 ? p2.x : p6 ? p6.x : options.xBounds.minX;
    if (p4) {
      p4.y = getTacticalLaneSpec(2, attackingLeft).yCenter;
      p4.x = clampCoordinate(
        Math.max(p4.x * dir, (cbAvgX + dir * 7.5) * dir) * dir,
        options.xBounds.minX,
        options.xBounds.maxX
      );
    }
    if (p3) {
      p3.y = getTacticalLaneSpec(4, attackingLeft).yCenter;
      p3.x = clampCoordinate(
        Math.max(p3.x * dir, (cbAvgX + dir * 7.5) * dir) * dir,
        options.xBounds.minX,
        options.xBounds.maxX
      );
    }
  }

  const collisionDeltas = resolvePairCollisionPositions(
    nextSlots,
    attackingLeft,
    options.xBounds,
    structure,
    wingerMode,
    fullbackMode,
    pivotAlignment
  );
  collisionDeltas.forEach((delta, slot) => {
    slot.x = Number(
      clampCoordinate(slot.x + delta.dx, options.xBounds.minX, options.xBounds.maxX).toFixed(1)
    );
    slot.y = Number(clampCoordinate(slot.y + delta.dy, 4, 96).toFixed(1));
  });

  // Final lock ensuring parallel double-pivot equality after any clamping
  if (doublePivot && pivotAlignment === 'paralelo' && p5 && p8 && p5.x !== p8.x) {
    const avgX = Number(
      clampCoordinate((p5.x + p8.x) / 2, options.xBounds.minX, options.xBounds.maxX).toFixed(1)
    );
    p5.x = avgX;
    p8.x = avgX;
  }

  return nextSlots;
}

/** Visible active half (Media Cancha) in normalized coordinates, plus the goal line it contains. */
export interface HalfPitchSurface {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  goalLineX: number;
}

export interface ValidateTacticalFramesOptions {
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  tacticalPrompt?: string;
  halfSurface?: HalfPitchSurface;
  rivalCountCap?: number | null;
  forbidAutoFillRivals?: boolean;
}

const RIVAL_COUNT_WORD_MAP: Readonly<Record<string, number>> = {
  un: 1,
  una: 1,
  uno: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
};

/**
 * Detects an explicit limited rival count in the prompt (e.g. "contra presión alta de 4 rivales",
 * "frente a 3 defensores", "presión de 4 rojos") so full-squad auto-fill (9/9 or 11/11) is disabled.
 * Returns null for standard full-squad matches (e.g. "Partido 9v9", "11v11").
 */
export function detectExplicitRivalCountCap(promptText?: string): number | null {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!raw) return null;

  // Never cap explicit full-squad matchups (e.g. "9v9", "11v11", "partido 9 vs 9")
  if (/(?<!\d)(?:9\s*(?:v|vs\.?)\s*9|11\s*(?:v|vs\.?)\s*11)(?!\d)/.test(raw)) {
    return null;
  }

  const patterns: RegExp[] = [
    /\b(?:contra|frente\s+a|ante)\s+(?:una\s+)?(?:presion(?:\s+alta|\s+media|\s+baja)?\s+de\s+)?(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-8])\s+(?:rivales?|defensores?|defensas?|atacantes?|jugadores?\s+rivales?|roj[oa]s?|presionantes?)\b/,
    /\bpresion(?:\s+alta|\s+media|\s+baja)?\s+de\s+(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-8])\s+(?:rivales?|jugadores?|roj[oa]s?|defensores?|atacantes?)\b/,
    /\b(?:solo|unicamente|con)\s+(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-8])\s+rivales?\b/,
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-8])\s+rivales?\s+(?:presionando|en\s+presion|en\s+zona|defendiendo|marcando)\b/,
  ];

  for (const re of patterns) {
    const m = raw.match(re);
    if (m && m[1]) {
      const tok = m[1].trim();
      const n = RIVAL_COUNT_WORD_MAP[tok] ?? parseInt(tok, 10);
      if (Number.isFinite(n) && n >= 1 && n <= 8) {
        return n;
      }
    }
  }

  return null;
}

function resolveFrameTeamAttackingLeft(
  team: TeamId,
  teamPlayers: ReadonlyArray<PitchPlayer>,
  pitchMode: PitchMode,
  isPitchFlipped: boolean
): boolean {
  const flipped = Boolean(isPitchFlipped);
  if (team === 'A') {
    const gk = teamPlayers.find((p) => p.dorsal === 1);
    const out = teamPlayers.filter((p) => p.dorsal !== 1);
    if (isHalfOrAreaPitchMode(pitchMode) && !flipped && gk && out.length > 0) {
      const avgOutX = out.reduce((acc, p) => acc + p.x, 0) / out.length;
      if (gk.x > avgOutX + 15) {
        return true;
      }
    }
    return isTeamAAttackingLeft(pitchMode, flipped);
  }

  const gkB = teamPlayers.find((p) => p.dorsal === 1);
  const outB = teamPlayers.filter((p) => p.dorsal !== 1);
  if (gkB && outB.length > 0) {
    const avgOutX = outB.reduce((acc, p) => acc + p.x, 0) / outB.length;
    if (gkB.x > avgOutX + 12) return true;
    if (gkB.x < avgOutX - 12) return false;
  }
  return !isTeamAAttackingLeft(pitchMode, flipped);
}

/**
 * Resolves positional collisions for a single team's players across all animation frames,
 * keeping central-axis anchors (#5, #8, #9) stable and stepping lower-priority players
 * (#3, #4 inverted, etc.) without destroying keyframe trajectories.
 */
export function resolveTeamCollisionsOnFrames(
  workingFrames: AnimationFrame[],
  team: TeamId,
  attackingLeft: boolean,
  xBounds: { minX: number; maxX: number },
  intent: Pick<
    TacticalIntentAnalysis,
    'structure' | 'wingerMode' | 'fullbackMode' | 'pivotAlignment'
  >
): void {
  const frame0 = workingFrames[0];
  if (!frame0) return;

  const team0 = frame0.jugadores.filter(
    (p) => p.equipo === team && p.rolEntidad !== 'staff'
  );
  if (team0.length < 2) return;

  const frame0Deltas = resolvePairCollisionPositions(
    team0,
    attackingLeft,
    xBounds,
    intent.structure,
    intent.wingerMode,
    intent.fullbackMode,
    intent.pivotAlignment
  );

  frame0Deltas.forEach((delta, refPlayer) => {
    for (const fg of workingFrames) {
      const fp = fg.jugadores.find((p) => p.id === refPlayer.id);
      if (fp) {
        fp.x = clampCoordinate(fp.x + delta.dx, xBounds.minX, xBounds.maxX);
        fp.y = clampCoordinate(fp.y + delta.dy, 4, 96);
      }
    }
  });

  // Guard subsequent frames in case frame-specific movements introduced an overlap
  for (let i = 1; i < workingFrames.length; i++) {
    const teamK = workingFrames[i].jugadores.filter(
      (p) => p.equipo === team && p.rolEntidad !== 'staff'
    );
    const deltasK = resolvePairCollisionPositions(
      teamK,
      attackingLeft,
      xBounds,
      intent.structure,
      intent.wingerMode,
      intent.fullbackMode,
      intent.pivotAlignment
    );
    deltasK.forEach((delta, playerK) => {
      playerK.x = clampCoordinate(playerK.x + delta.dx, xBounds.minX, xBounds.maxX);
      playerK.y = clampCoordinate(playerK.y + delta.dy, 4, 96);
    });
  }
}

/**
 * Post-processes AI-generated keyframes so system nomenclature, double-pivot
 * central parallelism, winger placement, inverted fullback anti-collision,
 * and 5-lane symmetry hold across all frames without breaking animations.
 */
export function validateTacticalFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: ValidateTacticalFramesOptions
): AnimationFrame[] {
  if (frames.length === 0) return [];

  const intent = detectTacticalIntentFromPrompt(options.tacticalPrompt);
  const {
    structure,
    wingerMode,
    wingerModeExplicit,
    fullbackMode,
    pivotAlignment,
    isThreeBack,
    isDoublePivot,
  } = intent;

  const workingFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    pelotas: fg.pelotas.map((b) => ({ ...b })),
    flechas: fg.flechas.map((a) => ({ ...a })),
  }));

  const teamWithoutGk = detectTeamWithoutGoalkeeper(options.tacticalPrompt, workingFrames);
  if (teamWithoutGk) {
    stripGoalkeeperFromTeam(workingFrames, teamWithoutGk);
  }

  const explicitRivalCap =
    options.rivalCountCap ?? detectExplicitRivalCountCap(options.tacticalPrompt);
  if (explicitRivalCap !== null && explicitRivalCap >= 1 && workingFrames[0]) {
    const teamB0 = workingFrames[0].jugadores.filter(
      (p) => p.equipo === 'B' && p.rolEntidad !== 'staff'
    );
    if (teamB0.length > explicitRivalCap) {
      // Keep rivals closest to Team A's build-out / pressing zone (exclude GK first unless needed)
      const teamA0 = workingFrames[0].jugadores.filter(
        (p) => p.equipo === 'A' && p.rolEntidad !== 'staff'
      );
      const avgAX =
        teamA0.length > 0 ? teamA0.reduce((sum, p) => sum + p.x, 0) / teamA0.length : 30;
      const sortedB = [...teamB0].sort((a, b) => {
        const aIsGk = a.dorsal === 1 ? 1 : 0;
        const bIsGk = b.dorsal === 1 ? 1 : 0;
        if (aIsGk !== bIsGk) return aIsGk - bIsGk;
        return Math.abs(a.x - avgAX) - Math.abs(b.x - avgAX);
      });
      const keepBIds = new Set(sortedB.slice(0, explicitRivalCap).map((p) => p.id));
      for (const fg of workingFrames) {
        fg.jugadores = fg.jugadores.filter(
          (p) => p.equipo !== 'B' || p.rolEntidad === 'staff' || keepBIds.has(p.id)
        );
      }
    } else if (teamB0.length < explicitRivalCap) {
      // Synthesize missing rival(s) so Equipo B matches the EXACT requested count N (e.g. 4, never 3)
      const missingCount = explicitRivalCap - teamB0.length;
      const usedDorsals = new Set(teamB0.map((p) => p.dorsal));
      const candidateDorsals = [9, 7, 11, 10, 8, 5, 4, 3, 2, 6];
      const baseX =
        teamB0.length > 0
          ? teamB0.reduce((sum, p) => sum + p.x, 0) / teamB0.length
          : isHalfOrAreaPitchMode(options.pitchMode)
            ? options.isPitchFlipped
              ? 42
              : 58
            : 46;
      const candidateYs = [50, 32, 68, 22, 78, 42, 58, 16, 84];
      const occupiedYs = teamB0.map((p) => p.y);
      const addedPlayers: PitchPlayer[] = [];

      for (let i = 0; i < missingCount; i++) {
        const dorsal =
          candidateDorsals.find((d) => !usedDorsals.has(d)) ??
          Math.min(11, Math.max(2, teamB0.length + i + 2));
        usedDorsals.add(dorsal);
        // Pick the Y slot farthest from existing Team B players
        let bestY = candidateYs[i % candidateYs.length];
        let bestMinDist = -1;
        for (const cy of candidateYs) {
          const minD =
            occupiedYs.length === 0
              ? 100
              : Math.min(...occupiedYs.map((oy) => Math.abs(oy - cy)));
          if (minD > bestMinDist) {
            bestMinDist = minD;
            bestY = cy;
          }
        }
        occupiedYs.push(bestY);
        const shiftX = i % 2 === 0 ? -5 : 5;
        const px = Number(clampCoordinate(baseX + shiftX, 10, 90).toFixed(2));
        addedPlayers.push({
          id: `B-exact-${dorsal}-${i}`,
          dorsal,
          nombre: sanitizeAiPlayerName(undefined, 'B', dorsal),
          equipo: 'B',
          x: px,
          y: Number(bestY.toFixed(2)),
        });
      }

      for (const fg of workingFrames) {
        fg.jugadores.push(...addedPlayers.map((p) => ({ ...p })));
      }
    }
  }

  const isF9Mode = isF9PitchMode(options.pitchMode);
  const f9PromptStructure = resolveF9StructureKindFromCode(options.tacticalPrompt);

  if (isF9Mode && workingFrames[0]) {
    for (const team of ['A', 'B'] as const) {
      const teamAll0 = workingFrames[0].jugadores.filter(
        (p) => p.equipo === team && p.rolEntidad !== 'staff'
      );
      if (teamAll0.length > 9) {
        const gk0 = teamAll0.find((p) => p.dorsal === 1);
        const outfield0 = teamAll0.filter((p) => p !== gk0);
        const keepList = gk0 ? [gk0, ...outfield0.slice(0, 8)] : outfield0.slice(0, 9);
        const keepIds = new Set(keepList.map((p) => p.id));
        for (const fg of workingFrames) {
          fg.jugadores = fg.jugadores.filter(
            (p) => p.equipo !== team || p.rolEntidad === 'staff' || keepIds.has(p.id)
          );
        }
      }
    }
  }

  const frame0 = workingFrames[0];
  for (const team of ['A', 'B'] as const) {
    const team0 = frame0.jugadores.filter(
      (p) => p.equipo === team && p.rolEntidad !== 'staff'
    );
    if (team0.length === 0) continue;

    const attackingLeft = resolveFrameTeamAttackingLeft(
      team,
      team0,
      options.pitchMode,
      Boolean(options.isPitchFlipped)
    );
    const attackDir = attackingLeft ? -1 : 1;

    const isFullPitch = !isHalfOrAreaPitchMode(options.pitchMode);
    const hasGk = team0.some((p) => p.dorsal === 1);
    const allLeftHalf = isFullPitch && hasGk && team0.every((p) => p.x <= 49);
    const allRightHalf = isFullPitch && hasGk && team0.every((p) => p.x >= 51);
    const minX = allRightHalf ? 52 : allLeftHalf ? 5 : 4;
    const maxX = allRightHalf ? 95 : allLeftHalf ? 48 : 96;
    const xBounds = { minX, maxX };

    const findByDorsal = (dorsal: number): PitchPlayer | undefined =>
      team0.find((p) => p.dorsal === dorsal);

    const swapDorsals = (p1: PitchPlayer, p2: PitchPlayer) => {
      const d1 = p1.dorsal;
      const d2 = p2.dorsal;
      const n1 = sanitizeAiPlayerName(p2.nombre, team, d2);
      const n2 = sanitizeAiPlayerName(p1.nombre, team, d1);

      for (const fg of workingFrames) {
        const fp1 = fg.jugadores.find((p) => p.id === p1.id);
        const fp2 = fg.jugadores.find((p) => p.id === p2.id);
        if (fp1) {
          fp1.dorsal = d2;
          fp1.nombre = n1;
        }
        if (fp2) {
          fp2.dorsal = d1;
          fp2.nombre = n2;
        }
      }
    };

    const shiftPlayerByDelta = (
      player: PitchPlayer,
      deltaX: number,
      deltaY: number
    ) => {
      if (Math.abs(deltaX) < 0.01 && Math.abs(deltaY) < 0.01) return;
      for (const fg of workingFrames) {
        const fp = fg.jugadores.find((p) => p.id === player.id);
        if (fp) {
          if (deltaX !== 0) {
            fp.x = clampCoordinate(fp.x + deltaX, xBounds.minX, xBounds.maxX);
          }
          if (deltaY !== 0) {
            fp.y = clampCoordinate(fp.y + deltaY, 4, 96);
          }
        }
      }
    };

    const shiftToLane = (
      player: PitchPlayer,
      targetLane: TacticalLaneNumber,
      allowedLanes: ReadonlyArray<TacticalLaneNumber> = [targetLane]
    ) => {
      const currentLane = getTacticalLaneNumberForY(player.y, attackingLeft);
      if (allowedLanes.includes(currentLane)) return;
      const targetSpec = getTacticalLaneSpec(targetLane, attackingLeft);
      shiftPlayerByDelta(player, 0, targetSpec.yCenter - player.y);
    };

    // 1. Defensores: Línea de 3 vs Línea de 4
    const p4 = findByDorsal(4);
    const p2 = findByDorsal(2);
    const p6 = findByDorsal(6);
    const p3 = findByDorsal(3);

    if (isThreeBack) {
      if (p4 && p6) {
        const l4 = getTacticalLaneNumberForY(p4.y, attackingLeft);
        const l6 = getTacticalLaneNumberForY(p6.y, attackingLeft);
        if (l4 > l6) swapDorsals(p4, p6);
      }
      const p4T = findByDorsal(4);
      const p2T = findByDorsal(2);
      const p6T = findByDorsal(6);
      const p3T = findByDorsal(3);
      if (p4T) shiftToLane(p4T, 2);
      if (p2T) shiftToLane(p2T, 3);
      if (p6T) shiftToLane(p6T, 4);
      if (p3T) shiftToLane(p3T, 5);
    } else {
      if (p4 && p3) {
        const l4 = getTacticalLaneNumberForY(p4.y, attackingLeft);
        const l3 = getTacticalLaneNumberForY(p3.y, attackingLeft);
        if (l4 > l3) swapDorsals(p4, p3);
      }
      if (p2 && p6) {
        const l2 = getTacticalLaneNumberForY(p2.y, attackingLeft);
        const l6 = getTacticalLaneNumberForY(p6.y, attackingLeft);
        if (l2 > l6) swapDorsals(p2, p6);
      }

      const p4After = findByDorsal(4);
      const p2After = findByDorsal(2);
      const p6After = findByDorsal(6);
      const p3After = findByDorsal(3);

      if (p2After && (structure !== 'generic' || fullbackMode === 'interno')) {
        shiftToLane(p2After, 2);
      }
      if (p6After && (structure !== 'generic' || fullbackMode === 'interno')) {
        shiftToLane(p6After, 4);
      }

      if (fullbackMode === 'interno') {
        const cbAnchorX =
          p2After && p6After
            ? (p2After.x + p6After.x) / 2
            : p2After
              ? p2After.x
              : p6After
                ? p6After.x
                : xBounds.minX;
        if (p4After) {
          const targetY4 = getTacticalLaneSpec(2, attackingLeft).yCenter;
          const desiredX4 = clampCoordinate(
            cbAnchorX + attackDir * 8.0,
            xBounds.minX,
            xBounds.maxX
          );
          const dx4 =
            (p4After.x - cbAnchorX) * attackDir < 6.5 ? desiredX4 - p4After.x : 0;
          shiftPlayerByDelta(p4After, dx4, targetY4 - p4After.y);
        }
        if (p3After) {
          const targetY3 = getTacticalLaneSpec(4, attackingLeft).yCenter;
          const desiredX3 = clampCoordinate(
            cbAnchorX + attackDir * 8.0,
            xBounds.minX,
            xBounds.maxX
          );
          const dx3 =
            (p3After.x - cbAnchorX) * attackDir < 6.5 ? desiredX3 - p3After.x : 0;
          shiftPlayerByDelta(p3After, dx3, targetY3 - p3After.y);
        }
      } else if (structure !== 'generic') {
        if (p4After) shiftToLane(p4After, 1);
        if (p3After) shiftToLane(p3After, 5);
      }
    }

    // 2. Extremos #7 y #11: amplitud (1, 5) vs carril interno (2, 4)
    // Excepción explícita para 1-3-4-1 de Fútbol 9: mantener #11 y #7 abiertos en carriles externos
    const keep1341WideFlanks = isF9Mode && f9PromptStructure === '1-3-4-1';
    const p7 = findByDorsal(7);
    const p11 = findByDorsal(11);
    if (p7 && p11) {
      const l7 = getTacticalLaneNumberForY(p7.y, attackingLeft);
      const l11 = getTacticalLaneNumberForY(p11.y, attackingLeft);
      if (l7 > l11) swapDorsals(p7, p11);
    }
    const p7After = findByDorsal(7);
    const p11After = findByDorsal(11);
    if (keep1341WideFlanks) {
      if (p7After) shiftToLane(p7After, 1);
      if (p11After) shiftToLane(p11After, 5);
    } else if (wingerMode === 'interno' && (wingerModeExplicit || structure === '3-4-3')) {
      if (p7After) shiftToLane(p7After, 2);
      if (p11After) shiftToLane(p11After, 4);
    } else if (wingerModeExplicit || structure !== 'generic') {
      if (p7After) shiftToLane(p7After, 1);
      if (p11After) shiftToLane(p11After, 5);
    }

    // 3. Doble Cinco paralelo en eje central vs Trivote 4-3-3
    const p5 = findByDorsal(5);
    const p8 = findByDorsal(8);
    const p10 = findByDorsal(10);
    const p9 = findByDorsal(9);

    if (isDoublePivot) {
      if (p5 && p8) {
        const targetY5 = attackingLeft ? 43.5 : 56.5;
        const targetY8 = attackingLeft ? 56.5 : 43.5;

        const needRepositionY =
          getTacticalLaneNumberForY(p5.y, attackingLeft) !== 3 ||
          getTacticalLaneNumberForY(p8.y, attackingLeft) !== 3 ||
          Math.abs(p5.y - p8.y) < 10;

        const targetX =
          pivotAlignment === 'paralelo'
            ? clampCoordinate((p5.x + p8.x) / 2, xBounds.minX, xBounds.maxX)
            : p5.x;

        shiftPlayerByDelta(
          p5,
          pivotAlignment === 'paralelo' ? targetX - p5.x : 0,
          needRepositionY ? targetY5 - p5.y : 0
        );
        shiftPlayerByDelta(
          p8,
          pivotAlignment === 'paralelo' ? targetX - p8.x : 0,
          needRepositionY ? targetY8 - p8.y : 0
        );
      } else if (p5) {
        shiftToLane(p5, 3);
      } else if (p8) {
        shiftToLane(p8, 3);
      }

      if (structure === '4-4-2' || structure === '4-2-2-2') {
        if (p10 && p9) {
          // Segunda punta #10 acompaña arriba junto/cerca de la línea del #9
          const midLineX = p5 ? p5.x : p8 ? p8.x : p10.x;
          if ((p10.x - midLineX) * attackDir < 6.5) {
            const targetX10 = clampCoordinate(
              p9.x - attackDir * 2.5,
              xBounds.minX,
              xBounds.maxX
            );
            shiftPlayerByDelta(p10, targetX10 - p10.x, 0);
          }
        }
      } else if (structure === '4-2-3-1' && p10) {
        shiftToLane(p10, 3, [2, 3, 4]);
      } else if (structure === '3-4-3' && p10) {
        shiftToLane(p10, 1);
      }
    } else if (structure === '4-3-3') {
      if (p5) shiftToLane(p5, 3);

      if (fullbackMode === 'interno') {
        // #5 y #8 dominan el carril central escalonados mientras #4 y #3 ocupan los half-spaces
        if (p8) {
          const targetY8 = 50;
          const desiredX8 =
            p5 && Math.abs(p8.x - p5.x) < 6.5
              ? clampCoordinate(p5.x + attackDir * 7.5, xBounds.minX, xBounds.maxX)
              : p8.x;
          shiftPlayerByDelta(p8, desiredX8 - p8.x, targetY8 - p8.y);
        }
        if (p10) {
          shiftToLane(p10, 4);
        }
      } else {
        if (p8 && p10) {
          const l8 = getTacticalLaneNumberForY(p8.y, attackingLeft);
          const l10 = getTacticalLaneNumberForY(p10.y, attackingLeft);
          if (l8 > l10) swapDorsals(p8, p10);
        }
        const p8Fixed = findByDorsal(8);
        const p10Fixed = findByDorsal(10);
        if (p8Fixed) shiftToLane(p8Fixed, 2);
        if (p10Fixed) shiftToLane(p10Fixed, 4);
      }
    } else if (fullbackMode === 'interno') {
      if (p5) shiftToLane(p5, 3);
      if (p8 && Math.abs(p8.y - (p4?.y ?? -99)) < 12) {
        shiftToLane(p8, 3);
      }
    }

    // 4. Eje GK #1 y DC #9 cuando se especifica estructura completa
    if (structure !== 'generic') {
      const p1 = findByDorsal(1);
      const p9Fixed = findByDorsal(9);
      if (p1) shiftToLane(p1, 3);
      if (p9Fixed) shiftToLane(p9Fixed, 3, [2, 3, 4]);
    }

    // 5. Solver Anti-Colisión preservando paralelismo y jerarquía de eje central
    resolveTeamCollisionsOnFrames(workingFrames, team, attackingLeft, xBounds, intent);

    // Re-lock exact X equality on parallel double pivot in frame 0 after collision nudge
    if (isDoublePivot && pivotAlignment === 'paralelo') {
      const f0P5 = workingFrames[0].jugadores.find(
        (p) => p.equipo === team && p.dorsal === 5
      );
      const f0P8 = workingFrames[0].jugadores.find(
        (p) => p.equipo === team && p.dorsal === 8
      );
      if (f0P5 && f0P8 && f0P5.x !== f0P8.x) {
        const avgX = clampCoordinate((f0P5.x + f0P8.x) / 2, xBounds.minX, xBounds.maxX);
        const dx5 = avgX - f0P5.x;
        const dx8 = avgX - f0P8.x;
        for (const fg of workingFrames) {
          const p5K = fg.jugadores.find((p) => p.id === f0P5.id);
          const p8K = fg.jugadores.find((p) => p.id === f0P8.id);
          if (p5K) p5K.x = clampCoordinate(p5K.x + dx5, xBounds.minX, xBounds.maxX);
          if (p8K) p8K.x = clampCoordinate(p8K.x + dx8, xBounds.minX, xBounds.maxX);
        }
      }
    }
  }

  // Separate any neutral jokers overlapping with team players (A/B/C/D) across all frames
  const neutralSafeFrames = resolveNeutralPlayerCollisionsOnFrames(
    workingFrames,
    [],
    options.halfSurface
      ? {
          minX: options.halfSurface.minX,
          maxX: options.halfSurface.maxX,
          minY: options.halfSurface.minY,
          maxY: options.halfSurface.maxY,
        }
      : {
          minX: 4,
          maxX: 96,
          minY: 4,
          maxY: 96,
        },
    MIN_PLAYER_SEPARATION
  );

  reanchorBallsAndPassesOnFrames(frames, neutralSafeFrames);
  return neutralSafeFrames;
}

export interface DuelTeamIntents {
  teamA: TacticalIntentAnalysis;
  teamB: TacticalIntentAnalysis;
  hasExplicitDuel: boolean;
}

const ORDERED_STRUCTURE_PATTERNS: ReadonlyArray<{
  kind: Exclude<TacticalStructureKind, 'generic'>;
  regex: RegExp;
}> = [
  { kind: '4-2-3-1', regex: /(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*3\s*-\s*1(?!\d)/i },
  { kind: '4-2-2-2', regex: /(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*2\s*-\s*2(?!\d)/i },
  { kind: '4-1-4-1', regex: /(?<!\d)(?:1\s*-\s*)?4\s*-\s*1\s*-\s*4\s*-\s*1(?!\d)/i },
  { kind: '3-4-2-1', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*2\s*-\s*1(?!\d)/i },
  { kind: '3-4-3', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*3(?!\d)/i },
  { kind: '3-5-2', regex: /(?<!\d)(?:1\s*-\s*)?3\s*-\s*5\s*-\s*2(?!\d)/i },
  { kind: '5-3-2', regex: /(?<!\d)(?:1\s*-\s*)?5\s*-\s*3\s*-\s*2(?!\d)/i },
  { kind: '4-4-2', regex: /(?<!\d)(?:1\s*-\s*)?4\s*-\s*4\s*-\s*2(?!\d)/i },
  { kind: '4-3-3', regex: /(?<!\d)(?:1\s*-\s*)?4\s*-\s*3\s*-\s*3(?!\d)/i },
];

function resolveFirstStructureKindFromCode(codeText?: string): TacticalStructureKind {
  const text = (codeText || '').trim();
  if (!text) return 'generic';

  let bestKind: TacticalStructureKind = 'generic';
  let bestIndex = Infinity;
  for (const entry of ORDERED_STRUCTURE_PATTERNS) {
    const match = entry.regex.exec(text);
    if (match && match.index < bestIndex) {
      bestIndex = match.index;
      bestKind = entry.kind;
    }
  }
  return bestKind;
}

const ELEVEN_BLUE_TEAM_HINT_REGEX = /\b(?:azul(?:es)?|celeste(?:s)?|equipo\s*a)\b/i;
const ELEVEN_RED_TEAM_HINT_REGEX = /\b(?:roj[oa]s?|equipo\s*b)\b/i;
const ELEVEN_RIVAL_TEAM_HINT_REGEX = /\brival(?:es)?\b/i;

/**
 * Resolves independent tactical structure and flank intent per team when a prompt
 * specifies an asymmetric matchup (e.g. "1-4-2-3-1 vs 1-3-5-2"), strictly honoring
 * explicit Color <-> Team assignments ("azul" -> Team A, "rojo" -> Team B) regardless
 * of the order written in the prompt.
 */
export function detectDuelTeamIntentsFromPrompt(
  promptText?: string
): DuelTeamIntents {
  const text = (promptText || '').trim();
  const fullIntent = detectTacticalIntentFromPrompt(text);
  const duelSplitMatch = text.match(/^(.*?)\b(?:vs\.?|contra|frente\s+a|ante)\b(.*)$/is);

  let explicitBluePart: string | null = null;
  let explicitRedPart: string | null = null;

  const clauses = text
    .split(
      /[,.;:\n]+|\b(?:vs\.?|contra|frente\s+a|ante)\b|\s+(?:y|e|mientras\s+que)\s+/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    if (resolveFirstStructureKindFromCode(clause) === 'generic') continue;
    const hasBlue = ELEVEN_BLUE_TEAM_HINT_REGEX.test(clause);
    const hasRed = ELEVEN_RED_TEAM_HINT_REGEX.test(clause);
    const hasRival = !hasBlue && ELEVEN_RIVAL_TEAM_HINT_REGEX.test(clause);

    if (hasBlue && !hasRed && !explicitBluePart) {
      explicitBluePart = clause;
    } else if ((hasRed || hasRival) && !hasBlue && !explicitRedPart) {
      explicitRedPart = clause;
    }
  }

  let partA: string;
  let partB: string;

  if (duelSplitMatch) {
    const leftPart = duelSplitMatch[1] || '';
    const rightPart = duelSplitMatch[2] || '';

    const leftBlue = ELEVEN_BLUE_TEAM_HINT_REGEX.test(leftPart);
    const leftRed =
      ELEVEN_RED_TEAM_HINT_REGEX.test(leftPart) ||
      (!leftBlue && ELEVEN_RIVAL_TEAM_HINT_REGEX.test(leftPart));
    const rightBlue = ELEVEN_BLUE_TEAM_HINT_REGEX.test(rightPart);
    const rightRed =
      ELEVEN_RED_TEAM_HINT_REGEX.test(rightPart) ||
      (!rightBlue && ELEVEN_RIVAL_TEAM_HINT_REGEX.test(rightPart));

    const isReversedOrder = (leftRed && !leftBlue) || (rightBlue && !rightRed);
    partA = explicitBluePart ?? (isReversedOrder ? rightPart : leftPart);
    partB = explicitRedPart ?? (isReversedOrder ? leftPart : rightPart);
  } else if (explicitBluePart && explicitRedPart) {
    partA = explicitBluePart;
    partB = explicitRedPart;
  } else {
    return {
      teamA: fullIntent,
      teamB: fullIntent,
      hasExplicitDuel: false,
    };
  }

  const rawA = detectTacticalIntentFromPrompt(partA);
  const rawB = detectTacticalIntentFromPrompt(partB);

  const firstLeft = resolveFirstStructureKindFromCode(partA);
  const firstRight = resolveFirstStructureKindFromCode(partB);

  const structureA =
    firstLeft !== 'generic'
      ? firstLeft
      : rawA.structure !== 'generic'
        ? rawA.structure
        : fullIntent.structure;
  const structureB =
    firstRight !== 'generic'
      ? firstRight
      : rawB.structure !== 'generic'
        ? rawB.structure
        : structureA;

  const resolveSide = (
    raw: TacticalIntentAnalysis,
    structure: TacticalStructureKind
  ): TacticalIntentAnalysis => {
    const wingerMode = raw.wingerModeExplicit
      ? raw.wingerMode
      : fullIntent.wingerModeExplicit
        ? fullIntent.wingerMode
        : structure === '3-4-3'
          ? 'interno'
          : 'amplitud';

    return {
      ...raw,
      structure,
      wingerMode,
      wingerModeExplicit: raw.wingerModeExplicit || fullIntent.wingerModeExplicit,
      isThreeBack: isThreeBackStructure(structure),
      isDoublePivot: isDoublePivotStructure(structure),
    };
  };

  return {
    teamA: resolveSide(rawA, structureA),
    teamB: resolveSide(rawB, structureB),
    hasExplicitDuel: true,
  };
}

/**
 * Returns true strictly for full-pitch 11v11 duel scenarios where both Team A
 * and Team B field at least 10 active entities on Frame 0.
 */
export function isElevenVsElevenDuelFrames(
  frames: ReadonlyArray<AnimationFrame>,
  pitchMode: PitchMode
): boolean {
  if (pitchMode !== 'f11' && pitchMode !== 'f11_carriles') {
    return false;
  }
  const frame0 = frames[0];
  if (!frame0) return false;
  let countA = 0;
  let countB = 0;
  for (const player of frame0.jugadores) {
    if (player.rolEntidad === 'staff') continue;
    if (player.equipo === 'A') countA++;
    else if (player.equipo === 'B') countB++;
  }
  return countA >= 10 && countB >= 10;
}

interface CanonicalDuelSlot {
  dorsal: number;
  cx: number;
  cy: number;
}

function resolveCanonicalDuelLayout(
  intent: TacticalIntentAnalysis
): CanonicalDuelSlot[] {
  const { structure, wingerMode, wingerModeExplicit, fullbackMode, pivotAlignment } =
    intent;

  // Compact half-spaces vs explicit width overrides
  const openInDoublePivot = wingerModeExplicit && wingerMode === 'amplitud';
  const closedIn433 = wingerModeExplicit && wingerMode === 'interno';
  const openIn343 = wingerModeExplicit && wingerMode === 'amplitud';

  const slots: CanonicalDuelSlot[] = [{ dorsal: 1, cx: 8, cy: 50 }];

  if (structure === '3-5-2') {
    slots.push(
      { dorsal: 4, cx: 24, cy: 33 },
      { dorsal: 6, cx: 22.5, cy: 50 },
      { dorsal: 2, cx: 24, cy: 67 },
      { dorsal: 3, cx: 35.5, cy: 12 },
      { dorsal: 7, cx: 35.5, cy: 88 },
      { dorsal: 5, cx: 34, cy: 50 },
      { dorsal: 8, cx: 36, cy: 64 },
      { dorsal: 10, cx: 36, cy: 36 },
      { dorsal: 9, cx: 46.5, cy: 59 },
      { dorsal: 11, cx: 45.5, cy: 41 }
    );
    return slots;
  }

  if (structure === '5-3-2') {
    slots.push(
      { dorsal: 3, cx: 25, cy: 12 },
      { dorsal: 4, cx: 23.5, cy: 33 },
      { dorsal: 6, cx: 22, cy: 50 },
      { dorsal: 2, cx: 23.5, cy: 67 },
      { dorsal: 7, cx: 25, cy: 88 },
      { dorsal: 5, cx: 34, cy: 50 },
      { dorsal: 8, cx: 36, cy: 64 },
      { dorsal: 10, cx: 36, cy: 36 },
      { dorsal: 9, cx: 46.5, cy: 59 },
      { dorsal: 11, cx: 45.5, cy: 41 }
    );
    return slots;
  }

  if (structure === '3-4-2-1') {
    slots.push(
      { dorsal: 4, cx: 24, cy: 33 },
      { dorsal: 6, cx: 22.5, cy: 50 },
      { dorsal: 2, cx: 24, cy: 67 },
      { dorsal: 3, cx: 35.5, cy: 12 },
      { dorsal: 8, cx: 34.5, cy: 43 },
      { dorsal: 5, cx: 34.5, cy: 57 },
      { dorsal: 7, cx: 35.5, cy: 88 },
      { dorsal: 10, cx: 45, cy: 29 },
      { dorsal: 11, cx: 45, cy: 71 },
      { dorsal: 9, cx: 47, cy: 50 }
    );
    return slots;
  }

  if (structure === '3-4-3') {
    slots.push(
      { dorsal: 6, cx: 24, cy: 33 },
      { dorsal: 2, cx: 22.5, cy: 50 },
      { dorsal: 4, cx: 24, cy: 67 },
      { dorsal: 3, cx: 35.5, cy: 12 },
      { dorsal: 8, cx: 34.5, cy: 43 },
      { dorsal: 5, cx: 34.5, cy: 57 },
      { dorsal: 10, cx: 35.5, cy: 88 },
      { dorsal: 11, cx: 45.5, cy: openIn343 ? 14 : 29 },
      { dorsal: 7, cx: 45.5, cy: openIn343 ? 86 : 71 },
      { dorsal: 9, cx: 47, cy: 50 }
    );
    return slots;
  }

  // Línea de 4: centrales cerrados en carril central (43 / 57), laterales en bandas (13 / 87) o invertidos
  slots.push(
    { dorsal: 6, cx: 23, cy: 43 },
    { dorsal: 2, cx: 23, cy: 57 },
    fullbackMode === 'interno'
      ? { dorsal: 3, cx: 31, cy: 29.5 }
      : { dorsal: 3, cx: 24.5, cy: 13 },
    fullbackMode === 'interno'
      ? { dorsal: 4, cx: 31, cy: 70.5 }
      : { dorsal: 4, cx: 24.5, cy: 87 }
  );

  if (structure === '4-4-2' || structure === '4-2-2-2') {
    slots.push(
      { dorsal: 5, cx: 34.5, cy: 57 },
      { dorsal: 8, cx: 34.5, cy: 43 },
      { dorsal: 7, cx: 36, cy: openInDoublePivot ? 88 : 71 },
      { dorsal: 11, cx: 36, cy: openInDoublePivot ? 12 : 29 },
      { dorsal: 9, cx: 46.8, cy: 59 },
      { dorsal: 10, cx: 45.2, cy: 41 }
    );
    return slots;
  }

  if (structure === '4-3-3') {
    slots.push(
      { dorsal: 5, cx: 34, cy: 50 },
      fullbackMode === 'interno'
        ? { dorsal: 8, cx: 40.5, cy: 50 }
        : { dorsal: 8, cx: 36, cy: 65 },
      { dorsal: 10, cx: 36, cy: 35 },
      { dorsal: 7, cx: 45.5, cy: closedIn433 ? 71 : 86 },
      { dorsal: 11, cx: 45.5, cy: closedIn433 ? 29 : 14 },
      { dorsal: 9, cx: 47, cy: 50 }
    );
    return slots;
  }

  if (structure === '4-1-4-1') {
    slots.push(
      { dorsal: 5, cx: 34, cy: 50 },
      { dorsal: 8, cx: 40.5, cy: 64 },
      { dorsal: 10, cx: 40.5, cy: 36 },
      { dorsal: 7, cx: 45, cy: openInDoublePivot ? 86 : 71 },
      { dorsal: 11, cx: 45, cy: openInDoublePivot ? 14 : 29 },
      { dorsal: 9, cx: 47, cy: 50 }
    );
    return slots;
  }

  // Default & 4-2-3-1: doble cinco compacto (34), enganche 10 (40), extremos en half-spaces (45.5, 29/71), #9 (47)
  const mid5X = pivotAlignment === 'escalonado' ? 33.5 : 34;
  const mid8X = pivotAlignment === 'escalonado' ? 36 : 34;
  slots.push(
    { dorsal: 5, cx: mid5X, cy: 57 },
    { dorsal: 8, cx: mid8X, cy: 43 },
    { dorsal: 10, cx: 40, cy: 50 },
    { dorsal: 7, cx: 45.5, cy: openInDoublePivot ? 88 : 71 },
    { dorsal: 11, cx: 45.5, cy: openInDoublePivot ? 12 : 29 },
    { dorsal: 9, cx: 47, cy: 50 }
  );
  return slots;
}

/**
 * Post-normalizes 11v11 AI matchup ("vs") scenarios so Team A and Team B obey
 * mirror symmetry (y = 0 top, y = 100 bottom), closed center-backs, compact
 * longitudinal spacing (def 22-25 / mid 34-36 / atk 45-47 and mirror for B),
 * 1-3-5-2 / 1-5-3-2 central triangle + wingbacks, and half-space wingers
 * across all animation frames.
 */
export function normalizeElevenVsElevenDuelFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: ValidateTacticalFramesOptions
): AnimationFrame[] {
  if (!isElevenVsElevenDuelFrames(frames, options.pitchMode)) {
    return validateTacticalFrames(frames, options);
  }

  const { teamA, teamB } = detectDuelTeamIntentsFromPrompt(options.tacticalPrompt);
  const workingFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    pelotas: fg.pelotas.map((b) => ({ ...b })),
    flechas: fg.flechas.map((a) => ({ ...a })),
  }));

  const teamWithoutGk = detectTeamWithoutGoalkeeper(options.tacticalPrompt, workingFrames);
  if (teamWithoutGk) {
    stripGoalkeeperFromTeam(workingFrames, teamWithoutGk);
  }

  const frame0 = workingFrames[0];
  const flipped = Boolean(options.isPitchFlipped);

  for (const team of ['A', 'B'] as const) {
    const team0 = frame0.jugadores.filter(
      (p) => p.equipo === team && p.rolEntidad !== 'staff'
    );
    if (team0.length === 0) continue;

    const intent = team === 'A' ? teamA : teamB;
    const attackingLeft = team === 'A' ? flipped : !flipped;
    const xBounds = attackingLeft
      ? { minX: 52, maxX: 95 }
      : { minX: 5, maxX: 48 };

    const canonicalSlots = resolveCanonicalDuelLayout(intent).filter(
      (slot) => !(teamWithoutGk === team && slot.dorsal === 1)
    );
    const slotByDorsal = new Map<number, CanonicalDuelSlot>(
      canonicalSlots.map((slot) => [slot.dorsal, slot])
    );
    const assignedIds = new Set<string>();
    const usedSlots = new Set<number>();

    const applyTargetToPlayer = (player: PitchPlayer, slot: CanonicalDuelSlot) => {
      const targetX = clampCoordinate(
        attackingLeft ? 100 - slot.cx : slot.cx,
        xBounds.minX,
        xBounds.maxX
      );
      const targetY = clampCoordinate(
        attackingLeft ? 100 - slot.cy : slot.cy,
        4,
        96
      );
      const dx = targetX - player.x;
      const dy = targetY - player.y;

      player.x = targetX;
      player.y = targetY;

      for (let i = 1; i < workingFrames.length; i++) {
        const fp = workingFrames[i].jugadores.find((p) => p.id === player.id);
        if (fp) {
          fp.x = clampCoordinate(fp.x + dx, 4, 96);
          fp.y = clampCoordinate(fp.y + dy, 4, 96);
        }
      }
    };

    // Pass 1: match exact dorsals 1..11
    for (const player of team0) {
      const slot = slotByDorsal.get(player.dorsal);
      if (slot && !usedSlots.has(slot.dorsal)) {
        usedSlots.add(slot.dorsal);
        assignedIds.add(player.id);
        applyTargetToPlayer(player, slot);
      }
    }

    // Pass 2: place any substitute dorsal cleanly into remaining canonical slots
    const remainingSlots = canonicalSlots.filter((s) => !usedSlots.has(s.dorsal));
    for (const player of team0) {
      if (assignedIds.has(player.id)) continue;
      const nextSlot = remainingSlots.shift();
      if (!nextSlot) break;
      usedSlots.add(nextSlot.dorsal);
      assignedIds.add(player.id);
      applyTargetToPlayer(player, nextSlot);
    }

    resolveTeamCollisionsOnFrames(workingFrames, team, attackingLeft, xBounds, intent);
  }

  reanchorBallsAndPassesOnFrames(frames, workingFrames);
  return workingFrames;
}

export interface NineVsNineDuelSystems {
  teamA: F9StructureKind;
  teamB: F9StructureKind;
  hasExplicitDuel: boolean;
}

const EXPLICIT_BLUE_TEAM_HINT_REGEX =
  /\b(?:azul(?:es)?|celeste(?:s)?|equipo\s*a)\b/i;
const EXPLICIT_RED_TEAM_HINT_REGEX = /\b(?:roj[oa]s?|equipo\s*b)\b/i;
const RIVAL_TEAM_HINT_REGEX = /\brival(?:es)?\b/i;

/**
 * Resolves strict Color <-> System association for 9v9 matchups regardless of
 * prompt order (e.g. "1-3-3-2 rojo vs 1-3-4-1 azul" assigns 1-3-4-1 to Team A
 * and 1-3-3-2 to Team B).
 */
export function detectNineVsNineDuelSystemsFromPrompt(
  promptText?: string
): NineVsNineDuelSystems {
  const text = (promptText || '').trim();
  const duelSplitMatch = text.match(/^(.*?)\b(?:vs\.?|contra|frente\s+a|ante)\b(.*)$/is);
  const hasExplicitDuel = Boolean(duelSplitMatch);

  // Extract explicit color-paired clauses first without overwriting earlier user matches
  let explicitBlueSys: F9StructureKind | null = null;
  let explicitRedSys: F9StructureKind | null = null;

  const clauses = text
    .split(
      /[,.;:\n]+|\b(?:vs\.?|contra|frente\s+a|ante)\b|\s+(?:y|e|mientras\s+que)\s+/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const sys = resolveF9StructureKindFromCode(clause);
    if (!sys) continue;
    const hasBlue = EXPLICIT_BLUE_TEAM_HINT_REGEX.test(clause);
    const hasRed = EXPLICIT_RED_TEAM_HINT_REGEX.test(clause);
    const hasRival = !hasBlue && RIVAL_TEAM_HINT_REGEX.test(clause);

    if (hasBlue && !hasRed && !explicitBlueSys) {
      explicitBlueSys = sys;
    } else if ((hasRed || hasRival) && !hasBlue && !explicitRedSys) {
      explicitRedSys = sys;
    }
  }

  let positionalLeft: F9StructureKind | null = null;
  let positionalRight: F9StructureKind | null = null;

  if (duelSplitMatch) {
    const leftPart = duelSplitMatch[1] || '';
    const rightPart = duelSplitMatch[2] || '';
    const leftSys = resolveF9StructureKindFromCode(leftPart);
    const rightSys = resolveF9StructureKindFromCode(rightPart);

    const leftBlue = EXPLICIT_BLUE_TEAM_HINT_REGEX.test(leftPart);
    const leftRed =
      EXPLICIT_RED_TEAM_HINT_REGEX.test(leftPart) ||
      (!leftBlue && RIVAL_TEAM_HINT_REGEX.test(leftPart));
    const rightBlue = EXPLICIT_BLUE_TEAM_HINT_REGEX.test(rightPart);
    const rightRed =
      EXPLICIT_RED_TEAM_HINT_REGEX.test(rightPart) ||
      (!rightBlue && RIVAL_TEAM_HINT_REGEX.test(rightPart));

    const isReversedOrder =
      (leftRed && !leftBlue) || (rightBlue && !rightRed);

    if (isReversedOrder) {
      positionalRight = leftSys;
      positionalLeft = rightSys;
    } else {
      positionalLeft = leftSys;
      positionalRight = rightSys;
    }
  }

  const globalFallback = resolveF9StructureKindFromCode(text) ?? '1-3-3-2';
  const teamA =
    explicitBlueSys ??
    positionalLeft ??
    (explicitRedSys && !duelSplitMatch ? globalFallback : null) ??
    positionalRight ??
    globalFallback;
  const teamB =
    explicitRedSys ??
    positionalRight ??
    positionalLeft ??
    explicitBlueSys ??
    globalFallback;

  return {
    teamA,
    teamB,
    hasExplicitDuel,
  };
}

/**
 * Returns true for 9v9 / Fútbol 9 duel scenarios: either both teams field
 * exactly 9 active non-staff entities on Frame 0 (on any non-half pitch),
 * or it is a Fútbol 9 surface (`f9` / `f9_carriles`) with both teams active
 * and a `vs` matchup or >= 7 players per side.
 */
export function isNineVsNineDuelFrames(
  frames: ReadonlyArray<AnimationFrame>,
  pitchMode: PitchMode,
  tacticalPrompt?: string
): boolean {
  if (isElevenVsElevenDuelFrames(frames, pitchMode)) {
    return false;
  }
  if (isHalfOrAreaPitchMode(pitchMode)) {
    return false;
  }
  const frame0 = frames[0];
  if (!frame0) return false;

  let countA = 0;
  let countB = 0;
  for (const player of frame0.jugadores) {
    if (player.rolEntidad === 'staff') continue;
    if (player.equipo === 'A') countA++;
    else if (player.equipo === 'B') countB++;
  }

  if (detectExplicitRivalCountCap(tacticalPrompt) !== null) {
    return false;
  }

  if (countA === 9 && countB === 9) {
    return true;
  }
  if (!isF9PitchMode(pitchMode) || countA === 0 || countB === 0) {
    return false;
  }
  if (countA >= 7 && countB >= 7) {
    return true;
  }
  return countB >= 7 && /\b(?:vs\.?|contra|frente\s+a|ante)\b/i.test(tacticalPrompt || '');
}

function resolveCanonicalNineVsNineDuelLayout(
  system: F9StructureKind
): CanonicalDuelSlot[] {
  switch (system) {
    case '1-3-3-2':
      return [
        { dorsal: 1, cx: 6, cy: 50 },
        { dorsal: 3, cx: 22, cy: 22 },
        { dorsal: 2, cx: 22, cy: 50 },
        { dorsal: 4, cx: 22, cy: 78 },
        { dorsal: 10, cx: 33, cy: 26 },
        { dorsal: 5, cx: 33, cy: 50 },
        { dorsal: 8, cx: 33, cy: 74 },
        { dorsal: 9, cx: 43, cy: 40 },
        { dorsal: 7, cx: 43, cy: 60 },
      ];
    case '1-2-4-2':
      return [
        { dorsal: 1, cx: 6, cy: 50 },
        { dorsal: 6, cx: 22, cy: 43 },
        { dorsal: 2, cx: 22, cy: 57 },
        { dorsal: 3, cx: 33, cy: 13 },
        { dorsal: 5, cx: 33, cy: 43 },
        { dorsal: 8, cx: 33, cy: 57 },
        { dorsal: 4, cx: 33, cy: 87 },
        { dorsal: 9, cx: 43, cy: 40 },
        { dorsal: 7, cx: 43, cy: 60 },
      ];
    case '1-2-3-2-1':
      return [
        { dorsal: 1, cx: 6, cy: 50 },
        { dorsal: 6, cx: 21, cy: 43 },
        { dorsal: 2, cx: 21, cy: 57 },
        { dorsal: 5, cx: 27, cy: 50 },
        { dorsal: 10, cx: 34, cy: 35 },
        { dorsal: 8, cx: 34, cy: 65 },
        { dorsal: 11, cx: 41, cy: 29 },
        { dorsal: 7, cx: 41, cy: 71 },
        { dorsal: 9, cx: 46, cy: 50 },
      ];
    case '1-3-4-1':
      return [
        { dorsal: 1, cx: 6, cy: 50 },
        { dorsal: 3, cx: 22, cy: 22 },
        { dorsal: 2, cx: 22, cy: 50 },
        { dorsal: 4, cx: 22, cy: 78 },
        { dorsal: 11, cx: 33, cy: 13 },
        { dorsal: 5, cx: 32, cy: 43 },
        { dorsal: 8, cx: 32, cy: 57 },
        { dorsal: 7, cx: 33, cy: 87 },
        { dorsal: 9, cx: 45, cy: 50 },
      ];
    case '1-3-2-3':
      return [
        { dorsal: 1, cx: 8, cy: 50 },
        { dorsal: 3, cx: 23, cy: 26 },
        { dorsal: 2, cx: 20.5, cy: 50 },
        { dorsal: 4, cx: 23, cy: 74 },
        { dorsal: 5, cx: 33.4, cy: 57.5 },
        { dorsal: 8, cx: 33.4, cy: 42.5 },
        { dorsal: 11, cx: 43.8, cy: 14 },
        { dorsal: 9, cx: 45.5, cy: 50 },
        { dorsal: 7, cx: 43.8, cy: 86 },
      ];
  }
}

/**
 * Post-normalizes 9v9 AI matchup ("vs") scenarios so Team A (Azul) and Team B (Rojo)
 * strictly honor color-to-system assignment regardless of prompt order, enforce exactly
 * 9 players per side with canonical dorsals, compact longitudinal spacing, minimum >= 8
 * central forward separation, and vertical inversion (`y_B = 100 - y_A`) for Team B.
 */
export function normalizeNineVsNineDuelFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: ValidateTacticalFramesOptions
): AnimationFrame[] {
  if (!isNineVsNineDuelFrames(frames, options.pitchMode, options.tacticalPrompt)) {
    return validateTacticalFrames(frames, options);
  }

  const { teamA, teamB } = detectNineVsNineDuelSystemsFromPrompt(
    options.tacticalPrompt
  );
  const workingFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    pelotas: fg.pelotas.map((b) => ({ ...b })),
    flechas: fg.flechas.map((a) => ({ ...a })),
  }));

  const frame0 = workingFrames[0];
  if (!frame0) return workingFrames;

  const flipped = Boolean(options.isPitchFlipped);
  const existingIds = new Set<string>(
    workingFrames.flatMap((fg) => fg.jugadores.map((p) => p.id))
  );

  for (const team of ['A', 'B'] as const) {
    const team0 = frame0.jugadores.filter(
      (p) => p.equipo === team && p.rolEntidad !== 'staff'
    );
    const system = team === 'A' ? teamA : teamB;
    const attackingLeft = team === 'A' ? flipped : !flipped;
    const xBounds = attackingLeft
      ? { minX: 52, maxX: 95 }
      : { minX: 5, maxX: 48 };

    const canonicalSlots = resolveCanonicalNineVsNineDuelLayout(system);
    const slotByDorsal = new Map<number, CanonicalDuelSlot>(
      canonicalSlots.map((slot) => [slot.dorsal, slot])
    );

    const assignedIds = new Set<string>();
    const usedSlots = new Set<number>();
    const playerSlotMap = new Map<string, CanonicalDuelSlot>();

    const toTargetCoords = (slot: CanonicalDuelSlot) => ({
      targetX: clampCoordinate(
        attackingLeft ? 100 - slot.cx : slot.cx,
        xBounds.minX,
        xBounds.maxX
      ),
      targetY: clampCoordinate(
        attackingLeft ? 100 - slot.cy : slot.cy,
        4,
        96
      ),
    });

    // Pass 1: match exact dorsals present in Frame 0
    for (const player of team0) {
      const slot = slotByDorsal.get(player.dorsal);
      if (slot && !usedSlots.has(slot.dorsal)) {
        usedSlots.add(slot.dorsal);
        assignedIds.add(player.id);
        playerSlotMap.set(player.id, slot);
      }
    }

    // Pass 2: reassign remaining existing players (up to 9 total) to remaining slots
    const remainingSlots = canonicalSlots.filter((s) => !usedSlots.has(s.dorsal));
    for (const player of team0) {
      if (assignedIds.has(player.id)) continue;
      const nextSlot = remainingSlots.shift();
      if (!nextSlot) break;
      usedSlots.add(nextSlot.dorsal);
      assignedIds.add(player.id);
      playerSlotMap.set(player.id, nextSlot);
    }

    // Remove excess non-staff players of this team across all frames (strict 9-player cap)
    for (const fg of workingFrames) {
      fg.jugadores = fg.jugadores.filter(
        (p) => p.equipo !== team || p.rolEntidad === 'staff' || assignedIds.has(p.id)
      );
    }

    // Apply target coordinates and exact dorsals across all frames
    for (const player of team0) {
      const slot = playerSlotMap.get(player.id);
      if (!slot) continue;

      const { targetX, targetY } = toTargetCoords(slot);
      const dx = targetX - player.x;
      const dy = targetY - player.y;
      const cleanName = sanitizeAiPlayerName(player.nombre, team, slot.dorsal);

      player.dorsal = slot.dorsal;
      player.nombre = cleanName;
      player.x = targetX;
      player.y = targetY;

      for (let i = 1; i < workingFrames.length; i++) {
        const fp = workingFrames[i].jugadores.find((p) => p.id === player.id);
        if (fp) {
          fp.dorsal = slot.dorsal;
          fp.nombre = cleanName;
          fp.x = clampCoordinate(fp.x + dx, 4, 96);
          fp.y = clampCoordinate(fp.y + dy, 4, 96);
        } else {
          workingFrames[i].jugadores.push({
            id: player.id,
            dorsal: slot.dorsal,
            nombre: cleanName,
            equipo: team,
            x: targetX,
            y: targetY,
          });
        }
      }
    }

    // Pass 3: if team had fewer than 9 players, synthesize missing canonical slots in all frames
    for (const missingSlot of remainingSlots) {
      let candidateId = `${team}${missingSlot.dorsal}`;
      let suffix = 1;
      while (existingIds.has(candidateId)) {
        candidateId = `${team}-f9-${missingSlot.dorsal}-${suffix++}`;
      }
      existingIds.add(candidateId);

      const { targetX, targetY } = toTargetCoords(missingSlot);
      const cleanName = sanitizeAiPlayerName(undefined, team, missingSlot.dorsal);
      for (const fg of workingFrames) {
        fg.jugadores.push({
          id: candidateId,
          dorsal: missingSlot.dorsal,
          nombre: cleanName,
          equipo: team,
          x: targetX,
          y: targetY,
        });
      }
    }
  }

  reanchorBallsAndPassesOnFrames(frames, workingFrames);
  return workingFrames;
}

/* -------------------------------------------------------------------------- */
/* 11vs10 / "sin arquero" detection & Pass/Ball Re-Anchoring                  */
/* -------------------------------------------------------------------------- */

/**
 * Detects if the prompt requests an asymmetric match without a goalkeeper for one team
 * (e.g. "11vs10", "10vs11", "sin arquero", "equipo rojo sin arquero").
 */
export function detectTeamWithoutGoalkeeper(
  promptText?: string,
  frames?: ReadonlyArray<AnimationFrame>
): TeamId | null {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return null;

  const duelSplit = raw.match(/^(.*?)\b(?:vs\.?|contra|frente\s+a|ante)\b(.*)$/is);
  const isReversedOrder = Boolean(
    duelSplit &&
      ((ELEVEN_RED_TEAM_HINT_REGEX.test(duelSplit[1] || '') &&
        !ELEVEN_BLUE_TEAM_HINT_REGEX.test(duelSplit[1] || '')) ||
        (ELEVEN_BLUE_TEAM_HINT_REGEX.test(duelSplit[2] || '') &&
          !ELEVEN_RED_TEAM_HINT_REGEX.test(duelSplit[2] || '')))
  );

  // 1. Explicit "sin arquero" / "sin portero" / "sin guardameta"
  if (/\bsin\s+(?:arquero|portero|guardameta|golero)\b/.test(raw)) {
    const clauses = raw
      .split(/[,.;:\n]+|\b(?:vs\.?|contra|frente\s+a|ante)\b|\s+(?:y|e)\s+/)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      if (!/\bsin\s+(?:arquero|portero|guardameta|golero)\b/.test(clause)) continue;
      const hasBlue = ELEVEN_BLUE_TEAM_HINT_REGEX.test(clause);
      const hasRed =
        ELEVEN_RED_TEAM_HINT_REGEX.test(clause) ||
        (!hasBlue && ELEVEN_RIVAL_TEAM_HINT_REGEX.test(clause));
      if (hasBlue && !hasRed) return 'A';
      if (hasRed && !hasBlue) return 'B';
    }
    const f0 = frames?.[0];
    if (f0) {
      const hasGkA = f0.jugadores.some((p) => p.equipo === 'A' && p.dorsal === 1);
      const hasGkB = f0.jugadores.some((p) => p.equipo === 'B' && p.dorsal === 1);
      if (hasGkA && !hasGkB) return 'B';
      if (hasGkB && !hasGkA) return 'A';
    }
    return isReversedOrder ? 'A' : 'B';
  }

  // 2. Numeric asymmetry: 11vs10 / 9vs8 vs 10vs11 / 8vs9
  const leftMore = /(?<!\d)(?:11\s*(?:v|vs\.?|contra)\s*10|9\s*(?:v|vs\.?|contra)\s*8)(?!\d)/.test(
    raw
  );
  if (leftMore) {
    return isReversedOrder ? 'A' : 'B';
  }
  const rightMore = /(?<!\d)(?:10\s*(?:v|vs\.?|contra)\s*11|8\s*(?:v|vs\.?|contra)\s*9)(?!\d)/.test(
    raw
  );
  if (rightMore) {
    return isReversedOrder ? 'B' : 'A';
  }

  return null;
}

function stripGoalkeeperFromTeam(workingFrames: AnimationFrame[], team: TeamId): void {
  for (const fg of workingFrames) {
    fg.jugadores = fg.jugadores.filter(
      (p) => !(p.equipo === team && p.dorsal === 1 && p.rolEntidad !== 'staff')
    );
  }
}

/**
 * Re-anchors every ball and every pass arrow (`pase` / `curva_flecha`) onto the exact
 * normalized/mirrored/rescaled player coordinates across all frames (Paso 1..N), ensuring
 * each pass connects a passer to a teammate of the SAME team.
 */
export function reanchorBallsAndPassesOnFrames(
  originalFrames: ReadonlyArray<AnimationFrame>,
  normalizedFrames: AnimationFrame[]
): void {
  const count = Math.min(originalFrames.length, normalizedFrames.length);
  for (let k = 0; k < count; k++) {
    const orig = originalFrames[k];
    const norm = normalizedFrames[k];
    const normById = new Map<string, PitchPlayer>(
      norm.jugadores.filter((p) => p.rolEntidad !== 'staff').map((p) => [p.id, p])
    );
    const origActive = orig.jugadores.filter(
      (p) => p.rolEntidad !== 'staff' && normById.has(p.id)
    );
    if (origActive.length === 0) continue;

    const findNearestOrig = (
      x: number,
      y: number,
      predicate?: (p: PitchPlayer) => boolean
    ): PitchPlayer | null => {
      let best: PitchPlayer | null = null;
      let bestDist = Infinity;
      for (const p of origActive) {
        if (predicate && !predicate(p)) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < bestDist) {
          bestDist = d;
          best = p;
        }
      }
      return best;
    };

    // 1. Re-anchor balls to the normalized coordinates of the original nearest holder
    norm.pelotas = orig.pelotas.map((b) => {
      const origHolder = findNearestOrig(b.x, b.y);
      const normHolder = origHolder ? normById.get(origHolder.id) : undefined;
      if (!normHolder) return { ...b };
      return {
        ...b,
        x: Number(normHolder.x.toFixed(2)),
        y: Number(normHolder.y.toFixed(2)),
      };
    });

    // 2. Re-anchor pass arrows (same-team passer -> receiver) and shift movement arrows
    norm.flechas = orig.flechas
      .map((arr) => {
        if (arr.tipo === 'pase' || arr.tipo === 'curva_flecha') {
          const origPasser = findNearestOrig(arr.x1, arr.y1);
          if (!origPasser) return { ...arr };
          const origReceiver = findNearestOrig(
            arr.x2,
            arr.y2,
            (p) => p.equipo === origPasser.equipo && p.id !== origPasser.id
          );
          const normPasser = normById.get(origPasser.id);
          const normReceiver = origReceiver ? normById.get(origReceiver.id) : undefined;
          if (!origReceiver || !normPasser || !normReceiver) return { ...arr };
          const hasCtrl =
            arr.tipo === 'curva_flecha' &&
            typeof arr.cx === 'number' &&
            Number.isFinite(arr.cx) &&
            typeof arr.cy === 'number' &&
            Number.isFinite(arr.cy);
          const ctrlDx =
            ((normPasser.x - origPasser.x) + (normReceiver.x - origReceiver.x)) / 2;
          const ctrlDy =
            ((normPasser.y - origPasser.y) + (normReceiver.y - origReceiver.y)) / 2;
          return {
            ...arr,
            x1: Number(normPasser.x.toFixed(2)),
            y1: Number(normPasser.y.toFixed(2)),
            x2: Number(normReceiver.x.toFixed(2)),
            y2: Number(normReceiver.y.toFixed(2)),
            ...(hasCtrl
              ? {
                  cx: clampCoordinate(arr.cx! + ctrlDx, 0, 100),
                  cy: clampCoordinate(arr.cy! + ctrlDy, 0, 100),
                }
              : {}),
          };
        }

        // Movement / other tactical arrows: apply the mover's displacement delta
        const origMover = findNearestOrig(arr.x1, arr.y1);
        const normMover = origMover ? normById.get(origMover.id) : undefined;
        if (!origMover || !normMover) return { ...arr };
        const dx = normMover.x - origMover.x;
        const dy = normMover.y - origMover.y;
        return {
          ...arr,
          x1: clampCoordinate(arr.x1 + dx, 4, 96),
          y1: clampCoordinate(arr.y1 + dy, 4, 96),
          x2: clampCoordinate(arr.x2 + dx, 4, 96),
          y2: clampCoordinate(arr.y2 + dy, 4, 96),
        };
      })
      .filter((arr) => Math.hypot(arr.x2 - arr.x1, arr.y2 - arr.y1) >= 1.2);

    // 3. Keep primary ball anchored on the primary pass origin when a pass is drawn
    const firstPass = norm.flechas.find(
      (a) => a.tipo === 'pase' || a.tipo === 'curva_flecha'
    );
    if (firstPass && norm.pelotas.length > 0) {
      norm.pelotas[0] = {
        ...norm.pelotas[0],
        x: firstPass.x1,
        y: firstPass.y1,
      };
    }
  }
}


/* -------------------------------------------------------------------------- */
/* Media Cancha: reescalado proporcional con plantel completo (11v11 / 9v9)   */
/* -------------------------------------------------------------------------- */

export type HalfSquadFormat = 'eleven' | 'nine';

/**
 * Detects a full-squad formation duel on Media Cancha (11v11 or 9v9) that must be
 * compressed into the visible half without dropping any player.
 */
export function resolveHalfPitchSquadFormat(
  frames: ReadonlyArray<AnimationFrame>,
  pitchMode: PitchMode,
  tacticalPrompt?: string
): HalfSquadFormat | null {
  if (pitchMode !== 'media' && pitchMode !== 'media_carriles') return null;
  const frame0 = frames[0];
  if (!frame0) return null;

  let countA = 0;
  let countB = 0;
  for (const player of frame0.jugadores) {
    if (player.rolEntidad === 'staff') continue;
    if (player.equipo === 'A') countA++;
    else if (player.equipo === 'B') countB++;
  }
  if (countA < 9 || countB < 9) return null;

  const duel = detectDuelTeamIntentsFromPrompt(tacticalPrompt);
  if (!duel.hasExplicitDuel) return null;

  if (countA >= 10 && countB >= 10) {
    return duel.teamA.structure !== 'generic' || duel.teamB.structure !== 'generic'
      ? 'eleven'
      : null;
  }
  return resolveF9StructureKindFromCode(tacticalPrompt) !== null ? 'nine' : null;
}

/**
 * Longitudinal depth tables (% of the visible half measured from the goal line) keyed by the
 * canonical full-pitch depth `cx` of each slot (longitudinal factor 0.5 over the active half).
 * - Defending / build-out team: GK in the small box, CBs at the box edge, pivot ahead of the
 *   area, wingers / #9 fixing near the halfway line.
 * - Pressing team: forwards pressing CBs / pivot in the area zone, advanced back line around midfield.
 */
const HALF_DEPTH_DEFENDING: ReadonlyArray<readonly [number, number]> = [
  [8, 6],
  [23, 30],
  [34, 42],
  [36, 50],
  [40, 65],
  [45.5, 88],
  [47, 92],
];

const HALF_DEPTH_PRESSING: ReadonlyArray<readonly [number, number]> = [
  [8, 95],
  [23, 86],
  [34, 62],
  [36, 58],
  [40, 48],
  [45.5, 37],
  [47, 34],
];

function interpolateHalfDepth(
  table: ReadonlyArray<readonly [number, number]>,
  cx: number
): number {
  const first = table[0];
  const last = table[table.length - 1];
  let value = last[1];

  if (cx <= first[0]) {
    const next = table[1];
    value = first[1] + ((cx - first[0]) * (next[1] - first[1])) / (next[0] - first[0]);
  } else if (cx >= last[0]) {
    const prev = table[table.length - 2];
    value = last[1] + ((cx - last[0]) * (last[1] - prev[1])) / (last[0] - prev[0]);
  } else {
    for (let i = 0; i < table.length - 1; i++) {
      const a = table[i];
      const b = table[i + 1];
      if (cx >= a[0] && cx <= b[0]) {
        value = a[1] + ((cx - a[0]) * (b[1] - a[1])) / (b[0] - a[0]);
        break;
      }
    }
  }
  return Math.max(3, Math.min(97, value));
}

const HALF_MIN_PLAYER_DISTANCE = 6.2;

function separateOverlappingPlayers(
  players: PitchPlayer[],
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
): void {
  const clampPlayer = (p: PitchPlayer) => {
    p.x = Math.max(bounds.minX, Math.min(bounds.maxX, p.x));
    p.y = Math.max(bounds.minY, Math.min(bounds.maxY, p.y));
  };

  for (let iter = 0; iter < 240; iter++) {
    let moved = false;
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i];
        const b = players[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= HALF_MIN_PLAYER_DISTANCE) continue;
        if (dist < 0.01) {
          dx = 0;
          dy = 1;
          dist = 1;
        }
        const push = HALF_MIN_PLAYER_DISTANCE - dist + 0.05;
        const aFixed = a.dorsal === 1;
        const bFixed = b.dorsal === 1;
        const wa = aFixed ? (bFixed ? 0.5 : 0) : bFixed ? 1 : 0.5;
        const wb = 1 - wa;
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * push * wa;
        a.y -= ny * push * wa;
        b.x += nx * push * wb;
        b.y += ny * push * wb;
        clampPlayer(a);
        clampPlayer(b);
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (const p of players) {
    p.x = Number(p.x.toFixed(2));
    p.y = Number(p.y.toFixed(2));
  }
}

/**
 * Media Cancha duel normalizer (11v11 and 9v9): keeps the FULL squad of both teams
 * (never drops goalkeepers or defenders), compresses the longitudinal axis (factor 0.5)
 * inside the visible half respecting the active goal side, and spreads the squads so no
 * tokens overlap in any frame.
 */
export function normalizeHalfPitchDuelFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: ValidateTacticalFramesOptions
): AnimationFrame[] {
  const surface = options.halfSurface;
  const format = surface
    ? resolveHalfPitchSquadFormat(frames, options.pitchMode, options.tacticalPrompt)
    : null;
  if (!surface || !format) {
    return validateTacticalFrames(frames, options);
  }

  const workingFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    pelotas: fg.pelotas.map((b) => ({ ...b })),
    flechas: fg.flechas.map((a) => ({ ...a })),
  }));
  const frame0 = workingFrames[0];
  if (!frame0) return workingFrames;

  const teamWithoutGk = detectTeamWithoutGoalkeeper(options.tacticalPrompt, workingFrames);
  if (teamWithoutGk) {
    stripGoalkeeperFromTeam(workingFrames, teamWithoutGk);
  }

  const bounds = {
    minX: surface.minX,
    maxX: surface.maxX,
    minY: Math.max(4, surface.minY),
    maxY: Math.min(96, surface.maxY),
  };
  const goalOnRight = surface.goalLineX > 50;
  const farX = goalOnRight ? surface.minX : surface.maxX;

  const gkDistance = (team: TeamId): number => {
    const gk = frame0.jugadores.find(
      (p) => p.equipo === team && p.dorsal === 1 && p.rolEntidad !== 'staff'
    );
    return gk ? Math.abs(gk.x - surface.goalLineX) : Infinity;
  };

  // Resolve build-out team (starting from the visible goal) from prompt intent + teamWithoutGk
  let defendingTeam: TeamId | null =
    teamWithoutGk === 'B' ? 'A' : teamWithoutGk === 'A' ? 'B' : null;
  if (!defendingTeam) {
    const normPrompt = (options.tacticalPrompt || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const buildOutRegex = /\b(?:salida|iniciacion|inicia|saca|construccion)\b/;
    const pressingRegex = /\b(?:presion|presiona|bloque\s+alto)\b/;
    const clauses = normPrompt
      .split(/[,.;:\n]+|\b(?:vs\.?|contra|frente\s+a|ante)\b/)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      const hasBlue = ELEVEN_BLUE_TEAM_HINT_REGEX.test(clause);
      const hasRed =
        ELEVEN_RED_TEAM_HINT_REGEX.test(clause) ||
        (!hasBlue && ELEVEN_RIVAL_TEAM_HINT_REGEX.test(clause));
      if (buildOutRegex.test(clause)) {
        if (hasRed && !hasBlue) {
          defendingTeam = 'B';
          break;
        }
        if (hasBlue && !hasRed) {
          defendingTeam = 'A';
          break;
        }
      }
      if (pressingRegex.test(clause)) {
        if (hasBlue && !hasRed) {
          defendingTeam = 'B';
          break;
        }
        if (hasRed && !hasBlue) {
          defendingTeam = 'A';
          break;
        }
      }
    }
    if (!defendingTeam && buildOutRegex.test(normPrompt)) {
      defendingTeam = 'A';
    }
  }
  if (!defendingTeam) {
    defendingTeam = gkDistance('B') < gkDistance('A') ? 'B' : 'A';
  }

  const intents = detectDuelTeamIntentsFromPrompt(options.tacticalPrompt);
  const nineSystems = detectNineVsNineDuelSystemsFromPrompt(options.tacticalPrompt);
  const existingIds = new Set<string>(
    workingFrames.flatMap((fg) => fg.jugadores.map((p) => p.id))
  );

  for (const team of ['A', 'B'] as const) {
    const team0 = frame0.jugadores.filter(
      (p) => p.equipo === team && p.rolEntidad !== 'staff'
    );
    const isDefending = team === defendingTeam;
    const table = isDefending ? HALF_DEPTH_DEFENDING : HALF_DEPTH_PRESSING;
    // Defending team attacks away from the goal it protects; pressing team attacks toward it
    const attacksRight = isDefending === !goalOnRight;

    const baseCanonicalSlots: CanonicalDuelSlot[] =
      format === 'eleven'
        ? resolveCanonicalDuelLayout(team === 'A' ? intents.teamA : intents.teamB)
        : resolveCanonicalNineVsNineDuelLayout(
            team === 'A' ? nineSystems.teamA : nineSystems.teamB
          );
    const canonicalSlots =
      teamWithoutGk === team
        ? baseCanonicalSlots.filter((slot) => slot.dorsal !== 1)
        : baseCanonicalSlots;
    const slotByDorsal = new Map<number, CanonicalDuelSlot>(
      canonicalSlots.map((slot) => [slot.dorsal, slot])
    );

    const toTarget = (slot: CanonicalDuelSlot) => {
      const depth = interpolateHalfDepth(table, slot.cx);
      const x = surface.goalLineX + ((farX - surface.goalLineX) * depth) / 100;
      let y = attacksRight ? slot.cy : 100 - slot.cy;
      // Build-out center-backs open to the penalty box vertices on Media Cancha
      if (isDefending && format === 'eleven' && (slot.dorsal === 2 || slot.dorsal === 6)) {
        const isRightCb = slot.dorsal === 2;
        y = attacksRight ? (isRightCb ? 68 : 32) : isRightCb ? 32 : 68;
      }
      // Pressing wingers close the passing lanes to the opponent's fullbacks (inside lanes)
      if (!isDefending && (slot.dorsal === 7 || slot.dorsal === 11) && Math.abs(y - 50) > 30) {
        y = 50 + Math.sign(y - 50) * 24;
      }
      return {
        targetX: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
        targetY: Math.max(bounds.minY, Math.min(bounds.maxY, y)),
      };
    };

    const assignedIds = new Set<string>();
    const usedSlots = new Set<number>();
    const slotOfPlayer = new Map<string, CanonicalDuelSlot>();

    for (const player of team0) {
      const slot = slotByDorsal.get(player.dorsal);
      if (slot && !usedSlots.has(slot.dorsal)) {
        usedSlots.add(slot.dorsal);
        assignedIds.add(player.id);
        slotOfPlayer.set(player.id, slot);
      }
    }
    const remainingSlots = canonicalSlots.filter((s) => !usedSlots.has(s.dorsal));
    for (const player of team0) {
      if (assignedIds.has(player.id)) continue;
      const nextSlot = remainingSlots.shift();
      if (!nextSlot) break;
      usedSlots.add(nextSlot.dorsal);
      assignedIds.add(player.id);
      slotOfPlayer.set(player.id, nextSlot);
    }

    for (const player of team0) {
      const slot = slotOfPlayer.get(player.id);
      if (!slot) continue;
      const { targetX, targetY } = toTarget(slot);
      const dx = targetX - player.x;
      const dy = targetY - player.y;
      const cleanName = sanitizeAiPlayerName(player.nombre, team, slot.dorsal);

      player.dorsal = slot.dorsal;
      player.nombre = cleanName;
      player.x = targetX;
      player.y = targetY;

      for (let i = 1; i < workingFrames.length; i++) {
        const fp = workingFrames[i].jugadores.find((p) => p.id === player.id);
        if (fp) {
          fp.dorsal = slot.dorsal;
          fp.nombre = cleanName;
          fp.x = Math.max(bounds.minX, Math.min(bounds.maxX, fp.x + dx));
          fp.y = Math.max(bounds.minY, Math.min(bounds.maxY, fp.y + dy));
        }
      }
    }

    // Complete squad: synthesize any missing canonical slot (never drop GK or defenders)
    for (const missingSlot of remainingSlots) {
      let candidateId = `${team}${missingSlot.dorsal}`;
      let suffix = 1;
      while (existingIds.has(candidateId)) {
        candidateId = `${team}-half-${missingSlot.dorsal}-${suffix++}`;
      }
      existingIds.add(candidateId);
      const { targetX, targetY } = toTarget(missingSlot);
      const cleanName = sanitizeAiPlayerName(undefined, team, missingSlot.dorsal);
      for (const fg of workingFrames) {
        fg.jugadores.push({
          id: candidateId,
          dorsal: missingSlot.dorsal,
          nombre: cleanName,
          equipo: team,
          x: targetX,
          y: targetY,
        });
      }
    }
  }

  // Guarantee no overlapping tokens in every frame (Paso 1..N) and keep everything inside the half
  for (const fg of workingFrames) {
    const active = fg.jugadores.filter((p) => p.rolEntidad !== 'staff');
    separateOverlappingPlayers(active, bounds);
  }

  reanchorBallsAndPassesOnFrames(frames, workingFrames);
  return workingFrames;
}

/* -------------------------------------------------------------------------- */
/* Universal Polygon Spatial Geometry & Strict Additive Variant Inheritance   */
/* -------------------------------------------------------------------------- */

export interface PolygonPoint {
  x: number;
  y: number;
}

export interface PolygonEdge {
  a: PolygonPoint;
  b: PolygonPoint;
  mid: PolygonPoint;
  len: number;
  tangent: PolygonPoint;
  outwardNormal: PolygonPoint;
}

export interface SpatialBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SpatialPlacementDirectives {
  wantsOnVertices: boolean;
  wantsBetweenVertices: boolean;
  wantsInside: boolean;
  wantsAllPlayersInside: boolean;
  wantsOutside: boolean;
  wantsExteriorEdgeMidpoints: boolean;
  wantsExteriorAmplitude: boolean;
  preferredSides: Array<'top' | 'bottom' | 'left' | 'right'>;
}

export function getPolygonCentroid(poly: ReadonlyArray<PolygonPoint>): PolygonPoint {
  const n = poly.length;
  if (n === 0) return { x: 50, y: 50 };
  if (n < 3) {
    const sx = poly.reduce((acc, p) => acc + p.x, 0);
    const sy = poly.reduce((acc, p) => acc + p.y, 0);
    return { x: sx / n, y: sy / n };
  }
  let signedArea2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    signedArea2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (Math.abs(signedArea2) < 1e-5) {
    const sx = poly.reduce((acc, p) => acc + p.x, 0);
    const sy = poly.reduce((acc, p) => acc + p.y, 0);
    return { x: sx / n, y: sy / n };
  }
  return {
    x: cx / (3 * signedArea2),
    y: cy / (3 * signedArea2),
  };
}

export function orderPolygonVerticesCCW(points: ReadonlyArray<PolygonPoint>): PolygonPoint[] {
  const unique: PolygonPoint[] = [];
  for (const pt of points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (unique.some((u) => Math.hypot(u.x - pt.x, u.y - pt.y) < 0.8)) continue;
    unique.push({ x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) });
  }
  if (unique.length < 3) return unique;
  const meanX = unique.reduce((s, p) => s + p.x, 0) / unique.length;
  const meanY = unique.reduce((s, p) => s + p.y, 0) / unique.length;
  return unique
    .slice()
    .sort((a, b) => Math.atan2(a.y - meanY, a.x - meanX) - Math.atan2(b.y - meanY, b.x - meanX));
}

export function distancePointToSegment(
  pt: PolygonPoint,
  a: PolygonPoint,
  b: PolygonPoint
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + dx * t), pt.y - (a.y + dy * t));
}

export function isPointInPolygon(
  pt: PolygonPoint,
  poly: ReadonlyArray<PolygonPoint>
): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function distanceToPolygonBoundary(
  pt: PolygonPoint,
  poly: ReadonlyArray<PolygonPoint>
): number {
  if (poly.length < 2) return Infinity;
  let minD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = distancePointToSegment(pt, poly[i], poly[(i + 1) % poly.length]);
    if (d < minD) minD = d;
  }
  return minD;
}

export function getPolygonInradius(poly: ReadonlyArray<PolygonPoint>): number {
  if (poly.length < 3) return 0;
  const centroid = getPolygonCentroid(poly);
  return distanceToPolygonBoundary(centroid, poly);
}

export function getPolygonEdges(poly: ReadonlyArray<PolygonPoint>): PolygonEdge[] {
  const n = poly.length;
  if (n < 3) return [];
  const centroid = getPolygonCentroid(poly);
  const edges: PolygonEdge[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const tangent = len > 1e-6 ? { x: dx / len, y: dy / len } : { x: 1, y: 0 };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let nx = -tangent.y;
    let ny = tangent.x;
    if (nx * (mid.x - centroid.x) + ny * (mid.y - centroid.y) < 0) {
      nx = -nx;
      ny = -ny;
    }
    edges.push({
      a,
      b,
      mid,
      len,
      tangent,
      outwardNormal: { x: nx, y: ny },
    });
  }
  return edges;
}

export function extractReferencePolygon(
  equipment?: ReadonlyArray<{ tipo: string; x: number; y: number }>,
  zones?: ReadonlyArray<Pick<PitchZone, 'forma' | 'x' | 'y' | 'width' | 'height' | 'points'> | GeminiZone>
): PolygonPoint[] {
  const safeZones = Array.isArray(zones) ? zones : [];
  const cones = (Array.isArray(equipment) ? equipment : []).filter(
    (e) => (e.tipo === 'cono' || e.tipo === 'plato') && Number.isFinite(e.x) && Number.isFinite(e.y)
  );

  if (cones.length >= 3 && cones.length <= 12 && safeZones.length <= 1) {
    const ordered = orderPolygonVerticesCCW(cones);
    if (ordered.length >= 3 && getPolygonInradius(ordered) >= 2.5) {
      return ordered;
    }
  }

  for (const z of safeZones) {
    if (!z) continue;
    if (z.forma === 'polygon' && Array.isArray(z.points) && z.points.length >= 3) {
      const ordered = orderPolygonVerticesCCW(z.points);
      if (ordered.length >= 3 && getPolygonInradius(ordered) >= 2.5) {
        return ordered;
      }
    }
    if (
      typeof z.x === 'number' &&
      typeof z.y === 'number' &&
      typeof z.width === 'number' &&
      typeof z.height === 'number' &&
      z.width >= 6 &&
      z.height >= 6
    ) {
      if (z.forma === 'triangle') {
        return orderPolygonVerticesCCW([
          { x: z.x + z.width / 2, y: z.y },
          { x: z.x + z.width, y: z.y + z.height },
          { x: z.x, y: z.y + z.height },
        ]);
      }
      if (z.forma === 'ellipse') {
        const cx = z.x + z.width / 2;
        const cy = z.y + z.height / 2;
        const rx = z.width / 2;
        const ry = z.height / 2;
        return Array.from({ length: 12 }, (_, k) => {
          const ang = (2 * Math.PI * k) / 12;
          return {
            x: Number((cx + Math.cos(ang) * rx).toFixed(2)),
            y: Number((cy + Math.sin(ang) * ry).toFixed(2)),
          };
        });
      }
      return orderPolygonVerticesCCW([
        { x: z.x, y: z.y },
        { x: z.x + z.width, y: z.y },
        { x: z.x + z.width, y: z.y + z.height },
        { x: z.x, y: z.y + z.height },
      ]);
    }
  }

  if (cones.length >= 3) {
    const ordered = orderPolygonVerticesCCW(cones);
    if (ordered.length >= 3 && getPolygonInradius(ordered) >= 2.5) {
      return ordered;
    }
  }
  return [];
}

/**
 * Projects any point strictly INSIDE `poly` with at least `effectiveMargin` clearance from every edge.
 */
export function projectPointStrictlyInsidePolygon(
  pt: PolygonPoint,
  poly: ReadonlyArray<PolygonPoint>,
  minEdgeMargin = 2.6
): PolygonPoint {
  if (poly.length < 3) return { x: clampCoordinate(pt.x, 4, 96), y: clampCoordinate(pt.y, 4, 96) };
  const centroid = getPolygonCentroid(poly);
  const inradius = getPolygonInradius(poly);
  const effectiveMargin = Math.min(minEdgeMargin, Math.max(0.8, inradius * 0.42));

  if (isPointInPolygon(pt, poly) && distanceToPolygonBoundary(pt, poly) >= effectiveMargin) {
    return { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) };
  }

  let lo = 0;
  let hi = 1;
  let best: PolygonPoint = centroid;
  for (let step = 0; step < 18; step++) {
    const mid = (lo + hi) / 2;
    const cand = {
      x: centroid.x + (pt.x - centroid.x) * mid,
      y: centroid.y + (pt.y - centroid.y) * mid,
    };
    if (isPointInPolygon(cand, poly) && distanceToPolygonBoundary(cand, poly) >= effectiveMargin) {
      best = cand;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return { x: Number(best.x.toFixed(2)), y: Number(best.y.toFixed(2)) };
}

/**
 * Separates interior tokens strictly inside `poly` so none overlap each other, perimeter
 * players, or the polygon boundary.
 */
export function resolveInteriorPolygonPositions(
  interiorIds: ReadonlyArray<string>,
  positions: Map<string, PolygonPoint>,
  poly: ReadonlyArray<PolygonPoint>,
  fixedObstacles: ReadonlyArray<PolygonPoint>,
  minSep = MIN_PLAYER_SEPARATION,
  minEdgeMargin = 2.6
): void {
  if (interiorIds.length === 0 || poly.length < 3) return;
  const centroid = getPolygonCentroid(poly);
  const inradius = getPolygonInradius(poly);
  const effectiveMargin = Math.min(minEdgeMargin, Math.max(0.8, inradius * 0.36));

  for (const id of interiorIds) {
    const cur = positions.get(id) ?? centroid;
    positions.set(id, projectPointStrictlyInsidePolygon(cur, poly, effectiveMargin));
  }

  const effectiveSep = Math.min(
    minSep,
    interiorIds.length <= 1 ? minSep : Math.max(4.6, inradius * 0.85)
  );

  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < interiorIds.length; i++) {
      const idA = interiorIds[i];
      const a = positions.get(idA);
      if (!a) continue;

      for (let j = i + 1; j < interiorIds.length; j++) {
        const idB = interiorIds[j];
        const b = positions.get(idB);
        if (!b) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= effectiveSep) continue;
        if (d < 0.05) {
          const ang = (i * 2.1 + j * 1.3 + iter * 0.4) % (Math.PI * 2);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        }
        const push = (effectiveSep - d) * 0.56;
        const nx = dx / d;
        const ny = dy / d;
        positions.set(
          idA,
          projectPointStrictlyInsidePolygon(
            { x: a.x - nx * push, y: a.y - ny * push },
            poly,
            effectiveMargin
          )
        );
        positions.set(
          idB,
          projectPointStrictlyInsidePolygon(
            { x: b.x + nx * push, y: b.y + ny * push },
            poly,
            effectiveMargin
          )
        );
        moved = true;
      }

      const curA = positions.get(idA)!;
      for (const obs of fixedObstacles) {
        let dx = curA.x - obs.x;
        let dy = curA.y - obs.y;
        let d = Math.hypot(dx, dy);
        if (d >= effectiveSep) continue;
        if (d < 0.05) {
          dx = centroid.x - obs.x || 1;
          dy = centroid.y - obs.y || 0;
          d = Math.hypot(dx, dy) || 1;
        }
        const push = (effectiveSep - d) * 0.72;
        positions.set(
          idA,
          projectPointStrictlyInsidePolygon(
            { x: curA.x + (dx / d) * push, y: curA.y + (dy / d) * push },
            poly,
            effectiveMargin
          )
        );
        moved = true;
      }
    }
    if (!moved) break;
  }

  for (let i = 0; i < interiorIds.length; i++) {
    const id = interiorIds[i];
    const cur = positions.get(id);
    if (!cur) continue;
    const others: PolygonPoint[] = [
      ...fixedObstacles,
      ...interiorIds
        .filter((oid) => oid !== id)
        .map((oid) => positions.get(oid))
        .filter((p): p is PolygonPoint => Boolean(p)),
    ];
    const curMinDist = others.reduce(
      (min, o) => Math.min(min, Math.hypot(cur.x - o.x, cur.y - o.y)),
      Infinity
    );
    if (curMinDist >= effectiveSep - 0.1) continue;

    let bestPt = cur;
    let bestScore = curMinDist;
    const xs = poly.map((p) => p.x);
    const ys = poly.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    for (let gx = 1; gx <= 9; gx++) {
      for (let gy = 1; gy <= 9; gy++) {
        const cand = {
          x: minX + ((maxX - minX) * gx) / 10,
          y: minY + ((maxY - minY) * gy) / 10,
        };
        if (
          !isPointInPolygon(cand, poly) ||
          distanceToPolygonBoundary(cand, poly) < effectiveMargin
        ) {
          continue;
        }
        const dMin = others.reduce(
          (min, o) => Math.min(min, Math.hypot(cand.x - o.x, cand.y - o.y)),
          Infinity
        );
        if (dMin > bestScore) {
          bestScore = dMin;
          bestPt = { x: Number(cand.x.toFixed(2)), y: Number(cand.y.toFixed(2)) };
        }
      }
    }
    positions.set(id, bestPt);
  }
}

export interface ExteriorEdgeMidpointSlot {
  x: number;
  y: number;
  pt: PolygonPoint;
  edgeMid: PolygonPoint;
  outwardNormal: PolygonPoint;
}

export const DEFENDER_BODY_BLOCK_PX = 23;
const EXTERIOR_CONE_CLEARANCE_PX = 38;
const EXTERIOR_GOAL_CENTER_CLEARANCE_PX = 62;
const EXTERIOR_GOAL_MOUTH_CLEARANCE_PX = 46;
const EXTERIOR_PLAYER_CLEARANCE_PX = 46;

function toViewPx(pt: PolygonPoint): { x: number; y: number } {
  return { x: pt.x * 10, y: pt.y * 6.5 };
}

export function distanceViewPx(a: PolygonPoint, b: PolygonPoint): number {
  return Math.hypot((a.x - b.x) * 10, (a.y - b.y) * 6.5);
}

/**
 * Checks whether a straight pass segment `from -> to` crosses directly over the body radius
 * of any defender (prohibited), while allowing clean filtered passes that travel through the
 * open gap BETWEEN two defenders (`distPx >= blockRadiusPx` from every defender).
 */
export function evaluatePassLineAgainstDefenders(
  from: PolygonPoint,
  to: PolygonPoint,
  defenders: ReadonlyArray<PolygonPoint>,
  blockRadiusPx = DEFENDER_BODY_BLOCK_PX
): { blocked: boolean; minDistPx: number; blockingCount: number } {
  if (defenders.length === 0) {
    return { blocked: false, minDistPx: Infinity, blockingCount: 0 };
  }
  const pA = toViewPx(from);
  const pB = toViewPx(to);
  const vx = pB.x - pA.x;
  const vy = pB.y - pA.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1) {
    return { blocked: false, minDistPx: Infinity, blockingCount: 0 };
  }

  let minDistPx = Infinity;
  let blockingCount = 0;
  for (const def of defenders) {
    const pD = toViewPx(def);
    const projT = ((pD.x - pA.x) * vx + (pD.y - pA.y) * vy) / lenSq;
    // Ignore defenders behind the passer or behind the receiver
    if (projT < 0.06 || projT > 0.94) continue;
    const cx = pA.x + vx * projT;
    const cy = pA.y + vy * projT;
    const dPx = Math.hypot(pD.x - cx, pD.y - cy);
    if (dPx < minDistPx) minDistPx = dPx;
    if (dPx < blockRadiusPx) blockingCount++;
  }

  return {
    blocked: blockingCount > 0,
    minDistPx,
    blockingCount,
  };
}

/**
 * Checks whether a candidate exterior point is clear of cones/platos and does not overlap
 * or block the open mouth of any movable goal (`arco`).
 */
export function isPointClearOfConesAndGoals(
  pt: PolygonPoint,
  equipment?: ReadonlyArray<Pick<PitchEquipment, 'tipo' | 'x' | 'y' | 'rotation'>>,
  polyVertices?: ReadonlyArray<PolygonPoint>
): boolean {
  const ptPx = toViewPx(pt);

  if (polyVertices && polyVertices.length >= 3) {
    for (const v of polyVertices) {
      if (distanceViewPx(pt, v) < EXTERIOR_CONE_CLEARANCE_PX) {
        return false;
      }
    }
  }

  if (!equipment || equipment.length === 0) return true;

  for (const eq of equipment) {
    if (eq.tipo === 'cono' || eq.tipo === 'plato') {
      if (distanceViewPx(pt, eq) < EXTERIOR_CONE_CLEARANCE_PX) {
        return false;
      }
    } else if (eq.tipo === 'arco') {
      const gPx = toViewPx(eq);
      if (Math.hypot(ptPx.x - gPx.x, ptPx.y - gPx.y) < EXTERIOR_GOAL_CENTER_CLEARANCE_PX) {
        return false;
      }
      // Open mouth faces (-sin(rot), cos(rot)) in PitchSVG viewBox space
      const rad = ((eq.rotation ?? 0) * Math.PI) / 180;
      const mouthX = gPx.x - Math.sin(rad) * 34;
      const mouthY = gPx.y + Math.cos(rad) * 34;
      if (Math.hypot(ptPx.x - mouthX, ptPx.y - mouthY) < EXTERIOR_GOAL_MOUTH_CLEARANCE_PX) {
        return false;
      }
    }
  }
  return true;
}

export interface NearestEdgeInfo {
  edgeIndex: number;
  edge: PolygonEdge;
  projT: number;
  outwardDist: number;
  projectedOnEdge: PolygonPoint;
}

/**
 * Finds the polygon edge closest to `pt` along with its parametric position `projT` (0..1)
 * between vertices `A` and `B` and signed distance along the edge's outward normal.
 */
export function findNearestPolygonEdge(
  pt: PolygonPoint,
  poly: ReadonlyArray<PolygonPoint>
): NearestEdgeInfo | null {
  const edges = getPolygonEdges(poly);
  if (edges.length === 0) return null;

  let best: NearestEdgeInfo | null = null;
  let bestDist = Infinity;

  edges.forEach((edge, edgeIndex) => {
    const dx = edge.b.x - edge.a.x;
    const dy = edge.b.y - edge.a.y;
    const lenSq = dx * dx + dy * dy;
    const rawT = lenSq > 1e-8 ? ((pt.x - edge.a.x) * dx + (pt.y - edge.a.y) * dy) / lenSq : 0.5;
    const projT = Math.max(0, Math.min(1, rawT));
    const projectedOnEdge = {
      x: edge.a.x + dx * projT,
      y: edge.a.y + dy * projT,
    };
    const d = Math.hypot(pt.x - projectedOnEdge.x, pt.y - projectedOnEdge.y);
    if (d < bestDist) {
      bestDist = d;
      const outwardDist =
        (pt.x - projectedOnEdge.x) * edge.outwardNormal.x +
        (pt.y - projectedOnEdge.y) * edge.outwardNormal.y;
      best = { edgeIndex, edge, projT, outwardDist, projectedOnEdge };
    }
  });

  return best;
}

export interface ParallelExteriorSlideResult {
  pt: PolygonPoint;
  edgeIndex: number;
  t: number;
  cleanLine: boolean;
  minDefenderDistPx: number;
  movedDist: number;
}

/**
 * Computes a realistic lateral desmarque for ANY exterior support (regular perimeter player OR
 * exterior neutral joker) strictly parallel to the cone edge `A -> B` of their side, staying
 * strictly outside the polygon perimeter (`!isPointInPolygon`) and clear of cones, movable goals,
 * and other players, toward the segment that opens a clean passing line (allowing filtered passes
 * between defenders while forbidding passes directly over a defender's body).
 */
export function computeParallelExteriorSlide(
  currentPos: PolygonPoint,
  passerPos: PolygonPoint,
  defenders: ReadonlyArray<PolygonPoint>,
  poly: ReadonlyArray<PolygonPoint>,
  surface: SpatialBounds,
  options?: {
    equipment?: ReadonlyArray<Pick<PitchEquipment, 'tipo' | 'x' | 'y' | 'rotation'>>;
    otherPlayers?: ReadonlyArray<PolygonPoint>;
    minOutwardMargin?: number;
    preferredOutwardMargin?: number;
    edgeIndexOverride?: number;
    encourageActiveSupport?: boolean;
    preferSign?: number;
  }
): ParallelExteriorSlideResult {
  const edges = getPolygonEdges(poly);
  if (edges.length === 0) {
    return {
      pt: currentPos,
      edgeIndex: 0,
      t: 0.5,
      cleanLine: true,
      minDefenderDistPx: Infinity,
      movedDist: 0,
    };
  }

  const nearest = findNearestPolygonEdge(currentPos, poly);
  const edgeIndex =
    typeof options?.edgeIndexOverride === 'number' &&
    options.edgeIndexOverride >= 0 &&
    options.edgeIndexOverride < edges.length
      ? options.edgeIndexOverride
      : nearest?.edgeIndex ?? 0;
  const edge = edges[edgeIndex];
  const curT =
    edgeIndex === nearest?.edgeIndex
      ? Math.max(0.16, Math.min(0.84, nearest.projT))
      : 0.5;
  const minOutward = options?.minOutwardMargin ?? 2.6;
  const rawOutward =
    edgeIndex === nearest?.edgeIndex && nearest
      ? nearest.outwardDist
      : options?.preferredOutwardMargin ?? 3.6;
  const outwardOffset = Math.max(
    minOutward,
    Math.min(6.4, options?.preferredOutwardMargin ?? Math.max(minOutward, rawOutward))
  );

  const clampSurf = (pt: PolygonPoint): PolygonPoint => ({
    x: clampCoordinate(pt.x, surface.minX + 2.0, surface.maxX - 2.0),
    y: clampCoordinate(pt.y, surface.minY + 2.0, surface.maxY - 2.0),
  });

  const others = options?.otherPlayers ?? [];
  const equipment = options?.equipment;

  const evalCurrent = evaluatePassLineAgainstDefenders(passerPos, currentPos, defenders);
  const currentClearOfEq = isPointClearOfConesAndGoals(currentPos, equipment, poly);
  const currentOutside = !isPointInPolygon(currentPos, poly);
  const mustMove = !evalCurrent.blocked ? !currentClearOfEq || !currentOutside : true;

  let best: ParallelExteriorSlideResult | null = null;
  let bestScore = -Infinity;

  const steps = 34;
  for (let sIdx = 0; sIdx <= steps; sIdx++) {
    const t = 0.16 + (sIdx / steps) * 0.68; // strictly between cones A and B
    const onEdge: PolygonPoint = {
      x: edge.a.x + (edge.b.x - edge.a.x) * t,
      y: edge.a.y + (edge.b.y - edge.a.y) * t,
    };
    const cand = clampSurf({
      x: onEdge.x + edge.outwardNormal.x * outwardOffset,
      y: onEdge.y + edge.outwardNormal.y * outwardOffset,
    });

    if (isPointInPolygon(cand, poly)) continue;
    if (!isPointClearOfConesAndGoals(cand, equipment, poly)) continue;
    if (others.some((o) => distanceViewPx(cand, o) < EXTERIOR_PLAYER_CLEARANCE_PX)) continue;

    const passEval = evaluatePassLineAgainstDefenders(passerPos, cand, defenders);
    const movedDist = Math.hypot(cand.x - currentPos.x, cand.y - currentPos.y);
    const edgeCenterPenalty = Math.abs(t - 0.5) * 3.5;

    let score = (passEval.blocked ? 0 : 1000) + Math.min(passEval.minDistPx, 75) * 1.6;
    if (mustMove) {
      // Strongly prefer opening a wide clean passing lane with natural lateral travel
      score -= movedDist * 0.45 + edgeCenterPenalty;
    } else if (options?.encourageActiveSupport) {
      // Subtle realistic lateral support slide along the edge toward an open receiving angle
      const targetSlide = 5.5;
      const slideBonus = Math.max(0, 8 - Math.abs(movedDist - targetSlide) * 1.1);
      const dirBonus =
        typeof options.preferSign === 'number' && options.preferSign !== 0
          ? Math.sign(t - curT) === Math.sign(options.preferSign)
            ? 2.2
            : 0
          : 0;
      score += slideBonus + dirBonus - edgeCenterPenalty * 0.8;
    } else {
      score -= movedDist * 0.9 + edgeCenterPenalty;
    }

    if (score > bestScore) {
      bestScore = score;
      best = {
        pt: { x: Number(cand.x.toFixed(2)), y: Number(cand.y.toFixed(2)) },
        edgeIndex,
        t,
        cleanLine: !passEval.blocked,
        minDefenderDistPx: passEval.minDistPx,
        movedDist,
      };
    }
  }

  if (best) return best;

  // Fallback: keep strictly outside edge midpoint with safe outward clearance
  const fallbackPt = clampSurf({
    x: edge.mid.x + edge.outwardNormal.x * Math.max(minOutward, 3.8),
    y: edge.mid.y + edge.outwardNormal.y * Math.max(minOutward, 3.8),
  });
  const fbEval = evaluatePassLineAgainstDefenders(passerPos, fallbackPt, defenders);
  return {
    pt: { x: Number(fallbackPt.x.toFixed(2)), y: Number(fallbackPt.y.toFixed(2)) },
    edgeIndex,
    t: 0.5,
    cleanLine: !fbEval.blocked,
    minDefenderDistPx: fbEval.minDistPx,
    movedDist: Math.hypot(fallbackPt.x - currentPos.x, fallbackPt.y - currentPos.y),
  };
}

/**
 * Guarantees every `neutral` player maintains at least `minSep` clearance from all other
 * players (`A`/`B`/`C`/`D`/other `neutral`) on every frame:
 * - Interior neutrals (inside the rondo polygon) stay STRICTLY INSIDE the polygon while
 *   separating from interior defenders and perimeter players.
 * - Exterior neutrals stay STRICTLY OUTSIDE the polygon (when present), clear of cones/goals,
 *   and separated from perimeter/team players (e.g. preventing C1 overlapping with #2).
 */
export function resolveNeutralPlayerCollisionsOnFrames(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  surface: SpatialBounds,
  minSep = MIN_PLAYER_SEPARATION
): AnimationFrame[] {
  if (frames.length === 0) return frames as AnimationFrame[];
  const poly = extractReferencePolygon(equipment, frames[0]?.zonas);
  const hasAnyNeutral = frames.some((fg) =>
    fg.jugadores.some((p) => p.equipo === 'neutral')
  );
  if (!hasAnyNeutral && poly.length < 3) return frames as AnimationFrame[];

  const edges = poly.length >= 3 ? getPolygonEdges(poly) : [];
  const clampSurf = (pt: PolygonPoint): PolygonPoint => ({
    x: clampCoordinate(pt.x, surface.minX + 2.0, surface.maxX - 2.0),
    y: clampCoordinate(pt.y, surface.minY + 2.0, surface.maxY - 2.0),
  });

  return frames.map((fg) => {
    const neutrals = fg.jugadores.filter((p) => p.equipo === 'neutral');
    const hasNeutralCollision = neutrals.some((n) =>
      fg.jugadores.some(
        (other) =>
          other.id !== n.id &&
          other.rolEntidad !== 'staff' &&
          Math.hypot(n.x - other.x, n.y - other.y) < minSep
      )
    );
    const interiorPlayersInPoly =
      poly.length >= 3
        ? fg.jugadores.filter((p) => p.rolEntidad !== 'staff' && isPointInPolygon(p, poly))
        : [];
    const hasInteriorCollision = interiorPlayersInPoly.some((a, i) =>
      interiorPlayersInPoly.some(
        (b, j) => j > i && Math.hypot(a.x - b.x, a.y - b.y) < minSep
      )
    );
    if (!hasNeutralCollision && !hasInteriorCollision) return fg;

    const nextPlayers = fg.jugadores.map((p) => ({ ...p }));
    const nextBalls = fg.pelotas.map((b) => ({ ...b }));
    const syncHeldBall = (oldX: number, oldY: number, newX: number, newY: number) => {
      for (const b of nextBalls) {
        if (Math.hypot(b.x - oldX, b.y - oldY) <= 1.8) {
          b.x = newX;
          b.y = newY;
        }
      }
    };

    // 1. Interior tokens (interior neutrals + interior defenders): resolve strictly INSIDE polygon
    if (poly.length >= 3) {
      const interiorGroup = nextPlayers.filter(
        (p) => p.rolEntidad !== 'staff' && isPointInPolygon(p, poly)
      );
      if (interiorGroup.length >= 2) {
        const prevPos = new Map(interiorGroup.map((p) => [p.id, { x: p.x, y: p.y }]));
        const posMap = new Map<string, PolygonPoint>(
          interiorGroup.map((p) => [p.id, { x: p.x, y: p.y }])
        );
        const fixedExterior = nextPlayers
          .filter((p) => !posMap.has(p.id) && p.rolEntidad !== 'staff')
          .map((p) => ({ x: p.x, y: p.y }));

        resolveInteriorPolygonPositions(
          interiorGroup.map((p) => p.id),
          posMap,
          poly,
          fixedExterior,
          minSep,
          2.4
        );

        for (const p of interiorGroup) {
          const resolved = posMap.get(p.id);
          const old = prevPos.get(p.id);
          if (resolved && old) {
            p.x = Number(resolved.x.toFixed(2));
            p.y = Number(resolved.y.toFixed(2));
            if (p.x !== old.x || p.y !== old.y) {
              syncHeldBall(old.x, old.y, p.x, p.y);
            }
          }
        }
      }
    }

    // 2. Exterior neutrals (or free-canvas neutrals without a polygon): separate from all players
    for (let i = 0; i < nextPlayers.length; i++) {
      const n = nextPlayers[i];
      if (n.equipo !== 'neutral') continue;
      if (poly.length >= 3 && isPointInPolygon(n, poly)) continue;

      const others = nextPlayers.filter(
        (o, idx) => idx !== i && o.rolEntidad !== 'staff'
      );
      const collides = (pt: PolygonPoint): boolean =>
        others.some((o) => Math.hypot(pt.x - o.x, pt.y - o.y) < minSep);

      if (!collides(n)) continue;

      let resolved: PolygonPoint | null = null;

      if (edges.length > 0) {
        const nearest = findNearestPolygonEdge(n, poly);
        const edgeOrder: number[] = [];
        if (nearest) edgeOrder.push(nearest.edgeIndex);
        for (let ei = 0; ei < edges.length; ei++) {
          if (!edgeOrder.includes(ei)) edgeOrder.push(ei);
        }
        const baseOutward = Math.max(
          3.8,
          Math.min(6.4, nearest ? Math.max(3.8, nearest.outwardDist) : 4.6)
        );
        let bestCand: PolygonPoint | null = null;
        let bestCost = Infinity;

        for (const ei of edgeOrder) {
          const edge = edges[ei];
          for (let step = 0; step <= 24; step++) {
            const t = 0.12 + (step / 24) * 0.76;
            for (const outDist of [baseOutward, baseOutward + 2.0, baseOutward + 4.0]) {
              const cand = clampSurf({
                x: edge.a.x + (edge.b.x - edge.a.x) * t + edge.outwardNormal.x * outDist,
                y: edge.a.y + (edge.b.y - edge.a.y) * t + edge.outwardNormal.y * outDist,
              });
              if (isPointInPolygon(cand, poly)) continue;
              if (!isPointClearOfConesAndGoals(cand, equipment, poly)) continue;
              if (collides(cand)) continue;
              const cost = Math.hypot(cand.x - n.x, cand.y - n.y) + (ei === nearest?.edgeIndex ? 0 : 10);
              if (cost < bestCost) {
                bestCost = cost;
                bestCand = cand;
              }
            }
          }
          if (bestCand && ei === nearest?.edgeIndex) break;
        }
        resolved = bestCand;
      }

      if (!resolved) {
        let bestCand: PolygonPoint | null = null;
        let bestCost = Infinity;
        for (const radius of [minSep + 0.6, minSep + 3.0, minSep + 6.0, minSep + 9.5]) {
          for (let deg = 0; deg < 360; deg += 30) {
            const rad = (deg * Math.PI) / 180;
            const cand = clampSurf({
              x: n.x + Math.cos(rad) * radius,
              y: n.y + Math.sin(rad) * radius,
            });
            if (poly.length >= 3 && isPointInPolygon(cand, poly)) continue;
            if (equipment.length > 0 && !isPointClearOfConesAndGoals(cand, equipment, poly.length >= 3 ? poly : undefined)) {
              continue;
            }
            if (collides(cand)) continue;
            const cost = Math.hypot(cand.x - n.x, cand.y - n.y);
            if (cost < bestCost) {
              bestCost = cost;
              bestCand = cand;
            }
          }
          if (bestCand) break;
        }
        resolved = bestCand;
      }

      if (resolved) {
        const oldX = n.x;
        const oldY = n.y;
        n.x = Number(resolved.x.toFixed(2));
        n.y = Number(resolved.y.toFixed(2));
        syncHeldBall(oldX, oldY, n.x, n.y);
      }
    }

    return {
      ...fg,
      jugadores: nextPlayers,
      pelotas: nextBalls,
    };
  });
}

/**
 * Ensures NO exterior support or exterior joker overlaps a cone/plato or blocks the mouth of a
 * movable goal (`arco`), and guarantees neutral jokers never collide with team players.
 */
export function enforceExteriorClearanceFromConesAndGoals(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  surface: SpatialBounds
): AnimationFrame[] {
  if (frames.length === 0) return frames as AnimationFrame[];
  const hasConesOrGoals = equipment.some(
    (e) => e.tipo === 'cono' || e.tipo === 'plato' || e.tipo === 'arco'
  );
  if (!hasConesOrGoals) {
    return resolveNeutralPlayerCollisionsOnFrames(frames, equipment, surface);
  }

  const poly = extractReferencePolygon(equipment, frames[0]?.zonas);
  const edges = poly.length >= 3 ? getPolygonEdges(poly) : [];

  const clampSurf = (pt: PolygonPoint): PolygonPoint => ({
    x: clampCoordinate(pt.x, surface.minX + 2.0, surface.maxX - 2.0),
    y: clampCoordinate(pt.y, surface.minY + 2.0, surface.maxY - 2.0),
  });

  const clearedByConesAndGoals = frames.map((fg) => {
    let anyChanged = false;
    const nextPlayers = fg.jugadores.map((p) => ({ ...p }));

    for (let i = 0; i < nextPlayers.length; i++) {
      const p = nextPlayers[i];
      if (p.rolEntidad === 'staff' || p.posicion === 'POR') continue;
      // Only enforce exterior cone/goal clearance on exterior supports (outside polygon or neutral jokers outside)
      const isExterior = poly.length < 3 || !isPointInPolygon(p, poly);
      if (!isExterior) continue;

      if (isPointClearOfConesAndGoals(p, equipment, poly.length >= 3 ? poly : undefined)) {
        continue;
      }

      const others = nextPlayers
        .filter((_, idx) => idx !== i)
        .map((o) => ({ x: o.x, y: o.y }));

      let resolved: PolygonPoint | null = null;

      if (edges.length > 0) {
        const nearest = findNearestPolygonEdge(p, poly);
        const edgeOrder: number[] = [];
        if (nearest) edgeOrder.push(nearest.edgeIndex);
        for (let ei = 0; ei < edges.length; ei++) {
          if (!edgeOrder.includes(ei)) edgeOrder.push(ei);
        }

        const baseOutward = Math.max(
          3.4,
          Math.min(6.0, nearest ? Math.max(3.4, nearest.outwardDist) : 4.2)
        );

        let bestCand: PolygonPoint | null = null;
        let bestDist = Infinity;

        for (const ei of edgeOrder) {
          const edge = edges[ei];
          for (let step = 0; step <= 24; step++) {
            const t = 0.18 + (step / 24) * 0.64;
            for (const outDist of [baseOutward, baseOutward + 1.6]) {
              const cand = clampSurf({
                x: edge.a.x + (edge.b.x - edge.a.x) * t + edge.outwardNormal.x * outDist,
                y: edge.a.y + (edge.b.y - edge.a.y) * t + edge.outwardNormal.y * outDist,
              });
              if (isPointInPolygon(cand, poly)) continue;
              if (!isPointClearOfConesAndGoals(cand, equipment, poly)) continue;
              if (others.some((o) => distanceViewPx(cand, o) < EXTERIOR_PLAYER_CLEARANCE_PX)) {
                continue;
              }
              const d = Math.hypot(cand.x - p.x, cand.y - p.y) + (ei === nearest?.edgeIndex ? 0 : 12);
              if (d < bestDist) {
                bestDist = d;
                bestCand = cand;
              }
            }
          }
          if (bestCand && ei === nearest?.edgeIndex) break;
        }
        resolved = bestCand;
      } else {
        // No polygon: radial search away from blocking cone/goal
        const offsets = [
          { dx: 0, dy: -9 },
          { dx: 0, dy: 9 },
          { dx: -9, dy: 0 },
          { dx: 9, dy: 0 },
          { dx: -8, dy: -8 },
          { dx: 8, dy: 8 },
          { dx: -8, dy: 8 },
          { dx: 8, dy: -8 },
        ];
        for (const off of offsets) {
          const cand = clampSurf({ x: p.x + off.dx, y: p.y + off.dy });
          if (
            isPointClearOfConesAndGoals(cand, equipment) &&
            others.every((o) => distanceViewPx(cand, o) >= EXTERIOR_PLAYER_CLEARANCE_PX)
          ) {
            resolved = cand;
            break;
          }
        }
      }

      if (resolved) {
        const oldX = p.x;
        const oldY = p.y;
        p.x = Number(resolved.x.toFixed(2));
        p.y = Number(resolved.y.toFixed(2));
        anyChanged = true;

        // Keep ball synced if it was held by this relocated exterior player
        for (const b of fg.pelotas) {
          if (Math.hypot(b.x - oldX, b.y - oldY) <= 1.8) {
            b.x = p.x;
            b.y = p.y;
          }
        }
      }
    }

    return anyChanged ? { ...fg, jugadores: nextPlayers } : fg;
  });

  return resolveNeutralPlayerCollisionsOnFrames(
    clearedByConesAndGoals,
    equipment,
    surface
  );
}

/**
 * Computes deterministic exterior slots aligned to the EXACT midpoints of the polygon edges,
 * displaced outward along each edge's outward normal by a short, proportional margin so each
 * support sits strictly outside (`!isPointInPolygon`) right beside the cone perimeter — NEVER
 * shifted toward a corner or pushed to pitch touchlines, and clear of cones and movable goals.
 */
export function computeExteriorEdgeMidpointSlots(
  poly: ReadonlyArray<PolygonPoint>,
  count: number,
  surface: SpatialBounds,
  shortMarginOverride?: number,
  equipment?: ReadonlyArray<Pick<PitchEquipment, 'tipo' | 'x' | 'y' | 'rotation'>>
): ExteriorEdgeMidpointSlot[] {
  if (count <= 0 || poly.length < 3) return [];
  const edges = getPolygonEdges(poly);
  if (edges.length === 0) return [];
  const inradius = getPolygonInradius(poly);
  const shortMargin =
    shortMarginOverride ?? Math.max(3.6, Math.min(5.2, inradius * 0.28));

  const clampSurf = (pt: PolygonPoint): PolygonPoint => ({
    x: clampCoordinate(pt.x, surface.minX + 2.2, surface.maxX - 2.2),
    y: clampCoordinate(pt.y, surface.minY + 2.2, surface.maxY - 2.2),
  });

  const slots: ExteriorEdgeMidpointSlot[] = [];
  for (let i = 0; i < count; i++) {
    const edgeIdx =
      count <= edges.length
        ? Math.floor((i * edges.length) / count) % edges.length
        : i % edges.length;
    const edge = edges[edgeIdx];
    // If multiple jokers share the same edge (count > edges.length), space them symmetrically along that edge
    const onSameEdgeTotal = Math.ceil(count / edges.length);
    const sameEdgeRank = Math.floor(i / edges.length);
    const baseFrac =
      onSameEdgeTotal <= 1 ? 0.5 : (sameEdgeRank + 1) / (onSameEdgeTotal + 1);

    const tryFracs = [baseFrac, 0.34, 0.66, 0.26, 0.74];
    let chosenAnchor: PolygonPoint = {
      x: edge.a.x + (edge.b.x - edge.a.x) * baseFrac,
      y: edge.a.y + (edge.b.y - edge.a.y) * baseFrac,
    };
    let pt = clampSurf({
      x: chosenAnchor.x + edge.outwardNormal.x * shortMargin,
      y: chosenAnchor.y + edge.outwardNormal.y * shortMargin,
    });

    for (const frac of tryFracs) {
      const anchor: PolygonPoint = {
        x: edge.a.x + (edge.b.x - edge.a.x) * frac,
        y: edge.a.y + (edge.b.y - edge.a.y) * frac,
      };
      let cand = clampSurf({
        x: anchor.x + edge.outwardNormal.x * shortMargin,
        y: anchor.y + edge.outwardNormal.y * shortMargin,
      });
      if (isPointInPolygon(cand, poly)) {
        cand = clampSurf({
          x: anchor.x + edge.outwardNormal.x * (shortMargin + 2.2),
          y: anchor.y + edge.outwardNormal.y * (shortMargin + 2.2),
        });
      }
      if (
        !isPointInPolygon(cand, poly) &&
        isPointClearOfConesAndGoals(cand, equipment, poly) &&
        slots.every((s) => distanceViewPx(s.pt, cand) >= EXTERIOR_PLAYER_CLEARANCE_PX)
      ) {
        chosenAnchor = anchor;
        pt = cand;
        break;
      }
    }

    // Guarantee strictly outside polygon
    if (isPointInPolygon(pt, poly)) {
      pt = clampSurf({
        x: chosenAnchor.x + edge.outwardNormal.x * (shortMargin + 2.2),
        y: chosenAnchor.y + edge.outwardNormal.y * (shortMargin + 2.2),
      });
    }
    const roundedPt = { x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) };
    slots.push({
      x: roundedPt.x,
      y: roundedPt.y,
      pt: roundedPt,
      edgeMid: { x: Number(chosenAnchor.x.toFixed(2)), y: Number(chosenAnchor.y.toFixed(2)) },
      outwardNormal: edge.outwardNormal,
    });
  }
  return slots;
}

/**
 * Computes strictly exterior positions around ANY polygon (square, rectangle, triangle,
 * diamond, pentagon, hexagon, circle), prioritizing symmetric opposite lateral bands
 * (left & right centered on the horizontal midline) for 2 exterior jokers in amplitude,
 * with a clean short exterior margin, zero stacking behind perimeter attackers, and strict
 * clearance from cones and movable goals.
 */
export function computeCleanExteriorAmplitudeSlots(
  poly: ReadonlyArray<PolygonPoint>,
  count: number,
  existingPlayers: ReadonlyArray<{ x: number; y: number; equipo: PitchTeamId }>,
  surface: SpatialBounds,
  options?: {
    preferredSides?: ReadonlyArray<'top' | 'bottom' | 'left' | 'right'>;
    amplitudeMode?: boolean;
    outwardMargin?: number;
    equipment?: ReadonlyArray<Pick<PitchEquipment, 'tipo' | 'x' | 'y' | 'rotation'>>;
  }
): PolygonPoint[] {
  if (count <= 0) return [];
  if (poly.length < 3) {
    const cx = (surface.minX + surface.maxX) / 2;
    const cy = (surface.minY + surface.maxY) / 2;
    return Array.from({ length: count }, (_, idx) => ({
      x: clampCoordinate(cx + (idx % 2 === 0 ? -18 : 18), surface.minX + 3, surface.maxX - 3),
      y: clampCoordinate(cy, surface.minY + 3, surface.maxY - 3),
    }));
  }

  const centroid = getPolygonCentroid(poly);
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const pMinX = Math.min(...xs);
  const pMaxX = Math.max(...xs);
  const pMinY = Math.min(...ys);
  const pMaxY = Math.max(...ys);
  const pW = Math.max(8, pMaxX - pMinX);
  const pH = Math.max(8, pMaxY - pMinY);
  const equipment = options?.equipment;

  const clampSurf = (pt: PolygonPoint): PolygonPoint => ({
    x: clampCoordinate(pt.x, surface.minX + 2.5, surface.maxX - 2.5),
    y: clampCoordinate(pt.y, surface.minY + 2.5, surface.maxY - 2.5),
  });

  const preferred = options?.preferredSides || [];
  const explicitlyTopBottom =
    preferred.length > 0 &&
    preferred.every((s) => s === 'top' || s === 'bottom');

  // If movable goals sit on the left/right lateral flanks, automatically prefer top/bottom amplitude bands
  // so exterior jokers NEVER block the mouth of a movable goal!
  const hasLateralGoals = Boolean(
    equipment?.some(
      (eq) =>
        eq.tipo === 'arco' &&
        Math.abs(eq.y - centroid.y) < Math.max(14, pH * 0.45) &&
        (eq.x <= pMinX + 4 || eq.x >= pMaxX - 4)
    )
  );
  const useTopBottomPair = explicitlyTopBottom || (hasLateralGoals && preferred.length === 0);

  // Symmetric 2-joker amplitude fast path:
  // Default = opposite LATERAL bands (LEFT & RIGHT, centered on polygon horizontal midline),
  // switching automatically to TOP & BOTTOM if movable goals occupy the left/right ends.
  if (count === 2 && (options?.amplitudeMode || !explicitlyTopBottom)) {
    const existingOutsideNeutrals = existingPlayers.filter(
      (p) => p.equipo === 'neutral' && !isPointInPolygon(p, poly)
    );

    if (useTopBottomPair) {
      const shortY = options?.outwardMargin ?? Math.max(4.4, Math.min(6.4, pH * 0.22));
      const topY = clampCoordinate(pMinY - shortY, surface.minY + 2.5, pMinY - 3.2);
      const botY = clampCoordinate(pMaxY + shortY, pMaxY + 3.2, surface.maxY - 2.5);
      const symDy = Math.min(centroid.y - topY, botY - centroid.y);
      const yTop = Number((centroid.y - symDy).toFixed(2));
      const yBot = Number((centroid.y + symDy).toFixed(2));
      const xCandidates = [centroid.x, centroid.x - 8, centroid.x + 8, centroid.x - 13, centroid.x + 13];
      for (const cx of xCandidates) {
        const sx = clampCoordinate(cx, surface.minX + 3, surface.maxX - 3);
        const p1 = { x: sx, y: yTop };
        const p2 = { x: sx, y: yBot };
        if (
          !isPointInPolygon(p1, poly) &&
          !isPointInPolygon(p2, poly) &&
          isPointClearOfConesAndGoals(p1, equipment, poly) &&
          isPointClearOfConesAndGoals(p2, equipment, poly) &&
          existingOutsideNeutrals.every(
            (n) => Math.hypot(n.x - p1.x, n.y - p1.y) >= 6.8 && Math.hypot(n.x - p2.x, n.y - p2.y) >= 6.8
          )
        ) {
          return [p1, p2];
        }
      }
      return [
        { x: Number(centroid.x.toFixed(2)), y: yTop },
        { x: Number(centroid.x.toFixed(2)), y: yBot },
      ];
    }

    // Opposite lateral bands (LEFT & RIGHT), equal short exterior margin from polygon
    const shortX = options?.outwardMargin ?? Math.max(4.6, Math.min(6.6, pW * 0.22));
    const rawLeftX = clampCoordinate(pMinX - shortX, surface.minX + 2.5, pMinX - 3.2);
    const rawRightX = clampCoordinate(pMaxX + shortX, pMaxX + 3.2, surface.maxX - 2.5);
    const symDx = Math.min(centroid.x - rawLeftX, rawRightX - centroid.x);
    const leftX = Number((centroid.x - symDx).toFixed(2));
    const rightX = Number((centroid.x + symDx).toFixed(2));

    // Try exact horizontal midline `centroid.y` first; if an existing exterior joker, cone, or
    // movable goal occupies that exact left/right midpoint, pick a left-right mirror-symmetric y!
    const yCandidates = [
      centroid.y,
      centroid.y - 7.5,
      centroid.y + 7.5,
      centroid.y - 12,
      centroid.y + 12,
    ];
    for (const cyCand of yCandidates) {
      const sy = clampCoordinate(cyCand, surface.minY + 3, surface.maxY - 3);
      const pL = { x: leftX, y: sy };
      const pR = { x: rightX, y: sy };
      if (isPointInPolygon(pL, poly) || isPointInPolygon(pR, poly)) continue;
      if (
        !isPointClearOfConesAndGoals(pL, equipment, poly) ||
        !isPointClearOfConesAndGoals(pR, equipment, poly)
      ) {
        continue;
      }
      const clearOfOutsideNeutrals = existingOutsideNeutrals.every(
        (n) =>
          Math.hypot(n.x - pL.x, n.y - pL.y) >= 6.8 &&
          Math.hypot(n.x - pR.x, n.y - pR.y) >= 6.8
      );
      if (clearOfOutsideNeutrals) {
        return [pL, pR];
      }
    }

    return [
      { x: leftX, y: Number(centroid.y.toFixed(2)) },
      { x: rightX, y: Number(centroid.y.toFixed(2)) },
    ];
  }

  // General N-joker exterior placement (1, 3, 4+): short proportional margin around polygon
  const outMarginX = Math.max(options?.outwardMargin ?? 4.8, Math.min(7.0, pW * 0.22));
  const outMarginY = Math.max(options?.outwardMargin ?? 4.8, Math.min(7.0, pH * 0.22));

  type SideId = 'top' | 'bottom' | 'left' | 'right';
  const defaultSideOrder: SideId[] =
    preferred.length > 0
      ? [...preferred]
      : hasLateralGoals
        ? ['top', 'bottom', 'left', 'right']
        : ['left', 'right', 'top', 'bottom'];

  const chosen: PolygonPoint[] = [];
  const isClearOfAllPlayers = (cand: PolygonPoint): boolean =>
    existingPlayers.every(
      (ep) => Math.hypot(ep.x - cand.x, ep.y - cand.y) >= MIN_PLAYER_SEPARATION
    ) &&
    chosen.every(
      (c) =>
        Math.hypot(c.x - cand.x, c.y - cand.y) >= MIN_PLAYER_SEPARATION &&
        distanceViewPx(c, cand) >= EXTERIOR_PLAYER_CLEARANCE_PX
    );

  for (let i = 0; i < count; i++) {
    const side = defaultSideOrder[i % defaultSideOrder.length];
    let raw: PolygonPoint;
    if (side === 'left') raw = { x: pMinX - outMarginX, y: centroid.y };
    else if (side === 'right') raw = { x: pMaxX + outMarginX, y: centroid.y };
    else if (side === 'top') raw = { x: centroid.x, y: pMinY - outMarginY };
    else raw = { x: centroid.x, y: pMaxY + outMarginY };
    let pt = clampSurf(raw);
    if (
      isPointInPolygon(pt, poly) ||
      !isPointClearOfConesAndGoals(pt, equipment, poly) ||
      !isClearOfAllPlayers(pt)
    ) {
      const edges = getPolygonEdges(poly);
      let found: PolygonPoint | null = null;
      for (let edgeOffset = 0; edgeOffset < edges.length && !found; edgeOffset++) {
        const edge = edges[(i + edgeOffset) % edges.length];
        for (const outDist of [5.0, 7.0, 9.2]) {
          for (const frac of [0.5, 0.28, 0.72, 0.2, 0.8]) {
            const cand = clampSurf({
              x: edge.a.x + (edge.b.x - edge.a.x) * frac + edge.outwardNormal.x * outDist,
              y: edge.a.y + (edge.b.y - edge.a.y) * frac + edge.outwardNormal.y * outDist,
            });
            if (
              !isPointInPolygon(cand, poly) &&
              isPointClearOfConesAndGoals(cand, equipment, poly) &&
              isClearOfAllPlayers(cand)
            ) {
              found = cand;
              break;
            }
          }
          if (found) break;
        }
      }
      if (found) {
        pt = found;
      }
    }
    chosen.push({ x: Number(pt.x.toFixed(2)), y: Number(pt.y.toFixed(2)) });
  }
  return chosen;
}

/**
 * Computes the exact SVG rotation (degrees) for a movable goal (`eq.tipo === 'arco'`)
 * so its open mouth faces INWARD toward `(targetX, targetY)`.
 * Verified against PitchSVG.tsx: at 0° the back net is at y=-15 and open front posts are at y=+9 (opening DOWN +y).
 * - 0°   -> opens DOWN (+y)   (goal at TOP)
 * - 90°  -> opens LEFT (-x)   (goal at RIGHT)
 * - 180° -> opens UP (-y)     (goal at BOTTOM)
 * - 270° -> opens RIGHT (+x)  (goal at LEFT)
 */
export function computeInwardGoalRotation(
  goalX: number,
  goalY: number,
  targetX: number,
  targetY: number
): number {
  const dx = targetX - goalX;
  const dy = targetY - goalY;
  if (Math.hypot(dx, dy) < 0.5) {
    return goalX <= 50 ? 270 : 90;
  }
  const rawDeg = ((Math.round((Math.atan2(-dx, dy) * 180) / Math.PI) % 360) + 360) % 360;
  const cardinals = [0, 90, 180, 270];
  for (const c of cardinals) {
    const diff = Math.min(Math.abs(rawDeg - c), 360 - Math.abs(rawDeg - c));
    if (diff <= 22) return c;
  }
  return rawDeg;
}

/**
 * Ensures every movable goal (`tipo === 'arco'`) faces strictly INWARD toward the centroid
 * of the active rondo/play polygon (or player group), never backwards away from the play area.
 */
export function orientMovableGoalsTowardCenter(
  equipment: ReadonlyArray<PitchEquipment>,
  frames: ReadonlyArray<AnimationFrame>
): PitchEquipment[] {
  if (!equipment.some((eq) => eq.tipo === 'arco')) {
    return equipment as PitchEquipment[];
  }
  const poly = extractReferencePolygon(equipment, frames[0]?.zonas);
  let targetCenter: PolygonPoint = { x: 50, y: 50 };
  if (poly.length >= 3) {
    targetCenter = getPolygonCentroid(poly);
  } else if (frames[0]?.jugadores?.length) {
    const pts = frames[0].jugadores;
    targetCenter = {
      x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
      y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
    };
  }
  return equipment.map((eq) => {
    if (eq.tipo !== 'arco') return eq;
    return {
      ...eq,
      rotation: computeInwardGoalRotation(eq.x, eq.y, targetCenter.x, targetCenter.y),
    };
  });
}

/**
 * After spatial relocations or additive base restorations, re-anchors pass/curve arrows
 * to their relocated player IDs and prunes any orphan arrow whose endpoint points into empty
 * space (no real player or goal within range). Structural lines (`linea_continua` / `linea_discontinua`)
 * are preserved untouched.
 */
export function reanchorAndPruneOrphanArrowsOnFrames(
  originalFrames: ReadonlyArray<AnimationFrame>,
  finalFrames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  fixedGoalAnchors?: ReadonlyArray<{ lineX: number; yMin: number; yMax: number }>
): AnimationFrame[] {
  const goalTargets: PolygonPoint[] = [
    ...equipment.filter((e) => e.tipo === 'arco').map((e) => ({ x: e.x, y: e.y })),
    ...(fixedGoalAnchors || []).map((g) => ({ x: g.lineX, y: (g.yMin + g.yMax) / 2 })),
  ];

  return finalFrames.map((fg, fIdx) => {
    const origFg = originalFrames[Math.min(fIdx, originalFrames.length - 1)] ?? fg;
    const nextFg = fIdx + 1 < finalFrames.length ? finalFrames[fIdx + 1] : null;
    const origNextFg =
      fIdx + 1 < originalFrames.length ? originalFrames[fIdx + 1] : nextFg;
    const finalPlayers = fg.jugadores.filter((p) => p.rolEntidad !== 'staff');
    const origPlayers = origFg.jugadores.filter((p) => p.rolEntidad !== 'staff');
    const finalById = new Map<string, PitchPlayer>(finalPlayers.map((p) => [p.id, p]));
    const nextFinalPlayers = nextFg
      ? nextFg.jugadores.filter((p) => p.rolEntidad !== 'staff')
      : [];
    const origNextPlayers = origNextFg
      ? origNextFg.jugadores.filter((p) => p.rolEntidad !== 'staff')
      : [];
    const nextFinalById = new Map<string, PitchPlayer>(nextFinalPlayers.map((p) => [p.id, p]));

    const findNearest = (
      list: ReadonlyArray<PitchPlayer>,
      x: number,
      y: number,
      maxDist: number,
      excludeId?: string
    ): PitchPlayer | null => {
      let best: PitchPlayer | null = null;
      let bestD = maxDist;
      for (const p of list) {
        if (excludeId && p.id === excludeId) continue;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d <= bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    };

    const nextArrows: AnimationFrame['flechas'] = [];

    for (const arr of fg.flechas) {
      if (arr.tipo === 'linea_continua' || arr.tipo === 'linea_discontinua') {
        nextArrows.push(arr);
        continue;
      }

      if (arr.tipo === 'pase' || arr.tipo === 'curva_flecha') {
        // Re-anchor origin to relocated passer if matched in pre-relocation frame
        const origStartP = findNearest(origPlayers, arr.x1, arr.y1, 7.0);
        const mappedStartP = origStartP ? finalById.get(origStartP.id) ?? null : null;
        const startP = mappedStartP ?? findNearest(finalPlayers, arr.x1, arr.y1, 7.0);

        const nextX1 = startP ? Number(startP.x.toFixed(2)) : arr.x1;
        const nextY1 = startP ? Number(startP.y.toFixed(2)) : arr.y1;

        // Re-anchor destination to relocated receiver in NEXT frame (unmarked receiving spot)
        // or CURRENT frame (or valid goal target) — preferring the closer match so passes into
        // a receiver's unmarked lateral desmarque destination are strictly preserved!
        const origNextEndP = findNearest(origNextPlayers, arr.x2, arr.y2, 6.8, origStartP?.id);
        const mappedNextEndP = origNextEndP ? nextFinalById.get(origNextEndP.id) ?? null : null;
        const nextEndP =
          mappedNextEndP ?? findNearest(nextFinalPlayers, arr.x2, arr.y2, 6.8, startP?.id);

        const origCurEndP = findNearest(origPlayers, arr.x2, arr.y2, 7.0, origStartP?.id);
        const mappedCurEndP = origCurEndP ? finalById.get(origCurEndP.id) ?? null : null;
        const curEndP = mappedCurEndP ?? findNearest(finalPlayers, arr.x2, arr.y2, 6.8, startP?.id);

        const dNext = nextEndP ? Math.hypot(nextEndP.x - arr.x2, nextEndP.y - arr.y2) : Infinity;
        const dCur = curEndP ? Math.hypot(curEndP.x - arr.x2, curEndP.y - arr.y2) : Infinity;
        const endP = dNext <= dCur + 0.5 && nextEndP ? nextEndP : curEndP;

        const nearGoal = goalTargets.find((g) => Math.hypot(g.x - arr.x2, g.y - arr.y2) <= 6.8);

        if (!endP && !nearGoal) {
          // Orphan pass arrow pointing into empty space -> discard cleanly!
          continue;
        }

        const nextX2 = endP ? Number(endP.x.toFixed(2)) : arr.x2;
        const nextY2 = endP ? Number(endP.y.toFixed(2)) : arr.y2;
        if (Math.hypot(nextX2 - nextX1, nextY2 - nextY1) < 1.8) {
          continue;
        }

        const hasCtrl =
          arr.tipo === 'curva_flecha' &&
          typeof arr.cx === 'number' &&
          Number.isFinite(arr.cx) &&
          typeof arr.cy === 'number' &&
          Number.isFinite(arr.cy);
        const shiftCtrlX = ((nextX1 - arr.x1) + (nextX2 - arr.x2)) / 2;
        const shiftCtrlY = ((nextY1 - arr.y1) + (nextY2 - arr.y2)) / 2;

        nextArrows.push({
          ...arr,
          x1: nextX1,
          y1: nextY1,
          x2: nextX2,
          y2: nextY2,
          ...(hasCtrl
            ? {
                cx: clampCoordinate(arr.cx! + shiftCtrlX, 0, 100),
                cy: clampCoordinate(arr.cy! + shiftCtrlY, 0, 100),
              }
            : {}),
        });
        continue;
      }

      // Movement / zig-zag arrows: shift if origin player moved, prune degenerate/orphan origins
      const origMover = findNearest(origPlayers, arr.x1, arr.y1, 7.0);
      const finalMover = origMover ? finalById.get(origMover.id) ?? null : null;
      if (origMover && finalMover) {
        const nextMover = nextFinalById.get(origMover.id) ?? null;
        const origNextMover =
          origNextPlayers.find((p) => p.id === origMover.id) ?? null;
        const endedAtNextMover =
          origNextMover !== null &&
          Math.hypot(origNextMover.x - arr.x2, origNextMover.y - arr.y2) <= 3.0;
        const dx = finalMover.x - origMover.x;
        const dy = finalMover.y - origMover.y;
        const nx1 = clampCoordinate(arr.x1 + dx, 3, 97);
        const ny1 = clampCoordinate(arr.y1 + dy, 3, 97);
        const nx2 =
          endedAtNextMover && nextMover
            ? Number(nextMover.x.toFixed(2))
            : clampCoordinate(arr.x2 + dx, 3, 97);
        const ny2 =
          endedAtNextMover && nextMover
            ? Number(nextMover.y.toFixed(2))
            : clampCoordinate(arr.y2 + dy, 3, 97);
        if (Math.hypot(nx2 - nx1, ny2 - ny1) >= 1.5) {
          nextArrows.push({ ...arr, x1: nx1, y1: ny1, x2: nx2, y2: ny2 });
        }
      } else {
        const hasOriginEntity =
          findNearest(finalPlayers, arr.x1, arr.y1, 8.0) !== null ||
          fg.pelotas.some((b) => Math.hypot(b.x - arr.x1, b.y - arr.y1) <= 8.0);
        if (hasOriginEntity && Math.hypot(arr.x2 - arr.x1, arr.y2 - arr.y1) >= 1.5) {
          nextArrows.push(arr);
        }
      }
    }

    // Keep balls anchored to relocated holders and aligned with primary pass arrow origin
    const nextBalls = fg.pelotas.map((b) => {
      const origHolder = findNearest(origPlayers, b.x, b.y, 4.0);
      const relocatedHolder = origHolder ? finalById.get(origHolder.id) ?? null : null;
      if (relocatedHolder) {
        return {
          ...b,
          x: Number(relocatedHolder.x.toFixed(2)),
          y: Number(relocatedHolder.y.toFixed(2)),
        };
      }
      return { ...b };
    });

    const firstPassArrow = nextArrows.find(
      (a) => a.tipo === 'pase' || a.tipo === 'curva_flecha'
    );
    if (firstPassArrow && nextBalls.length > 0) {
      const b0 = nextBalls[0];
      const ballNearAnyPlayer = findNearest(finalPlayers, b0.x, b0.y, 4.5) !== null;
      const ballNearGoal = goalTargets.some((g) => Math.hypot(g.x - b0.x, g.y - b0.y) <= 6.5);
      const distToPassOrigin = Math.hypot(firstPassArrow.x1 - b0.x, firstPassArrow.y1 - b0.y);
      if (distToPassOrigin <= 6.5 || (!ballNearAnyPlayer && !ballNearGoal)) {
        nextBalls[0] = {
          ...b0,
          x: firstPassArrow.x1,
          y: firstPassArrow.y1,
        };
      }
    }

    return {
      ...fg,
      pelotas: nextBalls,
      flechas: nextArrows,
    };
  });
}

export function parseSpatialPlacementDirectives(promptText?: string): SpatialPlacementDirectives {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const wantsBetweenVertices =
    /\b(?:entre\s+(?:los\s+)?(?:conos?|vertices?|esquinas?)|en\s+(?:el\s+)?medio\s+de\s+cada\s+(?:lado|arista)|en\s+(?:la\s+)?mitad\s+de\s+cada\s+(?:lado|arista)|puntos?\s+medios?\s+de\s+(?:cada\s+|los\s+)?(?:lados?|aristas?))\b/.test(
      raw
    );
  const wantsOnVertices =
    !wantsBetweenVertices &&
    /\b(?:en\s+(?:los?|las?|cada)\s+(?:conos?|vertices?|esquinas?|puntas?)|sobre\s+(?:los?|las?)\s+(?:conos?|vertices?|esquinas?)|en\s+(?:vertices?|esquinas?))\b/.test(
      raw
    );
  const wantsAllPlayersInside =
    /\b(?:todos\s+(?:los\s+jugadores\s+)?(?:por\s+)?(?:dentro|adentro)(?:\s+del?\s+(?:cuadro|cuadrado|rectangulo|espacio|rondo|triangulo|rombo|circulo|poligono|zona))?|ambos\s+equipos\s+(?:por\s+)?(?:dentro|adentro)|(?:los\s+)?dos\s+equipos\s+(?:por\s+)?(?:dentro|adentro)|(?<!\d)\d{1,2}\s*(?:v|vs\.?|contra)\s*\d{1,2}\s+(?:por\s+)?(?:dentro|adentro))\b/.test(
      raw
    );
  const wantsInside =
    wantsAllPlayersInside ||
    /\b(?:adentro|por\s+dentro|intern[oa]s?|interior(?:es)?|central(?:es)?|(?:en|al|por)\s+el\s+medio(?!\s+de\s+(?:cada|los|las|un|una)\s+(?:lados?|aristas?|bordes?|bandas?))|del\s+medio(?!\s+de\s+(?:cada|los|las)\s+(?:lados?|aristas?))|(?:(?:en|al|del?)\s+(?:el\s+)?)?centro(?:\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))?|dentro\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))\b/.test(
      raw
    );
  const wantsOutside =
    /\b(?:afuera|por\s+fuera|extern[oa]s?|exterior(?:es)?|fuera\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|triangulo|rombo|circulo|poligono|zona))\b/.test(
      raw
    );
  const wantsExteriorEdgeMidpoints = wantsOutside && wantsBetweenVertices;
  const wantsExteriorAmplitude =
    /\b(?:comodines?\s+exteriores?\s+en\s+amplitud|exteriores?\s+en\s+amplitud|amplitud\s+con\s+comodines?|bandas?\s+opuest[oa]s?|laterales?\s+opuest[oa]s?)\b/.test(
      raw
    ) ||
    (wantsOutside && !wantsExteriorEdgeMidpoints && /\b(?:amplitud|bandas?|laterales?)\b/.test(raw));

  const preferredSides: Array<'top' | 'bottom' | 'left' | 'right'> = [];
  if (/\b(?:arriba|superior|borde\s+superior|lado\s+superior)\b/.test(raw)) preferredSides.push('top');
  if (/\b(?:abajo|inferior|borde\s+inferior|lado\s+inferior)\b/.test(raw)) preferredSides.push('bottom');
  if (/\b(?:izquierda|lado\s+izquierdo|borde\s+izquierdo)\b/.test(raw)) preferredSides.push('left');
  if (/\b(?:derecha|lado\s+derecho|borde\s+derecho)\b/.test(raw)) preferredSides.push('right');

  return {
    wantsOnVertices,
    wantsBetweenVertices,
    wantsInside,
    wantsAllPlayersInside,
    wantsOutside,
    wantsExteriorEdgeMidpoints,
    wantsExteriorAmplitude,
    preferredSides,
  };
}

/**
 * Enforces polygon spatial placement rules (all-inside priority, exterior edge midpoints with short
 * outward margin, symmetric opposite-flank amplitude jokers, and vertex vs edge-midpoint rules)
 * on any compiled AnimationFrame[] that has a clear cone/zone polygon.
 */
export function enforcePolygonSpatialDirectivesOnFrames(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  promptText: string | undefined,
  surface: SpatialBounds
): AnimationFrame[] {
  if (frames.length === 0) return frames as AnimationFrame[];
  const directives = parseSpatialPlacementDirectives(promptText);
  const poly = extractReferencePolygon(equipment, frames[0]?.zonas);
  if (poly.length < 3) return frames as AnimationFrame[];

  const edges = getPolygonEdges(poly);
  const centroid = getPolygonCentroid(poly);
  const needsCheck =
    directives.wantsOnVertices ||
    directives.wantsBetweenVertices ||
    directives.wantsInside ||
    directives.wantsAllPlayersInside ||
    directives.wantsOutside ||
    directives.wantsExteriorEdgeMidpoints ||
    directives.wantsExteriorAmplitude;

  if (!needsCheck) {
    return enforceExteriorClearanceFromConesAndGoals(frames, equipment, surface);
  }

  const adjustedFrames = frames.map((fg, fIdx) => {
    const nextPlayers = fg.jugadores.map((p) => ({ ...p }));

    // 1. Priority: "todos los jugadores dentro del cuadro" -> both Team A & Team B strictly inside polygon
    if (directives.wantsAllPlayersInside) {
      const teamPlayers = nextPlayers.filter(
        (p) => p.equipo !== 'neutral' && p.rolEntidad !== 'staff'
      );
      if (teamPlayers.length > 0) {
        const posMap = new Map<string, PolygonPoint>(
          teamPlayers.map((p) => [p.id, { x: p.x, y: p.y }])
        );
        resolveInteriorPolygonPositions(
          teamPlayers.map((p) => p.id),
          posMap,
          poly,
          [],
          MIN_PLAYER_SEPARATION,
          2.8
        );
        for (const p of teamPlayers) {
          const resolved = posMap.get(p.id);
          if (resolved) {
            p.x = resolved.x;
            p.y = resolved.y;
          }
        }
      }
    } else if (
      (directives.wantsOnVertices ||
        (directives.wantsBetweenVertices && !directives.wantsExteriorEdgeMidpoints)) &&
      fIdx === 0
    ) {
      const teamA = nextPlayers.filter((p) => p.equipo === 'A' && p.rolEntidad !== 'staff');
      const targets: PolygonPoint[] = directives.wantsOnVertices
        ? poly.map((v) => ({ ...v }))
        : edges.map((e) => ({ ...e.mid }));

      if (teamA.length > 0 && teamA.length <= targets.length) {
        const used = new Set<number>();
        for (const p of teamA) {
          let bestIdx = -1;
          let bestDist = Infinity;
          targets.forEach((t, idx) => {
            if (used.has(idx)) return;
            const d = Math.hypot(p.x - t.x, p.y - t.y);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = idx;
            }
          });
          if (bestIdx >= 0) {
            used.add(bestIdx);
            p.x = Number(targets[bestIdx].x.toFixed(2));
            p.y = Number(targets[bestIdx].y.toFixed(2));
          }
        }
      }
    }

    const neutrals = nextPlayers.filter((p) => p.equipo === 'neutral');
    if (neutrals.length > 0) {
      const nonNeutrals = nextPlayers.filter((p) => p.equipo !== 'neutral');
      const interiorNeutrals: PitchPlayer[] = [];
      const exteriorNeutrals: PitchPlayer[] = [];

      const hasAnyInside = neutrals.some((n) => isPointInPolygon(n, poly));
      const hasAnyOutside = neutrals.some((n) => !isPointInPolygon(n, poly));

      if (directives.wantsExteriorEdgeMidpoints && !directives.wantsInside) {
        exteriorNeutrals.push(...neutrals);
      } else if (hasAnyInside && hasAnyOutside) {
        for (const n of neutrals) {
          if (isPointInPolygon(n, poly)) interiorNeutrals.push(n);
          else exteriorNeutrals.push(n);
        }
      } else if (
        (directives.wantsExteriorAmplitude || directives.wantsExteriorEdgeMidpoints) &&
        !directives.wantsInside
      ) {
        exteriorNeutrals.push(...neutrals);
      } else if (
        directives.wantsInside &&
        !directives.wantsAllPlayersInside &&
        !directives.wantsOutside &&
        !directives.wantsExteriorAmplitude &&
        !directives.wantsExteriorEdgeMidpoints
      ) {
        interiorNeutrals.push(...neutrals);
      } else {
        for (const n of neutrals) {
          if (isPointInPolygon(n, poly)) interiorNeutrals.push(n);
          else exteriorNeutrals.push(n);
        }
      }

      if (interiorNeutrals.length > 0) {
        const interiorOthers = nextPlayers.filter(
          (p) => p.equipo !== 'neutral' && isPointInPolygon(p, poly)
        );
        const posMap = new Map<string, PolygonPoint>();
        const interiorIds: string[] = [];
        for (const p of [...interiorNeutrals, ...interiorOthers]) {
          interiorIds.push(p.id);
          posMap.set(p.id, { x: p.x, y: p.y });
        }
        const fixedPerimeter = nextPlayers
          .filter((p) => !posMap.has(p.id))
          .map((p) => ({ x: p.x, y: p.y }));
        resolveInteriorPolygonPositions(
          interiorIds,
          posMap,
          poly,
          fixedPerimeter,
          MIN_PLAYER_SEPARATION,
          2.6
        );
        for (const p of [...interiorNeutrals, ...interiorOthers]) {
          const resolved = posMap.get(p.id);
          if (resolved) {
            p.x = Number(resolved.x.toFixed(2));
            p.y = Number(resolved.y.toFixed(2));
          }
        }
      }

      if (exteriorNeutrals.length > 0) {
        if (directives.wantsExteriorEdgeMidpoints) {
          // Compound directive: exterior + edge midpoints with short outward margin, NEVER corners!
          const midSlots = computeExteriorEdgeMidpointSlots(
            poly,
            exteriorNeutrals.length,
            surface,
            undefined,
            equipment
          );
          exteriorNeutrals.forEach((j, idx) => {
            const slot = midSlots[idx];
            if (!slot) return;
            j.x = slot.pt.x;
            j.y = slot.pt.y;
            // If any non-neutral player occupies this exact edge midpoint, push THAT player inward
            for (const p of nonNeutrals) {
              if (Math.hypot(p.x - j.x, p.y - j.y) < 6.0) {
                const pushedIn = projectPointStrictlyInsidePolygon(
                  {
                    x: slot.edgeMid.x - slot.outwardNormal.x * 4.5,
                    y: slot.edgeMid.y - slot.outwardNormal.y * 4.5,
                  },
                  poly,
                  2.6
                );
                p.x = pushedIn.x;
                p.y = pushedIn.y;
              }
            }
          });
        } else {
          // When "Otra" adds 2 new amplitude jokers (id: joker-C*) onto a Base that already has
          // clean exterior jokers (e.g. C1..C4 on 4 sides), preserve Base exterior jokers untouched
          // and place ONLY the newly added amplitude pair symmetrically on opposite lateral bands!
          const newlyAddedAmplitude =
            directives.wantsExteriorAmplitude && exteriorNeutrals.length > 2
              ? exteriorNeutrals.filter((n) => /^joker-c/i.test(n.id))
              : [];
          const targetExterior =
            newlyAddedAmplitude.length === 2 ? newlyAddedAmplitude : exteriorNeutrals;
          const preservedExterior = exteriorNeutrals.filter(
            (n) => !targetExterior.some((t) => t.id === n.id)
          );

          const needsCleanExterior =
            directives.wantsExteriorAmplitude ||
            targetExterior.some((j) => {
              if (isPointInPolygon(j, poly) || distanceToPolygonBoundary(j, poly) < 3.0) return true;
              if (nonNeutrals.some((p) => Math.hypot(p.x - j.x, p.y - j.y) < 6.5)) return true;
              return false;
            });

          if (needsCleanExterior) {
            const slots = computeCleanExteriorAmplitudeSlots(
              poly,
              targetExterior.length,
              [...nonNeutrals, ...interiorNeutrals, ...preservedExterior],
              surface,
              {
                preferredSides: directives.preferredSides,
                amplitudeMode: directives.wantsExteriorAmplitude || targetExterior.length === 2,
                equipment,
              }
            );
            targetExterior.forEach((j, idx) => {
              const slot = slots[idx];
              if (!slot) return;
              j.x = slot.x;
              j.y = slot.y;
              // If a perimeter attacker stands directly radially in front of this lateral amplitude
              // joker on the left/right edge, nudge that attacker cleanly along its vertical edge
              // so the two exterior jokers stay 100% symmetric without stacking!
              if (targetExterior.length === 2) {
                for (const p of nonNeutrals) {
                  if (p.equipo === 'B') continue;
                  const dist = Math.hypot(p.x - j.x, p.y - j.y);
                  const stacked =
                    dist < 7.0 ||
                    (Math.hypot(j.x - centroid.x, j.y - centroid.y) >
                      Math.hypot(p.x - centroid.x, p.y - centroid.y) - 1.0 &&
                      distancePointToSegment(p, centroid, j) < 3.8);
                  if (stacked) {
                    const dyShift = idx === 0 ? -6.5 : 6.5;
                    const ys = poly.map((pt) => pt.y);
                    const minPY = Math.min(...ys) + 3;
                    const maxPY = Math.max(...ys) - 3;
                    p.y = Number(clampCoordinate(p.y + dyShift, minPY, maxPY).toFixed(2));
                  }
                }
              }
            });
          }
        }
      }
    }

    return {
      ...fg,
      jugadores: nextPlayers,
    };
  });

  return enforceExteriorClearanceFromConesAndGoals(adjustedFrames, equipment, surface);
}

export function promptExplicitlyRequestsRemoval(promptText?: string): boolean {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return false;
  return /\b(?:quitar|quita|sacar|saca|eliminar|elimina|remover|remueve|retirar|retira|sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ningun\s+comodin)\b/.test(
    raw
  );
}

/**
 * Returns true only when the variant text explicitly requests ADDING additional neutral jokers
 * (e.g. "sumar 2 comodines exteriores", "agregar otro comodín", "+1 comodín", "2 comodines"),
 * distinguishing genuine additions from variants that merely reference or relocate an existing C1.
 */
export function promptExplicitlyAddsExtraJokers(promptText?: string): boolean {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return false;
  return (
    /\b(?:agregar|agrega|sumar|suma|anadir|anade|incorporar|incorpora|meter|mete|incluir|incluye)\s+(?:un|una|uno|dos|tres|cuatro|\d{1,2}|otro|otra|nuevo|nueva|segundo|segunda|mas)?\s*(?:comodin(?:es)?|apoyos?\s+(?:neutral(?:es)?|exterior(?:es)?|interior(?:es)?)|jokers?)\b/.test(
      raw
    ) ||
    /(?:\b(?:otro|otra|segundo|segunda|un\s+nuevo|una\s+nueva)\s+|\+\s*[1-8]\s*)(?:comodin(?:es)?|apoyo\s+(?:neutral|interno|interior|exterior)|tercer\s+hombre|joker)\b/.test(
      raw
    ) ||
    /\b(?:[2-8]|dos|tres|cuatro|cinco|seis)\s+(?:comodines|apoyos?\s+neutrales|jokers)\b/.test(raw) ||
    /\bcomodines\s+(?:exterior(?:es)?|interior(?:es)?|en\s+amplitud|en\s+(?:las\s+)?bandas?)\b/.test(
      raw
    )
  );
}

/**
 * Returns true when the prompt/variant explicitly requests interior-only neutral jokers
 * (e.g. "2 comodines internos", "segundo comodín neutral en espacio interior") WITHOUT
 * mentioning any exterior jokers, so Base exterior jokers are reconciled rather than duplicated.
 */
export function promptSpecifiesInteriorOnlyJokers(promptText?: string): boolean {
  const raw = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) return false;
  const cleaned = raw
    .replace(
      /\b(?:(?:a|con|hacia|para|de)\s+)?(?:los\s+|las\s+|sus\s+)?(?:jugadores?|companeros?|poseedores?|atacantes?)\s+exterior(?:es)?\b/g,
      ' '
    )
    .replace(/\b(?:a|con|hacia|para)\s+los\s+exterior(?:es)?\b/g, ' ');
  const mentionsInsideJoker =
    /\bcomodin(?:es)?\s+(?:neutral(?:es)?\s+)?(?:intern[oa]s?|interior(?:es)?|central(?:es)?|por\s+dentro|adentro|dentro\s+del?\s+(?:rondo|espacio|cuadrado|cuadro|rectangulo|poligono)|en\s+(?:el\s+)?(?:espacio\s+interior|centro|medio))\b/.test(
      cleaned
    ) ||
    /\b(?:por\s+dentro|adentro|espacio\s+interior|zona\s+interior)\b[^.,;\n]{0,36}\bcomodin(?:es)?\b/.test(
      cleaned
    );
  const mentionsOutsideJoker =
    /\bcomodin(?:es)?\s+(?:neutral(?:es)?\s+)?(?:exterior(?:es)?|extern[oa]s?|por\s+fuera|afuera|en\s+amplitud|en\s+(?:las\s+)?bandas?)\b/.test(
      cleaned
    ) ||
    /\b(?:por\s+fuera|afuera|en\s+amplitud)\b[^.,;\n]{0,36}\bcomodin(?:es)?\b/.test(cleaned);
  return mentionsInsideJoker && !mentionsOutsideJoker;
}

/**
 * Guarantees strict additive inheritance from a Base `GeminiScenario` into a Variant `GeminiScenario`:
 * - Never drops attackers, defenders, jokers (C1..), cones, goals, or zones from Base.
 * - Restores any omitted Base token from the corresponding Base frame and separates overlaps.
 */
export function enforceAdditiveScenarioInheritance(
  base: GeminiScenario,
  variant: GeminiScenario,
  promptText?: string
): GeminiScenario {
  if (promptExplicitlyRequestsRemoval(promptText)) {
    return variant;
  }

  const mergedMaterials = (Array.isArray(variant.materialesEnCancha)
    ? variant.materialesEnCancha
    : []
  ).map((m) => ({ ...m }));

  for (const baseEq of base.materialesEnCancha || []) {
    if (!baseEq || baseEq.tipo === 'pelota') continue;
    const exists = mergedMaterials.some(
      (vm) => vm.tipo === baseEq.tipo && Math.hypot(vm.x - baseEq.x, vm.y - baseEq.y) <= 4.0
    );
    if (!exists) {
      mergedMaterials.push({ ...baseEq });
    }
  }

  const baseZones = Array.isArray(base.zonasEnCancha) ? base.zonasEnCancha : [];
  const variantZones = Array.isArray(variant.zonasEnCancha) ? variant.zonasEnCancha : [];
  const mergedZones = variantZones.map((z) => ({
    ...z,
    ...(z.points ? { points: z.points.map((pt) => ({ ...pt })) } : {}),
  }));
  for (const bz of baseZones) {
    const exists = mergedZones.some(
      (vz) =>
        vz.forma === bz.forma &&
        Math.abs(vz.x - bz.x) < 3 &&
        Math.abs(vz.y - bz.y) < 3 &&
        Math.abs(vz.width - bz.width) < 4 &&
        Math.abs(vz.height - bz.height) < 4
    );
    if (!exists) {
      mergedZones.push({
        ...bz,
        ...(bz.points ? { points: bz.points.map((pt) => ({ ...pt })) } : {}),
      });
    }
  }

  const baseFrames = Array.isArray(base.fotogramas) ? base.fotogramas : [];
  const variantFrames = Array.isArray(variant.fotogramas) ? variant.fotogramas : [];
  if (baseFrames.length === 0) {
    return {
      ...variant,
      materialesEnCancha: mergedMaterials,
      zonasEnCancha: mergedZones,
    };
  }

  const refPoly = extractReferencePolygon(
    mergedMaterials,
    mergedZones.length > 0 ? mergedZones : baseFrames[0]?.zonas
  );

  const effectiveVariantFrames =
    variantFrames.length > 0
      ? variantFrames.length < baseFrames.length
        ? [
            ...variantFrames,
            ...baseFrames.slice(variantFrames.length).map((bf, extraIdx) => ({
              ...bf,
              paso: variantFrames.length + extraIdx + 1,
              jugadores: (bf.jugadores || []).map((p) => ({ ...p })),
              pelotas: (bf.pelotas || []).map((b) => ({ ...b })),
              flechas: (bf.flechas || []).map((a) => ({ ...a })),
            })),
          ]
        : variantFrames
      : baseFrames.map((bf) => ({ ...bf }));

  const mergedFrames = effectiveVariantFrames.map((vFrame, fIdx) => {
    const bFrame = baseFrames[Math.min(fIdx, baseFrames.length - 1)] ?? baseFrames[0];
    const bPlayers = Array.isArray(bFrame?.jugadores) ? bFrame.jugadores : [];
    const vPlayers = (Array.isArray(vFrame?.jugadores) ? vFrame.jugadores : []).map((p) => ({
      ...p,
    }));

    const matchedVariantIndices = new Set<number>();
    const missingBasePlayers: typeof bPlayers = [];
    const preserveSideSplit =
      promptExplicitlyAddsExtraJokers(promptText) &&
      !promptSpecifiesInteriorOnlyJokers(promptText);

    for (const bp of bPlayers) {
      const baseNeutralInside =
        bp.equipo === 'neutral' && refPoly.length >= 3 ? isPointInPolygon(bp, refPoly) : null;
      const spatialOk = (vp: (typeof vPlayers)[number]): boolean =>
        baseNeutralInside === null || isPointInPolygon(vp, refPoly) === baseNeutralInside;

      let matchIdx = vPlayers.findIndex(
        (vp, idx) =>
          !matchedVariantIndices.has(idx) &&
          vp.id === bp.id &&
          vp.equipo === bp.equipo &&
          spatialOk(vp)
      );
      if (matchIdx < 0 && bp.equipo === 'neutral' && bp.sigla) {
        matchIdx = vPlayers.findIndex(
          (vp, idx) =>
            !matchedVariantIndices.has(idx) &&
            vp.equipo === 'neutral' &&
            vp.sigla?.toUpperCase() === bp.sigla?.toUpperCase() &&
            spatialOk(vp)
        );
      }
      if (matchIdx < 0) {
        matchIdx = vPlayers.findIndex(
          (vp, idx) =>
            !matchedVariantIndices.has(idx) &&
            vp.equipo === bp.equipo &&
            vp.dorsal === bp.dorsal &&
            spatialOk(vp)
        );
      }
      if (matchIdx < 0 && bp.equipo !== 'neutral') {
        matchIdx = vPlayers.findIndex(
          (vp, idx) => !matchedVariantIndices.has(idx) && vp.equipo === bp.equipo
        );
      }
      if (matchIdx < 0 && bp.equipo === 'neutral') {
        matchIdx = vPlayers.findIndex(
          (vp, idx) => !matchedVariantIndices.has(idx) && vp.equipo === 'neutral' && spatialOk(vp)
        );
      }
      // If variant relocated or corrected an existing neutral joker without explicitly asking
      // to ADD another joker, reconcile it by id/sigla/dorsal instead of duplicating C1 + C2.
      if (matchIdx < 0 && bp.equipo === 'neutral' && !preserveSideSplit) {
        matchIdx = vPlayers.findIndex(
          (vp, idx) =>
            !matchedVariantIndices.has(idx) &&
            vp.equipo === 'neutral' &&
            (vp.id === bp.id ||
              (Boolean(bp.sigla) && vp.sigla?.toUpperCase() === bp.sigla?.toUpperCase()) ||
              vp.dorsal === bp.dorsal)
        );
        if (matchIdx < 0) {
          matchIdx = vPlayers.findIndex(
            (vp, idx) => !matchedVariantIndices.has(idx) && vp.equipo === 'neutral'
          );
        }
      }

      if (matchIdx >= 0) {
        matchedVariantIndices.add(matchIdx);
      } else {
        missingBasePlayers.push({ ...bp });
      }
    }

    const usedIds = new Set(vPlayers.map((p) => p.id));
    const usedNeutralDorsals = new Set<number>();
    for (const bp of bPlayers) {
      if (bp.equipo === 'neutral') usedNeutralDorsals.add(bp.dorsal);
    }

    const restoredPlayers = missingBasePlayers.map((bp) => {
      if (bp.equipo === 'neutral') {
        for (let vi = 0; vi < vPlayers.length; vi++) {
          if (matchedVariantIndices.has(vi)) continue;
          const vp = vPlayers[vi];
          if (vp.equipo === 'neutral' && (vp.dorsal === bp.dorsal || vp.id === bp.id)) {
            let nextD = 1;
            while (
              usedNeutralDorsals.has(nextD) ||
              vPlayers.some((other) => other.equipo === 'neutral' && other.dorsal === nextD)
            ) {
              nextD++;
            }
            usedNeutralDorsals.add(nextD);
            vp.dorsal = nextD;
            vp.id = `neutral-c${nextD}`;
            vp.sigla = `C${nextD}`;
            vp.nombre = `Comodín ${nextD}`;
          }
        }
      }
      let nextId = bp.id;
      if (usedIds.has(nextId)) {
        nextId = `${bp.id}-base`;
      }
      usedIds.add(nextId);
      return { ...bp, id: nextId };
    });

    const combined = [...vPlayers, ...restoredPlayers];

    for (let i = 0; i < combined.length; i++) {
      for (let j = i + 1; j < combined.length; j++) {
        const a = combined[i];
        const b = combined[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= MIN_PLAYER_SEPARATION) continue;
        if (dist < 0.05) {
          dx = 1;
          dy = 0.6;
          dist = Math.hypot(dx, dy);
        }
        const push = (MIN_PLAYER_SEPARATION - dist) * 0.55;
        const aWasIn = refPoly.length >= 3 && isPointInPolygon(a, refPoly);
        const bWasIn = refPoly.length >= 3 && isPointInPolygon(b, refPoly);
        const na = {
          x: clampCoordinate(a.x - (dx / dist) * push, 4, 96),
          y: clampCoordinate(a.y - (dy / dist) * push, 4, 96),
        };
        const nb = {
          x: clampCoordinate(b.x + (dx / dist) * push, 4, 96),
          y: clampCoordinate(b.y + (dy / dist) * push, 4, 96),
        };
        const finalA = aWasIn ? projectPointStrictlyInsidePolygon(na, refPoly, 2.2) : na;
        const finalB = bWasIn ? projectPointStrictlyInsidePolygon(nb, refPoly, 2.2) : nb;
        a.x = finalA.x;
        a.y = finalA.y;
        b.x = finalB.x;
        b.y = finalB.y;
      }
    }

    const frameZones =
      Array.isArray(vFrame.zonas) && vFrame.zonas.length > 0 ? vFrame.zonas : mergedZones;

    return {
      ...vFrame,
      jugadores: combined,
      zonas: frameZones,
    };
  });

  return {
    ...variant,
    materialesEnCancha: mergedMaterials,
    zonasEnCancha: mergedZones,
    fotogramas: mergedFrames,
  };
}

/**
 * Guarantees strict additive inheritance at the compiled `BoardState` level so rendering
 * NEVER drops any attacker, defender, joker (C1..), cone, goal, or zone from the Base exercise.
 */
export function enforceAdditiveBoardInheritance(
  base: GeminiScenarioBaseInheritance,
  board: BoardState,
  promptText?: string
): BoardState {
  if (promptExplicitlyRequestsRemoval(promptText) || board.frames.length === 0) {
    return board;
  }

  const nextEquipment = board.equipment.map((e) => ({ ...e }));
  for (const baseEq of base.materialesEnCancha || []) {
    if (!baseEq || baseEq.tipo === 'pelota') continue;
    const exists = nextEquipment.some(
      (eq) => eq.tipo === baseEq.tipo && Math.hypot(eq.x - baseEq.x, eq.y - baseEq.y) <= 4.0
    );
    if (!exists) {
      nextEquipment.push({
        id: `base-restored-eq-${nextEquipment.length}`,
        tipo: baseEq.tipo,
        x: clampCoordinate(baseEq.x, 3, 97),
        y: clampCoordinate(baseEq.y, 3, 97),
        color: baseEq.color || '#f97316',
        ...(typeof baseEq.rotation === 'number' ? { rotation: baseEq.rotation } : {}),
        ...(typeof baseEq.scale === 'number' ? { scale: baseEq.scale } : {}),
      });
    }
  }

  const refPoly = extractReferencePolygon(nextEquipment, board.frames[0]?.zonas);
  const basePlayers = Array.isArray(base.jugadores) ? base.jugadores : [];
  const preserveSideSplit =
    promptExplicitlyAddsExtraJokers(promptText) &&
    !promptSpecifiesInteriorOnlyJokers(promptText);

  const nextFrames: AnimationFrame[] = board.frames.map((frame) => {
    const players = frame.jugadores.map((p) => ({ ...p }));
    const matched = new Set<number>();

    for (const bp of basePlayers) {
      const baseNeutralInside =
        bp.equipo === 'neutral' && refPoly.length >= 3 ? isPointInPolygon(bp, refPoly) : null;
      const spatialOk = (vp: (typeof players)[number]): boolean =>
        baseNeutralInside === null || isPointInPolygon(vp, refPoly) === baseNeutralInside;

      let matchIdx = players.findIndex(
        (vp, idx) =>
          !matched.has(idx) && vp.id === bp.id && vp.equipo === bp.equipo && spatialOk(vp)
      );
      if (matchIdx < 0 && bp.equipo === 'neutral' && bp.sigla) {
        matchIdx = players.findIndex(
          (vp, idx) =>
            !matched.has(idx) &&
            vp.equipo === 'neutral' &&
            vp.sigla?.toUpperCase() === bp.sigla?.toUpperCase() &&
            spatialOk(vp)
        );
      }
      if (matchIdx < 0) {
        matchIdx = players.findIndex(
          (vp, idx) =>
            !matched.has(idx) &&
            vp.equipo === bp.equipo &&
            vp.dorsal === bp.dorsal &&
            spatialOk(vp)
        );
      }
      if (matchIdx < 0 && bp.equipo !== 'neutral') {
        matchIdx = players.findIndex((vp, idx) => !matched.has(idx) && vp.equipo === bp.equipo);
      }
      if (matchIdx < 0 && bp.equipo === 'neutral') {
        matchIdx = players.findIndex(
          (vp, idx) => !matched.has(idx) && vp.equipo === 'neutral' && spatialOk(vp)
        );
      }
      // If variant relocated or corrected an existing neutral joker without explicitly asking
      // to ADD another joker, reconcile it by id/sigla/dorsal instead of cloning a phantom joker.
      if (matchIdx < 0 && bp.equipo === 'neutral' && !preserveSideSplit) {
        matchIdx = players.findIndex(
          (vp, idx) =>
            !matched.has(idx) &&
            vp.equipo === 'neutral' &&
            (vp.id === bp.id ||
              (Boolean(bp.sigla) && vp.sigla?.toUpperCase() === bp.sigla?.toUpperCase()) ||
              vp.dorsal === bp.dorsal)
        );
        if (matchIdx < 0) {
          matchIdx = players.findIndex(
            (vp, idx) => !matched.has(idx) && vp.equipo === 'neutral'
          );
        }
      }

      if (matchIdx >= 0) {
        matched.add(matchIdx);
        continue;
      }

      if (bp.equipo === 'neutral') {
        for (let vi = 0; vi < players.length; vi++) {
          if (matched.has(vi)) continue;
          const vp = players[vi];
          if (vp.equipo === 'neutral' && (vp.dorsal === bp.dorsal || vp.id === bp.id)) {
            let nextD = 1;
            while (
              nextD === bp.dorsal ||
              players.some((o) => o.equipo === 'neutral' && o.dorsal === nextD)
            ) {
              nextD++;
            }
            vp.dorsal = nextD;
            vp.id = `neutral-c${nextD}`;
            vp.sigla = `C${nextD}`;
            vp.nombre = `Comodín ${nextD}`;
          }
        }
      }

      const restoredPos =
        refPoly.length >= 3 && isPointInPolygon(bp, refPoly)
          ? projectPointStrictlyInsidePolygon({ x: bp.x, y: bp.y }, refPoly, 2.4)
          : { x: clampCoordinate(bp.x, 4, 96), y: clampCoordinate(bp.y, 4, 96) };

      players.push({
        id: players.some((p) => p.id === bp.id) ? `${bp.id}-base` : bp.id,
        dorsal: bp.dorsal,
        nombre: bp.nombre,
        equipo: bp.equipo,
        ...(bp.customColor ? { customColor: bp.customColor } : {}),
        ...(bp.customTextColor ? { customTextColor: bp.customTextColor } : {}),
        ...(bp.sigla ? { sigla: bp.sigla } : {}),
        ...(bp.posicion ? { posicion: bp.posicion } : bp.isGK ? { posicion: 'POR' } : {}),
        x: restoredPos.x,
        y: restoredPos.y,
      });
    }

    const nextBalls = frame.pelotas.map((b) => ({ ...b }));

    if (refPoly.length >= 3) {
      const interior = players.filter((p) => isPointInPolygon(p, refPoly));
      if (interior.length > 0) {
        const oldInterior = new Map<string, PolygonPoint>(
          interior.map((p) => [p.id, { x: p.x, y: p.y }])
        );
        const posMap = new Map<string, PolygonPoint>(
          interior.map((p) => [p.id, { x: p.x, y: p.y }])
        );
        const exteriorObs = players
          .filter((p) => !posMap.has(p.id))
          .map((p) => ({ x: p.x, y: p.y }));
        resolveInteriorPolygonPositions(
          interior.map((p) => p.id),
          posMap,
          refPoly,
          exteriorObs,
          MIN_PLAYER_SEPARATION,
          2.4
        );
        for (const p of interior) {
          const resolved = posMap.get(p.id);
          const oldP = oldInterior.get(p.id);
          if (resolved) {
            p.x = resolved.x;
            p.y = resolved.y;
            if (oldP && (oldP.x !== resolved.x || oldP.y !== resolved.y)) {
              for (const b of nextBalls) {
                if (Math.hypot(b.x - oldP.x, b.y - oldP.y) <= 2.2) {
                  b.x = resolved.x;
                  b.y = resolved.y;
                }
              }
            }
          }
        }
      }
    }

    return {
      ...frame,
      jugadores: players,
      pelotas: nextBalls,
    };
  });

  return {
    ...board,
    equipment: nextEquipment,
    frames: nextFrames,
  };
}

/**
 * Recognizes explicit finishing / shot-on-goal intent across the mandatory Spanish coaching vocabulary:
 * finalización/finalizar, definición/definir, remate/rematar, disparo/disparar,
 * tiro al arco/tiro, patear/patear al arco, chutar, gol.
 */
export function requiresFinishingShot(promptText?: string): boolean {
  const norm = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!norm) return false;
  return (
    /\b(?:finalizacion|finaliz(?:ar|a|an|ando|o)|definicion|defin(?:ir|e|en|iendo)|remat(?:e|es|ar|a|an|ando)|dispar(?:o|os|ar|a|an|ando)|tiro\s+al\s+arco|tiros?(?!\s+de\s+esquina)|pate(?:ar|a|an|ando|o)(?:\s+al\s+arco)?|chut(?:ar|a|an|ando|e|o)|gol(?:es)?|a\s+gol)\b/.test(
      norm
    )
  );
}

interface ResolvedGoalMouthTarget {
  goalX: number;
  goalY: number;
  netX: number;
  netY: number;
  isFixed: boolean;
}

function collectGoalMouthTargets(
  equipment: ReadonlyArray<PitchEquipment>,
  fixedGoalAnchors?: ReadonlyArray<{ lineX: number; yMin: number; yMax: number }>
): ResolvedGoalMouthTarget[] {
  const targets: ResolvedGoalMouthTarget[] = [];

  for (const eq of equipment) {
    if (eq.tipo !== 'arco') continue;
    const rotDeg = typeof eq.rotation === 'number' && Number.isFinite(eq.rotation) ? eq.rotation : 90;
    const rad = (rotDeg * Math.PI) / 180;
    // Opening unit vector is (-sin(rad), cos(rad)); net interior is opposite: (+sin(rad), -cos(rad))
    const netDx = Math.sin(rad);
    const netDy = -Math.cos(rad);
    targets.push({
      goalX: eq.x,
      goalY: eq.y,
      netX: clampCoordinate(eq.x + netDx * 1.8, 0.8, 99.2),
      netY: clampCoordinate(eq.y + netDy * 1.8, 2.0, 98.0),
      isFixed: false,
    });
  }

  for (const fg of fixedGoalAnchors || []) {
    const cy = clampCoordinate((fg.yMin + fg.yMax) / 2, 10, 90);
    const netX = fg.lineX >= 50 ? clampCoordinate(fg.lineX + 1.8, 1.0, 99.2) : clampCoordinate(fg.lineX - 1.8, 0.8, 99.0);
    targets.push({
      goalX: fg.lineX,
      goalY: cy,
      netX,
      netY: cy,
      isFixed: true,
    });
  }

  return targets;
}

/**
 * Guarantees that when the prompt requests a finishing shot (`requiresFinishingShot`)
 * and at least one fixed or movable goal exists in the scene, the LAST step includes
 * a clear ball vector finishing inside the goal mouth (crossing the goal line),
 * preventing the ball from stopping in front of a defender or flying away from goal.
 */
export function enforceFinishingShotOnLastFrame(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  fixedGoalAnchors?: ReadonlyArray<{ lineX: number; yMin: number; yMax: number }>,
  promptText?: string,
  isPitchFlipped?: boolean
): AnimationFrame[] {
  if (!requiresFinishingShot(promptText) || frames.length === 0) {
    return frames as AnimationFrame[];
  }

  const goalTargets = collectGoalMouthTargets(equipment, fixedGoalAnchors);
  if (goalTargets.length === 0) {
    return frames as AnimationFrame[];
  }

  const lastIdx = frames.length - 1;
  const lastFrame = frames[lastIdx];
  const prevFrame = lastIdx > 0 ? frames[lastIdx - 1] : null;
  const attackers = lastFrame.jugadores.filter((p) => p.equipo === 'A' && p.dorsal !== 1);
  const candidateShooters =
    attackers.length > 0
      ? attackers
      : lastFrame.jugadores.filter((p) => p.equipo === 'A' || p.equipo === 'neutral');
  if (candidateShooters.length === 0) {
    return frames as AnimationFrame[];
  }

  // Prefer movable goals when present near play; otherwise attack the regulation goal matching pitch orientation
  const movableGoals = goalTargets.filter((g) => !g.isFixed);
  let targetGoal: ResolvedGoalMouthTarget;
  if (movableGoals.length > 0) {
    const refBall = lastFrame.pelotas[0] ?? prevFrame?.pelotas[0] ?? candidateShooters[0];
    targetGoal = movableGoals.reduce((best, cur) =>
      Math.hypot(cur.goalX - refBall.x, cur.goalY - refBall.y) <
      Math.hypot(best.goalX - refBall.x, best.goalY - refBall.y)
        ? cur
        : best
    );
  } else if (goalTargets.length >= 2) {
    targetGoal = isPitchFlipped
      ? goalTargets.reduce((a, b) => (a.goalX < b.goalX ? a : b))
      : goalTargets.reduce((a, b) => (a.goalX > b.goalX ? a : b));
  } else {
    targetGoal = goalTargets[0];
  }

  // Pick the shooter: attacker closest to the target goal (or to the ball on the previous/last frame)
  const shooter = candidateShooters.reduce((best, cur) => {
    const dCur = Math.hypot(cur.x - targetGoal.goalX, cur.y - targetGoal.goalY);
    const dBest = Math.hypot(best.x - targetGoal.goalX, best.y - targetGoal.goalY);
    return dCur < dBest ? cur : best;
  });

  // Check if a valid finishing arrow into the goal mouth already exists on the last frame
  const hasValidShotArrow = lastFrame.flechas.some((arr) => {
    if (arr.tipo !== 'pase' && arr.tipo !== 'curva_flecha') return false;
    const endsInGoalMouth = Math.hypot(arr.x2 - targetGoal.netX, arr.y2 - targetGoal.netY) <= 3.6;
    const startsTowardGoal =
      Math.hypot(arr.x1 - targetGoal.netX, arr.y1 - targetGoal.netY) >
      Math.hypot(arr.x2 - targetGoal.netX, arr.y2 - targetGoal.netY) + 2.0;
    return endsInGoalMouth && startsTowardGoal;
  });

  const shotOriginX = Number(shooter.x.toFixed(2));
  const shotOriginY = Number(shooter.y.toFixed(2));
  const shotEndX = Number(targetGoal.netX.toFixed(2));
  const shotEndY = Number(targetGoal.netY.toFixed(2));

  // Filter out contradictory/backward ball pass arrows from the shooter on the last frame
  const cleanedArrows = hasValidShotArrow
    ? lastFrame.flechas
    : lastFrame.flechas.filter((arr) => {
        if (arr.tipo !== 'pase' && arr.tipo !== 'curva_flecha') return true;
        const fromShooter = Math.hypot(arr.x1 - shotOriginX, arr.y1 - shotOriginY) <= 6.5;
        if (!fromShooter) return true;
        const distStartToGoal = Math.hypot(arr.x1 - targetGoal.goalX, arr.y1 - targetGoal.goalY);
        const distEndToGoal = Math.hypot(arr.x2 - targetGoal.goalX, arr.y2 - targetGoal.goalY);
        // Keep only if it progresses cleanly into the goal
        return distEndToGoal < distStartToGoal - 1.5 && Math.hypot(arr.x2 - shotEndX, arr.y2 - shotEndY) <= 4.0;
      });

  const nextArrows = hasValidShotArrow
    ? cleanedArrows
    : [
        ...cleanedArrows,
        {
          id: `arr-finish-shot-${lastFrame.paso}`,
          tipo: 'pase' as const,
          x1: shotOriginX,
          y1: shotOriginY,
          x2: shotEndX,
          y2: shotEndY,
          color: '#facc15',
          trajectory: 'raso' as const,
        },
      ];

  // Ensure the ball on the last frame crosses the goal line into the mouth (when >= 2 frames)
  const nextPelotas =
    frames.length >= 2
      ? lastFrame.pelotas.length > 0
        ? lastFrame.pelotas.map((b, bi) =>
            bi === 0 ? { ...b, x: shotEndX, y: shotEndY } : b
          )
        : [{ id: 'ai-ball-0', x: shotEndX, y: shotEndY }]
      : lastFrame.pelotas.length > 0
        ? lastFrame.pelotas
        : [{ id: 'ai-ball-0', x: shotOriginX, y: shotOriginY }];

  return frames.map((fg, idx) =>
    idx === lastIdx
      ? {
          ...fg,
          flechas: nextArrows,
          pelotas: nextPelotas,
        }
      : fg
  );
}

/**
 * Computes two clean opposite-flank exterior joker slots (C1 above, C2 below)
 * around the central axis of a linear drill or 1v1 duel without a closed cone polygon.
 * Guarantees separation from the running corridor, central cones/plates, goals, and players.
 */
export function computeLinearDuelExteriorJokerSlots(
  players: ReadonlyArray<{ x: number; y: number; equipo?: PitchTeamId }>,
  equipment: ReadonlyArray<PitchEquipment>,
  surface: { minX: number; maxX: number; minY: number; maxY: number } = {
    minX: 6,
    maxX: 94,
    minY: 7,
    maxY: 93,
  }
): [PolygonPoint, PolygonPoint] {
  const conesAndPlates = equipment.filter((e) => e.tipo === 'cono' || e.tipo === 'plato');
  const goals = equipment.filter((e) => e.tipo === 'arco');
  const fieldPlayers = players.filter((p) => p.equipo !== 'neutral');

  // Determine the duel axis anchor X (prefer central cone/plate, else midpoint of attackers & defenders)
  let axisX = 50;
  let axisY = 50;
  if (conesAndPlates.length > 0) {
    axisX = conesAndPlates.reduce((s, e) => s + e.x, 0) / conesAndPlates.length;
    axisY = conesAndPlates.reduce((s, e) => s + e.y, 0) / conesAndPlates.length;
  } else if (fieldPlayers.length > 0) {
    axisX = fieldPlayers.reduce((s, p) => s + p.x, 0) / fieldPlayers.length;
    axisY = fieldPlayers.reduce((s, p) => s + p.y, 0) / fieldPlayers.length;
  }

  // Keep axisX well inside the play area and away from any goal mouth
  for (const g of goals) {
    if (Math.abs(axisX - g.x) < 12) {
      axisX = g.x >= 50 ? Math.max(surface.minX + 12, g.x - 16) : Math.min(surface.maxX - 12, g.x + 16);
    }
  }
  axisX = clampCoordinate(axisX, surface.minX + 8, surface.maxX - 8);

  const allYs = [
    ...fieldPlayers.map((p) => p.y),
    ...conesAndPlates.map((e) => e.y),
  ];
  const minPlayY = allYs.length > 0 ? Math.min(...allYs) : axisY;
  const maxPlayY = allYs.length > 0 ? Math.max(...allYs) : axisY;

  const corridorHalfWidth = Math.max(15, (maxPlayY - minPlayY) / 2 + 11);
  let topY = clampCoordinate(Math.min(minPlayY - 12, axisY - corridorHalfWidth), surface.minY + 2, Math.max(surface.minY + 4, axisY - 14));
  let botY = clampCoordinate(Math.max(maxPlayY + 12, axisY + corridorHalfWidth), Math.min(surface.maxY - 4, axisY + 14), surface.maxY - 2);

  // Fine-tune clearance from cones, goals, and players
  const ensureClear = (pt: PolygonPoint, yDir: -1 | 1): PolygonPoint => {
    let best = { ...pt };
    const candidates: PolygonPoint[] = [
      best,
      { x: clampCoordinate(best.x - 6, surface.minX + 4, surface.maxX - 4), y: best.y },
      { x: clampCoordinate(best.x + 6, surface.minX + 4, surface.maxX - 4), y: best.y },
      { x: best.x, y: clampCoordinate(best.y + yDir * 5, surface.minY + 2, surface.maxY - 2) },
    ];
    for (const c of candidates) {
      const clearEq = isPointClearOfConesAndGoals(c, equipment);
      const clearPlayers = fieldPlayers.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= 8.5);
      if (clearEq && clearPlayers) {
        best = c;
        break;
      }
    }
    return {
      x: clampCoordinate(best.x, surface.minX + 3, surface.maxX - 3),
      y: clampCoordinate(best.y, surface.minY + 2, surface.maxY - 2),
    };
  };

  topY = clampCoordinate(topY, surface.minY + 2, 42);
  botY = clampCoordinate(botY, 58, surface.maxY - 2);

  return [
    ensureClear({ x: axisX, y: topY }, -1),
    ensureClear({ x: axisX, y: botY }, 1),
  ];
}

/**
 * Sanitizes defender positioning in linear 1v1 duels so:
 * - No Team B defender is ever placed behind a goal line / outside tactical context.
 * - The primary defender maintains logical frontal opposition between the attacker and the goal.
 */
export function sanitizeLinearDuelDefenders(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  fixedGoalAnchors?: ReadonlyArray<{ lineX: number; yMin: number; yMax: number }>,
  promptText?: string
): AnimationFrame[] {
  const norm = (promptText || '').toLowerCase();
  const isOneVsOne = /\b1\s*(?:v|vs\.?|contra)\s*1\b/.test(norm);
  if (frames.length === 0) return frames as AnimationFrame[];

  const refPoly = extractReferencePolygon(equipment, frames[0]?.zonas);
  // Only apply to linear / non-polygon duels
  if (refPoly.length >= 3) return frames as AnimationFrame[];

  const goalTargets = collectGoalMouthTargets(equipment, fixedGoalAnchors);
  if (goalTargets.length === 0) return frames as AnimationFrame[];

  const firstA = frames[0].jugadores.filter((p) => p.equipo === 'A' && p.dorsal !== 1);
  const firstB = frames[0].jugadores.filter((p) => p.equipo === 'B' && p.dorsal !== 1);
  if (firstA.length === 0 || firstB.length === 0) return frames as AnimationFrame[];
  if (!isOneVsOne && firstA.length > 2) return frames as AnimationFrame[];

  const primaryGoal = goalTargets.reduce((best, cur) => {
    const a = firstA[0];
    return Math.hypot(cur.goalX - a.x, cur.goalY - a.y) <
      Math.hypot(best.goalX - a.x, best.goalY - a.y)
      ? cur
      : best;
  });

  const goalOnRight = primaryGoal.goalX >= firstA[0].x;

  return frames.map((frame) => {
    const attacker = frame.jugadores.find((p) => p.equipo === 'A' && p.dorsal !== 1);
    if (!attacker) return frame;

    let keptPrimaryDefender = false;
    const nextPlayers: PitchPlayer[] = [];

    for (const p of frame.jugadores) {
      if (p.equipo !== 'B' || p.dorsal === 1) {
        nextPlayers.push(p);
        continue;
      }

      const isBehindGoal = goalOnRight
        ? p.x >= primaryGoal.goalX - 1.5
        : p.x <= primaryGoal.goalX + 1.5;

      // In explicit 1v1, drop any stray extra Team B defender placed behind the goal
      if (isOneVsOne && keptPrimaryDefender && isBehindGoal) {
        continue;
      }

      if (!keptPrimaryDefender) {
        keptPrimaryDefender = true;
        // Ensure logical frontal opposition between attacker and goal
        const needsFrontalFix =
          isBehindGoal ||
          (goalOnRight ? p.x < attacker.x - 6 : p.x > attacker.x + 6);
        if (needsFrontalFix) {
          const midX = clampCoordinate(
            attacker.x + (primaryGoal.goalX - attacker.x) * 0.52,
            8,
            92
          );
          const safeX = goalOnRight
            ? Math.min(midX, primaryGoal.goalX - 6)
            : Math.max(midX, primaryGoal.goalX + 6);
          const safeY = clampCoordinate(
            attacker.y + (primaryGoal.goalY - attacker.y) * 0.5,
            10,
            90
          );
          nextPlayers.push({ ...p, x: safeX, y: safeY });
        } else {
          nextPlayers.push(p);
        }
      } else if (isBehindGoal) {
        // Pull any additional defender strictly in front of the goal line
        const pulledX = goalOnRight
          ? clampCoordinate(primaryGoal.goalX - 7, 8, 92)
          : clampCoordinate(primaryGoal.goalX + 7, 8, 92);
        nextPlayers.push({ ...p, x: pulledX });
      } else {
        nextPlayers.push(p);
      }
    }

    return {
      ...frame,
      jugadores: nextPlayers,
    };
  });
}
