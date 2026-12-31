import {
  AnimationFrame,
  ArrowStyleType,
  BoardState,
  EquipmentType,
  GeminiScenario,
  GeminiZone,
  MULTI_TEAM_PALETTE,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchTextAnnotation,
  PitchZone,
  TeamAppearance,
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
import {
  RondoShape,
  RondoSpec,
  buildRondoFrames,
  mergeVariantRondoSpecWithBase,
  parseRondoRequest,
} from './rondoEngine';
import {
  compileAnchoredVariantToBoardState,
  normalizeMovableGoalRotation,
} from './anchoredScenarioMemory';
import {
  CoachProfileMemory,
  extractActiveAntipatternConstraints,
  findMatchingModelPattern,
  readCoachProfileMemory,
} from './coachProfileMemory';

/** Goal line used as the target of the break-run after a rondo circuit (null = no fixed goal). */
function resolveRondoGoalX(matrix: { fixedGoals: ReadonlyArray<{ lineX: number }> }): number | null {
  if (matrix.fixedGoals.length === 0) return null;
  return matrix.fixedGoals[matrix.fixedGoals.length - 1].lineX;
}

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

import {
  DuelTeamIntents,
  F9StructureKind,
  HalfPitchSurface,
  NineVsNineDuelSystems,
  ResolvedTacticalLaneSpec,
  TACTICAL_FIVE_LANES,
  TacticalFullbackMode,
  TacticalIntentAnalysis,
  TacticalLaneBand,
  TacticalLaneId,
  TacticalLaneNumber,
  TacticalPivotAlignment,
  TacticalStructureKind,
  TacticalWingerMode,
  detectDuelTeamIntentsFromPrompt,
  detectExplicitRivalCountCap,
  detectNineVsNineDuelSystemsFromPrompt,
  detectTacticalIntentFromPrompt,
  detectTacticalStructureFromPrompt,
  enforceAdditiveBoardInheritance,
  enforceExteriorClearanceFromConesAndGoals,
  enforceFinishingShotOnLastFrame,
  enforcePolygonSpatialDirectivesOnFrames,
  extractReferencePolygon,
  getTacticalLaneForY,
  getTacticalLaneNumberForY,
  getTacticalLaneSpec,
  isElevenVsElevenDuelFrames,
  isNineVsNineDuelFrames,
  isPointInPolygon,
  isTeamAAttackingLeft,
  normalizeElevenVsElevenDuelFrames,
  normalizeHalfPitchDuelFrames,
  normalizeNineVsNineDuelFrames,
  orientMovableGoalsTowardCenter,
  reanchorAndPruneOrphanArrowsOnFrames,
  requiresFinishingShot,
  resolveExpectedLaneForDorsal,
  resolveF9StructureKindFromCode,
  resolveHalfPitchSquadFormat,
  sanitizeAiPlayerName,
  sanitizeLinearDuelDefenders,
  validateTacticalFrames,
} from './tacticalValidationLayer';

export type {
  DuelTeamIntents,
  F9StructureKind,
  NineVsNineDuelSystems,
  ResolvedTacticalLaneSpec,
  TacticalFullbackMode,
  TacticalIntentAnalysis,
  TacticalLaneBand,
  TacticalLaneId,
  TacticalLaneNumber,
  TacticalPivotAlignment,
  TacticalStructureKind,
  TacticalWingerMode,
};

export {
  TACTICAL_FIVE_LANES,
  detectDuelTeamIntentsFromPrompt,
  detectExplicitRivalCountCap,
  detectNineVsNineDuelSystemsFromPrompt,
  detectTacticalIntentFromPrompt,
  detectTacticalStructureFromPrompt,
  enforceAdditiveBoardInheritance,
  enforceExteriorClearanceFromConesAndGoals,
  enforceFinishingShotOnLastFrame,
  enforcePolygonSpatialDirectivesOnFrames,
  extractReferencePolygon,
  getTacticalLaneForY,
  getTacticalLaneNumberForY,
  getTacticalLaneSpec,
  isElevenVsElevenDuelFrames,
  isNineVsNineDuelFrames,
  isPointInPolygon,
  requiresFinishingShot,
  sanitizeLinearDuelDefenders,
  isTeamAAttackingLeft,
  normalizeElevenVsElevenDuelFrames,
  normalizeNineVsNineDuelFrames,
  resolveExpectedLaneForDorsal,
  resolveF9StructureKindFromCode,
  sanitizeAiPlayerName,
  validateTacticalFrames,
};

const DEFAULT_TEAM_APPEARANCE: TeamAppearance = {
  nombreA: 'Equipo A',
  colorA: '#2563eb',
  colorTextoA: '#ffffff',
  nombreB: 'Equipo B',
  colorB: '#dc2626',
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
      inspectX(a?.cx);
      inspectY(a?.cy);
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
  coachProfile?: CoachProfileMemory;
}

export interface EnforceTacticalMatrixOptions {
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  tacticalPrompt?: string;
  halfSurface?: HalfPitchSurface;
  rivalCountCap?: number | null;
  forbidAutoFillRivals?: boolean;
}

/**
 * Formats a canonical 11v11 duel summary aligning Team A (Azul) and Team B (Rojo)
 * with the resolved Color <-> System assignments from the prompt.
 */
export function formatElevenVsElevenDuelSummary(
  promptText?: string
): string | null {
  const duel = detectDuelTeamIntentsFromPrompt(promptText);
  if (!duel.hasExplicitDuel) return null;
  if (duel.teamA.structure === 'generic' && duel.teamB.structure === 'generic') {
    return null;
  }
  const labelA =
    duel.teamA.structure !== 'generic' ? `1-${duel.teamA.structure}` : 'Base';
  const labelB =
    duel.teamB.structure !== 'generic' ? `1-${duel.teamB.structure}` : 'Base';
  return `Equipo A (Azul): ${labelA} vs Equipo B (Rojo): ${labelB}`;
}

/**
 * Post-processes AI-generated keyframes so player dorsals, tactical structures,
 * double-pivot central parallelism, winger/fullback inversions and anti-collision
 * guarantees strictly obey the tactical validation layer across all frames.
 */
export function enforceTacticalMatrixOnFrames(
  frames: ReadonlyArray<AnimationFrame>,
  options: EnforceTacticalMatrixOptions
): AnimationFrame[] {
  const effectiveRivalCap =
    options.rivalCountCap ?? detectExplicitRivalCountCap(options.tacticalPrompt);
  const blockFullSquadAutoFill =
    Boolean(options.forbidAutoFillRivals) || effectiveRivalCap !== null;

  if (!blockFullSquadAutoFill && isElevenVsElevenDuelFrames(frames, options.pitchMode)) {
    return normalizeElevenVsElevenDuelFrames(frames, options);
  }
  if (
    !blockFullSquadAutoFill &&
    isNineVsNineDuelFrames(frames, options.pitchMode, options.tacticalPrompt)
  ) {
    return normalizeNineVsNineDuelFrames(frames, options);
  }
  if (
    !blockFullSquadAutoFill &&
    options.halfSurface &&
    resolveHalfPitchSquadFormat(frames, options.pitchMode, options.tacticalPrompt)
  ) {
    return normalizeHalfPitchDuelFrames(frames, options);
  }
  return validateTacticalFrames(frames, {
    ...options,
    rivalCountCap: effectiveRivalCap,
  });
}

const VALID_ARROW_STYLES = new Set<ArrowStyleType>([
  'pase',
  'movimiento',
  'linea_continua',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
]);

function isGoalkeeperEntity(p: Pick<PitchPlayer, 'dorsal' | 'posicion' | 'nombre' | 'rolEntidad'>): boolean {
  if (p.rolEntidad === 'staff') return false;
  if (p.posicion && /^(?:POR|ARQ|GK)$/i.test(p.posicion.trim())) return true;
  if (p.dorsal === 1) return true;
  return /\b(?:arquero|portero|gk)\b/i.test(p.nombre || '');
}

/**
 * Horizontally mirrors ONLY the tactical entities (x -> 100 - x) across all frames and equipment,
 * preserving vertical Y coordinates (5 tactical lanes) and NEVER mutating `isPitchFlipped`.
 */
function mirrorEntitiesHorizontally(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>
): { frames: AnimationFrame[]; equipment: PitchEquipment[] } {
  const mirrorX = (x: number): number => round2(Math.max(2, Math.min(98, 100 - x)));

  const mirroredFrames: AnimationFrame[] = frames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({
      ...p,
      x: mirrorX(p.x),
    })),
    pelotas: fg.pelotas.map((b) => ({
      ...b,
      x: mirrorX(b.x),
    })),
    flechas: fg.flechas.map((a) => ({
      ...a,
      x1: mirrorX(a.x1),
      x2: mirrorX(a.x2),
      ...(typeof a.cx === 'number' && Number.isFinite(a.cx) ? { cx: mirrorX(a.cx) } : {}),
    })),
    zonas: fg.zonas.map((z) => {
      if (z.forma === 'polygon' && Array.isArray(z.points)) {
        return {
          ...z,
          points: z.points.map((pt) => ({ x: mirrorX(pt.x), y: pt.y })),
        };
      }
      return {
        ...z,
        x: round2(Math.max(0, Math.min(100 - z.width, 100 - (z.x + z.width)))),
      };
    }),
    textos: (fg.textos || []).map((t) => ({
      ...t,
      x: mirrorX(t.x),
    })),
  }));

  const mirroredEquipment: PitchEquipment[] = equipment.map((eq) => {
    const nextX = mirrorX(eq.x);
    return {
      ...eq,
      x: nextX,
      ...(eq.tipo === 'arco'
        ? { rotation: normalizeMovableGoalRotation(nextX, eq.y, eq.rotation) }
        : {}),
    };
  });

  return { frames: mirroredFrames, equipment: mirroredEquipment };
}

