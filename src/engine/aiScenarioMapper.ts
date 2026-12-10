import {
  AnimationFrame,
  ArrowStyleType,
  BoardState,
  EquipmentType,
  GeminiScenario,
  GeminiZone,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  TeamAppearance,
  TeamId,
} from '../types/tactical';
import { clampNormSize } from '../utils/coordinates';
import { getBasePitchMode, isHalfOrAreaMode } from '../utils/pitchOverlays';
import {
  clampEquipmentScale,
  clampFillOpacity,
  clampTextFontSize,
  sanitizeBoardState,
  sanitizeZones,
} from './polygonValidation';
import { sanitizeSafeColor, sanitizeText } from '../utils/sanitize';

export interface SurfaceRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface FixedGoalAnchor {
  side: 'left' | 'right';
  lineX: number;
  yMin: number;
  yMax: number;
  dedupRadiusX: number;
  dedupMarginY: number;
}

export interface PitchSurfaceMatrix {
  pitchMode: PitchMode;
  isPitchFlipped: boolean;
  playable: SurfaceRect;
  innerSafe: SurfaceRect;
  fixedGoals: FixedGoalAnchor[];
}

export const MATERIAL_LABEL_TO_TYPE: Readonly<Record<string, EquipmentType>> = {
  Conos: 'cono',
  Platos: 'plato',
  Pelotas: 'pelota',
  'Arcos móviles': 'arco',
  Vallas: 'valla',
  Escaleras: 'escalera',
  'Picas / Estacas': 'estaca',
};

export const QUICK_MATERIAL_LABELS: readonly string[] = Object.keys(
  MATERIAL_LABEL_TO_TYPE
);

export type TacticalLaneId =
  | 'exterior_izq'
  | 'interior_izq'
  | 'central'
  | 'interior_der'
  | 'exterior_der';

export interface TacticalLaneBand {
  id: TacticalLaneId;
  label: string;
  yMin: number;
  yMax: number;
}

export const TACTICAL_FIVE_LANES: readonly TacticalLaneBand[] = [
  { id: 'exterior_izq', label: 'Carril Exterior Izquierdo (Superior)', yMin: 4, yMax: 18 },
  { id: 'interior_izq', label: 'Carril Interior Izquierdo (Half-space)', yMin: 21, yMax: 38 },
  { id: 'central', label: 'Carril Central', yMin: 41, yMax: 59 },
  { id: 'interior_der', label: 'Carril Interior Derecho (Half-space)', yMin: 62, yMax: 79 },
  { id: 'exterior_der', label: 'Carril Exterior Derecho (Inferior)', yMin: 82, yMax: 96 },
] as const;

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

export type TacticalLaneNumber = 1 | 2 | 3 | 4 | 5;
export type TacticalStructureKind = '4-3-3' | '4-2-3-1' | '4-4-2' | 'generic';
export type TacticalWingerMode = 'amplitud' | 'interno';

export interface ResolvedTacticalLaneSpec {
  laneNumber: TacticalLaneNumber;
  id: TacticalLaneId;
  label: string;
  yMin: number;
  yMax: number;
  yCenter: number;
}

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

export function detectTacticalStructureFromPrompt(promptText?: string): {
  structure: TacticalStructureKind;
  wingerMode: TacticalWingerMode;
} {
  const text = (promptText || '').trim();
  let structure: TacticalStructureKind = 'generic';
  if (/1?\s*-?\s*4\s*-?\s*2\s*-?\s*3\s*-?\s*1|4-2-3-1/i.test(text)) {
    structure = '4-2-3-1';
  } else if (
    /1?\s*-?\s*4\s*-?\s*4\s*-?\s*2|4-4-2|doble\s*(?:cinco|5|pivote)/i.test(text)
  ) {
    structure = '4-4-2';
  } else if (
    /1?\s*-?\s*4\s*-?\s*3\s*-?\s*3|4-3-3|trivote|\binteriores\b/i.test(text)
  ) {
    structure = '4-3-3';
  }

  const wingerMode: TacticalWingerMode =
    /carril(?:es)?\s*intern[oa]s?|por\s+dentro|extremos?\s+(?:cerrad[oa]s?|por\s+dentro|entre\s+l[ií]neas)|juego\s+entre\s+l[ií]neas|interiorizar/i.test(
      text
    )
      ? 'interno'
      : 'amplitud';

  return { structure, wingerMode };
}

