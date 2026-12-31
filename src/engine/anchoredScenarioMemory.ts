import {
  AnimationFrame,
  BoardState,
  GeminiExerciseResponse,
  GeminiScenario,
  PitchArrow,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchZone,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';

export const ANCHORED_SCENARIO_STORAGE_KEY = 'ptia_anchored_scenario_v1';
export const MAX_VARIANT_FRAMES = 30;
export const MIN_PLAYER_SEPARATION = 6.5;

/**
 * Normalizes a movable goal's rotation (in SVG/3D clockwise degrees) so its open mouth
 * always faces inward toward the center of the pitch (x=50, y=50).
 * Convention verified in PitchSVG.tsx & Pitch3DView.tsx:
 *   0° = opens DOWN (+y), 90° = opens LEFT (-x), 180° = opens UP (-y), 270° = opens RIGHT (+x).
 */
export function normalizeMovableGoalRotation(
  x: number,
  y: number,
  currentRotation?: number
): number {
  if (x < 30) return 270; // Left sector -> open toward right (x = 50)
  if (x > 70) return 90; // Right sector -> open toward left (x = 50)
  if (y < 25) return 0; // Top band -> open downward (y = 50)
  if (y > 75) return 180; // Bottom band -> open upward (y = 50)
  if (typeof currentRotation === 'number' && Number.isFinite(currentRotation)) {
    return ((Math.round(currentRotation) % 360) + 360) % 360;
  }
  const dx = 50 - x;
  const dy = 50 - y;
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 270 : 90) : dy >= 0 ? 0 : 180;
}

export interface AnchoredPlayerSnapshot {
  id: string;
  dorsal: number;
  nombre: string;
  equipo: PitchTeamId;
  customColor?: string;
  customTextColor?: string;
  sigla?: string;
  posicion?: string;
  isGK: boolean;
  x: number;
  y: number;
}