/**
 * Universal Half-Pitch Real-Goal Alignment (smooth & 5-lane half-pitch across F11/F9/F7/F5):
 * - When `isPitchFlipped = false`, the real regulation goal is on the RIGHT (X ≈ 94).
 * - When `isPitchFlipped = true`, the real regulation goal is on the LEFT (X ≈ 6).
 * - For Salida de Balón / Inicio de Juego / Patrones Modelo ⭐, if the initiating GK is placed
 *   at the wrong end (X <= 22 when goal is on right, or X >= 78 when goal is on left), mirrors
 *   ONLY the entities (x = 100 - x) without flipping `isPitchFlipped` or altering Y lanes.
 * - For Presión Alta / Pressing en Campo Rival, ensures the pressed GK/defensive line anchors
 *   around the real goal & penalty box rather than the halfway line.
 */
export function alignHalfPitchEntitiesToRealGoal(
  frames: ReadonlyArray<AnimationFrame>,
  equipment: ReadonlyArray<PitchEquipment>,
  options: {
    pitchMode: PitchMode;
    isPitchFlipped?: boolean;
    tacticalPrompt?: string;
    hasMatchedModelPattern?: boolean;
  }
): { frames: AnimationFrame[]; equipment: PitchEquipment[]; mirrored: boolean } {
  if (!isHalfOrAreaMode(options.pitchMode) || frames.length === 0) {
    return {
      frames: frames as AnimationFrame[],
      equipment: equipment as PitchEquipment[],
      mirrored: false,
    };
  }

  const frame0 = frames[0];
  if (!frame0 || frame0.jugadores.length === 0) {
    return {
      frames: frames as AnimationFrame[],
      equipment: equipment as PitchEquipment[],
      mirrored: false,
    };
  }

  const goalOnRight = !Boolean(options.isPitchFlipped);
  const normPrompt = (options.tacticalPrompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const isBuildOutOrPattern =
    Boolean(options.hasMatchedModelPattern) ||
    /\b(?:salida|iniciacion|inicio\s+de\s+juego|construccion\s+desde\s+atras|saque\s+de\s+arco|saque\s+de\s+meta)\b/.test(
      normPrompt
    );
  const isHighPress =
    /\b(?:presion\s+alta|pressing|bloque\s+alto|presionar\s+(?:la\s+)?salida|presion\s+en\s+campo\s+rival|achique\s+alto)\b/.test(
      normPrompt
    );

  const players0 = frame0.jugadores.filter((p) => p.rolEntidad !== 'staff');
  const gkA = players0.find((p) => p.equipo === 'A' && isGoalkeeperEntity(p));
  const gkB = players0.find((p) => p.equipo === 'B' && isGoalkeeperEntity(p));

  let shouldMirror = false;

  if (isBuildOutOrPattern) {
    // Initiating goalkeeper (Team A GK, or the only GK on pitch) must anchor to the real goal
    const anchorGk = gkA ?? gkB;
    if (anchorGk) {
      if (goalOnRight && anchorGk.x <= 22) {
        shouldMirror = true;
      } else if (!goalOnRight && anchorGk.x >= 78) {
        shouldMirror = true;
      }
    }
  } else if (isHighPress) {
    // Pressed goalkeeper (or deepest defending block) must anchor around the real goal & penalty box
    const pressedGk = gkB ?? gkA;
    if (pressedGk) {
      if (goalOnRight && pressedGk.x <= 28) {
        shouldMirror = true;
      } else if (!goalOnRight && pressedGk.x >= 72) {
        shouldMirror = true;
      }
    } else {
      // No GK present: check if the average X of the defending/pressed team sits at the halfway line
      const teamB = players0.filter((p) => p.equipo === 'B');
      const refGroup = teamB.length > 0 ? teamB : players0;
      const avgX = refGroup.reduce((sum, p) => sum + p.x, 0) / refGroup.length;
      if (goalOnRight && avgX < 38) {
        shouldMirror = true;
      } else if (!goalOnRight && avgX > 62) {
        shouldMirror = true;
      }
    }
  } else {
    // Generic half-pitch scenario with a single goalkeeper placed at the wrong end
    const allGks = players0.filter(isGoalkeeperEntity);
    if (allGks.length === 1) {
      const singleGk = allGks[0];
      if (goalOnRight && singleGk.x <= 22) {
        shouldMirror = true;
      } else if (!goalOnRight && singleGk.x >= 78) {
        shouldMirror = true;
      }
    }
  }

  if (!shouldMirror) {
    return {
      frames: frames as AnimationFrame[],
      equipment: equipment as PitchEquipment[],
      mirrored: false,
    };
  }

  const mirrored = mirrorEntitiesHorizontally(frames, equipment);
  return { ...mirrored, mirrored: true };
}

/**
 * Returns the normalized X coordinate of the front edge of the penalty box + medialuna
 * in Media Cancha / Área modes:
 * - `media` / `media_carriles`: box front is 68.0 and penalty arc extends to 65.0 (right goal)
 *   or 35.0 when `isPitchFlipped = true` (left goal).
 * - `area`: box front is 39.5 (normal) or 60.5 (flipped).
 */
export function getHalfPitchPenaltyBoxFrontX(
  pitchMode: PitchMode,
  isPitchFlipped = false
): number | null {
  const base = getBasePitchMode(pitchMode);
  const flipped = Boolean(isPitchFlipped);
  if (base === 'media') {
    return flipped ? 35.0 : 65.0;
  }
  if (base === 'area') {
    return flipped ? 60.5 : 39.5;
  }
  return null;
}

/**
 * Prevents pressing Equipo B outfield players from standing inside the opponent's penalty box
 * or penalty arc (medialuna) during open-play high press / build-out drills on Media Cancha.
 */
export function enforceHalfPitchPressingOutsideBox(
  frames: ReadonlyArray<AnimationFrame>,
  options: {
    pitchMode: PitchMode;
    isPitchFlipped?: boolean;
    tacticalPrompt?: string;
  }
): AnimationFrame[] {
  const boxFrontX = getHalfPitchPenaltyBoxFrontX(options.pitchMode, options.isPitchFlipped);
  if (boxFrontX === null || frames.length === 0) {
    return frames as AnimationFrame[];
  }

  const normPrompt = (options.tacticalPrompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Allow players inside the box on explicit set-pieces (corners, free kicks, penalties)
  if (/\b(?:corner|tiro\s+de\s+esquina|pelota\s+parada|balon\s+parado|tiro\s+libre|penal)\b/.test(normPrompt)) {
    return frames as AnimationFrame[];
  }

  const goalOnRight = !Boolean(options.isPitchFlipped);
  const frame0 = frames[0];
  if (!frame0) return frames as AnimationFrame[];

  // Identify whether Equipo B is the pressing team (Team A has GK at the visible goal, or Team B has no GK)
  const gkA = frame0.jugadores.find((p) => p.equipo === 'A' && isGoalkeeperEntity(p));
  const gkB = frame0.jugadores.find((p) => p.equipo === 'B' && isGoalkeeperEntity(p));
  const teamAIsAtGoal =
    Boolean(gkA) && (goalOnRight ? gkA!.x >= 72 : gkA!.x <= 28);
  const teamBIsPressing =
    teamAIsAtGoal ||
    (!gkB && /\b(?:presion|pressing|salida|rivales?)\b/.test(normPrompt));

  if (!teamBIsPressing) {
    return frames as AnimationFrame[];
  }

  // Safe front-of-box boundary just outside the penalty box & medialuna
  const safeLimitX = goalOnRight ? boxFrontX - 1.5 : boxFrontX + 1.5;

  return frames.map((fg) => {
    let anyAdjusted = false;
    const nextPlayers = fg.jugadores.map((p) => {
      if (p.equipo !== 'B' || p.rolEntidad === 'staff' || isGoalkeeperEntity(p)) {
        return p;
      }
      const insideBox = goalOnRight ? p.x > safeLimitX : p.x < safeLimitX;
      if (!insideBox) return p;
      anyAdjusted = true;
      return {
        ...p,
        x: round2(safeLimitX),
      };
    });

    if (!anyAdjusted) return fg;

    // Ensure pressing Team B players clamped near the front line don't overlap each other
    const pressers = nextPlayers.filter(
      (p) => p.equipo === 'B' && p.rolEntidad !== 'staff' && !isGoalkeeperEntity(p)
    );
    for (let i = 0; i < pressers.length; i++) {
      for (let j = i + 1; j < pressers.length; j++) {
        const a = pressers[i];
        const b = pressers[j];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist < 6.8) {
          const pushY = b.y >= a.y ? 4.2 : -4.2;
          a.y = round2(Math.max(10, Math.min(90, a.y - pushY * 0.5)));
          b.y = round2(Math.max(10, Math.min(90, b.y + pushY * 0.5)));
          // Slightly stagger X outward away from the box if still close
          const outward = goalOnRight ? -3.5 : 3.5;
          b.x = round2(Math.max(6, Math.min(94, b.x + outward)));
        }
      }
    }

    return {
      ...fg,
      jugadores: nextPlayers,
    };
  });
}

const VISION_SOURCE_MARKER = '__VISION_SOURCE__';

function parseExplicitGridDimsFromPrompt(
  prompt?: string
): { cols: number; rows: number } | null {
  const raw = (prompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return null;

  const hasGridWord =
    /\b(?:emparrillado|grilla|cuadricula|cuadrantes?|zonas?|celdas?|cuadros?)\b/.test(raw);
  const explicitRowsCols = raw.match(
    /(?<!\d)([1-6])\s*filas?\s*(?:[x×]|por)\s*([1-6])\s*columnas?(?!\d)/
  );
  if (explicitRowsCols) {
    const rows = Math.max(1, Math.min(6, parseInt(explicitRowsCols[1], 10)));
    const cols = Math.max(1, Math.min(6, parseInt(explicitRowsCols[2], 10)));
    if (rows * cols >= 4) return { cols, rows };
  }
  const explicitColsRows = raw.match(
    /(?<!\d)([1-6])\s*columnas?\s*(?:[x×]|por)\s*([1-6])\s*filas?(?!\d)/
  );
  if (explicitColsRows) {
    const cols = Math.max(1, Math.min(6, parseInt(explicitColsRows[1], 10)));
    const rows = Math.max(1, Math.min(6, parseInt(explicitColsRows[2], 10)));
    if (rows * cols >= 4) return { cols, rows };
  }
  const dimMatch = raw.match(/(?<!\d)([1-6])\s*[x×]\s*([1-6])(?!\d)/);
  if (dimMatch && (hasGridWord || parseInt(dimMatch[1], 10) * parseInt(dimMatch[2], 10) >= 4)) {
    const cols = Math.max(1, Math.min(6, parseInt(dimMatch[1], 10)));
    const rows = Math.max(1, Math.min(6, parseInt(dimMatch[2], 10)));
    if (rows * cols >= 4) return { cols, rows };
  }
  const countMatch = raw.match(
    /\b(4|6|8|9|12|cuatro|seis|ocho|nueve|doce)\s+(?:cuadrantes?|zonas?|celdas?)\b/
  );
  if (countMatch && hasGridWord) {
    const tok = countMatch[1];
    if (tok === '12' || tok === 'doce') return { cols: 4, rows: 3 };
    if (tok === '9' || tok === 'nueve') return { cols: 3, rows: 3 };
    if (tok === '8' || tok === 'ocho') return { cols: 4, rows: 2 };
    if (tok === '6' || tok === 'seis') return { cols: 3, rows: 2 };
    if (tok === '4' || tok === 'cuatro') return { cols: 2, rows: 2 };
  }
  return null;
}

/**
 * Overlays or normalizes an explicit N×M emparrillado/grid (e.g. 4x3 = 12 zones, 5x4 markers)
 * on a Vision-sourced Base scenario WITHOUT moving, dropping, or altering any digitized player.
 */
function applyExplicitVisionGridOverlayIfRequested(
  frames: AnimationFrame[],
  equipment: PitchEquipment[],
  prompt: string,
  matrix: PitchSurfaceMatrix,
  allowedSet: Set<EquipmentType> | null
): { frames: AnimationFrame[]; equipment: PitchEquipment[] } {
  const dims = parseExplicitGridDimsFromPrompt(prompt);
  if (!dims || frames.length === 0) return { frames, equipment };
  const { cols, rows } = dims;

  // Check if existing structural grid lines already match cols × rows
  const f0Lines = (frames[0]?.flechas || []).filter(
    (a) => a.tipo === 'linea_discontinua' || a.tipo === 'linea_continua'
  );
  const existingVerts = f0Lines.filter(
    (a) => Math.abs(a.x1 - a.x2) <= 2.2 && Math.abs(a.y2 - a.y1) >= 15
  );
  const existingHorizs = f0Lines.filter(
    (a) => Math.abs(a.y1 - a.y2) <= 2.2 && Math.abs(a.x2 - a.x1) >= 15
  );
  const matchesExistingGrid =
    (existingVerts.length === cols - 1 || existingVerts.length === cols + 1) &&
    (existingHorizs.length === rows - 1 || existingHorizs.length === rows + 1);
  if (matchesExistingGrid) {
    return { frames, equipment };
  }

  // Infer grid bounds from existing cones/platos or zones if spanning a realistic grid,
  // otherwise use a clean centered inset inside innerSafe leaving room for exterior players.
  const s = matrix.innerSafe;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  let gx1 = s.minX + W * 0.12;
  let gx2 = s.maxX - W * 0.12;
  let gy1 = s.minY + H * 0.14;
  let gy2 = s.maxY - H * 0.14;

  const markers = equipment.filter((eq) => eq.tipo === 'cono' || eq.tipo === 'plato');
  if (markers.length >= 4) {
    const mx1 = Math.min(...markers.map((m) => m.x));
    const mx2 = Math.max(...markers.map((m) => m.x));
    const my1 = Math.min(...markers.map((m) => m.y));
    const my2 = Math.max(...markers.map((m) => m.y));
    if (mx2 - mx1 >= 24 && my2 - my1 >= 20) {
      gx1 = mx1;
      gx2 = mx2;
      gy1 = my1;
      gy2 = my2;
    }
  } else if (frames[0]?.zonas?.length) {
    const z0 = frames[0].zonas[0];
    if (z0.width >= 24 && z0.height >= 20) {
      gx1 = z0.x;
      gx2 = z0.x + z0.width;
      gy1 = z0.y;
      gy2 = z0.y + z0.height;
    }
  }

  const gW = gx2 - gx1;
  const gH = gy2 - gy1;

  // Replace stale grid cones/platos with exact (cols+1) × (rows+1) intersection markers (4 corner cones + platos)
  const keptEq = equipment.filter((eq) => eq.tipo !== 'cono' && eq.tipo !== 'plato');
  const nextEquipment: PitchEquipment[] = [...keptEq];
  const allowCones = allowedSet === null || allowedSet.has('cono');
  const allowPlatos = allowedSet === null || allowedSet.has('plato');
  for (let r = 0; r <= rows; r++) {
    const y = round2(gy1 + (r / rows) * gH);
    for (let c = 0; c <= cols; c++) {
      const x = round2(gx1 + (c / cols) * gW);
      const isCorner = (r === 0 || r === rows) && (c === 0 || c === cols);
      if (isCorner && allowCones) {
        nextEquipment.push({
          id: `ai-vgrid-cone-${r}-${c}`,
          tipo: 'cono',
          x,
          y,
          color: '#f97316',
          rotation: 0,
          scale: 0.8,
        });
      } else if (allowPlatos || allowCones) {
        nextEquipment.push({
          id: `ai-vgrid-marker-${r}-${c}`,
          tipo: allowPlatos ? 'plato' : 'cono',
          x,
          y,
          color: allowPlatos ? '#facc15' : '#f97316',
          rotation: 0,
          scale: allowPlatos ? 0.6 : 0.72,
        });
      }
    }
  }

  // Replace stale wrong-dimension grid lines on every frame while preserving ALL players, balls, and tactical arrows
  const nextFrames: AnimationFrame[] = frames.map((fg, fIdx) => {
    const nonGridArrows = fg.flechas.filter(
      (a) => !(a.tipo === 'linea_discontinua' || a.tipo === 'linea_continua')
    );
    const gridLines: PitchArrow[] = [];
    for (let c = 1; c < cols; c++) {
      const x = round2(gx1 + (c / cols) * gW);
      gridLines.push({
        id: `ai-vgrid-v-${fIdx}-${c}`,
        tipo: 'linea_discontinua',
        x1: x,
        y1: round2(gy1),
        x2: x,
        y2: round2(gy2),
        color: '#facc15',
      });
    }
    for (let r = 1; r < rows; r++) {
      const y = round2(gy1 + (r / rows) * gH);
      gridLines.push({
        id: `ai-vgrid-h-${fIdx}-${r}`,
        tipo: 'linea_discontinua',
        x1: round2(gx1),
        y1: y,
        x2: round2(gx2),
        y2: y,
        color: '#facc15',
      });
    }
    const outerZone: PitchZone = {
      id: `ai-vgrid-zone-${fIdx}`,
      forma: 'rect',
      x: round2(gx1),
      y: round2(gy1),
      width: round2(gW),
      height: round2(gH),
      color: '#facc15',
      fillColor: '#facc15',
      strokeColor: '#facc15',
      fillOpacity: 0.05,
      strokeStyle: 'dashed',
    };
    return {
      ...fg,
      flechas: [...gridLines, ...nonGridArrows],
      zonas: [outerZone],
    };
  });

  return { frames: nextFrames, equipment: nextEquipment };
}

/**
 * Compiles an AI-generated scenario into a spatially exact, surface-projected,
 * inventory-compliant BoardState with zero fixed-goal duplication and dynamic
 * per-frame timing.
 */
export function compileAiScenarioToBoardState(
  scenario: GeminiScenario,
  options: CompileAiScenarioOptions = {}
): BoardState {
  if (scenario.anchoredVariantLock) {
    let lockedBoard = compileAnchoredVariantToBoardState(scenario, {
      isPitchFlipped: Boolean(options.isPitchFlipped),
      showPlayerNames: Boolean(options.showPlayerNames),
      teamAppearance: options.teamAppearance || DEFAULT_TEAM_APPEARANCE,
    });
    // Preserve curve control points (cx, cy) on locked scenarios
    lockedBoard = {
      ...lockedBoard,
      frames: lockedBoard.frames.map((frame, fIdx) => {
        const rawArrows = scenario.fotogramas?.[fIdx]?.flechas || [];
        return {
          ...frame,
          flechas: frame.flechas.map((arrow, aIdx) => {
            const raw = rawArrows[aIdx];
            const hasCx = typeof raw?.cx === 'number' && Number.isFinite(raw.cx);
            const hasCy = typeof raw?.cy === 'number' && Number.isFinite(raw.cy);
            if (!hasCx && !hasCy) return arrow;
            return {
              ...arrow,
              ...(hasCx ? { cx: round2(Math.max(0, Math.min(100, raw.cx as number))) } : {}),
              ...(hasCy ? { cy: round2(Math.max(0, Math.min(100, raw.cy as number))) } : {}),
            };
          }),
        };
      }),
    };
    const lockedPrompt = [
      options.tacticalPrompt,
      scenario.tacticalPrompt,
      scenario.nombre,
      scenario.descripcion,
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');
    if (scenario.baseInheritance) {
      lockedBoard = enforceAdditiveBoardInheritance(
        scenario.baseInheritance,
        lockedBoard,
        lockedPrompt
      );
    }
    const lockedMatrix = getPitchSurfaceMatrix(lockedBoard.pitchMode, Boolean(lockedBoard.isPitchFlipped));
    const framesBeforeSpatial = lockedBoard.frames.map((fg) => ({
      ...fg,
      jugadores: fg.jugadores.map((p) => ({ ...p })),
      flechas: fg.flechas.map((a) => ({ ...a })),
    }));
    const spatialFrames = enforcePolygonSpatialDirectivesOnFrames(
      lockedBoard.frames,
      lockedBoard.equipment,
      lockedPrompt,
      lockedMatrix.innerSafe
    );
    const orientedEquipment = orientMovableGoalsTowardCenter(
      lockedBoard.equipment,
      spatialFrames
    );
    const clearedSpatialFrames = enforceExteriorClearanceFromConesAndGoals(
      spatialFrames,
      orientedEquipment,
      lockedMatrix.innerSafe
    );
    const cleanedFrames = reanchorAndPruneOrphanArrowsOnFrames(
      framesBeforeSpatial,
      clearedSpatialFrames,
      orientedEquipment,
      lockedMatrix.fixedGoals
    );
    const sanitizedDuelFrames = sanitizeLinearDuelDefenders(
      cleanedFrames,
      orientedEquipment,
      lockedMatrix.fixedGoals,
      lockedPrompt
    );
    const finalLockedFrames = enforceFinishingShotOnLastFrame(
      sanitizedDuelFrames,
      orientedEquipment,
      lockedMatrix.fixedGoals,
      lockedPrompt,
      Boolean(lockedBoard.isPitchFlipped)
    );
    lockedBoard = {
      ...lockedBoard,
      equipment: orientedEquipment,
      frames: finalLockedFrames,
    };
    return sanitizeBoardState(lockedBoard);
  }

  const optPrompt = typeof options.tacticalPrompt === 'string' ? options.tacticalPrompt.trim() : '';
  const scenPrompt = typeof scenario.tacticalPrompt === 'string' ? scenario.tacticalPrompt.trim() : '';
  const primaryUserPrompt =
    optPrompt && scenPrompt
      ? optPrompt === scenPrompt || optPrompt.includes(scenPrompt)
        ? optPrompt
        : scenPrompt.includes(optPrompt)
          ? scenPrompt
          : `${optPrompt} ${scenPrompt}`
      : optPrompt || scenPrompt;

  const rawBasePrompt = typeof scenario.basePrompt === 'string' ? scenario.basePrompt.trim() : '';
  const hasVisionBaseMarker = rawBasePrompt.startsWith(VISION_SOURCE_MARKER);
  const cleanScenarioBasePrompt = hasVisionBaseMarker
    ? rawBasePrompt.slice(VISION_SOURCE_MARKER.length).trim()
    : rawBasePrompt;
  const hasRawDigitizedPlayers =
    Array.isArray(scenario.fotogramas) &&
    (scenario.fotogramas[0]?.jugadores?.length ?? 0) >= 2;
  const promptIndicatesVisualRecreation =
    /\b(?:recrea\w*|calca\w*|replica\w*|digitaliza\w*|copia\w*\s+exact\w*|esta\s+imagen|esta\s+foto|este\s+dibujo|este\s+video|este\s+emparrillado)\b/i.test(
      primaryUserPrompt
    );
  const isVisionBaseScenario =
    !scenario.baseInheritance &&
    (hasVisionBaseMarker || (hasRawDigitizedPlayers && promptIndicatesVisualRecreation));

  const variantRondoSpec = isVisionBaseScenario ? null : parseRondoRequest(primaryUserPrompt);
  const baseRondoSpec =
    !isVisionBaseScenario && cleanScenarioBasePrompt
      ? parseRondoRequest(cleanScenarioBasePrompt)
      : null;
  let rondoSpec: RondoSpec | null =
    baseRondoSpec && variantRondoSpec
      ? mergeVariantRondoSpecWithBase(baseRondoSpec, variantRondoSpec)
      : variantRondoSpec;

  // If a variant inherits from a rondo base without repeating "rondo" in its own title/description,
  // parse the variant's own directives in rondo context and merge onto baseRondoSpec so base
  // interior/exterior qualifiers never leak into the variant prompt and duplicate jokers.
  if (!isVisionBaseScenario && !rondoSpec && baseRondoSpec && primaryUserPrompt) {
    const variantInRondoContext = parseRondoRequest(`rondo ${primaryUserPrompt}`);
    if (variantInRondoContext) {
      rondoSpec = mergeVariantRondoSpecWithBase(baseRondoSpec, variantInRondoContext);
    }
  }

  // Never let a variant rondo arbitrarily mutate the Base polygon shape (e.g. 4-cone square -> octagon)
  // or drop base attackers, defenders, or interior/exterior jokers unless explicitly removed.
  if (rondoSpec && scenario.baseInheritance) {
    const basePoly = extractReferencePolygon(
      scenario.baseInheritance.materialesEnCancha,
      scenario.baseInheritance.zonasEnCancha
    );

    if (!rondoSpec.explicitShape && basePoly.length >= 3) {
      let conservedShape: RondoShape = rondoSpec.shape;
      if (basePoly.length === 3) {
        conservedShape = 'triangle';
      } else if (basePoly.length === 4) {
        const xs = basePoly.map((p) => p.x);
        const ys = basePoly.map((p) => p.y);
        const visW = (Math.max(...xs) - Math.min(...xs)) * 10;
        const visH = Math.max(1, (Math.max(...ys) - Math.min(...ys)) * 6.5);
        const aspect = visW / visH;
        conservedShape = aspect >= 1.32 || aspect <= 0.76 ? 'rectangle' : 'square';
      } else if (basePoly.length === 5) {
        conservedShape = 'pentagon';
      } else if (basePoly.length === 6) {
        conservedShape = 'hexagon';
      } else if (basePoly.length >= 8) {
        conservedShape = 'circle';
      }
      rondoSpec = {
        ...rondoSpec,
        shape: conservedShape,
      };
    }

    if (scenario.baseInheritance.jugadores?.length && !rondoSpec.noJokersExplicit) {
      const basePlayers = scenario.baseInheritance.jugadores;
      const baseA = basePlayers.filter((p) => p.equipo === 'A').length;
      const baseB = basePlayers.filter((p) => p.equipo === 'B').length;
      const baseNeutrals = basePlayers.filter((p) => p.equipo === 'neutral');
      const baseInNeutrals =
        basePoly.length >= 3
          ? baseNeutrals.filter((p) => isPointInPolygon(p, basePoly)).length
          : 0;
      const baseOutNeutrals = baseNeutrals.length - baseInNeutrals;

      // Preserve total neutral count from Base without duplicating inside+outside when
      // rondoSpec already accounts for all Base neutrals (e.g. interior C1 corrected vs raw outside C1),
      // and NEVER leak residual exterior Base jokers when the variant explicitly specifies interior-only jokers!
      let resolvedInsideJokers = rondoSpec.insideJokers;
      let resolvedOutJokers = rondoSpec.jokers;
      if (rondoSpec.explicitJokerPlacement === 'inside') {
        resolvedInsideJokers = Math.max(baseNeutrals.length, rondoSpec.insideJokers);
        resolvedOutJokers = 0;
      } else if (rondoSpec.explicitJokerPlacement === 'outside' && baseInNeutrals === 0) {
        resolvedInsideJokers = 0;
        resolvedOutJokers = Math.max(baseNeutrals.length, rondoSpec.jokers);
      } else if (rondoSpec.explicitlyAddsJokers) {
        resolvedInsideJokers = Math.max(baseInNeutrals, rondoSpec.insideJokers);
        resolvedOutJokers = Math.max(baseOutNeutrals, rondoSpec.jokers);
      } else {
        const specNeutralTotal = rondoSpec.insideJokers + rondoSpec.jokers;
        if (specNeutralTotal < baseNeutrals.length) {
          let deficit = baseNeutrals.length - specNeutralTotal;
          const addIn = Math.min(deficit, Math.max(0, baseInNeutrals - resolvedInsideJokers));
          resolvedInsideJokers += addIn;
          deficit -= addIn;
          if (deficit > 0) {
            resolvedOutJokers += Math.min(
              deficit,
              Math.max(0, baseOutNeutrals - resolvedOutJokers)
            );
          }
        }
      }

      rondoSpec = {
        ...rondoSpec,
        outer: rondoSpec.explicitVsCount ? Math.max(baseA || rondoSpec.outer, rondoSpec.outer) : Math.max(baseA, rondoSpec.outer),
        inner: rondoSpec.explicitVsCount ? Math.max(baseB || rondoSpec.inner, rondoSpec.inner) : Math.max(baseB, rondoSpec.inner),
        insideJokers: resolvedInsideJokers,
        jokers: resolvedOutJokers,
      };
    }
  }

  const requestedPitchMode: PitchMode =
    scenario.tipoCancha || options.activePitchMode || 'f11';
  const requestedBase = getBasePitchMode(requestedPitchMode);
  const pitchMode: PitchMode = rondoSpec
    ? rondoSpec.pitchHint && requestedBase !== rondoSpec.pitchHint
      ? rondoSpec.pitchHint
      : !rondoSpec.explicitPitchRequested && requestedBase !== 'liso'
        ? 'liso'
        : requestedPitchMode
    : requestedPitchMode;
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
      const rawEquipo = String(j?.equipo ?? 'A').trim();
      const equipo: PitchTeamId =
        rawEquipo === 'B' ||
        rawEquipo === 'C' ||
        rawEquipo === 'D' ||
        rawEquipo === 'neutral'
          ? rawEquipo
          : 'A';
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
      const palette = MULTI_TEAM_PALETTE[equipo];
      const customColor =
        typeof j?.customColor === 'string' && j.customColor.trim()
          ? sanitizeSafeColor(j.customColor, palette.fill)
          : equipo === 'C' || equipo === 'D' || equipo === 'neutral'
            ? palette.fill
            : undefined;
      const customTextColor =
        typeof j?.customTextColor === 'string' && j.customTextColor.trim()
          ? sanitizeSafeColor(j.customTextColor, palette.text)
          : equipo === 'C' || equipo === 'D' || equipo === 'neutral'
            ? palette.text
            : undefined;
      const sigla =
        typeof j?.sigla === 'string' && j.sigla.trim()
          ? sanitizeText(j.sigla, 6)
          : equipo === 'neutral'
            ? `C${dorsal}`
            : undefined;
      const nombre =
        equipo === 'A' || equipo === 'B'
          ? sanitizeAiPlayerName(j?.nombre, equipo, dorsal)
          : equipo === 'neutral'
            ? `Comodín ${dorsal}`
            : `Equipo ${equipo} ${dorsal}`;

      return {
        id: canonicalId,
        dorsal,
        nombre,
        equipo,
        ...(customColor ? { customColor } : {}),
        ...(customTextColor ? { customTextColor } : {}),
        ...(sigla ? { sigla } : {}),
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
      const hasCx = typeof a?.cx === 'number' && Number.isFinite(a.cx);
      const hasCy = typeof a?.cy === 'number' && Number.isFinite(a.cy);
      const ctrl =
        hasCx || hasCy
          ? projectCoordPair(
              hasCx ? (a.cx as number) : (a.x1 + a.x2) / 2,
              hasCy ? (a.cy as number) : (a.y1 + a.y2) / 2,
              scale,
              matrix,
              matrix.playable
            )
          : null;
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
        ...(ctrl && hasCx ? { cx: ctrl.x } : {}),
        ...(ctrl && hasCy ? { cy: ctrl.y } : {}),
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

  const rondoBuild = rondoSpec
    ? buildRondoFrames(rondoSpec, {
        pitchMode,
        surface: matrix.innerSafe,
        goalX: resolveRondoGoalX(matrix),
      })
    : null;

  if (rondoBuild) {
    // Replace AI-placed delimiters (and goals if rondoBuild provides exact end goals) with exact geometry
    const rondoHasGoals = rondoBuild.equipment.some((eq) => eq.tipo === 'arco');
    const keptEquipment = equipment.filter(
      (eq) => eq.tipo !== 'cono' && eq.tipo !== 'plato' && (!rondoHasGoals || eq.tipo !== 'arco')
    );
    equipment.length = 0;
    equipment.push(...keptEquipment);
    equipment.push(
      ...rondoBuild.equipment.filter(
        (eq) => allowedSet === null || allowedSet.has(eq.tipo)
      )
    );
  }

  const promptForMatrix = [
    options.tacticalPrompt,
    scenario.tacticalPrompt,
    scenario.nombre,
    scenario.descripcion,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');

  const is11v11RawDuel = isElevenVsElevenDuelFrames(rawSafeFrames, pitchMode);
  const isHalfDuelPitch = getBasePitchMode(pitchMode) === 'media';
  const primaryDuel =
    (is11v11RawDuel || isHalfDuelPitch) && primaryUserPrompt
      ? detectDuelTeamIntentsFromPrompt(primaryUserPrompt)
      : null;
  const hasPrimaryF9Duel =
    isHalfDuelPitch && resolveF9StructureKindFromCode(primaryUserPrompt) !== null;
  const hasPrimaryNoGkOrBuildOut =
    Boolean(primaryUserPrompt) &&
    /\b(?:sin\s+(?:arquero|portero)|11\s*(?:v|vs\.?)\s*10|10\s*(?:v|vs\.?)\s*11|salida)\b/i.test(
      primaryUserPrompt
    );
  const effectiveMatrixPrompt =
    (primaryDuel?.hasExplicitDuel &&
      (primaryDuel.teamA.structure !== 'generic' ||
        primaryDuel.teamB.structure !== 'generic' ||
        hasPrimaryF9Duel)) ||
    hasPrimaryNoGkOrBuildOut
      ? primaryUserPrompt
      : promptForMatrix;

  const activeGoal = matrix.fixedGoals[0];
  const halfSurface: HalfPitchSurface | undefined =
    isHalfDuelPitch && activeGoal
      ? {
          minX: matrix.innerSafe.minX,
          maxX: matrix.innerSafe.maxX,
          minY: matrix.innerSafe.minY,
          maxY: matrix.innerSafe.maxY,
          goalLineX: activeGoal.lineX,
        }
      : undefined;

  const activeProfile = options.coachProfile ?? readCoachProfileMemory();
  const antiConstraints = extractActiveAntipatternConstraints(activeProfile);
  const explicitRivalCap =
    detectExplicitRivalCountCap(primaryUserPrompt || effectiveMatrixPrompt) ??
    antiConstraints.exactRivalCap;

  // Inject matching ⭐ Model Pattern Team A coordinates (mirroring X if isPitchFlipped differs)
  const matchedModelPattern = !rondoBuild
    ? findMatchingModelPattern(activeProfile, primaryUserPrompt, pitchMode)
    : null;
  let preMatrixFrames = rawSafeFrames;
  if (matchedModelPattern && matchedModelPattern.boardSnapshot?.frames[0]?.jugadores?.length) {
    const patternTeamA = matchedModelPattern.boardSnapshot.frames[0].jugadores.filter(
      (p) => p.equipo === 'A'
    );
    if (patternTeamA.length > 0) {
      // On full pitch, mirror X only when isPitchFlipped differs from saved pattern.
      // On half-pitch (smooth or 5-lane), keep raw pattern coords here so alignHalfPitchEntitiesToRealGoal
      // deterministically aligns ALL entities (Team A, Team B, ball, arrows, zones, equipment) to the real goal.
      const shouldMirrorX =
        !isHalfOrAreaMode(pitchMode) &&
        Boolean(isPitchFlipped) !== Boolean(matchedModelPattern.isPitchFlipped ?? false);
      const patternCoordsByDorsal = new Map<number, { x: number; y: number }>();
      patternTeamA.forEach((p) => {
        patternCoordsByDorsal.set(p.dorsal, {
          x: round2(shouldMirrorX ? 100 - p.x : p.x),
          y: round2(p.y),
        });
      });

      const rawFrame0ByDorsal = new Map<number, { x: number; y: number }>();
      (rawSafeFrames[0]?.jugadores || [])
        .filter((p) => p.equipo === 'A')
        .forEach((p) => {
          rawFrame0ByDorsal.set(p.dorsal, { x: p.x, y: p.y });
        });

      preMatrixFrames = rawSafeFrames.map((fg, fIdx) => {
        const nonA = fg.jugadores.filter((p) => p.equipo !== 'A');
        const currentA = fg.jugadores.filter((p) => p.equipo === 'A');
        const currentAByDorsal = new Map(currentA.map((p) => [p.dorsal, p]));

        const injectedA: PitchPlayer[] = patternTeamA.map((patP) => {
          const basePos = patternCoordsByDorsal.get(patP.dorsal) ?? {
            x: round2(shouldMirrorX ? 100 - patP.x : patP.x),
            y: round2(patP.y),
          };
          if (fIdx === 0) {
            return {
              ...patP,
              x: basePos.x,
              y: basePos.y,
            };
          }
          const rawF0 = rawFrame0ByDorsal.get(patP.dorsal);
          const rawFk = currentAByDorsal.get(patP.dorsal);
          const dx = rawF0 && rawFk ? rawFk.x - rawF0.x : 0;
          const dy = rawF0 && rawFk ? rawFk.y - rawF0.y : 0;
          return {
            ...patP,
            x: clampRectValue(basePos.x + dx, matrix.innerSafe.minX, matrix.innerSafe.maxX),
            y: clampRectValue(basePos.y + dy, matrix.innerSafe.minY, matrix.innerSafe.maxY),
          };
        });

        return {
          ...fg,
          jugadores: [...injectedA, ...nonA],
        };
      });
    }
  }

  let safeFrames = rondoBuild
    ? rondoBuild.frames.map((frame, idx, arr) => ({
        ...frame,
        durationMs: computeDisplacementPacingMs(frame, arr[idx + 1], arr[idx - 1]),
      }))
    : isVisionBaseScenario
      ? preMatrixFrames
      : enforceTacticalMatrixOnFrames(preMatrixFrames, {
          pitchMode,
          isPitchFlipped,
          tacticalPrompt: effectiveMatrixPrompt,
          halfSurface,
          rivalCountCap: explicitRivalCap,
          forbidAutoFillRivals:
            antiConstraints.forbidAutoFillRivals || Boolean(matchedModelPattern && explicitRivalCap !== null),
        });

  // Enforce explicit "sin comodines" / "0 comodines" negation strictly across all frames
  const forbidsJokers =
    /\b(?:sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ning[uú]n\s+comod[ií]n|no\s+(?:usar|poner|colocar)\s+comodines?)\b/i.test(
      primaryUserPrompt
    );
  if (forbidsJokers) {
    safeFrames = safeFrames.map((fg) => ({
      ...fg,
      jugadores: fg.jugadores.filter((p) => p.equipo !== 'neutral'),
    }));
  }

  if (!rondoBuild && isElevenVsElevenDuelFrames(safeFrames, pitchMode)) {
    const duelSummary = formatElevenVsElevenDuelSummary(effectiveMatrixPrompt);
    if (duelSummary && safeFrames[0]?.textos?.length) {
      safeFrames[0] = {
        ...safeFrames[0],
        textos: safeFrames[0].textos.map((txt) => {
          const hasDuelHeader =
            /\b(?:vs\.?|contra)\b/i.test(txt.text) ||
            (/\b(?:azul|equipo\s*a)\b/i.test(txt.text) &&
              /\b(?:roj[oa]|equipo\s*b)\b/i.test(txt.text));
          return hasDuelHeader ? { ...txt, text: duelSummary } : txt;
        }),
      };
    }
  }

  // Clean pitch protection: NEVER auto-overlay Zona 1 / Zona 2 / Zona 3 on Campo liso,
  // F9 • 5 Carriles, or single reduced spaces unless the prompt explicitly asks to divide into zones/thirds.
  const promptExplicitlyRequestsThirds =
    /\b(?:dividir\s+(?:el\s+campo\s+|la\s+cancha\s+)?en\s+(?:3\s+|tres\s+)?(?:zonas?|tercios)|3\s+zonas\s+t[aá]cticas|tercios\s+del\s+campo)\b/i.test(
      primaryUserPrompt
    );
  const isCleanPitchSurface =
    getBasePitchMode(pitchMode) === 'liso' ||
    pitchMode === 'f9_carriles' ||
    Boolean(rondoBuild);
  const effectiveShowThirdsZones =
    antiConstraints.forbidThirdsZonesOverlay && !promptExplicitlyRequestsThirds
      ? false
      : isCleanPitchSurface
        ? promptExplicitlyRequestsThirds
        : Boolean(scenario.dividirEnTercios || options.showThirdsZones);

  // Universal Half-Pitch Real-Goal Alignment (smooth & 5-lane half-pitch across F11/F9/F7/F5)
  let finalEquipment = equipment;
  if (!rondoBuild && !isVisionBaseScenario && isHalfOrAreaMode(pitchMode)) {
    const aligned = alignHalfPitchEntitiesToRealGoal(safeFrames, equipment, {
      pitchMode,
      isPitchFlipped,
      tacticalPrompt: effectiveMatrixPrompt,
      hasMatchedModelPattern: Boolean(matchedModelPattern),
    });
    safeFrames = enforceHalfPitchPressingOutsideBox(aligned.frames, {
      pitchMode,
      isPitchFlipped,
      tacticalPrompt: effectiveMatrixPrompt,
    });
    finalEquipment = aligned.equipment;
  }

  // Vision-sourced Base: overlay exact N×M emparrillado/grid when explicitly requested (e.g. 4x3 = 12 zonas)
  // without touching any digitized player counts or exterior coordinates.
  if (isVisionBaseScenario) {
    const visionGrid = applyExplicitVisionGridOverlayIfRequested(
      safeFrames,
      finalEquipment,
      primaryUserPrompt || effectiveMatrixPrompt,
      matrix,
      allowedSet
    );
    safeFrames = visionGrid.frames;
    finalEquipment = visionGrid.equipment;
  }

  const framesBeforePostSpatial = safeFrames.map((fg) => ({
    ...fg,
    jugadores: fg.jugadores.map((p) => ({ ...p })),
    flechas: fg.flechas.map((a) => ({ ...a })),
  }));

  if (!rondoBuild && !isVisionBaseScenario) {
    safeFrames = enforcePolygonSpatialDirectivesOnFrames(
      safeFrames,
      finalEquipment,
      primaryUserPrompt || effectiveMatrixPrompt,
      matrix.innerSafe
    );
  }

  let compiledBoard: BoardState = {
    pitchMode,
    isPitchFlipped,
    showThirdsZones: effectiveShowThirdsZones,
    showPlayerNames: Boolean(options.showPlayerNames),
    boardMode: safeFrames.length > 1 ? 'animation' : 'static',
    equipment: finalEquipment,
    frames: safeFrames,
    activeFrameIndex: 0,
    teamAppearance: options.teamAppearance || DEFAULT_TEAM_APPEARANCE,
  };

  if (scenario.baseInheritance) {
    // When rondoBuild already compiled the exact polygon geometry (cones + inherited counts),
    // avoid overlaying raw AI cone coordinates on top of the exact rondo cones while still
    // preserving non-cone equipment (e.g. goals, hurdles) and all base player counts.
    const effectiveBaseInheritance = rondoBuild
      ? {
          ...scenario.baseInheritance,
          materialesEnCancha: scenario.baseInheritance.materialesEnCancha.filter(
            (m) => m.tipo !== 'cono' && m.tipo !== 'plato'
          ),
        }
      : scenario.baseInheritance;
    compiledBoard = enforceAdditiveBoardInheritance(
      effectiveBaseInheritance,
      compiledBoard,
      primaryUserPrompt || effectiveMatrixPrompt
    );
  }

  // Always orient movable goals strictly inward toward the rondo/play centroid
  // and guarantee zero exterior joker/support overlap with cones or goal mouths
  const orientedEq = orientMovableGoalsTowardCenter(compiledBoard.equipment, compiledBoard.frames);
  compiledBoard = {
    ...compiledBoard,
    equipment: orientedEq,
    frames: isVisionBaseScenario
      ? compiledBoard.frames
      : enforceExteriorClearanceFromConesAndGoals(
          compiledBoard.frames,
          orientedEq,
          matrix.innerSafe
        ),
  };

  // Re-anchor pass/curve arrows after spatial/inheritance relocations and prune any orphan arrows
  if (!isVisionBaseScenario) {
    const reanchoredFrames = reanchorAndPruneOrphanArrowsOnFrames(
      framesBeforePostSpatial,
      compiledBoard.frames,
      compiledBoard.equipment,
      matrix.fixedGoals
    );
    const duelSanitizedFrames = sanitizeLinearDuelDefenders(
      reanchoredFrames,
      compiledBoard.equipment,
      matrix.fixedGoals,
      primaryUserPrompt || effectiveMatrixPrompt
    );
    const shotEnforcedFrames = enforceFinishingShotOnLastFrame(
      duelSanitizedFrames,
      compiledBoard.equipment,
      matrix.fixedGoals,
      primaryUserPrompt || effectiveMatrixPrompt,
      isPitchFlipped
    );
    compiledBoard = {
      ...compiledBoard,
      frames: shotEnforcedFrames,
    };
  }

  return sanitizeBoardState(compiledBoard);
}