export function resolveExpectedLaneForDorsal(
  dorsal: number,
  structure: TacticalStructureKind = 'generic',
  wingerMode: TacticalWingerMode = 'amplitud'
): TacticalLaneNumber | null {
  switch (dorsal) {
    case 1:
      return 3;
    case 4:
      return 1;
    case 2:
      return 2;
    case 6:
      return 4;
    case 3:
      return 5;
    case 5:
      return structure === '4-2-3-1' || structure === '4-4-2' ? 4 : 3;
    case 8:
      return 2;
    case 10:
      return structure === '4-3-3' ? 4 : 2;
    case 7:
      return wingerMode === 'interno' ? 2 : 1;
    case 11:
      return wingerMode === 'interno' ? 4 : 5;
    case 9:
      return 3;
    default:
      return null;
  }
}

const DEFAULT_TEAM_APPEARANCE: TeamAppearance = {
  nombreA: 'Equipo A',
  colorA: '#ef4444',
  colorTextoA: '#ffffff',
  nombreB: 'Equipo B',
  colorB: '#3b82f6',
  colorTextoB: '#ffffff',
};

const DEFAULT_EQUIPMENT_COLORS: Readonly<
  Record<Exclude<EquipmentType, 'pelota'>, string>
> = {
  cono: '#f97316',
  plato: '#facc15',
  valla: '#38bdf8',
  escalera: '#facc15',
  arco: '#ffffff',
  estaca: '#facc15',
};

export function mapMaterialLabelsToEquipmentTypes(
  labels: ReadonlyArray<string>
): EquipmentType[] {
  const result: EquipmentType[] = [];
  const seen = new Set<EquipmentType>();

  for (const raw of labels) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;

    let mapped = MATERIAL_LABEL_TO_TYPE[trimmed];
    if (!mapped) {
      const lower = trimmed.toLowerCase();
      if (/cono/.test(lower)) mapped = 'cono';
      else if (/plato|seta|chino|tortuguita/.test(lower)) mapped = 'plato';
      else if (/pelota|bal[oó]n/.test(lower)) mapped = 'pelota';
      else if (/arco|porter[ií]a/.test(lower)) mapped = 'arco';
      else if (/valla/.test(lower)) mapped = 'valla';
      else if (/escalera/.test(lower)) mapped = 'escalera';
      else if (/pica|estaca|mu[ñn]eco/.test(lower)) mapped = 'estaca';
    }

    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      result.push(mapped);
    }
  }

  return result;
}

/**
 * Exact normalized (0..100) surface matrices derived verbatim from PitchSVG.tsx
 * (VIEW_W = 1000, VIEW_H = 650), including fixed regulation goals.
 */
export function getPitchSurfaceMatrix(
  pitchMode: PitchMode,
  isPitchFlipped = false
): PitchSurfaceMatrix {
  const baseMode = getBasePitchMode(pitchMode);
  const flipped = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);

  if (baseMode === 'f9') {
    return {
      pitchMode,
      isPitchFlipped: false,
      playable: { minX: 5.5, maxX: 94.5, minY: 8.46, maxY: 91.54 },
      innerSafe: { minX: 7.0, maxX: 93.0, minY: 10.5, maxY: 89.5 },
      fixedGoals: [
        {
          side: 'left',
          lineX: 5.5,
          yMin: 44.62,
          yMax: 55.38,
          dedupRadiusX: 11,
          dedupMarginY: 16,
        },
        {
          side: 'right',
          lineX: 94.5,
          yMin: 44.62,
          yMax: 55.38,
          dedupRadiusX: 11,
          dedupMarginY: 16,
        },
      ],
    };
  }

  if (baseMode === 'media') {
    return {
      pitchMode,
      isPitchFlipped: flipped,
      playable: flipped
        ? { minX: 4.5, maxX: 96.0, minY: 4.62, maxY: 95.38 }
        : { minX: 4.0, maxX: 95.5, minY: 4.62, maxY: 95.38 },
      innerSafe: flipped
        ? { minX: 6.2, maxX: 94.5, minY: 7.0, maxY: 93.0 }
        : { minX: 5.5, maxX: 93.8, minY: 7.0, maxY: 93.0 },
      fixedGoals: [
        {
          side: flipped ? 'left' : 'right',
          lineX: flipped ? 4.5 : 95.5,
          yMin: 42.31,
          yMax: 57.69,
          dedupRadiusX: 13,
          dedupMarginY: 20,
        },
      ],
    };
  }

  if (baseMode === 'area') {
    return {
      pitchMode,
      isPitchFlipped: flipped,
      playable: flipped
        ? { minX: 6.5, maxX: 96.5, minY: 3.85, maxY: 96.15 }
        : { minX: 3.5, maxX: 93.5, minY: 3.85, maxY: 96.15 },
      innerSafe: flipped
        ? { minX: 8.0, maxX: 95.0, minY: 6.5, maxY: 93.5 }
        : { minX: 5.0, maxX: 92.0, minY: 6.5, maxY: 93.5 },
      fixedGoals: [
        {
          side: flipped ? 'left' : 'right',
          lineX: flipped ? 6.5 : 93.5,
          yMin: 38.46,
          yMax: 61.54,
          dedupRadiusX: 13,
          dedupMarginY: 20,
        },
      ],
    };
  }

  if (baseMode === 'liso') {
    return {
      pitchMode,
      isPitchFlipped: false,
      playable: { minX: 3.5, maxX: 96.5, minY: 4.62, maxY: 95.38 },
      innerSafe: { minX: 5.5, maxX: 94.5, minY: 7.5, maxY: 92.5 },
      fixedGoals: [],
    };
  }

  return {
    pitchMode,
    isPitchFlipped: false,
    playable: { minX: 3.5, maxX: 96.5, minY: 4.62, maxY: 95.38 },
    innerSafe: { minX: 5.0, maxX: 95.0, minY: 7.0, maxY: 93.0 },
    fixedGoals: [
      {
        side: 'left',
        lineX: 3.5,
        yMin: 44.15,
        yMax: 55.85,
        dedupRadiusX: 11,
        dedupMarginY: 16,
      },
      {
        side: 'right',
        lineX: 96.5,
        yMin: 44.15,
        yMax: 55.85,
        dedupRadiusX: 11,
        dedupMarginY: 16,
      },
    ],
  };
}