export interface AnchoredLineSnapshot {
  id: string;
  tipo: 'linea_discontinua' | 'linea_continua';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface AnchoredScenario {
  id: string;
  title: string;
  category: string;
  modality: string;
  pitchType: PitchMode;
  isPitchFlipped: boolean;
  showThirdsZones: boolean;
  goals: PitchEquipment[];
  equipment: PitchEquipment[];
  lines: AnchoredLineSnapshot[];
  zones: PitchZone[];
  players: AnchoredPlayerSnapshot[];
  baseSteps: AnimationFrame[];
  capturedAt: string;
}

function isGoalkeeperPlayer(p: Pick<PitchPlayer, 'dorsal' | 'equipo' | 'nombre' | 'posicion'>): boolean {
  if (p.posicion && /^(?:POR|ARQ|GK)$/i.test(p.posicion.trim())) return true;
  if (
    p.dorsal === 1 &&
    (p.equipo === 'A' || p.equipo === 'B') &&
    /\b(?:arquero|portero|gk)\b/i.test(p.nombre || '')
  ) {
    return true;
  }
  return false;
}

function isStructuralLineArrow(
  a: Pick<PitchArrow, 'tipo'>
): a is PitchArrow & { tipo: 'linea_discontinua' | 'linea_continua' } {
  return a.tipo === 'linea_discontinua' || a.tipo === 'linea_continua';
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Captures a complete structural snapshot of any exercise currently loaded or drawn on the board.
 * Works across all lanes: 11v11, 9v9, half-pitch, rondos, multizone grids, set pieces, or manual drawings.
 */
export function captureAnchoredScenarioFromBoard(
  boardState: BoardState,
  meta: {
    id?: string;
    title?: string;
    category?: string;
    modality?: string;
  } = {}
): AnchoredScenario | null {
  const firstFrame = boardState.frames[0];
  const hasPlayers = Boolean(firstFrame && firstFrame.jugadores.length > 0);
  const hasEquipment = boardState.equipment.length > 0;
  if (!hasPlayers && !hasEquipment) {
    return null;
  }

  const equipment = deepClone(boardState.equipment);
  const goals = equipment.filter((eq) => eq.tipo === 'arco');
  const lines: AnchoredLineSnapshot[] = (firstFrame?.flechas || [])
    .filter(isStructuralLineArrow)
    .map((a) => ({
      id: a.id,
      tipo: a.tipo,
      x1: a.x1,
      y1: a.y1,
      x2: a.x2,
      y2: a.y2,
      color: a.color,
    }));
  const zones: PitchZone[] = deepClone(firstFrame?.zonas || []);
  const players: AnchoredPlayerSnapshot[] = (firstFrame?.jugadores || []).map((p) => ({
    id: p.id,
    dorsal: p.dorsal,
    nombre: p.nombre,
    equipo: p.equipo,
    ...(p.customColor ? { customColor: p.customColor } : {}),
    ...(p.customTextColor ? { customTextColor: p.customTextColor } : {}),
    ...(p.sigla ? { sigla: p.sigla } : {}),
    ...(p.posicion ? { posicion: p.posicion } : {}),
    isGK: isGoalkeeperPlayer(p),
    x: Number(p.x.toFixed(2)),
    y: Number(p.y.toFixed(2)),
  }));

  const fallbackTitle =
    meta.title?.trim() ||
    `Ejercicio Base (${boardState.pitchMode.toUpperCase()} · ${players.length} fichas)`;

  return {
    id: meta.id || `base-${Date.now()}`,
    title: fallbackTitle,
    category: meta.category?.trim() || 'General',
    modality: meta.modality?.trim() || boardState.pitchMode,
    pitchType: boardState.pitchMode,
    isPitchFlipped: Boolean(boardState.isPitchFlipped),
    showThirdsZones: Boolean(boardState.showThirdsZones),
    goals,
    equipment,
    lines,
    zones,
    players,
    baseSteps: deepClone(boardState.frames),
    capturedAt: new Date().toISOString(),
  };
}

export function readAnchoredScenarioFromStorage(): AnchoredScenario | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(ANCHORED_SCENARIO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AnchoredScenario>;
    if (!parsed || typeof parsed !== 'object' || !parsed.pitchType || !Array.isArray(parsed.players)) {
      return null;
    }
    return parsed as AnchoredScenario;
  } catch {
    return null;
  }
}

export function saveAnchoredScenarioToStorage(scenario: AnchoredScenario | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!scenario) {
      window.localStorage.removeItem(ANCHORED_SCENARIO_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ANCHORED_SCENARIO_STORAGE_KEY, JSON.stringify(scenario));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

/**
 * Resolves a high-contrast joker color:
 * - Respects any color explicitly requested in the prompt.
 * - If no color was specified and Yellow players (team 'C' or yellow customColor) exist on pitch,
 *   automatically assigns lime green (#a3e635) so jokers never blend with yellow/orange field players.
 * - Otherwise defaults to orange (#fb923c).
 */
export function resolveContrastingJokerColor(
  explicitColor: string | null,
  existingPlayers: ReadonlyArray<{ equipo: PitchTeamId; customColor?: string }>
): string {
  if (explicitColor) return explicitColor;
  const hasYellowPlayers = existingPlayers.some((p) => {
    if (p.equipo === 'C') return true;
    const c = (p.customColor || '').trim().toLowerCase();
    return c === '#eab308' || c === '#facc15' || c === '#fde047';
  });
  return hasYellowPlayers ? '#a3e635' : '#fb923c';
}

/**
 * Pure helper to recolor selected neutral jokers (or all neutral jokers when `indices` is empty)
 * across every animation frame of a BoardState.
 */
export function recolorJokersInBoardState(
  boardState: BoardState,
  indices: ReadonlyArray<number>,
  fill: string,
  text: string
): BoardState {
  const targetAll = indices.length === 0;
  const targetSet = new Set(indices);
  return {
    ...boardState,
    frames: boardState.frames.map((f) => ({
      ...f,
      jugadores: f.jugadores.map((p) => {
        if (p.equipo !== 'neutral') return p;
        const matches =
          targetAll ||
          targetSet.has(p.dorsal) ||
          indices.some((idx) => p.sigla === `C${idx}` || p.id === `neutral-c${idx}`);
        if (!matches) return p;
        return {
          ...p,
          customColor: fill,
          customTextColor: text,
        };
      }),
    })),
  };
}

export const ANCHORED_VARIANT_SYSTEM_RULE =
  'MODO VARIANTE UNIVERSAL ADITIVA SOBRE BASE ANCLADA: Está terminantemente PROHIBIDO cambiar el `pitchType`, borrar o mover los arcos, conos, materiales o líneas demarcadas originales de la base, o eliminar jugadores de la base. Debes partir exactamente de los mismos jugadores, arqueros, colores, dorsales (`1..N`) y coordenadas iniciales `(x, y)` del Paso 1 del JSON base entregado. SÍ ESTÁ PERMITIDO SUMAR elementos aditivos encima de la base cuando la variante lo solicite: comodines neutrales (`equipo: "neutral"`, `sigla: "C1".."C8"`), jugadores adicionales de Equipo A/B, materiales extra (conos, platos, pelotas, vallas, escaleras, picas) y arcos móviles adicionales para finalización. Estos elementos aditivos pertenecen solo a esta variante y no alteran la base original.';

export const ANCHORED_VARIANT_ANIMATION_RULE =
  'Genera la secuencia completa de fotogramas (`steps`) necesaria para representar toda la variante táctica descrita por el entrenador (puedes usar desde 5 hasta 30 pasos según la duración de la jugada). El `Paso 1` debe coincidir exactamente con las posiciones iniciales del JSON anclado; a partir del `Paso 2` hasta el final, debes mover fluidamente a los jugadores y el balón paso a paso para ejecutar cada pase, interceptación, cambio de zona, presión y basculación solicitada. Mantén una separación mínima de >= 6.5 unidades entre fichas y distribuye en 2 columnas escalonadas si coinciden 4 a 6 jugadores en una misma subzona. INMOVILIDAD ESTRICTA POR PASO: en cada paso t >= 2, SOLO se desplazan los jugadores/dorsales/bloques mencionados explícitamente; todo jugador o bloque NO mencionado debe conservar exactamente sus coordenadas (x, y) del fotograma anterior (frame[t-1]). PROHIBIDO desplazar bloques enteros a otra zona si el entrenador no lo solicitó.';

/**
 * Builds the enriched variant prompt sent to Gemini when `isVariantMode === true`,
 * embedding the full structural JSON of `anchoredScenario` + sequential variant index
 * and explicit 5..30-step dynamic animation instructions.
 */
export function buildAnchoredVariantPrompt(
  anchored: AnchoredScenario,
  variantNumber: number,
  userVariantInstruction: string
): string {
  const compactBaseJson = {
    id: anchored.id,
    title: anchored.title,
    category: anchored.category,
    modality: anchored.modality,
    pitchType: anchored.pitchType,
    goals: anchored.goals.map((g) => ({ tipo: g.tipo, x: g.x, y: g.y, color: g.color, rotation: g.rotation })),
    equipment: anchored.equipment.map((e) => ({
      tipo: e.tipo,
      x: e.x,
      y: e.y,
      color: e.color,
      rotation: e.rotation,
    })),
    lines: anchored.lines.map((l) => ({
      tipo: l.tipo,
      x1: l.x1,
      y1: l.y1,
      x2: l.x2,
      y2: l.y2,
    })),
    players: anchored.players.map((p) => ({
      id: p.id,
      dorsal: p.dorsal,
      equipo: p.equipo,
      ...(p.customColor ? { color: p.customColor } : {}),
      ...(p.sigla ? { sigla: p.sigla } : {}),
      isGK: p.isGK,
      x: p.x,
      y: p.y,
    })),
    baseStepsCount: anchored.baseSteps.length,
    baseStepsSummary: anchored.baseSteps.slice(0, MAX_VARIANT_FRAMES).map((st) => ({
      paso: st.paso,
      pelotas: st.pelotas.map((b) => ({ x: b.x, y: b.y })),
      flechas: st.flechas
        .filter((f) => f.tipo === 'pase' || f.tipo === 'movimiento')
        .slice(0, 6)
        .map((f) => ({ tipo: f.tipo, x1: f.x1, y1: f.y1, x2: f.x2, y2: f.y2 })),
    })),
  };

  const cleanInstruction =
    userVariantInstruction.trim() ||
    `Propón una progresión táctica para la Variante ${variantNumber} manteniendo exactamente la estructura base.`;

  return [
    `[${ANCHORED_VARIANT_SYSTEM_RULE}]`,
    `[ANIMACIÓN MULTI-FOTOGRAMA (5 A 30 PASOS)]: ${ANCHORED_VARIANT_ANIMATION_RULE}`,
    `[EJERCICIO BASE ANCLADO JSON]: ${JSON.stringify(compactBaseJson)}`,
    `[SOLICITUD DE VARIANTE ${variantNumber}]: ${cleanInstruction}`,
    `Titula el escenario generado empezando por "Variante ${variantNumber}: ...". Mantén exactamente los ${anchored.players.length} jugadores con sus mismos \`id\`, \`equipo\` ('A'|'B'|'C'|'D'|'neutral') y \`dorsal\` (\`1..N\`), fija el Paso 1 en las coordenadas exactas de partida y desplaza libremente jugadores y balón entre zonas desde el Paso 2 hasta el final (entre 5 y 30 fotogramas según la jugada).`,
  ].join('\n\n');
}

/**
 * Deterministic post-response shield: guarantees that a generated variant inherits 100% of
 * `anchoredScenario`'s pitchType, goals, cones, equipment, structural lines, zones, and exact
 * player roster (`1..N`, colors, `isGK`, Step 1 starting positions), discarding any phantom
 * players or geometry deformations hallucinated by the AI.
 */
function normalizeVariantTeamId(raw: unknown): PitchTeamId {
  const s = String(raw ?? 'A').trim().toLowerCase();
  if (s === 'b' || s.startsWith('roj')) return 'B';
  if (s === 'c' || s.startsWith('amarill')) return 'C';
  if (s === 'd' || s.startsWith('violet') || s.startsWith('morad')) return 'D';
  if (s === 'neutral' || s.startsWith('comodin') || s.startsWith('comodín')) return 'neutral';
  return 'A';
}

export interface CollisionPlayerLike {
  id: string;
  equipo: PitchTeamId;
  x: number;
  y: number;
  isGK?: boolean;
}

export interface CollisionZoneLike {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Anti-overlap collision resolver for any animation frame:
 * 1. If 4, 5, or 6 players of the same team (or crowded group) coincide inside a subzone with
 *    overlapping centers (< minDist), automatically distributes them in 2 staggered columns
 *    within that subzone's inner safe margins.
 * 2. Runs a deterministic separation pass guaranteeing distance >= `minDist` (default 6.5)
 *    between every pair of player centers (respecting optional `lockedIds` on Step 1).
 */
export function resolveFramePlayerCollisions<T extends CollisionPlayerLike>(
  players: T[],
  zones: ReadonlyArray<CollisionZoneLike> = [],
  minDist = MIN_PLAYER_SEPARATION,
  lockedIds?: ReadonlySet<string>
): T[] {
  if (players.length <= 1) return players;
  const out = players.map((p) => ({ ...p }));

  // Pass 1: 2-column staggered grid inside crowded subzones (4, 5, or 6 players colliding)
  for (const z of zones) {
    if (!Number.isFinite(z.width) || !Number.isFinite(z.height) || z.width < 10 || z.height < 12) {
      continue;
    }
    const inZoneIndices: number[] = [];
    for (let i = 0; i < out.length; i++) {
      const p = out[i];
      if (p.isGK || lockedIds?.has(p.id)) continue;
      if (p.x >= z.x && p.x <= z.x + z.width && p.y >= z.y && p.y <= z.y + z.height) {
        inZoneIndices.push(i);
      }
    }

    // Group by team inside this subzone to detect 4..6 same-team players clustered together
    const byTeam = new Map<PitchTeamId, number[]>();
    for (const idx of inZoneIndices) {
      const t = out[idx].equipo;
      const list = byTeam.get(t) ?? [];
      list.push(idx);
      byTeam.set(t, list);
    }

    byTeam.forEach((indices) => {
      if (indices.length < 4 || indices.length > 6) return;
      let hasCollision = false;
      for (let a = 0; a < indices.length && !hasCollision; a++) {
        for (let b = a + 1; b < indices.length; b++) {
          const pa = out[indices[a]];
          const pb = out[indices[b]];
          if (Math.hypot(pb.x - pa.x, pb.y - pa.y) < minDist) {
            hasCollision = true;
            break;
          }
        }
      }
      if (!hasCollision) return;

      const padX = Math.max(2.5, z.width * 0.12);
      const padY = Math.max(3.5, z.height * 0.1);
      const ix1 = z.x + padX;
      const ix2 = z.x + z.width - padX;
      const iy1 = z.y + padY;
      const iy2 = z.y + z.height - padY;
      const iw = Math.max(4, ix2 - ix1);
      const ih = Math.max(6, iy2 - iy1);

      const leftCount = Math.ceil(indices.length / 2);
      const rightCount = indices.length - leftCount;
      indices.forEach((pIdx, order) => {
        const isRight = order >= leftCount;
        const row = isRight ? order - leftCount : order;
        const rowsInCol = isRight ? rightCount : leftCount;
        const baseX = isRight ? ix1 + iw * 0.74 : ix1 + iw * 0.26;
        const staggerX = (row % 2 === 0 ? -1 : 1) * Math.min(1.6, iw * 0.06);
        const tY = rowsInCol <= 1 ? 0.5 : row / (rowsInCol - 1);
        const staggerY = isRight ? Math.min(3.2, ih * 0.06) : -Math.min(2.0, ih * 0.03);
        out[pIdx].x = Number(clampNormX(Math.max(ix1, Math.min(ix2, baseX + staggerX))).toFixed(2));
        out[pIdx].y = Number(
          clampNormY(Math.max(iy1, Math.min(iy2, iy1 + tY * ih + staggerY))).toFixed(2)
        );
      });
    });
  }

  // Pass 2: Iterative minimum center-to-center separation (>= minDist)
  const minX = 4;
  const maxX = 96;
  const minY = 4;
  const maxY = 96;

  for (let iter = 0; iter < 65; iter++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        const aLocked = Boolean(lockedIds?.has(a.id));
        const bLocked = Boolean(lockedIds?.has(b.id));
        if (aLocked && bLocked) continue;

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= minDist) continue;

        if (d < 0.01) {
          const ang = ((i * 7 + j * 13) % 12) * (Math.PI / 6);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          d = 1;
        }

        const nx = dx / d;
        const ny = dy / d;
        const overlap = minDist - d + 0.08;

        if (aLocked) {
          b.x = Math.max(minX, Math.min(maxX, b.x + nx * overlap));
          b.y = Math.max(minY, Math.min(maxY, b.y + ny * overlap));
        } else if (bLocked) {
          a.x = Math.max(minX, Math.min(maxX, a.x - nx * overlap));
          a.y = Math.max(minY, Math.min(maxY, a.y - ny * overlap));
        } else {
          const half = overlap * 0.52;
          a.x = Math.max(minX, Math.min(maxX, a.x - nx * half));
          a.y = Math.max(minY, Math.min(maxY, a.y - ny * half));
          b.x = Math.max(minX, Math.min(maxX, b.x + nx * half));
          b.y = Math.max(minY, Math.min(maxY, b.y + ny * half));
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  return out.map((p) => ({
    ...p,
    x: Number(clampNormX(p.x).toFixed(2)),
    y: Number(clampNormY(p.y).toFixed(2)),
  }));
}

export type SpatialEdgeSide = 'top' | 'bottom' | 'left' | 'right';

export interface SurgicalRemovalSpec {
  removeAllJokers: boolean;
  removedJokerIndices: number[];
  removedTeamDorsals: Array<{ equipo: PitchTeamId; dorsal: number }>;
}

interface AdditivePromptHints {
  allowExtraA: number;
  allowExtraB: number;
  extraATargetSide: 'left' | 'right' | 'center';
  extraBTargetSide: 'left' | 'right' | 'center';
  requestedNeutralCount: number;
  noJokersExplicit: boolean;
  perSidePlacement: boolean;
  requestedSides: SpatialEdgeSide[];
  explicitJokerColor: string | null;
  jokerColor: string;
  requestedGoalsCount: number;
  placeGkLeft: boolean;
  placeGkRight: boolean;
  gkLeavesGoal: boolean;
  immobileTeams: ReadonlySet<PitchTeamId>;
  surgicalRemovals: SurgicalRemovalSpec;
}

const SPANISH_NUM_MAP: Readonly<Record<string, number>> = {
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

function parseSmallCountToken(tok?: string): number {
  if (!tok) return 0;
  const clean = tok.trim().toLowerCase();
  if (SPANISH_NUM_MAP[clean] !== undefined) return SPANISH_NUM_MAP[clean];
  const n = Number(clean);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function findLowestFreeDorsal(occupied: ReadonlySet<number>, maxDorsal = 11): number | null {
  for (let d = 1; d <= maxDorsal; d++) {
    if (!occupied.has(d)) return d;
  }
  return null;
}

function detectTargetSide(clause: string): 'left' | 'right' | 'center' {
  if (/\b(?:zona\s+derecha|lado\s+derecho|sector\s+derecho|derecha)\b/.test(clause)) return 'right';
  if (/\b(?:zona\s+izquierda|lado\s+izquierdo|sector\s+izquierdo|izquierda)\b/.test(clause)) {
    return 'left';
  }
  return 'center';
}

function detectImmobileTeamsFromPrompt(raw: string): Set<PitchTeamId> {
  const immobile = new Set<PitchTeamId>();
  if (!raw) return immobile;

  const teamRegexes: Array<{ team: PitchTeamId; word: string }> = [
    { team: 'A', word: 'azul(?:es)?|equipo\\s*a' },
    { team: 'B', word: 'roj[oa]s?|equipo\\s*b' },
    { team: 'C', word: 'amarill[oa]s?|equipo\\s*c' },
    { team: 'D', word: 'violetas?|morad[oa]s?|equipo\\s*d' },
  ];

  // Explicit immobility phrases: "sin mover amarillos", "no mover rojos", "amarillos fijos/quietos/inmoviles"
  for (const { team, word } of teamRegexes) {
    const negRe = new RegExp(
      `(?:sin\\s+mover|no\\s+mover|mantener\\s+fij[oa]s?|dejar\\s+quiet[oa]s?)\\s+(?:a\\s+los\\s+)?(?:${word})|(?:${word})\\s+(?:inmovil(?:es)?|fij[oa]s?|quiet[oa]s?|sin\\s+mover(?:se)?)`,
      'i'
    );
    if (negRe.test(raw)) {
      immobile.add(team);
    }
  }

  // Selective movement detection: if the prompt mentions movement verbs for specific teams
  // (e.g. "azules y rojos presionan/pasan") without mentioning another team at all, keep unmentioned teams immobile.
  const hasMovementVerb =
    /\b(?:muev|desplaz|presion|bascul|pasa|pasan|cruz|cambian|atacan|desmarq|salen|entran|recuper)\w*\b/.test(
      raw
    );
  if (hasMovementVerb) {
    const mentioned = new Set<PitchTeamId>();
    for (const { team, word } of teamRegexes) {
      if (new RegExp(`\\b(?:${word})\\b`, 'i').test(raw) && !immobile.has(team)) {
        mentioned.add(team);
      }
    }
    if (mentioned.size > 0) {
      for (const { team } of teamRegexes) {
        if (!mentioned.has(team)) {
          immobile.add(team);
        }
      }
    }
  }

  return immobile;
}

function isJokerLikeRawEntry(rp: {
  id?: string;
  equipo?: string;
  nombre?: string;
  sigla?: string;
}): boolean {
  const rawTeam = String(rp.equipo ?? '').trim().toLowerCase();
  if (
    rawTeam === 'neutral' ||
    rawTeam === 'n' ||
    rawTeam.startsWith('comodin') ||
    rawTeam.startsWith('comodín') ||
    rawTeam.startsWith('joker') ||
    rawTeam.startsWith('apoyo')
  ) {
    return true;
  }
  const rawSigla = String(rp.sigla ?? '').trim();
  if (/^c[1-8]$/i.test(rawSigla)) return true;
  const rawName = String(rp.nombre ?? '').trim().toLowerCase();
  if (/\b(?:comodin|comodín|joker)\b/.test(rawName)) return true;
  const rawId = String(rp.id ?? '').trim().toLowerCase();
  if (/^(?:neutral-c|comodin|joker)[-_]?[1-8]$|^c[1-8]$/.test(rawId)) return true;
  return false;
}

export function parseAdditivePromptHints(instruction?: string): AdditivePromptHints {
  const raw = (instruction || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!raw) {
    return {
      allowExtraA: 0,
      allowExtraB: 0,
      extraATargetSide: 'center',
      extraBTargetSide: 'center',
      requestedNeutralCount: 0,
      noJokersExplicit: false,
      perSidePlacement: false,
      requestedSides: [],
      explicitJokerColor: null,
      jokerColor: '#fb923c',
      requestedGoalsCount: 0,
      placeGkLeft: false,
      placeGkRight: false,
      gkLeavesGoal: false,
      immobileTeams: new Set<PitchTeamId>(),
      surgicalRemovals: {
        removeAllJokers: false,
        removedJokerIndices: [],
        removedTeamDorsals: [],
      },
    };
  }

  let allowExtraA = 0;
  let allowExtraB = 0;
  let extraATargetSide: 'left' | 'right' | 'center' = 'center';
  let extraBTargetSide: 'left' | 'right' | 'center' = 'center';
  let requestedNeutralCount = 0;
  let requestedGoalsCount = 0;

  // Surgical removals under Base Anclada 🔒: "quitar comodín C1", "eliminar C2", "quitar jugador azul 4", "sin comodines"
  const noJokersExplicit =
    /\b(?:sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ningun\s+comodin|no\s+(?:usar|poner|colocar)\s+comodines?|quitar\s+todos\s+los\s+comodines?|eliminar\s+todos\s+los\s+comodines?)\b/.test(
      raw
    );
  const removedJokerIndices: number[] = [];
  const removeJokerRe =
    /\b(?:quitar|eliminar|sacar|borrar|retirar)\s+(?:al\s+|el\s+)?(?:comodin(?:es)?\s+)?(?:c([1-8])|comodin\s*#?([1-8]))\b/g;
  let rjm: RegExpExecArray | null;
  while ((rjm = removeJokerRe.exec(raw)) !== null) {
    const idx = parseInt(rjm[1] || rjm[2] || '', 10);
    if (Number.isFinite(idx) && idx >= 1 && idx <= 8 && !removedJokerIndices.includes(idx)) {
      removedJokerIndices.push(idx);
    }
  }
  const removedTeamDorsals: Array<{ equipo: PitchTeamId; dorsal: number }> = [];
  const removePlayerRe =
    /\b(?:quitar|eliminar|sacar|borrar|retirar)\s+(?:al\s+|el\s+)?(?:jugador\s+|dorsal\s+)?(azul|equipo\s*a|rojo|rival|equipo\s*b|amarillo|equipo\s*c|violeta|equipo\s*d)\s*#?(\d{1,2})\b/g;
  let rpm: RegExpExecArray | null;
  while ((rpm = removePlayerRe.exec(raw)) !== null) {
    const tWord = rpm[1];
    const dorsal = parseInt(rpm[2], 10);
    if (!Number.isFinite(dorsal) || dorsal < 1 || dorsal > 99) continue;
    const equipo: PitchTeamId = /roj|rival|equipo\s*b/.test(tWord)
      ? 'B'
      : /amarill|equipo\s*c/.test(tWord)
        ? 'C'
        : /violet|equipo\s*d/.test(tWord)
          ? 'D'
          : 'A';
    removedTeamDorsals.push({ equipo, dorsal });
  }
  const surgicalRemovals: SurgicalRemovalSpec = {
    removeAllJokers: noJokersExplicit,
    removedJokerIndices,
    removedTeamDorsals,
  };

  // Detect explicit 4-side spatial references (arriba/superior, abajo/inferior, izquierda, derecha)
  const requestedSides: SpatialEdgeSide[] = [];
  if (/\b(?:arriba|superior|borde\s+superior|lado\s+superior)\b/.test(raw)) {
    requestedSides.push('top');
  }
  if (/\b(?:abajo|inferior|borde\s+inferior|lado\s+inferior)\b/.test(raw)) {
    requestedSides.push('bottom');
  }
  if (/\b(?:izquierda|lado\s+izquierdo|borde\s+izquierdo)\b/.test(raw)) {
    requestedSides.push('left');
  }
  if (/\b(?:derecha|lado\s+derecho|borde\s+derecho)\b/.test(raw)) {
    requestedSides.push('right');
  }

  // Detect extra Team A players: "1 jugador azul mas", "agregar 2 azules", "sumar un azul en zona derecha", "+ 1 azul"
  const extraARegex =
    /(?:(?:agreg|sum|anad|incorpor|coloc|pon|meter|mas|\+)\w*\s+)?\b(un|una|uno|dos|tres|cuatro|cinco|[1-5])\s+(?:jugador(?:es)?\s+)?(?:azul(?:es)?|equipo\s*a)(?:\s+(?:mas|extra|adicional(?:es)?))?([^,.;\n]*)/;
  const extraAMatch = raw.match(extraARegex);
  if (
    extraAMatch &&
    (/(?:agreg|sum|anad|incorpor|coloc|pon|meter|\+|mas\b|extra|adicional)/.test(extraAMatch[0]) ||
      /\b(?:mas|extra|adicional)\b/.test(extraAMatch[2] || ''))
  ) {
    allowExtraA = parseSmallCountToken(extraAMatch[1]) || 1;
    extraATargetSide = detectTargetSide(extraAMatch[2] || '');
  }

  // Detect extra Team B players: "1 jugador rojo mas", "agregar 2 jugadores rojos", "sumar un rojo"
  const extraBRegex =
    /(?:(?:agreg|sum|anad|incorpor|coloc|pon|meter|mas|\+)\w*\s+)?\b(un|una|uno|dos|tres|cuatro|cinco|[1-5])\s+(?:jugador(?:es)?\s+)?(?:roj[oa]s?|equipo\s*b)(?:\s+(?:mas|extra|adicional(?:es)?))?([^,.;\n]*)/;
  const extraBMatch = raw.match(extraBRegex);
  if (
    extraBMatch &&
    (/(?:agreg|sum|anad|incorpor|coloc|pon|meter|\+|mas\b|extra|adicional)/.test(extraBMatch[0]) ||
      /\b(?:mas|extra|adicional)\b/.test(extraBMatch[2] || ''))
  ) {
    allowExtraB = parseSmallCountToken(extraBMatch[1]) || 1;
    extraBTargetSide = detectTargetSide(extraBMatch[2] || '');
  }

  // Detect requested movable goals ("2 arcos moviles", "1 arco movil", "agregar 2 porterias")
  const goalsMatch = raw.match(
    /\b(un|una|uno|dos|tres|cuatro|[1-4])\s+(?:arcos?|mini[\s-]?arcos?|porterias?)(?:\s+(?:movil(?:es)?|pequen[oa]s?|chicos?|adicional(?:es)?))?\b/
  );
  if (goalsMatch) {
    requestedGoalsCount = Math.min(4, parseSmallCountToken(goalsMatch[1]));
  } else if (/\b(?:arco\s+movil|mini[\s-]?arco|porteria\s+movil)\b/.test(raw)) {
    requestedGoalsCount = 1;
  }

  // Detect per-side jokers: "2 comodines por lado", "2 comodines en cada lado/zona", "1 comodin por lado"
  const perSideMatch = raw.match(
    /\b(un|una|uno|dos|tres|cuatro|[1-4])\s+(?:comodin(?:es)?|apoyos?\s+neutral(?:es)?|jokers?)\s+(?:por\s+(?:cada\s+)?lado|en\s+cada\s+(?:lado|zona|rectangulo|banda)|a\s+cada\s+lado)\b/
  );
  const mentionsBothSides =
    /\b(?:por\s+(?:cada\s+)?lado|en\s+cada\s+(?:lado|zona|rectangulo|banda)|ambos\s+lados|zona\s+derecha\s+y\s+zona\s+izquierda|zona\s+izquierda\s+y\s+zona\s+derecha|izquierda\s+y\s+derecha|derecha\s+e\s+izquierda)\b/.test(
      raw
    );
  const perSidePlacement = Boolean(perSideMatch) || mentionsBothSides;

  if (noJokersExplicit) {
    requestedNeutralCount = 0;
  } else if (removedJokerIndices.length > 0 && !/\b(?:agreg|sum|anad|coloc|poner)\w*\s+\w*\s*comodin/.test(raw)) {
    requestedNeutralCount = 0;
  } else if (perSideMatch) {
    const perSide = parseSmallCountToken(perSideMatch[1]);
    requestedNeutralCount = Math.min(8, perSide * Math.max(2, requestedSides.length >= 2 ? requestedSides.length : 2));
  } else {
    const totalJokerMatch = raw.match(
      /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-8])\s+(?:comodin(?:es)?|apoyos?\s+neutral(?:es)?|jokers?)\b/
    );
    if (totalJokerMatch) {
      requestedNeutralCount = Math.min(8, parseSmallCountToken(totalJokerMatch[1]));
    } else if (/\b(?:comodines|apoyos\s+neutrales|jokers)\b/.test(raw)) {
      // Plural without explicit number -> default 2 (or count of explicitly listed spatial sides)
      requestedNeutralCount = Math.min(8, Math.max(2, requestedSides.length));
    } else if (/\b(?:comodin|apoyo\s+neutral|joker)\b/.test(raw)) {
      // Singular without explicit number -> 1
      requestedNeutralCount = 1;
    }
  }

  const explicitJokerColor: string | null =
    !noJokersExplicit && /\bcomodin/.test(raw) && /\b(?:amarill[oa]s?|neon)\b/.test(raw)
      ? '#facc15'
      : !noJokersExplicit && /\bcomodin/.test(raw) && /\b(?:verdes?|lima)\b/.test(raw)
        ? '#4ade80'
        : !noJokersExplicit && /\bcomodin/.test(raw) && /\b(?:celestes?|cian|cyan)\b/.test(raw)
          ? '#38bdf8'
          : !noJokersExplicit && /\bcomodin/.test(raw) && /\bnaranj[oa]s?\b/.test(raw)
            ? '#fb923c'
            : null;
  const jokerColor = explicitJokerColor ?? '#fb923c';

  // Detect goal-mouth goalkeeper/player placement ("colocar un arquero en cada arco", "bajo los tres palos", etc.)
  const bothGoalsGk =
    /\b(?:(?:un\s+)?(?:arquero|portero|jugador)\s+en\s+cada\s+arco|arqueros?\s+en\s+(?:ambos|los\s+dos)\s+arcos?|con\s+arqueros?\s+en\s+(?:cada|ambos)\s+arco|bajo\s+los\s+tres\s+palos)\b/.test(
      raw
    );
  const placeGkLeft =
    bothGoalsGk ||
    /\b(?:arquero|portero|jugador)\s+(?:en\s+(?:el\s+|medio\s+del\s+)?)?arco\s+izquierdo\b/.test(raw);
  const placeGkRight =
    bothGoalsGk ||
    /\b(?:arquero|portero|jugador)\s+(?:en\s+(?:el\s+|medio\s+del\s+)?)?arco\s+derecho\b/.test(raw);
  const gkLeavesGoal =
    /\b(?:arquero|portero)\s+(?:salga|sale|saliendo|juega|avanza)\b/.test(raw);

  const immobileTeams = detectImmobileTeamsFromPrompt(raw);

  return {
    allowExtraA,
    allowExtraB,
    extraATargetSide,
    extraBTargetSide,
    requestedNeutralCount,
    noJokersExplicit,
    perSidePlacement,
    requestedSides,
    explicitJokerColor,
    jokerColor,
    requestedGoalsCount,
    placeGkLeft,
    placeGkRight,
    gkLeavesGoal,
    immobileTeams,
    surgicalRemovals,
  };
}

function computeSyntheticJokerPositions(
  count: number,
  perSide: boolean,
  zones: ReadonlyArray<CollisionZoneLike>,
  requestedSides: ReadonlyArray<SpatialEdgeSide> = []
): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const positions: Array<{ x: number; y: number }> = [];

  // Deterministic 4-side mapping relative to the active bounding rectangle (or pitch)
  if (requestedSides.length > 0) {
    const refBox =
      zones.length > 0
        ? zones.reduce(
            (acc, z) => ({
              minX: Math.min(acc.minX, z.x),
              minY: Math.min(acc.minY, z.y),
              maxX: Math.max(acc.maxX, z.x + z.width),
              maxY: Math.max(acc.maxY, z.y + z.height),
            }),
            { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
          )
        : { minX: 16, minY: 16, maxX: 84, maxY: 84 };
    const cx = (refBox.minX + refBox.maxX) / 2;
    const cy = (refBox.minY + refBox.maxY) / 2;
    const spanX = Math.max(12, refBox.maxX - refBox.minX);
    const spanY = Math.max(12, refBox.maxY - refBox.minY);
    const perEdge = Math.max(1, Math.ceil(count / requestedSides.length));

    for (const side of requestedSides) {
      for (let k = 0; k < perEdge && positions.length < count; k++) {
        const frac = perEdge === 1 ? 0.5 : (k + 1) / (perEdge + 1);
        if (side === 'top') {
          positions.push({
            x: clampNormX(perEdge === 1 ? cx : refBox.minX + spanX * frac),
            y: clampNormY(Math.max(5, refBox.minY - 3.5)),
          });
        } else if (side === 'bottom') {
          positions.push({
            x: clampNormX(perEdge === 1 ? cx : refBox.minX + spanX * frac),
            y: clampNormY(Math.min(95, refBox.maxY + 3.5)),
          });
        } else if (side === 'left') {
          positions.push({
            x: clampNormX(Math.max(5, refBox.minX - 3.5)),
            y: clampNormY(perEdge === 1 ? cy : refBox.minY + spanY * frac),
          });
        } else {
          positions.push({
            x: clampNormX(Math.min(95, refBox.maxX + 3.5)),
            y: clampNormY(perEdge === 1 ? cy : refBox.minY + spanY * frac),
          });
        }
      }
    }
    if (positions.length > 0) return positions;
  }

  if (perSide && count >= 2) {
    const sortedZones = [...zones].sort((a, b) => a.x - b.x);
    const leftZone = sortedZones[0];
    const rightZone = sortedZones.length >= 2 ? sortedZones[sortedZones.length - 1] : undefined;
    const leftCount = Math.ceil(count / 2);
    const rightCount = count - leftCount;

    const placeOnZonePerimeter = (
      zone: CollisionZoneLike | undefined,
      n: number,
      fallbackX: number
    ) => {
      const cx = zone ? zone.x + zone.width * 0.5 : fallbackX;
      const topY = zone ? Math.max(6, zone.y - 3) : 14;
      const botY = zone ? Math.min(94, zone.y + zone.height + 3) : 86;
      for (let i = 0; i < n; i++) {
        if (n === 1) {
          positions.push({ x: clampNormX(cx), y: clampNormY(topY) });
        } else if (n === 2) {
          positions.push({ x: clampNormX(cx), y: clampNormY(i === 0 ? topY : botY) });
        } else {
          const isTop = i % 2 === 0;
          const spread = zone ? zone.width * 0.25 : 8;
          const offsetX = (Math.floor(i / 2) % 2 === 0 ? -1 : 1) * spread;
          positions.push({ x: clampNormX(cx + offsetX), y: clampNormY(isTop ? topY : botY) });
        }
      }
    };

    placeOnZonePerimeter(leftZone, leftCount, 22);
    placeOnZonePerimeter(rightZone, rightCount, 78);
    return positions;
  }

  for (let i = 0; i < count; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    positions.push({
      x: clampNormX(38 + col * 8),
      y: clampNormY(row === 0 ? 12 : 88),
    });
  }
  return positions;
}

/**
 * Deterministic post-response shield:
 * - Paso 1 (index 0): inherits 100% of `anchoredScenario`'s pitchType, goals, cones, equipment,
 *   structural lines, zones, and exact Step 1 starting positions (x, y) of `anchored.players`.
 * - Pasos 2..30 (index >= 1): NEVER freezes outfield player or ball coordinates — allows full
 *   tactical movement across zones (up to 30 frames) while keeping ONLY static equipment and the
 *   exact player roster (`id`, colors, `isGK`, dorsals `1..N`, zero phantom players) immutable.
 */
export function shieldVariantScenarioAgainstAnchor(
  rawVariant: GeminiScenario,
  anchored: AnchoredScenario,
  variantNumber: number,
  userVariantInstruction?: string
): GeminiScenario {
  const incomingFrames: GeminiScenario['fotogramas'] = Array.isArray(rawVariant.fotogramas)
    ? rawVariant.fotogramas.slice(0, MAX_VARIANT_FRAMES)
    : [];

  let rawFrames: GeminiScenario['fotogramas'] =
    incomingFrames.length >= 2
      ? incomingFrames
      : anchored.baseSteps.slice(0, MAX_VARIANT_FRAMES).map((st) => ({
          paso: st.paso,
          ...(typeof st.durationMs === 'number' ? { duracionMs: st.durationMs } : {}),
          jugadores: st.jugadores.map((j) => ({
            id: j.id,
            dorsal: j.dorsal,
            nombre: j.nombre,
            equipo: j.equipo,
            x: j.x,
            y: j.y,
          })),
          pelotas: st.pelotas.map((b) => ({ x: b.x, y: b.y })),
          flechas: st.flechas
            .filter((f) => f.tipo === 'pase' || f.tipo === 'movimiento')
            .map((f) => ({
              tipo: f.tipo as 'pase' | 'movimiento',
              x1: f.x1,
              y1: f.y1,
              x2: f.x2,
              y2: f.y2,
              color: f.color,
            })),
          textos: st.textos || [],
        }));

  // Guarantee at least 6 dynamic steps if both incoming and baseSteps had < 2 frames
  if (rawFrames.length < 2 && anchored.players.length > 0) {
    const stepCount = 6;
    const outfield = anchored.players.filter((p) => !p.isGK);
    rawFrames = Array.from({ length: stepCount }, (_, k) => {
      const holder = outfield[k % Math.max(1, outfield.length)] ?? anchored.players[0];
      const nextHolder = outfield[(k + 1) % Math.max(1, outfield.length)] ?? holder;
      const shiftX = k === 0 ? 0 : (k % 2 === 0 ? -4 : 4);
      const shiftY = k === 0 ? 0 : (k % 3 === 1 ? -3.5 : 3.5);
      const bx = clampNormX(holder.x + shiftX);
      const by = clampNormY(holder.y + shiftY);
      const nx = clampNormX(nextHolder.x - shiftX * 0.5);
      const ny = clampNormY(nextHolder.y - shiftY * 0.5);
      return {
        paso: k + 1,
        jugadores: anchored.players.map((p, idx) => ({
          id: p.id,
          dorsal: p.dorsal,
          nombre: p.nombre,
          equipo: p.equipo,
          x: p.isGK || k === 0 ? p.x : clampNormX(p.x + (idx % 2 === 0 ? shiftX : -shiftX * 0.7)),
          y: p.isGK || k === 0 ? p.y : clampNormY(p.y + (idx % 2 === 0 ? shiftY : -shiftY * 0.7)),
        })),
        pelotas: [{ x: bx, y: by }],
        flechas:
          k < stepCount - 1
            ? [{ tipo: 'pase' as const, x1: bx, y1: by, x2: nx, y2: ny, color: '#ffffff' }]
            : [],
        textos: [],
      };
    });
  }

  const prevCoords = new Map<string, { x: number; y: number }>(
    anchored.players.map((p) => [p.id, { x: p.x, y: p.y }])
  );

  // Precompute per-team ordinal index of each anchored player for resilient matching
  const teamOrdinalMap = new Map<string, number>();
  const teamCounter: Partial<Record<PitchTeamId, number>> = {};
  anchored.players.forEach((p) => {
    const idx = teamCounter[p.equipo] ?? 0;
    teamOrdinalMap.set(p.id, idx);
    teamCounter[p.equipo] = idx + 1;
  });

  const structuralArrows = anchored.lines.map((l) => ({
    tipo: l.tipo,
    x1: l.x1,
    y1: l.y1,
    x2: l.x2,
    y2: l.y2,
    color: l.color,
  }));

  const anchoredZonesForScenario = anchored.zones.map((z) => ({
    forma: z.forma,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    ...(z.points ? { points: z.points } : {}),
    color: z.strokeColor || z.fillColor || z.color,
    fillOpacity: z.fillOpacity,
  }));

  // Detect additive players introduced by the variant (neutral jokers C1..C8 + explicitly requested extra A/B players)
  const additiveHints = parseAdditivePromptHints(userVariantInstruction);
  const anchoredIdSet = new Set(anchored.players.map((p) => p.id));
  const anchoredTeamDorsalSet = new Set(anchored.players.map((p) => `${p.equipo}:${p.dorsal}`));
  const baseNeutralCount = anchored.players.filter((p) => p.equipo === 'neutral').length;
  const maxAdditiveNeutral = Math.max(0, 8 - baseNeutralCount);

  const additiveRoster: AnchoredPlayerSnapshot[] = [];
  const canonicalToRawId = new Map<string, string>();
  const addedKeys = new Set<string>();
  let addedNeutral = 0;
  let addedA = 0;
  let addedB = 0;
  // Compute resolved joker color with automatic contrast when Yellow players exist on pitch
  const resolvedJokerColor = resolveContrastingJokerColor(
    additiveHints.explicitJokerColor,
    anchored.players
  );

  // Precompute combined base + additive equipment so goal-mouth goalkeeper snap knows exact goal coordinates
  const baseEquipmentList: GeminiScenario['materialesEnCancha'] = anchored.equipment.map((eq) => ({
    tipo: eq.tipo,
    x: eq.x,
    y: eq.y,
    color: eq.color,
    ...(typeof eq.scale === 'number' ? { scale: eq.scale } : {}),
    ...(typeof eq.rotation === 'number' ? { rotation: eq.rotation } : {}),
  }));

  const additiveEquipment: GeminiScenario['materialesEnCancha'] = [];
  for (const item of Array.isArray(rawVariant.materialesEnCancha) ? rawVariant.materialesEnCancha : []) {
    if (!item || item.tipo === 'pelota') continue;
    const x = Number(clampNormX(item.x).toFixed(2));
    const y = Number(clampNormY(item.y).toFixed(2));
    const alreadyExists = [...baseEquipmentList, ...additiveEquipment].some(
      (existing) => existing.tipo === item.tipo && Math.hypot(existing.x - x, existing.y - y) < 2.5
    );
    if (!alreadyExists) {
      const normalizedRotation =
        item.tipo === 'arco'
          ? normalizeMovableGoalRotation(x, y, item.rotation)
          : item.rotation;
      additiveEquipment.push({
        tipo: item.tipo,
        x,
        y,
        color: item.color || (item.tipo === 'arco' ? '#ffffff' : '#f97316'),
        ...(typeof item.scale === 'number' ? { scale: item.scale } : {}),
        ...(typeof normalizedRotation === 'number' ? { rotation: normalizedRotation } : {}),
      });
    }
  }

  const currentAdditiveGoals = additiveEquipment.filter((e) => e.tipo === 'arco').length;
  const missingGoals = Math.max(0, additiveHints.requestedGoalsCount - currentAdditiveGoals);
  if (missingGoals > 0) {
    const defaultGoalSpots: Array<{ x: number; y: number }> = [
      { x: 6, y: 50 },
      { x: 94, y: 50 },
      { x: 50, y: 8 },
      { x: 50, y: 92 },
    ];
    let addedGoals = 0;
    for (const spot of defaultGoalSpots) {
      if (addedGoals >= missingGoals) break;
      const dup = [...baseEquipmentList, ...additiveEquipment].some(
        (existing) => existing.tipo === 'arco' && Math.hypot(existing.x - spot.x, existing.y - spot.y) < 10
      );
      if (!dup) {
        additiveEquipment.push({
          tipo: 'arco',
          x: spot.x,
          y: spot.y,
          color: '#ffffff',
          rotation: normalizeMovableGoalRotation(spot.x, spot.y),
        });
        addedGoals += 1;
      }
    }
  }

  const allVariantEquipment = [...baseEquipmentList, ...additiveEquipment];
  const leftGoalEq = allVariantEquipment.find((e) => e.tipo === 'arco' && e.x < 25);
  const rightGoalEq = allVariantEquipment.find((e) => e.tipo === 'arco' && e.x > 75);

  const occupiedADorsals = new Set(
    anchored.players.filter((p) => p.equipo === 'A').map((p) => p.dorsal)
  );
  const occupiedBDorsals = new Set(
    anchored.players.filter((p) => p.equipo === 'B').map((p) => p.dorsal)
  );
  const occupiedNeutralDorsals = new Set(
    anchored.players.filter((p) => p.equipo === 'neutral').map((p) => p.dorsal)
  );

  for (const fg of rawFrames) {
    for (const rp of Array.isArray(fg.jugadores) ? fg.jugadores : []) {
      const team: PitchTeamId = isJokerLikeRawEntry(rp)
        ? 'neutral'
        : normalizeVariantTeamId(rp.equipo);
      const dorsalNum = Number(rp.dorsal);
      const key = rp.id || `${team}:${Number.isFinite(dorsalNum) ? Math.round(dorsalNum) : 0}`;
      if (
        (rp.id && anchoredIdSet.has(rp.id)) ||
        (Number.isFinite(dorsalNum) && anchoredTeamDorsalSet.has(`${team}:${Math.round(dorsalNum)}`)) ||
        addedKeys.has(key)
      ) {
        continue;
      }

      if (team === 'neutral' && !additiveHints.noJokersExplicit && addedNeutral < maxAdditiveNeutral) {
        const d = findLowestFreeDorsal(occupiedNeutralDorsals, 8);
        if (d === null) continue;
        occupiedNeutralDorsals.add(d);
        const canonicalId = `neutral-c${d}`;
        const sigla = `C${d}`;
        if (rp.id && rp.id !== canonicalId) {
          canonicalToRawId.set(canonicalId, rp.id);
        }
        additiveRoster.push({
          id: canonicalId,
          dorsal: d,
          nombre: `Comodín ${d}`,
          equipo: 'neutral',
          customColor: additiveHints.explicitJokerColor
            ? additiveHints.explicitJokerColor
            : rp.customColor &&
                rp.customColor.toLowerCase() !== '#fb923c' &&
                rp.customColor.toLowerCase() !== '#f97316'
              ? rp.customColor
              : resolvedJokerColor,
          customTextColor: rp.customTextColor || '#0F172A',
          sigla,
          isGK: false,
          x: Number(clampNormX(Number.isFinite(rp.x) ? rp.x : 50).toFixed(2)),
          y: Number(clampNormY(Number.isFinite(rp.y) ? rp.y : 50).toFixed(2)),
        });
        prevCoords.set(canonicalId, {
          x: clampNormX(Number.isFinite(rp.x) ? rp.x : 50),
          y: clampNormY(Number.isFinite(rp.y) ? rp.y : 50),
        });
        addedKeys.add(key);
        addedNeutral += 1;
      } else if (team === 'A' && addedA < additiveHints.allowExtraA) {
        const d = findLowestFreeDorsal(occupiedADorsals, 11);
        if (d === null) continue;
        occupiedADorsals.add(d);
        const id = rp.id || `A-var-extra-${d}`;
        additiveRoster.push({
          id,
          dorsal: d,
          nombre: rp.nombre || `Jugador ${d}`,
          equipo: 'A',
          isGK: false,
          x: Number(clampNormX(Number.isFinite(rp.x) ? rp.x : 35).toFixed(2)),
          y: Number(clampNormY(Number.isFinite(rp.y) ? rp.y : 50).toFixed(2)),
        });
        prevCoords.set(id, {
          x: clampNormX(Number.isFinite(rp.x) ? rp.x : 35),
          y: clampNormY(Number.isFinite(rp.y) ? rp.y : 50),
        });
        addedKeys.add(key);
        addedA += 1;
      } else if (team === 'B' && addedB < additiveHints.allowExtraB) {
        const d = findLowestFreeDorsal(occupiedBDorsals, 11);
        if (d === null) continue;
        occupiedBDorsals.add(d);
        const id = rp.id || `B-var-extra-${d}`;
        additiveRoster.push({
          id,
          dorsal: d,
          nombre: rp.nombre || `Rival ${d}`,
          equipo: 'B',
          isGK: false,
          x: Number(clampNormX(Number.isFinite(rp.x) ? rp.x : 65).toFixed(2)),
          y: Number(clampNormY(Number.isFinite(rp.y) ? rp.y : 50).toFixed(2)),
        });
        prevCoords.set(id, {
          x: clampNormX(Number.isFinite(rp.x) ? rp.x : 65),
          y: clampNormY(Number.isFinite(rp.y) ? rp.y : 50),
        });
        addedKeys.add(key);
        addedB += 1;
      }
    }
  }

  // Deterministic synthesis: if the DT asked for N comodines (e.g. "2 comodines por lado") and AI
  // emitted fewer than N, synthesize the missing C1..Ck jokers with canonical JokersPopover schema!
  const missingNeutral = additiveHints.noJokersExplicit
    ? 0
    : Math.min(
        maxAdditiveNeutral - addedNeutral,
        Math.max(0, additiveHints.requestedNeutralCount - addedNeutral)
      );
  if (missingNeutral > 0) {
    const synthPositions = computeSyntheticJokerPositions(
      missingNeutral,
      additiveHints.perSidePlacement,
      anchoredZonesForScenario,
      additiveHints.requestedSides
    );
    for (let i = 0; i < missingNeutral; i++) {
      const d = findLowestFreeDorsal(occupiedNeutralDorsals, 8);
      if (d === null) break;
      occupiedNeutralDorsals.add(d);
      const canonicalId = `neutral-c${d}`;
      const pos = synthPositions[i] ?? { x: 50, y: 12 };
      additiveRoster.push({
        id: canonicalId,
        dorsal: d,
        nombre: `Comodín ${d}`,
        equipo: 'neutral',
        customColor: resolvedJokerColor,
        customTextColor: '#0F172A',
        sigla: `C${d}`,
        isGK: false,
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      });
      prevCoords.set(canonicalId, { x: pos.x, y: pos.y });
      addedNeutral += 1;
    }
  }

  // Deterministic synthesis for requested extra Team A / Team B players (lowest free dorsal 1..11)
  const spawnXForSide = (side: 'left' | 'right' | 'center', defaultX: number): number => {
    if (side === 'left') return 22;
    if (side === 'right') return 78;
    return defaultX;
  };
  while (addedA < additiveHints.allowExtraA) {
    const d = findLowestFreeDorsal(occupiedADorsals, 11);
    if (d === null) break;
    occupiedADorsals.add(d);
    const id = `A-var-extra-${d}`;
    const sx = clampNormX(spawnXForSide(additiveHints.extraATargetSide, 32));
    const sy = clampNormY(34 + addedA * 14);
    additiveRoster.push({
      id,
      dorsal: d,
      nombre: `Jugador ${d}`,
      equipo: 'A',
      isGK: false,
      x: Number(sx.toFixed(2)),
      y: Number(sy.toFixed(2)),
    });
    prevCoords.set(id, { x: sx, y: sy });
    addedA += 1;
  }
  while (addedB < additiveHints.allowExtraB) {
    const d = findLowestFreeDorsal(occupiedBDorsals, 11);
    if (d === null) break;
    occupiedBDorsals.add(d);
    const id = `B-var-extra-${d}`;
    const sx = clampNormX(spawnXForSide(additiveHints.extraBTargetSide, 68));
    const sy = clampNormY(34 + addedB * 14);
    additiveRoster.push({
      id,
      dorsal: d,
      nombre: `Rival ${d}`,
      equipo: 'B',
      isGK: false,
      x: Number(sx.toFixed(2)),
      y: Number(sy.toFixed(2)),
    });
    prevCoords.set(id, { x: sx, y: sy });
    addedB += 1;
  }

  // Deterministic goal-mouth goalkeeper snap ("colocar un arquero en cada arco" / "bajo los tres palos")
  const pinnedGoalGkIds = new Set<string>();
  const pinnedGoalCoords = new Map<string, { x: number; y: number }>();

  if (additiveHints.placeGkLeft) {
    const snapX = Number(clampNormX(leftGoalEq ? Math.min(10, leftGoalEq.x + 3) : 6).toFixed(2));
    const snapY = Number(clampNormY(leftGoalEq ? leftGoalEq.y : 50).toFixed(2));
    const existingLeftGk = [...anchored.players, ...additiveRoster].find(
      (p) => p.equipo === 'A' && p.isGK
    );
    if (existingLeftGk) {
      if (!additiveHints.gkLeavesGoal) {
        pinnedGoalGkIds.add(existingLeftGk.id);
        pinnedGoalCoords.set(existingLeftGk.id, { x: snapX, y: snapY });
      }
    } else {
      const d = findLowestFreeDorsal(occupiedADorsals, 11);
      if (d !== null) {
        occupiedADorsals.add(d);
        const id = `A-gk-goal-${d}`;
        additiveRoster.push({
          id,
          dorsal: d,
          nombre: `Arquero A`,
          equipo: 'A',
          posicion: 'POR',
          isGK: true,
          x: snapX,
          y: snapY,
        });
        prevCoords.set(id, { x: snapX, y: snapY });
        if (!additiveHints.gkLeavesGoal) {
          pinnedGoalGkIds.add(id);
          pinnedGoalCoords.set(id, { x: snapX, y: snapY });
        }
      }
    }
  }

  if (additiveHints.placeGkRight) {
    const snapX = Number(clampNormX(rightGoalEq ? Math.max(90, rightGoalEq.x - 3) : 94).toFixed(2));
    const snapY = Number(clampNormY(rightGoalEq ? rightGoalEq.y : 50).toFixed(2));
    const existingRightGk = [...anchored.players, ...additiveRoster].find(
      (p) => p.equipo === 'B' && p.isGK
    );
    if (existingRightGk) {
      if (!additiveHints.gkLeavesGoal) {
        pinnedGoalGkIds.add(existingRightGk.id);
        pinnedGoalCoords.set(existingRightGk.id, { x: snapX, y: snapY });
      }
    } else {
      const d = findLowestFreeDorsal(occupiedBDorsals, 11);
      if (d !== null) {
        occupiedBDorsals.add(d);
        const id = `B-gk-goal-${d}`;
        additiveRoster.push({
          id,
          dorsal: d,
          nombre: `Arquero B`,
          equipo: 'B',
          posicion: 'POR',
          isGK: true,
          x: snapX,
          y: snapY,
        });
        prevCoords.set(id, { x: snapX, y: snapY });
        if (!additiveHints.gkLeavesGoal) {
          pinnedGoalGkIds.add(id);
          pinnedGoalCoords.set(id, { x: snapX, y: snapY });
        }
      }
    }
  }

  const { removeAllJokers, removedJokerIndices, removedTeamDorsals } =
    additiveHints.surgicalRemovals;
  const removedJokerSet = new Set(removedJokerIndices);
  const removedTeamDorsalSet = new Set(
    removedTeamDorsals.map((r) => `${r.equipo}:${r.dorsal}`)
  );

  // Surgical removal under Base Anclada 🔒: filters ONLY the explicitly ordered entities
  // without mutating `anchored` or resetting animation frames (Paso 1, 2, 3...).
  const effectiveRoster: AnchoredPlayerSnapshot[] = [
    ...anchored.players,
    ...additiveRoster,
  ].filter((p) => {
    if (p.equipo === 'neutral') {
      if (removeAllJokers) return false;
      if (
        removedJokerSet.has(p.dorsal) ||
        (p.sigla && removedJokerIndices.some((idx) => p.sigla?.toUpperCase() === `C${idx}`)) ||
        removedJokerIndices.some((idx) => p.id === `neutral-c${idx}`)
      ) {
        return false;
      }
    }
    if (removedTeamDorsalSet.has(`${p.equipo}:${p.dorsal}`)) {
      return false;
    }
    return true;
  });
  const immobilePlayerIds = new Set(
    effectiveRoster
      .filter((p) => additiveHints.immobileTeams.has(p.equipo))
      .map((p) => p.id)
  );

  const shieldedFrames: GeminiScenario['fotogramas'] = rawFrames.map((fg, frameIdx) => {
    const rawPlayers = Array.isArray(fg.jugadores) ? fg.jugadores : [];
    const byId = new Map<string, (typeof rawPlayers)[number]>();
    const byTeamDorsal = new Map<string, (typeof rawPlayers)[number]>();
    const byTeamList = new Map<PitchTeamId, Array<(typeof rawPlayers)[number]>>();

    rawPlayers.forEach((rp) => {
      const team: PitchTeamId = isJokerLikeRawEntry(rp)
        ? 'neutral'
        : normalizeVariantTeamId(rp.equipo);
      const dorsalNum = Number(rp.dorsal);
      if (rp.id) byId.set(rp.id, rp);
      if (Number.isFinite(dorsalNum)) {
        byTeamDorsal.set(`${team}:${Math.round(dorsalNum)}`, rp);
      }
      const list = byTeamList.get(team) ?? [];
      list.push(rp);
      byTeamList.set(team, list);
    });

    // Map anchored.players (1..N) + approved additive players, discarding unrequested phantom players.
    // Enforce strict per-step immobility for teams/players NOT mentioned to move and pinned goal GKs!
    const rawShieldedPlayers = effectiveRoster.map((baseP) => {
      const isBasePlayer = anchoredIdSet.has(baseP.id);
      const pinnedGoalPos = pinnedGoalCoords.get(baseP.id);
      const isImmobile = frameIdx > 0 && immobilePlayerIds.has(baseP.id);
      const prev = prevCoords.get(baseP.id) ?? { x: baseP.x, y: baseP.y };
      let nextX = baseP.x;
      let nextY = baseP.y;

      if (pinnedGoalPos) {
        nextX = pinnedGoalPos.x;
        nextY = pinnedGoalPos.y;
      } else if (isImmobile) {
        nextX = prev.x;
        nextY = prev.y;
      } else if (frameIdx > 0 || !isBasePlayer) {
        const ordinal = teamOrdinalMap.get(baseP.id) ?? 0;
        const teamCandidates = byTeamList.get(baseP.equipo);
        const rawAliasId = canonicalToRawId.get(baseP.id);
        const match =
          byId.get(baseP.id) ??
          (rawAliasId ? byId.get(rawAliasId) : undefined) ??
          byTeamDorsal.get(`${baseP.equipo}:${baseP.dorsal}`) ??
          (isBasePlayer && teamCandidates && teamCandidates.length === teamCounter[baseP.equipo]
            ? teamCandidates[ordinal]
            : undefined);

        if (match && Number.isFinite(match.x) && Number.isFinite(match.y)) {
          nextX = clampNormX(match.x);
          nextY = clampNormY(match.y);
          if (baseP.isGK) {
            const dx = nextX - baseP.x;
            const dy = nextY - baseP.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 8) {
              nextX = clampNormX(baseP.x + (dx / dist) * 6);
              nextY = clampNormY(baseP.y + (dy / dist) * 6);
            }
          }
        } else {
          nextX = prev.x;
          nextY = prev.y;
        }
      }

      return {
        id: baseP.id,
        dorsal: baseP.dorsal,
        nombre: baseP.nombre,
        equipo: baseP.equipo,
        ...(baseP.customColor ? { customColor: baseP.customColor } : {}),
        ...(baseP.customTextColor ? { customTextColor: baseP.customTextColor } : {}),
        ...(baseP.sigla ? { sigla: baseP.sigla } : {}),
        ...(baseP.posicion ? { posicion: baseP.posicion } : {}),
        ...(baseP.isGK ? { isGK: true } : {}),
        x: Number(nextX.toFixed(2)),
        y: Number(nextY.toFixed(2)),
      };
    });

    // Lock immobile players and pinned goal-mouth goalkeepers during collision resolution
    const combinedLockSet = new Set<string>();
    if (frameIdx === 0 && additiveRoster.length === 0) {
      anchoredIdSet.forEach((id) => combinedLockSet.add(id));
    } else if (frameIdx > 0) {
      immobilePlayerIds.forEach((id) => combinedLockSet.add(id));
    }
    pinnedGoalGkIds.forEach((id) => combinedLockSet.add(id));

    const preCollisionCoords = new Map<string, { x: number; y: number }>(
      rawShieldedPlayers.map((p) => [p.id, { x: p.x, y: p.y }])
    );

    const shieldedPlayers = resolveFramePlayerCollisions(
      rawShieldedPlayers,
      anchoredZonesForScenario,
      MIN_PLAYER_SEPARATION,
      combinedLockSet.size > 0 ? combinedLockSet : undefined
    );

    // Sync prevCoords from post-collision resolved coordinates so frame[t] -> frame[t+1] stays exact
    shieldedPlayers.forEach((sp) => {
      prevCoords.set(sp.id, { x: sp.x, y: sp.y });
    });

    const dynamicArrows = (Array.isArray(fg.flechas) ? fg.flechas : [])
      .filter((a) => a.tipo === 'pase' || a.tipo === 'movimiento')
      .map((a) => ({
        tipo: a.tipo,
        x1: Number(clampNormX(a.x1).toFixed(2)),
        y1: Number(clampNormY(a.y1).toFixed(2)),
        x2: Number(clampNormX(a.x2).toFixed(2)),
        y2: Number(clampNormY(a.y2).toFixed(2)),
        color: a.color || (a.tipo === 'pase' ? '#ffffff' : '#facc15'),
      }));

    const pelotas =
      Array.isArray(fg.pelotas) && fg.pelotas.length > 0
        ? fg.pelotas.map((b) => ({
            x: Number(clampNormX(b.x).toFixed(2)),
            y: Number(clampNormY(b.y).toFixed(2)),
          }))
        : anchored.baseSteps[Math.min(frameIdx, anchored.baseSteps.length - 1)]?.pelotas.map(
            (b) => ({ x: b.x, y: b.y })
          ) || [{ x: 50, y: 50 }];

    // Re-anchor any ball held by a player whose position shifted during collision resolution
    for (const ball of pelotas) {
      let bestSp: (typeof shieldedPlayers)[number] | null = null;
      let bestDist = 3.2;
      for (const sp of shieldedPlayers) {
        const oldPos = preCollisionCoords.get(sp.id);
        if (!oldPos) continue;
        const d = Math.hypot(ball.x - oldPos.x, ball.y - oldPos.y);
        if (d <= bestDist) {
          bestDist = d;
          bestSp = sp;
        }
      }
      if (bestSp) {
        ball.x = bestSp.x;
        ball.y = bestSp.y;
      }
    }

    // Re-anchor pass arrow origins that belonged to a relocated player
    for (const arr of dynamicArrows) {
      if (arr.tipo !== 'pase') continue;
      let bestOrigin: (typeof shieldedPlayers)[number] | null = null;
      let bestOriginDist = 4.5;
      for (const sp of shieldedPlayers) {
        const oldPos = preCollisionCoords.get(sp.id);
        if (!oldPos) continue;
        const d = Math.hypot(arr.x1 - oldPos.x, arr.y1 - oldPos.y);
        if (d <= bestOriginDist) {
          bestOriginDist = d;
          bestOrigin = sp;
        }
      }
      if (bestOrigin) {
        arr.x1 = bestOrigin.x;
        arr.y1 = bestOrigin.y;
      }
    }

    return {
      paso: frameIdx + 1,
      ...(typeof fg.duracionMs === 'number' ? { duracionMs: fg.duracionMs } : {}),
      jugadores: shieldedPlayers,
      pelotas,
      flechas: [...structuralArrows, ...dynamicArrows],
      zonas: anchoredZonesForScenario,
      textos: Array.isArray(fg.textos) ? fg.textos : [],
    };
  });

  const rawTitle = (rawVariant.nombre || userVariantInstruction || '').trim();
  const variantPrefixRegex = new RegExp(`^variante\\s+${variantNumber}\\b`, 'i');
  const cleanTitle = variantPrefixRegex.test(rawTitle)
    ? rawTitle
    : `Variante ${variantNumber}: ${rawTitle || anchored.title}`;

  return {
    nombre: cleanTitle,
    descripcion:
      rawVariant.descripcion?.trim() ||
      userVariantInstruction?.trim() ||
      `Variante ${variantNumber} sobre base "${anchored.title}".`,
    tipoCancha: anchored.pitchType,
    dividirEnTercios: anchored.showThirdsZones,
    anchoredVariantLock: true,
    zonasEnCancha: anchoredZonesForScenario,
    materialesEnCancha: allVariantEquipment,
    fotogramas: shieldedFrames,
  };
}

/**
 * Converts an AnchoredScenario into a GeminiScenario card so the Base Exercise always remains
 * visible at the top of "Escenarios Animables" even if the user anchored a manual board.
 */
export function anchoredScenarioToBaseGeminiScenario(anchored: AnchoredScenario): GeminiScenario {
  const anchoredZonesForScenario = anchored.zones.map((z) => ({
    forma: z.forma,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    ...(z.points ? { points: z.points } : {}),
    color: z.strokeColor || z.fillColor || z.color,
    fillOpacity: z.fillOpacity,
  }));

  return {
    nombre: /^base\b/i.test(anchored.title) ? anchored.title : `Base: ${anchored.title}`,
    descripcion: `Ejercicio base anclado (${anchored.modality}, ${anchored.players.length} fichas).`,
    tipoCancha: anchored.pitchType,
    dividirEnTercios: anchored.showThirdsZones,
    anchoredVariantLock: true,
    zonasEnCancha: anchoredZonesForScenario,
    materialesEnCancha: anchored.equipment.map((eq) => ({
      tipo: eq.tipo,
      x: eq.x,
      y: eq.y,
      color: eq.color,
      ...(typeof eq.scale === 'number' ? { scale: eq.scale } : {}),
      ...(typeof eq.rotation === 'number' ? { rotation: eq.rotation } : {}),
    })),
    fotogramas: anchored.baseSteps.map((st, idx) => ({
      paso: idx + 1,
      ...(typeof st.durationMs === 'number' ? { duracionMs: st.durationMs } : {}),
      jugadores: st.jugadores.map((j) => ({
        id: j.id,
        dorsal: j.dorsal,
        nombre: j.nombre,
        equipo: j.equipo,
        ...(j.customColor ? { customColor: j.customColor } : {}),
        ...(j.customTextColor ? { customTextColor: j.customTextColor } : {}),
        ...(j.sigla ? { sigla: j.sigla } : {}),
        ...(j.posicion ? { posicion: j.posicion } : {}),
        ...(isGoalkeeperPlayer(j) ? { isGK: true } : {}),
        x: j.x,
        y: j.y,
      })),
      pelotas: st.pelotas.map((b) => ({ x: b.x, y: b.y })),
      flechas: st.flechas
        .filter(
          (f) =>
            f.tipo === 'pase' ||
            f.tipo === 'movimiento' ||
            f.tipo === 'linea_discontinua' ||
            f.tipo === 'linea_continua'
        )
        .map((f) => ({
          tipo: f.tipo as 'pase' | 'movimiento' | 'linea_discontinua' | 'linea_continua',
          x1: f.x1,
          y1: f.y1,
          x2: f.x2,
          y2: f.y2,
          color: f.color,
        })),
      zonas: anchoredZonesForScenario,
      textos: st.textos || [],
    })),
  };
}

/**
 * Converts a fully compiled BoardState (e.g. deterministic rondoEngine 6-rondo 6-step output)
 * into a locked GeminiScenario so both "Cargar en Pizarra" and PDF export render the exact
 * processed geometry, pitchMode, cones, dashed lines, balls, and frames.
 */
export function boardStateToLockedGeminiScenario(
  boardState: BoardState,
  meta: { nombre: string; descripcion: string; tacticalPrompt?: string }
): GeminiScenario {
  const firstFrameZones = (boardState.frames[0]?.zonas || []).map((z) => ({
    forma: z.forma,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    ...(z.points ? { points: z.points } : {}),
    color: z.strokeColor || z.fillColor || z.color,
    fillOpacity: z.fillOpacity,
  }));

  return {
    nombre: meta.nombre,
    descripcion: meta.descripcion,
    tipoCancha: boardState.pitchMode,
    dividirEnTercios: Boolean(boardState.showThirdsZones),
    anchoredVariantLock: true,
    ...(meta.tacticalPrompt ? { tacticalPrompt: meta.tacticalPrompt } : {}),
    zonasEnCancha: firstFrameZones,
    materialesEnCancha: boardState.equipment.map((eq) => ({
      tipo: eq.tipo,
      x: eq.x,
      y: eq.y,
      color: eq.color,
      ...(typeof eq.scale === 'number' ? { scale: eq.scale } : {}),
      ...(typeof eq.rotation === 'number' ? { rotation: eq.rotation } : {}),
    })),
    fotogramas: boardState.frames.slice(0, MAX_VARIANT_FRAMES).map((st, idx) => ({
      paso: idx + 1,
      ...(typeof st.durationMs === 'number' ? { duracionMs: st.durationMs } : {}),
      jugadores: st.jugadores.map((j) => ({
        id: j.id,
        dorsal: j.dorsal,
        nombre: j.nombre,
        equipo: j.equipo,
        ...(j.customColor ? { customColor: j.customColor } : {}),
        ...(j.customTextColor ? { customTextColor: j.customTextColor } : {}),
        ...(j.sigla ? { sigla: j.sigla } : {}),
        ...(j.posicion ? { posicion: j.posicion } : {}),
        ...(isGoalkeeperPlayer(j) ? { isGK: true } : {}),
        x: j.x,
        y: j.y,
      })),
      pelotas: st.pelotas.map((b) => ({ x: b.x, y: b.y })),
      flechas: st.flechas
        .filter(
          (f) =>
            f.tipo === 'pase' ||
            f.tipo === 'movimiento' ||
            f.tipo === 'linea_discontinua' ||
            f.tipo === 'linea_continua'
        )
        .map((f) => ({
          tipo: f.tipo as 'pase' | 'movimiento' | 'linea_discontinua' | 'linea_continua',
          x1: f.x1,
          y1: f.y1,
          x2: f.x2,
          y2: f.y2,
          color: f.color,
        })),
      zonas: (st.zonas || []).map((z) => ({
        forma: z.forma,
        x: z.x,
        y: z.y,
        width: z.width,
        height: z.height,
        ...(z.points ? { points: z.points } : {}),
        color: z.strokeColor || z.fillColor || z.color,
        fillOpacity: z.fillOpacity,
      })),
      textos: st.textos || [],
    })),
  };
}

/**
 * Updates or appends a shielded variant in `GeminiExerciseResponse` while strictly preserving
 * `escenarios[0]` (Base) and all other prior variants immutable:
 * - When `targetVariantIndex === null` or `targetVariantIndex >= existingEscenarios.length`,
 *   APPENDS `[...existingEscenarios, variantCard]` (Base -> Variante 1 -> Variante 2 -> ...).
 * - When `targetVariantIndex` points to an existing variant slot (`1..length-1`), updates ONLY
 *   that slot without mutating `escenarios[0]` or sibling variants.
 */
export function upsertVariantInExerciseResponse(
  existingResponse: GeminiExerciseResponse | null,
  variantResponse: GeminiExerciseResponse,
  anchored: AnchoredScenario,
  targetVariantIndex: number | null,
  userVariantInstruction?: string,
  precomputedVariantScenario?: GeminiScenario
): GeminiExerciseResponse {
  const existingEscenarios =
    existingResponse && Array.isArray(existingResponse.escenarios) && existingResponse.escenarios.length > 0
      ? existingResponse.escenarios.map((sc) => deepClone(sc))
      : [anchoredScenarioToBaseGeminiScenario(anchored)];

  const isReplaceSlot =
    typeof targetVariantIndex === 'number' &&
    targetVariantIndex >= 1 &&
    targetVariantIndex < existingEscenarios.length;
  const resolvedVariantNumber = isReplaceSlot
    ? targetVariantIndex
    : existingEscenarios.length;

  const baseCard = existingEscenarios[0];
  const rawCandidate = variantResponse.escenarios[0];
  const variantCard =
    precomputedVariantScenario ??
    shieldVariantScenarioAgainstAnchor(
      rawCandidate ?? baseCard,
      anchored,
      resolvedVariantNumber,
      userVariantInstruction
    );

  const nextEscenarios: GeminiScenario[] = isReplaceSlot
    ? existingEscenarios.map((sc, idx) => (idx === targetVariantIndex ? variantCard : sc))
    : [...existingEscenarios, variantCard];

  const mergedMetodologia = existingResponse
    ? {
        ...existingResponse.metodologia,
        reglasDeProvocacion: Array.from(
          new Set([
            ...existingResponse.metodologia.reglasDeProvocacion,
            ...(variantResponse.metodologia?.reglasDeProvocacion || []),
          ])
        ).slice(0, 10),
        consignasClaves: Array.from(
          new Set([
            ...existingResponse.metodologia.consignasClaves,
            ...(variantResponse.metodologia?.consignasClaves || []),
          ])
        ).slice(0, 10),
      }
    : variantResponse.metodologia;

  return {
    titulo: existingResponse?.titulo || anchored.title,
    metodologia: mergedMetodologia,
    escenarios: nextEscenarios,
    modelUsed: variantResponse.modelUsed || existingResponse?.modelUsed,
    usedFallback: variantResponse.usedFallback,
  };
}

/**
 * Cleanly appends a shielded variant to the existing `GeminiExerciseResponse` without ever
 * overwriting the Base Exercise (`escenarios[0]`) or previous variants (`escenarios[1..]`).
 */
export function appendVariantToExerciseResponse(
  existingResponse: GeminiExerciseResponse | null,
  variantResponse: GeminiExerciseResponse,
  anchored: AnchoredScenario,
  _variantNumber: number,
  userVariantInstruction?: string,
  precomputedVariantScenario?: GeminiScenario
): GeminiExerciseResponse {
  return upsertVariantInExerciseResponse(
    existingResponse,
    variantResponse,
    anchored,
    null,
    userVariantInstruction,
    precomputedVariantScenario
  );
}

/**
 * Reconstructs a BoardState directly from an anchored/variant scenario (with `anchoredVariantLock`),
 * bypassing geometric/tactical normalizers so pitchType, goals, cones, lines, zones, and exact
 * 1..N players remain 100% locked.
 */
export function compileAnchoredVariantToBoardState(
  scenario: GeminiScenario,
  options: {
    isPitchFlipped?: boolean;
    showPlayerNames?: boolean;
    teamAppearance: BoardState['teamAppearance'];
  }
): BoardState {
  const equipment: PitchEquipment[] = (scenario.materialesEnCancha || [])
    .filter((m): m is typeof m & { tipo: Exclude<typeof m.tipo, 'pelota'> } => m.tipo !== 'pelota')
    .map((m, idx) => ({
      id: `anchored-eq-${idx}`,
      tipo: m.tipo,
      x: Number(clampNormX(m.x).toFixed(2)),
      y: Number(clampNormY(m.y).toFixed(2)),
      color: m.color || '#f97316',
      ...(typeof m.rotation === 'number' ? { rotation: m.rotation } : {}),
      ...(typeof m.scale === 'number' ? { scale: m.scale } : {}),
    }));

  const frames: AnimationFrame[] = (scenario.fotogramas || [])
    .slice(0, MAX_VARIANT_FRAMES)
    .map((fg, k) => ({
      id: `anchored-frame-${k}`,
      paso: k + 1,
      durationMs: typeof fg.duracionMs === 'number' && fg.duracionMs > 0 ? fg.duracionMs : 1300,
    jugadores: (fg.jugadores || []).map((j, jIdx) => ({
      id: j.id || `${j.equipo}-v-${jIdx + 1}`,
      dorsal: j.dorsal,
      nombre: j.nombre,
      equipo: j.equipo,
      ...(j.customColor ? { customColor: j.customColor } : {}),
      ...(j.customTextColor ? { customTextColor: j.customTextColor } : {}),
      ...(j.sigla ? { sigla: j.sigla } : {}),
      ...(j.posicion ? { posicion: j.posicion } : j.isGK ? { posicion: 'POR' } : {}),
      x: Number(clampNormX(j.x).toFixed(2)),
      y: Number(clampNormY(j.y).toFixed(2)),
    })),
    pelotas: (fg.pelotas || []).map((b, bIdx) => ({
      id: `anchored-ball-${bIdx}`,
      x: Number(clampNormX(b.x).toFixed(2)),
      y: Number(clampNormY(b.y).toFixed(2)),
    })),
    flechas: (fg.flechas || []).map((a, aIdx) => ({
      id: `anchored-arrow-${k}-${aIdx}`,
      tipo: a.tipo,
      x1: Number(clampNormX(a.x1).toFixed(2)),
      y1: Number(clampNormY(a.y1).toFixed(2)),
      x2: Number(clampNormX(a.x2).toFixed(2)),
      y2: Number(clampNormY(a.y2).toFixed(2)),
      color: a.color || (a.tipo === 'pase' ? '#ffffff' : '#facc15'),
    })),
    zonas: (fg.zonas || scenario.zonasEnCancha || []).map((z, zIdx) => ({
      id: `anchored-zone-${k}-${zIdx}`,
      forma: z.forma,
      x: z.x,
      y: z.y,
      width: z.width,
      height: z.height,
      ...(z.points ? { points: z.points } : {}),
      color: z.color || '#facc15',
      fillColor: z.color || '#facc15',
      strokeColor: z.color || '#facc15',
      fillOpacity: typeof z.fillOpacity === 'number' ? z.fillOpacity : 0.08,
      strokeStyle: 'dashed' as const,
    })),
    textos: (fg.textos || []).map((t, tIdx) => ({
      id: `anchored-text-${k}-${tIdx}`,
      text: t.text,
      x: Number(clampNormX(t.x).toFixed(2)),
      y: Number(clampNormY(t.y).toFixed(2)),
      color: t.color || '#fde68a',
      fontSize: t.fontSize || 12,
    })),
  }));

  return {
    pitchMode: scenario.tipoCancha,
    isPitchFlipped: Boolean(options.isPitchFlipped),
    showThirdsZones: Boolean(scenario.dividirEnTercios),
    showPlayerNames: Boolean(options.showPlayerNames),
    boardMode: frames.length > 1 ? 'animation' : 'static',
    equipment,
    frames,
    activeFrameIndex: 0,
    teamAppearance: options.teamAppearance,
  };
}