export function isDuplicateOfFixedGoal(
  x: number,
  y: number,
  matrix: PitchSurfaceMatrix
): boolean {
  return matrix.fixedGoals.some(
    (goal) =>
      Math.abs(x - goal.lineX) <= goal.dedupRadiusX &&
      y >= goal.yMin - goal.dedupMarginY &&
      y <= goal.yMax + goal.dedupMarginY
  );
}

export function isOverlappingExistingGoal(
  x: number,
  y: number,
  existingGoals: ReadonlyArray<{ x: number; y: number }>
): boolean {
  return existingGoals.some((g) => Math.hypot(x - g.x, y - g.y) <= 8);
}

interface CoordScaleDetection {
  scaleX: number;
  scaleY: number;
}

function detectScenarioCoordScale(scenario: GeminiScenario): CoordScaleDetection {
  let maxX = -Infinity;
  let maxY = -Infinity;
  let minNonNeg = Infinity;
  let finiteCount = 0;

  const inspectX = (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v > maxX) maxX = v;
      if (v >= 0 && v < minNonNeg) minNonNeg = v;
      finiteCount += 1;
    }
  };
  const inspectY = (v: unknown) => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v > maxY) maxY = v;
      if (v >= 0 && v < minNonNeg) minNonNeg = v;
      finiteCount += 1;
    }
  };
  const inspectZone = (z: GeminiZone | undefined) => {
    if (!z) return;
    inspectX(z.x);
    inspectY(z.y);
    if (typeof z.x === 'number' && typeof z.width === 'number') {
      inspectX(z.x + z.width);
    }
    if (typeof z.y === 'number' && typeof z.height === 'number') {
      inspectY(z.y + z.height);
    }
    if (Array.isArray(z.points)) {
      for (const pt of z.points) {
        inspectX(pt?.x);
        inspectY(pt?.y);
      }
    }
  };

  for (const m of scenario.materialesEnCancha || []) {
    inspectX(m?.x);
    inspectY(m?.y);
  }
  for (const z of scenario.zonasEnCancha || []) {
    inspectZone(z);
  }
  for (const fg of scenario.fotogramas || []) {
    for (const j of fg?.jugadores || []) {
      inspectX(j?.x);
      inspectY(j?.y);
    }
    for (const b of fg?.pelotas || []) {
      inspectX(b?.x);
      inspectY(b?.y);
    }
    for (const a of fg?.flechas || []) {
      inspectX(a?.x1);
      inspectY(a?.y1);
      inspectX(a?.x2);
      inspectY(a?.y2);
    }
    for (const t of fg?.textos || []) {
      inspectX(t?.x);
      inspectY(t?.y);
    }
    for (const z of fg?.zonas || []) {
      inspectZone(z);
    }
  }

  if (finiteCount === 0) {
    return { scaleX: 1, scaleY: 1 };
  }

  const maxAny = Math.max(maxX, maxY);
  if (finiteCount >= 2 && maxAny > 0 && maxAny <= 1.05 && minNonNeg >= 0) {
    return { scaleX: 100, scaleY: 100 };
  }

  if (maxX > 105 || maxY > 105) {
    return {
      scaleX: 100 / Math.max(1000, maxX),
      scaleY: 100 / Math.max(650, maxY),
    };
  }

  return { scaleX: 1, scaleY: 1 };
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function clampRectValue(val: number, min: number, max: number): number {
  return round2(Math.max(min, Math.min(max, val)));
}

function projectCoordPair(
  rawX: number,
  rawY: number,
  scale: CoordScaleDetection,
  matrix: PitchSurfaceMatrix,
  clampRect: SurfaceRect
): { x: number; y: number } {
  const safeRawX = typeof rawX === 'number' && Number.isFinite(rawX) ? rawX : 50;
  const safeRawY = typeof rawY === 'number' && Number.isFinite(rawY) ? rawY : 50;

  const normX = Math.max(0, Math.min(100, safeRawX * scale.scaleX));
  const normY = Math.max(0, Math.min(100, safeRawY * scale.scaleY));

  const spanX = matrix.playable.maxX - matrix.playable.minX;
  const spanY = matrix.playable.maxY - matrix.playable.minY;

  const projectedX = matrix.playable.minX + (normX / 100) * spanX;
  const projectedY = matrix.playable.minY + (normY / 100) * spanY;

  return {
    x: clampRectValue(projectedX, clampRect.minX, clampRect.maxX),
    y: clampRectValue(projectedY, clampRect.minY, clampRect.maxY),
  };
}

function projectZone(
  rawZone: GeminiZone,
  id: string,
  scale: CoordScaleDetection,
  matrix: PitchSurfaceMatrix
): PitchZone | null {
  if (!rawZone || typeof rawZone !== 'object') return null;

  const forma =
    rawZone.forma === 'ellipse' ||
    rawZone.forma === 'polygon' ||
    rawZone.forma === 'triangle'
      ? rawZone.forma
      : 'rect';
  const strokeColor = sanitizeSafeColor(rawZone.color, '#facc15');
  const fillColor = strokeColor;
  const fillOpacity = clampFillOpacity(rawZone.fillOpacity, 0.24);

  if (forma === 'polygon' && Array.isArray(rawZone.points) && rawZone.points.length >= 3) {
    const projectedPoints = rawZone.points
      .filter(
        (pt) =>
          pt &&
          typeof pt.x === 'number' &&
          typeof pt.y === 'number' &&
          Number.isFinite(pt.x) &&
          Number.isFinite(pt.y)
      )
      .map((pt) =>
        projectCoordPair(pt.x, pt.y, scale, matrix, matrix.playable)
      );

    const validated = sanitizeZones([
      {
        id,
        forma: 'polygon',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        points: projectedPoints,
        color: strokeColor,
        fillColor,
        strokeColor,
        fillOpacity,
      },
    ]);
    return validated[0] ?? null;
  }

  const rawX = typeof rawZone.x === 'number' && Number.isFinite(rawZone.x) ? rawZone.x : 0;
  const rawY = typeof rawZone.y === 'number' && Number.isFinite(rawZone.y) ? rawZone.y : 0;
  const rawW = typeof rawZone.width === 'number' && Number.isFinite(rawZone.width) ? rawZone.width : 0;
  const rawH = typeof rawZone.height === 'number' && Number.isFinite(rawZone.height) ? rawZone.height : 0;

  if (rawW <= 0 || rawH <= 0) return null;

  const p1 = projectCoordPair(rawX, rawY, scale, matrix, matrix.playable);
  const p2 = projectCoordPair(rawX + rawW, rawY + rawH, scale, matrix, matrix.playable);

  const width = clampNormSize(p2.x - p1.x);
  const height = clampNormSize(p2.y - p1.y);

  const validated = sanitizeZones([
    {
      id,
      forma:
        forma === 'ellipse'
          ? 'ellipse'
          : forma === 'triangle'
            ? 'triangle'
            : 'rect',
      x: p1.x,
      y: p1.y,
      width,
      height,
      color: strokeColor,
      fillColor,
      strokeColor,
      fillOpacity,
    },
  ]);

  return validated[0] ?? null;
}

function deduplicateZones(zones: ReadonlyArray<PitchZone>): PitchZone[] {
  const out: PitchZone[] = [];
  for (const z of zones) {
    const dup = out.some(
      (existing) =>
        existing.forma === z.forma &&
        Math.abs(existing.x - z.x) < 1.5 &&
        Math.abs(existing.y - z.y) < 1.5 &&
        Math.abs(existing.width - z.width) < 1.5 &&
        Math.abs(existing.height - z.height) < 1.5
    );
    if (!dup) out.push(z);
  }
  return out;
}

function deduplicateArrows(arrows: ReadonlyArray<PitchArrow>): PitchArrow[] {
  const out: PitchArrow[] = [];
  for (const arr of arrows) {
    if (Math.hypot(arr.x2 - arr.x1, arr.y2 - arr.y1) < 1.2) {
      continue;
    }
    const dup = out.some(
      (existing) =>
        existing.tipo === arr.tipo &&
        Math.hypot(existing.x1 - arr.x1, existing.y1 - arr.y1) < 2.0 &&
        Math.hypot(existing.x2 - arr.x2, existing.y2 - arr.y2) < 2.0
    );
    if (!dup) out.push(arr);
  }
  return out;
}

function computeDisplacementPacingMs(
  current: AnimationFrame,
  next: AnimationFrame | undefined,
  prev: AnimationFrame | undefined
): number {
  const neighbor = next ?? prev;
  if (!neighbor) return 1100;

  let maxDist = 0;

  const neighborPlayers = new Map(neighbor.jugadores.map((p) => [p.id, p]));
  for (const p of current.jugadores) {
    const other = neighborPlayers.get(p.id);
    if (other) {
      const d = Math.hypot(other.x - p.x, other.y - p.y);
      if (d > maxDist) maxDist = d;
    }
  }

  const neighborBalls = new Map(neighbor.pelotas.map((b) => [b.id, b]));
  for (const b of current.pelotas) {
    const other = neighborBalls.get(b.id);
    if (other) {
      const d = Math.hypot(other.x - b.x, other.y - b.y);
      if (d > maxDist) maxDist = d;
    }
  }

  return Math.max(700, Math.min(2400, Math.round(650 + maxDist * 22)));
}

export interface CompileAiScenarioOptions {
  activePitchMode?: PitchMode;
  isPitchFlipped?: boolean;
  showThirdsZones?: boolean;
  showPlayerNames?: boolean;
  tacticalPrompt?: string;
  existingEquipment?: ReadonlyArray<PitchEquipment>;
  teamAppearance?: TeamAppearance;
  allowedEquipmentTypes?: ReadonlyArray<EquipmentType>;
}

export interface EnforceTacticalMatrixOptions {
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  tacticalPrompt?: string;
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
    if (isHalfOrAreaMode(pitchMode) && !flipped && gk && out.length > 0) {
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
 * Post-processes AI-generated keyframes so player dorsals and the 5 transverse
 * lanes (Carril 1..5 Right->Left relative to team attack direction) strictly obey
 * the tactical positioning matrix across all frames without breaking animations.
 */
export function enforceTacticalMatrixOnFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: EnforceTacticalMatrixOptions
): AnimationFrame[] {
  if (frames.length === 0) return [];

  const { structure, wingerMode } = detectTacticalStructureFromPrompt(
    options.tacticalPrompt
  );
  const workingFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
  }));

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

    const shiftToLane = (
      player: PitchPlayer,
      targetLane: TacticalLaneNumber,
      allowedLanes: ReadonlyArray<TacticalLaneNumber> = [targetLane]
    ) => {
      const currentLane = getTacticalLaneNumberForY(player.y, attackingLeft);
      if (allowedLanes.includes(currentLane)) return;

      const targetSpec = getTacticalLaneSpec(targetLane, attackingLeft);
      const deltaY = targetSpec.yCenter - player.y;

      for (const fg of workingFrames) {
        const fp = fg.jugadores.find((p) => p.id === player.id);
        if (fp) {
          fp.y = Number(Math.max(4, Math.min(96, fp.y + deltaY)).toFixed(2));
        }
      }
    };

    // 1. Línea de 4: Laterales #4 (Carril 1) y #3 (Carril 5) nunca invertidos
    const p4 = findByDorsal(4);
    const p3 = findByDorsal(3);
    if (p4 && p3) {
      const l4 = getTacticalLaneNumberForY(p4.y, attackingLeft);
      const l3 = getTacticalLaneNumberForY(p3.y, attackingLeft);
      if (l4 > l3) {
        swapDorsals(p4, p3);
      }
    }
    const p4After = findByDorsal(4);
    const p3After = findByDorsal(3);
    if (p4After && structure !== 'generic') {
      shiftToLane(p4After, 1);
    }
    if (p3After && structure !== 'generic') {
      shiftToLane(p3After, 5);
    }

    // 2. Centrales: #2 (Carril 2) y #6 (Carril 4) nunca invertidos
    const p2 = findByDorsal(2);
    const p6 = findByDorsal(6);
    if (p2 && p6) {
      const l2 = getTacticalLaneNumberForY(p2.y, attackingLeft);
      const l6 = getTacticalLaneNumberForY(p6.y, attackingLeft);
      if (l2 > l6) {
        swapDorsals(p2, p6);
      }
    }
    const p2After = findByDorsal(2);
    const p6After = findByDorsal(6);
    if (p2After && structure !== 'generic') {
      shiftToLane(p2After, 2);
    }
    if (p6After && structure !== 'generic') {
      shiftToLane(p6After, 4);
    }

    // 3. Extremos #7 y #11: amplitud (1, 5) vs carril interno (2, 4)
    const p7 = findByDorsal(7);
    const p11 = findByDorsal(11);
    if (p7 && p11) {
      const l7 = getTacticalLaneNumberForY(p7.y, attackingLeft);
      const l11 = getTacticalLaneNumberForY(p11.y, attackingLeft);
      if (l7 > l11) {
        swapDorsals(p7, p11);
      }
    }
    const p7After = findByDorsal(7);
    const p11After = findByDorsal(11);
    if (wingerMode === 'interno') {
      if (p7After) shiftToLane(p7After, 2);
      if (p11After) shiftToLane(p11After, 4);
    } else if (structure !== 'generic') {
      if (p7After) shiftToLane(p7After, 1);
      if (p11After) shiftToLane(p11After, 5);
    }

    // 4. Doble Cinco (4-2-3-1 / 4-4-2) vs Trivote (4-3-3)
    const p5 = findByDorsal(5);
    const p8 = findByDorsal(8);
    const p10 = findByDorsal(10);

    if (structure === '4-2-3-1' || structure === '4-4-2') {
      if (p8 && p5) {
        const l8 = getTacticalLaneNumberForY(p8.y, attackingLeft);
        const l5 = getTacticalLaneNumberForY(p5.y, attackingLeft);
        if (l8 > l5) {
          swapDorsals(p8, p5);
        }
      }
      const p8Fixed = findByDorsal(8);
      const p5Fixed = findByDorsal(5);
      const p10Fixed = findByDorsal(10);
      if (p8Fixed) shiftToLane(p8Fixed, 2);
      if (p5Fixed) shiftToLane(p5Fixed, 4);
      if (p10Fixed) shiftToLane(p10Fixed, 2, [2, 3, 4]);
    } else if (structure === '4-3-3') {
      if (p8 && p10) {
        const l8 = getTacticalLaneNumberForY(p8.y, attackingLeft);
        const l10 = getTacticalLaneNumberForY(p10.y, attackingLeft);
        if (l8 > l10) {
          swapDorsals(p8, p10);
        }
      }
      const p5Fixed = findByDorsal(5);
      const p8Fixed = findByDorsal(8);
      const p10Fixed = findByDorsal(10);
      if (p5Fixed) shiftToLane(p5Fixed, 3);
      if (p8Fixed) shiftToLane(p8Fixed, 2);
      if (p10Fixed) shiftToLane(p10Fixed, 4);
    }

    // 5. Eje GK #1 y DC #9 cuando se especifica estructura completa
    if (structure !== 'generic') {
      const p1 = findByDorsal(1);
      const p9 = findByDorsal(9);
      if (p1) shiftToLane(p1, 3);
      if (p9) shiftToLane(p9, 3, [2, 3, 4]);
    }
  }

  return workingFrames;
}

const VALID_ARROW_STYLES = new Set<ArrowStyleType>([
  'pase',
  'movimiento',
  'linea_continua',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
]);

/**
 * Compiles an AI-generated scenario into a spatially exact, surface-projected,
 * inventory-compliant BoardState with zero fixed-goal duplication and dynamic
 * per-frame timing.
 */
export function compileAiScenarioToBoardState(
  scenario: GeminiScenario,
  options: CompileAiScenarioOptions = {}
): BoardState {
  const pitchMode: PitchMode =
    scenario.tipoCancha || options.activePitchMode || 'f11';
  const isPitchFlipped = Boolean(options.isPitchFlipped);
  const matrix = getPitchSurfaceMatrix(pitchMode, isPitchFlipped);
  const scale = detectScenarioCoordScale(scenario);

  const rawAllowed =
    options.allowedEquipmentTypes !== undefined
      ? options.allowedEquipmentTypes
      : scenario.allowedEquipmentTypes;
  const allowedSet =
    rawAllowed !== undefined ? new Set<EquipmentType>(rawAllowed) : null;

  const existingAnchoredGoals = (options.existingEquipment || [])
    .filter((eq) => eq.tipo === 'arco' && eq.anchored)
    .map((eq) => ({ x: eq.x, y: eq.y }));

  // 1. Project & filter equipment strictly by inventory + zero fixed-goal duplication
  const equipment: PitchEquipment[] = [];
  const rawEquipment = Array.isArray(scenario.materialesEnCancha)
    ? scenario.materialesEnCancha
    : [];

  rawEquipment.forEach((m, idx) => {
    if (!m || m.tipo === 'pelota') return;
    if (allowedSet !== null && !allowedSet.has(m.tipo)) return;

    const projected = projectCoordPair(m.x, m.y, scale, matrix, matrix.innerSafe);

    if (m.tipo === 'arco') {
      if (
        isDuplicateOfFixedGoal(projected.x, projected.y, matrix) ||
        isOverlappingExistingGoal(projected.x, projected.y, existingAnchoredGoals)
      ) {
        return;
      }
    }

    const nearDup = equipment.some(
      (eq) =>
        eq.tipo === m.tipo &&
        Math.hypot(eq.x - projected.x, eq.y - projected.y) < 1.8
    );
    if (nearDup) return;

    const eqType = m.tipo as Exclude<EquipmentType, 'pelota'>;
    equipment.push({
      id: `ai-eq-${idx}`,
      tipo: eqType,
      x: projected.x,
      y: projected.y,
      color: sanitizeSafeColor(m.color, DEFAULT_EQUIPMENT_COLORS[eqType] || '#f97316'),
      rotation:
        typeof m.rotation === 'number' && Number.isFinite(m.rotation)
          ? ((m.rotation % 360) + 360) % 360
          : 0,
      scale: clampEquipmentScale(m.scale),
    });
  });

  // 2. Project scenario-level delimited zones
  const scenarioZones: PitchZone[] = [];
  (scenario.zonasEnCancha || []).forEach((z, zIdx) => {
    const projected = projectZone(z, `ai-sc-zone-${zIdx}`, scale, matrix);
    if (projected) scenarioZones.push(projected);
  });

  // 3. Project frames with stable player & ball IDs and persistent zones
  const rawFrames = Array.isArray(scenario.fotogramas) ? scenario.fotogramas : [];
  const canonicalPlayerIds = new Map<string, string>();
  const rawIdToCanonical = new Map<string, string>();

  const compiledFrames: AnimationFrame[] = [];
  let prevBalls: PitchBall[] = [];

  rawFrames.forEach((fg, fIdx) => {
    const usedPlayerIds = new Set<string>();
    const jugadores: PitchPlayer[] = (fg?.jugadores || []).map((j, jIdx) => {
      const equipo: TeamId = j?.equipo === 'B' ? 'B' : 'A';
      const dorsal =
        typeof j?.dorsal === 'number' && Number.isFinite(j.dorsal)
          ? Math.max(1, Math.min(99, Math.round(j.dorsal)))
          : jIdx + 1;
      const rawId = sanitizeText(j?.id, 40);
      const teamDorsalKey = `${equipo}:${dorsal}`;

      let canonicalId =
        (rawId ? rawIdToCanonical.get(`${equipo}:${rawId}`) : undefined) ||
        canonicalPlayerIds.get(teamDorsalKey) ||
        rawId ||
        `${equipo}${dorsal}`;

      if (usedPlayerIds.has(canonicalId)) {
        canonicalId = `${equipo}${dorsal}-${jIdx}`;
      }
      usedPlayerIds.add(canonicalId);

      if (!canonicalPlayerIds.has(teamDorsalKey)) {
        canonicalPlayerIds.set(teamDorsalKey, canonicalId);
      }
      if (rawId && !rawIdToCanonical.has(`${equipo}:${rawId}`)) {
        rawIdToCanonical.set(`${equipo}:${rawId}`, canonicalId);
      }

      const pos = projectCoordPair(j?.x, j?.y, scale, matrix, matrix.innerSafe);
      return {
        id: canonicalId,
        dorsal,
        nombre: sanitizeAiPlayerName(j?.nombre, equipo, dorsal),
        equipo,
        x: pos.x,
        y: pos.y,
      };
    });

    const ballsAllowed = allowedSet === null || allowedSet.has('pelota');
    const projectedBallCoords = ballsAllowed
      ? (Array.isArray(fg?.pelotas) ? fg.pelotas : []).map((b) =>
          projectCoordPair(b?.x, b?.y, scale, matrix, matrix.innerSafe)
        )
      : [];

    const pelotas: PitchBall[] = [];
    const usedPrevBallIds = new Set<string>();
    projectedBallCoords.forEach((coord, bIdx) => {
      let matchedId = `ai-ball-${bIdx}`;
      if (prevBalls.length > 0) {
        let bestId: string | null = null;
        let bestDist = Infinity;
        for (const prevB of prevBalls) {
          if (usedPrevBallIds.has(prevB.id)) continue;
          const d = Math.hypot(prevB.x - coord.x, prevB.y - coord.y);
          if (d < bestDist) {
            bestDist = d;
            bestId = prevB.id;
          }
        }
        if (bestId) {
          matchedId = bestId;
          usedPrevBallIds.add(bestId);
        }
      }
      pelotas.push({
        id: matchedId,
        x: coord.x,
        y: coord.y,
      });
    });
    prevBalls = pelotas;

    const rawArrows: PitchArrow[] = (fg?.flechas || []).map((a, aIdx) => {
      const p1 = projectCoordPair(a?.x1, a?.y1, scale, matrix, matrix.playable);
      const p2 = projectCoordPair(a?.x2, a?.y2, scale, matrix, matrix.playable);
      const rawTipo = a?.tipo as ArrowStyleType | undefined;
      const tipo: ArrowStyleType =
        rawTipo && VALID_ARROW_STYLES.has(rawTipo) ? rawTipo : 'pase';
      return {
        id: `ai-arr-${fIdx}-${aIdx}`,
        tipo,
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        color: sanitizeSafeColor(
          a?.color,
          tipo === 'movimiento' || tipo === 'zigzag' ? '#facc15' : '#ffffff'
        ),
      };
    });
    const flechas = deduplicateArrows(rawArrows);

    const frameSpecificZones: PitchZone[] = [];
    (fg?.zonas || []).forEach((z, zIdx) => {
      const projected = projectZone(
        z,
        `ai-zn-${fIdx}-${zIdx}`,
        scale,
        matrix
      );
      if (projected) frameSpecificZones.push(projected);
    });

    const baseFrameZones =
      frameSpecificZones.length > 0
        ? [
            ...scenarioZones.map((z, idx) => ({
              ...z,
              id: `ai-scz-${fIdx}-${idx}`,
              points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
            })),
            ...frameSpecificZones,
          ]
        : scenarioZones.length > 0
          ? scenarioZones.map((z, idx) => ({
              ...z,
              id: `ai-scz-${fIdx}-${idx}`,
              points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
            }))
          : fIdx > 0 && compiledFrames[0]?.zonas.length > 0
            ? compiledFrames[0].zonas.map((z, idx) => ({
                ...z,
                id: `ai-carryz-${fIdx}-${idx}`,
                points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
              }))
            : [];

    const zonas = deduplicateZones(baseFrameZones);

    const textos: PitchTextAnnotation[] = (fg?.textos || [])
      .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
      .slice(0, 8)
      .map((t, tIdx) => {
        const pos = projectCoordPair(t.x, t.y, scale, matrix, matrix.innerSafe);
        return {
          id: `ai-txt-${fIdx}-${tIdx}`,
          text: sanitizeText(t.text, 80),
          x: pos.x,
          y: pos.y,
          color: sanitizeSafeColor(t.color, '#ffffff'),
          fontSize: clampTextFontSize(t.fontSize, 14),
        };
      })
      .filter((t) => t.text.length > 0);

    compiledFrames.push({
      id: `ai-frame-${fIdx}`,
      paso:
        typeof fg?.paso === 'number' && Number.isFinite(fg.paso)
          ? Math.max(1, Math.round(fg.paso))
          : fIdx + 1,
      jugadores,
      pelotas,
      flechas,
      zonas,
      textos,
    });
  });

  // 4. Compute dynamic per-frame durations (timestampSec -> duracionMs -> displacement pacing)
  compiledFrames.forEach((frame, idx) => {
    const rawCurrent = rawFrames[idx];
    const rawNext = rawFrames[idx + 1];

    let dynamicMs: number | undefined;
    if (
      typeof rawCurrent?.timestampSec === 'number' &&
      Number.isFinite(rawCurrent.timestampSec) &&
      typeof rawNext?.timestampSec === 'number' &&
      Number.isFinite(rawNext.timestampSec) &&
      rawNext.timestampSec > rawCurrent.timestampSec
    ) {
      dynamicMs = Math.max(
        400,
        Math.min(3200, Math.round((rawNext.timestampSec - rawCurrent.timestampSec) * 1000))
      );
    } else if (
      typeof rawCurrent?.duracionMs === 'number' &&
      Number.isFinite(rawCurrent.duracionMs) &&
      rawCurrent.duracionMs > 0
    ) {
      dynamicMs = Math.max(400, Math.min(3200, Math.round(rawCurrent.duracionMs)));
    } else {
      dynamicMs = computeDisplacementPacingMs(
        frame,
        compiledFrames[idx + 1],
        compiledFrames[idx - 1]
      );
    }

    frame.durationMs = dynamicMs;
  });

  const rawSafeFrames: AnimationFrame[] =
    compiledFrames.length > 0
      ? compiledFrames
      : [
          {
            id: 'ai-frame-empty',
            paso: 1,
            durationMs: 1150,
            jugadores: [],
            pelotas: [],
            flechas: [],
            zonas: deduplicateZones(scenarioZones),
            textos: [],
          },
        ];

  const promptForMatrix = [
    options.tacticalPrompt,
    scenario.tacticalPrompt,
    scenario.nombre,
    scenario.descripcion,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');

  const safeFrames = enforceTacticalMatrixOnFrames(rawSafeFrames, {
    pitchMode,
    isPitchFlipped,
    tacticalPrompt: promptForMatrix,
  });

  return sanitizeBoardState({
    pitchMode,
    isPitchFlipped,
    showThirdsZones: Boolean(scenario.dividirEnTercios || options.showThirdsZones),
    showPlayerNames: Boolean(options.showPlayerNames),
    boardMode: safeFrames.length > 1 ? 'animation' : 'static',
    equipment,
    frames: safeFrames,
    activeFrameIndex: 0,
    teamAppearance: options.teamAppearance || DEFAULT_TEAM_APPEARANCE,
  });
}
