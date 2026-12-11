import {
  AnimationFrame,
  MULTI_TEAM_PALETTE,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchTextAnnotation,
  PitchZone,
} from '../types/tactical';
import { getBasePitchMode, getCorridorOrientation } from '../utils/pitchOverlays';
import { sanitizeAiPlayerName } from './tacticalValidationLayer';

/* -------------------------------------------------------------------------- */
/* Rondo, perimeter possession & multizone reduced-space engine               */
/* - Cones strictly at polygon vertices; outer players equidistant on sides   */
/*   between vertices by default (only on vertices if explicitly requested).  */
/* - Up to 4 teams (Azul, Rojo, Amarillo, Violeta) + orange neutral jokers.   */
/* - 3-rectangle multizone with central vertical corridor + split-color sum.  */
/* - Ball and pass arrows anchored to real holder coordinates on every frame. */
/* -------------------------------------------------------------------------- */

export type RondoShape =
  | 'square'
  | 'rectangle'
  | 'diamond'
  | 'triangle'
  | 'pentagon'
  | 'hexagon';

export type RondoLayoutMode = 'standard' | 'three_rectangles_corridor' | 'four_team_reduced';

export interface ColorSplitSpec {
  team: 'A' | 'B' | 'C' | 'D';
  total: number;
  pressing: number;
  corridor: number;
  other: number;
}

export interface RondoSpec {
  layoutMode: RondoLayoutMode;
  modules: number; // 1..6 simultaneous circuits
  shape: RondoShape;
  outer: number; // possession players on the perimeter
  inner: number; // pressing players inside
  jokers: number; // external jokers (comodines, neutral orange)
  onVertices: boolean; // explicit exception: "en los conos" / "en los vértices"
  teamOrder: Array<'A' | 'B' | 'C' | 'D'>; // 2..4 active teams
  playersPerTeam: number | null; // e.g. "3 equipos de 6 jugadores"
  colorSplits: Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>>;
  swapRule: boolean; // "el que toca sale y el de afuera entra"
  pressureRotation: boolean; // pressers change quadrant / rotate roles
  finalization: boolean;
  pitchHint: 'f11' | 'f9' | null;
}

export interface RondoSurface {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface RondoBuildOptions {
  pitchMode: PitchMode;
  surface: RondoSurface;
  goalX: number | null;
}

export interface RondoBuildResult {
  frames: AnimationFrame[];
  equipment: PitchEquipment[];
  summary: string;
}

interface Vec {
  x: number;
  y: number;
}

const MAX_RONDO_MODULES = 6;

const NUMBER_WORDS: Readonly<Record<string, number>> = {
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

const COLOR_WORD_TO_TEAM: ReadonlyArray<{
  team: 'A' | 'B' | 'C' | 'D';
  regex: RegExp;
}> = [
  { team: 'A', regex: /\bazul(?:es)?\b/i },
  { team: 'B', regex: /\broj[oa]s?\b/i },
  { team: 'C', regex: /\bamarill[oa]s?\b/i },
  { team: 'D', regex: /\b(?:violetas?|morad[oa]s?|lilas?|purpuras?)\b/i },
];

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wordToNumber(token: string): number {
  const asWord = NUMBER_WORDS[token];
  if (asWord !== undefined) return asWord;
  const parsed = parseInt(token, 10);
  return Number.isFinite(parsed) ? parsed : 1;
}

function formatTeamPlayerName(equipo: PitchTeamId, dorsal: number): string {
  if (equipo === 'A' || equipo === 'B') {
    return sanitizeAiPlayerName(undefined, equipo, dorsal);
  }
  if (equipo === 'neutral') {
    return `Comodín ${dorsal}`;
  }
  return `Equipo ${equipo} ${dorsal}`;
}

function extractColorSplits(
  normalizedText: string
): Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>> {
  const splits: Partial<Record<'A' | 'B' | 'C' | 'D', ColorSplitSpec>> = {};
  // Match subgroup clauses such as "3 rojos presionando" and "3 rojos en el pasillo vertical"
  const subgroupRegex =
    /\b(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-9])\s+(azul(?:es)?|roj[oa]s?|amarill[oa]s?|violetas?|morad[oa]s?|lilas?|purpuras?)([^,.;\n]*)/g;

  let match: RegExpExecArray | null;
  while ((match = subgroupRegex.exec(normalizedText)) !== null) {
    const count = clampInt(wordToNumber(match[1]), 1, 11);
    const colorToken = match[2];
    const tail = match[3] || '';
    const teamEntry = COLOR_WORD_TO_TEAM.find((entry) => entry.regex.test(colorToken));
    if (!teamEntry) continue;

    const team = teamEntry.team;
    const current = splits[team] ?? {
      team,
      total: 0,
      pressing: 0,
      corridor: 0,
      other: 0,
    };

    // Only inspect up to the next subgroup connector ("y <num>") so we don't bleed roles
    const localTail = tail.split(/\by\s+(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|\d)\b/)[0] || '';
    const isCorridor = /\b(?:pasillo|carril\s*central|zona\s*central|medio|intercept)\b/.test(
      localTail
    );
    const isPressing = /\b(?:presion|presiona|recuper|defiend|marca|adentro|interior)\b/.test(
      localTail
    );

    current.total += count;
    if (isCorridor) {
      current.corridor += count;
    } else if (isPressing) {
      current.pressing += count;
    } else {
      current.other += count;
    }
    splits[team] = current;
  }

  return splits;
}

function detectTeamOrder(
  normalizedText: string,
  explicitTeamCount: number | null
): Array<'A' | 'B' | 'C' | 'D'> {
  const found: Array<{ team: 'A' | 'B' | 'C' | 'D'; index: number }> = [];
  for (const entry of COLOR_WORD_TO_TEAM) {
    const m = entry.regex.exec(normalizedText);
    if (m) {
      found.push({ team: entry.team, index: m.index });
    }
  }
  found.sort((a, b) => a.index - b.index);
  const ordered: Array<'A' | 'B' | 'C' | 'D'> = found.map((f) => f.team);

  const defaults: Array<'A' | 'B' | 'C' | 'D'> = ['A', 'B', 'C', 'D'];
  const desiredCount = Math.max(
    2,
    Math.min(4, explicitTeamCount ?? Math.max(2, ordered.length))
  );
  for (const fallbackTeam of defaults) {
    if (ordered.length >= desiredCount) break;
    if (!ordered.includes(fallbackTeam)) {
      ordered.push(fallbackTeam);
    }
  }
  return ordered.slice(0, 4);
}

/**
 * Detects a rondo, perimeter possession, 3-rectangle multizone, or multi-team (3-4 teams)
 * reduced-space request and extracts geometry, group sizes, colors, and coach rules.
 * Returns null for standard 11v11 / 9v9 formation scenarios.
 */
export function parseRondoRequest(prompt?: string): RondoSpec | null {
  const raw = (prompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Never intercept standard 11v11 / 9v9 formation matchups
  if (
    !(/\brondos?\b/.test(raw)) &&
    /(?<!\d)(?:1\s*-\s*)?(?:4\s*-\s*3\s*-\s*3|4\s*-\s*2\s*-\s*3\s*-\s*1|4\s*-\s*4\s*-\s*2|3\s*-\s*5\s*-\s*2|3\s*-\s*4\s*-\s*3|3\s*-\s*3\s*-\s*2|3\s*-\s*4\s*-\s*1|2\s*-\s*4\s*-\s*2|3\s*-\s*2\s*-\s*3)(?!\d)/.test(
      raw
    )
  ) {
    return null;
  }

  const hasRondoWord = /\brondos?\b/.test(raw);
  const hasThreeRects =
    /\b(?:3|tres)\s+rectangulos?\b/.test(raw) ||
    /\bpasillo\s+vertical\s+central\b/.test(raw);
  const teamCountMatch = raw.match(/\b(dos|tres|cuatro|[2-4])\s+equipos\b/);
  const explicitTeamCount = teamCountMatch ? clampInt(wordToNumber(teamCountMatch[1]), 2, 4) : null;
  const hasReducedContext =
    /\b(?:reducido|posesion|rondo|rectangul|cuadrad|hexagon|pentagon|triangul|pasillo|comodin|multizona)\b/.test(
      raw
    );
  const hasMultiTeamReduced =
    explicitTeamCount !== null && explicitTeamCount >= 3 && hasReducedContext;

  if (!hasRondoWord && !hasThreeRects && !hasMultiTeamReduced) {
    return null;
  }

  const countRegexSource = '(?<!\\d)(\\d{1,2})\\s*(?:v|vs\\.?|contra)\\s*(\\d{1,2})(?!\\d)';
  const countMatch = raw.match(new RegExp(countRegexSource));
  const outer = clampInt(countMatch ? parseInt(countMatch[1], 10) : 4, 3, 8);
  const inner = clampInt(countMatch ? parseInt(countMatch[2], 10) : 1, 1, 4);
  const stripped = raw.replace(new RegExp(countRegexSource, 'g'), ' ');

  const moduleMatch = stripped.match(
    /(?<![\d.])\b(un|una|uno|dos|tres|cuatro|cinco|seis|[1-9])\s+(?:(?!comodin)[a-z]+\s+){0,2}?rondos?\b/
  );
  const modules = clampInt(moduleMatch ? wordToNumber(moduleMatch[1]) : 1, 1, MAX_RONDO_MODULES);

  const jokerMatch = stripped.match(/\b(un|una|uno|dos|tres|cuatro|[1-4])\s+comodin(?:es)?\b/);
  let jokers = jokerMatch
    ? clampInt(wordToNumber(jokerMatch[1]), 0, 4)
    : /\bcomodin(?:es)?\b/.test(stripped)
      ? 1
      : 0;

  const playersPerTeamMatch = raw.match(
    /\bde\s+(un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|[1-9])\s+jugadores\b/
  );
  const playersPerTeam = playersPerTeamMatch
    ? clampInt(wordToNumber(playersPerTeamMatch[1]), 2, 8)
    : null;

  const shape: RondoShape = /hexagon/.test(raw)
    ? 'hexagon'
    : /pentagon/.test(raw)
      ? 'pentagon'
      : /triangul/.test(raw)
        ? 'triangle'
        : /rombo|diamante/.test(raw)
          ? 'diamond'
          : /rectangul/.test(raw)
            ? 'rectangle'
            : 'square';

  const onVertices = /\ben\s+los\s+(?:conos|vertices|esquinas)\b/.test(raw);

  const swapRule =
    /(que\s+(?:toca|pasa)[^.,;]{0,25}sale|de\s+afuera\s+entra|el\s+de\s+afuera|intercambi)/.test(
      raw
    );
  if (swapRule && jokers === 0) jokers = 1;

  const pressureRotation = /(presion|presiona|pierde|pierden|recuper)/.test(raw);
  const finalization =
    /(finaliz|definicion|definir|al\s+arco|a\s+gol|remate|rematar|terminar\s+(?:en|con)\s+(?:gol|arco))/.test(
      raw
    );

  const pitchHint: 'f11' | 'f9' | null = /cancha\s*(?:de\s*)?11\b|futbol\s*11|\bf11\b/.test(raw)
    ? 'f11'
    : /cancha\s*(?:de\s*)?9\b|futbol\s*9|\bf9\b/.test(raw)
      ? 'f9'
      : null;

  const colorSplits = extractColorSplits(raw);
  const teamOrder = detectTeamOrder(raw, explicitTeamCount);

  const layoutMode: RondoLayoutMode = hasThreeRects
    ? 'three_rectangles_corridor'
    : teamOrder.length >= 3 && !hasRondoWord
      ? 'four_team_reduced'
      : 'standard';

  return {
    layoutMode,
    modules,
    shape,
    outer,
    inner,
    jokers,
    onVertices,
    teamOrder,
    playersPerTeam,
    colorSplits,
    swapRule,
    pressureRotation,
    finalization,
    pitchHint,
  };
}

/** Real-world pitch dimensions (meters) used for exact distance computation. */
export function getPitchDimensionsMeters(mode: PitchMode): { lengthM: number; widthM: number } {
  switch (getBasePitchMode(mode)) {
    case 'f11':
      return { lengthM: 105, widthM: 68 };
    case 'f9':
      return { lengthM: 75, widthM: 50 };
    case 'media':
      return { lengthM: 52.5, widthM: 68 };
    case 'area':
      return { lengthM: 36, widthM: 56 };
    default:
      return { lengthM: 50, widthM: 35 };
  }
}

/** Distance in meters between two normalized (0..100) pitch points. */
export function distanceMeters(a: Vec, b: Vec, mode: PitchMode): number {
  const { lengthM, widthM } = getPitchDimensionsMeters(mode);
  return Math.hypot(((a.x - b.x) * lengthM) / 100, ((a.y - b.y) * widthM) / 100);
}

const SHAPE_SIDES: Readonly<Record<RondoShape, number>> = {
  square: 4,
  rectangle: 4,
  diamond: 4,
  triangle: 3,
  pentagon: 5,
  hexagon: 6,
};

const SHAPE_START_ANGLE: Readonly<Record<RondoShape, number>> = {
  square: Math.PI / 4,
  rectangle: Math.PI / 4,
  diamond: 0,
  triangle: -Math.PI / 2,
  pentagon: -Math.PI / 2,
  hexagon: 0,
};

const SHAPE_DEFAULT_SIDE_M: Readonly<Record<RondoShape, number>> = {
  square: 8,
  rectangle: 9,
  diamond: 8,
  triangle: 9,
  pentagon: 7,
  hexagon: 6.5,
};

const vAdd = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
const vSub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
const vScale = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k });
const vLen = (a: Vec): number => Math.hypot(a.x, a.y);
const vDot = (a: Vec, b: Vec): number => a.x * b.x + a.y * b.y;
const vLerp = (a: Vec, b: Vec, t: number): Vec => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
const vUnit = (a: Vec): Vec => {
  const l = vLen(a);
  return l < 1e-6 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
};

interface ModuleGeometry {
  index: number;
  center: Vec; // normalized
  sideM: number;
  radiusM: number;
  inradiusM: number;
  vertices: Vec[]; // meters, relative to center (cones go strictly here)
  ringSlots: Vec[]; // meters, relative to center (between vertices by default)
  jokerBases: Array<{ base: Vec; tangent: Vec; mid: Vec }>;
  presserBases: Vec[];
}

interface Cell {
  cx: number;
  cy: number;
  wM: number;
  hM: number;
}

/**
 * Distributes `count` perimeter players along the polygon edges.
 * - By default (`onVertices = false`), players are placed equidistantly along segments
 *   STRICTLY BETWEEN vertices (midpoints when `count === sides`, or `(j+1)/(k+1)` along
 *   each edge when `count !== sides`), never overlapping any corner cone.
 * - When `onVertices = true` ("en los conos" / "en los vértices"), starts at vertex 0.
 */
export function samplePerimeter(
  vertices: Vec[],
  count: number,
  onVertices = false
): Vec[] {
  const sides = vertices.length;
  if (sides === 0 || count <= 0) return [];

  const edges = vertices.map((v, i) => {
    const b = vertices[(i + 1) % sides];
    return { a: v, b, len: vLen(vSub(b, v)) };
  });
  const total = edges.reduce((acc, e) => acc + e.len, 0);

  if (onVertices) {
    const points: Vec[] = [];
    for (let i = 0; i < count; i++) {
      let remaining = (i / count) * total;
      let placed: Vec = edges[0].a;
      for (const e of edges) {
        if (remaining <= e.len + 1e-9) {
          placed = vLerp(e.a, e.b, e.len < 1e-9 ? 0 : remaining / e.len);
          break;
        }
        remaining -= e.len;
      }
      points.push(placed);
    }
    return points;
  }

  // Default: strictly between vertices (never on corner cones)
  if (count === sides) {
    return edges.map((e) => vLerp(e.a, e.b, 0.5));
  }

  // Apportion players across edges proportionally to edge length (largest-remainder method)
  const quotas = edges.map((e) => (total > 1e-9 ? (e.len / total) * count : count / sides));
  const counts = quotas.map((q) => Math.floor(q));
  let assigned = counts.reduce((acc, c) => acc + c, 0);
  const remainders = quotas
    .map((q, idx) => ({ idx, rem: q - counts[idx], len: edges[idx].len }))
    .sort((a, b) => (Math.abs(b.rem - a.rem) > 1e-6 ? b.rem - a.rem : b.len - a.len));

  // For symmetric 4-edge shapes (square/rectangle) with 6 players, prefer opposite edges [2,1,2,1]
  if (sides === 4 && count === 6 && counts.every((c) => c === 1)) {
    const horizontalLonger = edges[0].len >= edges[1].len - 1e-6;
    counts[horizontalLonger ? 0 : 1] += 1;
    counts[horizontalLonger ? 2 : 3] += 1;
    assigned = 6;
  }

  let rIdx = 0;
  while (assigned < count && remainders.length > 0) {
    counts[remainders[rIdx % remainders.length].idx] += 1;
    assigned += 1;
    rIdx += 1;
  }

  const points: Vec[] = [];
  edges.forEach((e, idx) => {
    const k = counts[idx];
    for (let j = 0; j < k; j++) {
      const t = (j + 1) / (k + 1);
      points.push(vLerp(e.a, e.b, t));
    }
  });
  return points;
}

function computeCells(
  modules: number,
  box: RondoSurface,
  mx: number,
  my: number,
  corridor: 'horizontal' | 'vertical' | null
): Cell[] {
  const boxW = box.maxX - box.minX;
  const boxH = box.maxY - box.minY;

  if (corridor && modules >= 2 && modules <= 3) {
    const bands = modules === 2 ? [0, 2] : [0, 1, 2];
    return bands.map((b) => {
      if (corridor === 'horizontal') {
        const h = boxH / 3;
        return {
          cx: box.minX + boxW / 2,
          cy: box.minY + h * (b + 0.5),
          wM: boxW * mx,
          hM: h * my,
        };
      }
      const w = boxW / 3;
      return {
        cx: box.minX + w * (b + 0.5),
        cy: box.minY + boxH / 2,
        wM: w * mx,
        hM: boxH * my,
      };
    });
  }

  const boxWm = boxW * mx;
  const boxHm = boxH * my;
  const cols = clampInt(Math.sqrt((modules * boxWm) / Math.max(1, boxHm)), 1, modules);
  const rows = Math.ceil(modules / cols);
  const cellW = boxW / cols;
  const cellH = boxH / rows;
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, modules - r * cols);
    const offset = ((cols - inRow) * cellW) / 2;
    for (let c = 0; c < inRow; c++) {
      cells.push({
        cx: box.minX + offset + cellW * (c + 0.5),
        cy: box.minY + cellH * (r + 0.5),
        wM: cellW * mx,
        hM: cellH * my,
      });
    }
  }
  return cells;
}

function buildModuleGeometry(
  index: number,
  cell: Cell,
  spec: RondoSpec
): ModuleGeometry {
  const sides = SHAPE_SIDES[spec.shape];
  let sideM = SHAPE_DEFAULT_SIDE_M[spec.shape];
  const radiusFor = (side: number) => side / (2 * Math.sin(Math.PI / sides));

  const gapFactor = spec.jokers > 0 ? 0.45 : 0.18;
  const rMax = (Math.min(cell.wM, cell.hM) / 2) * 0.9;
  const rTotal = radiusFor(sideM) + gapFactor * sideM;
  if (rTotal > rMax) {
    sideM *= rMax / rTotal;
  }

  let vertices: Vec[];
  let radiusM: number;
  let inradiusM: number;

  if (spec.shape === 'rectangle') {
    const halfW = Math.min(cell.wM * 0.38, sideM * 0.68);
    const halfH = Math.min(cell.hM * 0.34, sideM * 0.48);
    vertices = [
      { x: -halfW, y: -halfH },
      { x: halfW, y: -halfH },
      { x: halfW, y: halfH },
      { x: -halfW, y: halfH },
    ];
    radiusM = Math.hypot(halfW, halfH);
    inradiusM = Math.min(halfW, halfH);
  } else {
    radiusM = radiusFor(sideM);
    inradiusM = radiusM * Math.cos(Math.PI / sides);
    const a0 = SHAPE_START_ANGLE[spec.shape];
    vertices = Array.from({ length: sides }, (_, k) => {
      const ang = a0 + (2 * Math.PI * k) / sides;
      return { x: radiusM * Math.cos(ang), y: radiusM * Math.sin(ang) };
    });
  }

  const ringSlots = samplePerimeter(vertices, spec.outer, spec.onVertices);

  const gap = 0.42 * sideM;
  const jokerBases = Array.from({ length: spec.jokers }, (_, j) => {
    const edge = Math.floor(((j + 0.5) * sides) / spec.jokers) % sides;
    const va = vertices[edge];
    const vb = vertices[(edge + 1) % sides];
    const mid = vScale(vAdd(va, vb), 0.5);
    const normal = vUnit(mid);
    return {
      mid,
      base: vAdd(mid, vScale(normal, gap)),
      tangent: vUnit(vSub(vb, va)),
    };
  });

  const presserBases: Vec[] = Array.from({ length: spec.inner }, (_, j) => {
    if (spec.inner === 1) return { x: 0, y: 0 };
    const ang = Math.PI / 4 + (2 * Math.PI * j) / spec.inner;
    return {
      x: Math.cos(ang) * inradiusM * 0.3,
      y: Math.sin(ang) * inradiusM * 0.3,
    };
  });

  return {
    index,
    center: { x: cell.cx, y: cell.cy },
    sideM,
    radiusM,
    inradiusM,
    vertices,
    ringSlots,
    jokerBases,
    presserBases,
  };
}

interface PlayerMeta {
  id: string;
  dorsal: number;
  equipo: PitchTeamId;
  customColor?: string;
  customTextColor?: string;
  sigla?: string;
}

interface ModuleState {
  geom: ModuleGeometry;
  ring: string[]; // player id per perimeter slot
  jokers: string[]; // player id per joker slot
  holder: { kind: 'ring' | 'joker'; i: number };
}

interface Snapshot {
  players: Map<string, Vec>;
  balls: Vec[];
}

function nearestRingSlot(geom: ModuleGeometry, point: Vec): number {
  let best = 0;
  let bestDist = Infinity;
  geom.ringSlots.forEach((slot, i) => {
    const d = vLen(vSub(slot, point));
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  });
  return best;
}

function buildPassArrowsFromSnapshots(
  snapshots: ReadonlyArray<Snapshot>,
  frameIdx: number,
  clampAbs: (p: Vec) => Vec
): PitchArrow[] {
  const cur = snapshots[frameIdx];
  const next = snapshots[frameIdx + 1];
  if (!cur || !next) return [];
  const arrows: PitchArrow[] = [];
  const count = Math.min(cur.balls.length, next.balls.length);
  for (let m = 0; m < count; m++) {
    const from = clampAbs(cur.balls[m]);
    const to = clampAbs(next.balls[m]);
    if (Math.hypot(to.x - from.x, to.y - from.y) >= 1.5) {
      arrows.push({
        id: `ai-rondo-pass-${frameIdx}-${m}`,
        tipo: 'pase',
        x1: Number(from.x.toFixed(2)),
        y1: Number(from.y.toFixed(2)),
        x2: Number(to.x.toFixed(2)),
        y2: Number(to.y.toFixed(2)),
        color: '#ffffff',
      });
    }
  }
  return arrows;
}

function makeRectPolygon(x1: number, y1: number, x2: number, y2: number): Vec[] {
  return [
    { x: x1, y: y1 },
    { x: x2, y: y1 },
    { x: x2, y: y2 },
    { x: x1, y: y2 },
  ];
}

function makeZoneFromPoints(
  id: string,
  pts: Vec[],
  color: string,
  fillOpacity = 0.08
): PitchZone {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    id,
    forma: 'polygon',
    x: Number(minX.toFixed(2)),
    y: Number(minY.toFixed(2)),
    width: Number((Math.max(...xs) - minX).toFixed(2)),
    height: Number((Math.max(...ys) - minY).toFixed(2)),
    points: pts.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
    color,
    fillColor: color,
    strokeColor: color,
    fillOpacity,
    strokeStyle: 'dashed',
  };
}

function buildMetaRegistry() {
  const metas = new Map<string, PlayerMeta>();
  const orderedIds: string[] = [];
  const nextDorsal: Record<PitchTeamId, number> = {
    A: 1,
    B: 1,
    C: 1,
    D: 1,
    neutral: 1,
  };

  const register = (id: string, equipo: PitchTeamId): PlayerMeta => {
    const dorsal = Math.min(99, nextDorsal[equipo]++);
    const palette = MULTI_TEAM_PALETTE[equipo];
    const meta: PlayerMeta = {
      id,
      dorsal,
      equipo,
      ...(equipo === 'C' || equipo === 'D' || equipo === 'neutral'
        ? { customColor: palette.fill, customTextColor: palette.text }
        : {}),
      ...(equipo === 'neutral' ? { sigla: `C${dorsal}` } : {}),
    };
    metas.set(id, meta);
    orderedIds.push(id);
    return meta;
  };

  return { metas, orderedIds, register };
}

/**
 * Builds a 3-rectangle multizone exercise (2 lateral possession rectangles separated by a
 * central vertical corridor) supporting 3 or 4 teams + neutral jokers and full split-color
 * summation (e.g. "3 rojos presionando y 3 rojos en el pasillo vertical" -> 6 rojos total).
 */
function buildThreeRectanglesCorridorFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const padY = Math.max(4, H * 0.08);
  const topY = s.minY + padY;
  const botY = s.maxY - padY;

  const leftRect = makeRectPolygon(s.minX + 2, topY, s.minX + W * 0.37, botY);
  const midRect = makeRectPolygon(s.minX + W * 0.40, topY, s.minX + W * 0.60, botY);
  const rightRect = makeRectPolygon(s.minX + W * 0.63, topY, s.maxX - 2, botY);
  const allRects = [leftRect, midRect, rightRect];

  const teams = spec.teamOrder.length >= 3 ? spec.teamOrder : (['A', 'B', 'C'] as const);
  // Determine which team is split between pressing and corridor (if specified in prompt)
  const splitTeam =
    teams.find((t) => {
      const sp = spec.colorSplits[t];
      return sp && (sp.pressing > 0 || sp.corridor > 0);
    }) ?? teams[1];

  const otherTeams = teams.filter((t) => t !== splitTeam);
  const leftTeam = otherTeams[0] ?? 'A';
  const rightTeam = otherTeams[1] ?? 'C';
  const fourthTeam = otherTeams[2] ?? null;

  const basePerTeam = spec.playersPerTeam ?? 6;
  const resolveTeamTotal = (t: 'A' | 'B' | 'C' | 'D'): number => {
    const sp = spec.colorSplits[t];
    if (sp && sp.total > 0) {
      return Math.max(sp.total, spec.playersPerTeam ?? sp.total);
    }
    return basePerTeam;
  };

  const countLeft = resolveTeamTotal(leftTeam);
  const countRight = resolveTeamTotal(rightTeam);
  const countSplit = resolveTeamTotal(splitTeam);
  const splitInfo = spec.colorSplits[splitTeam];
  let pressCount =
    splitInfo && splitInfo.pressing > 0
      ? Math.min(countSplit, splitInfo.pressing)
      : Math.max(1, Math.floor(countSplit / 2));
  let corridorCount =
    splitInfo && splitInfo.corridor > 0
      ? Math.min(countSplit - pressCount, splitInfo.corridor)
      : countSplit - pressCount;
  if (pressCount + corridorCount < countSplit) {
    corridorCount = countSplit - pressCount;
  }

  const { metas, orderedIds, register } = buildMetaRegistry();

  const leftIds = Array.from({ length: countLeft }, (_, i) => {
    const id = `${leftTeam}-z1-${i + 1}`;
    register(id, leftTeam);
    return id;
  });
  const pressIds = Array.from({ length: pressCount }, (_, i) => {
    const id = `${splitTeam}-press-${i + 1}`;
    register(id, splitTeam);
    return id;
  });
  const corridorIds = Array.from({ length: corridorCount }, (_, i) => {
    const id = `${splitTeam}-corr-${i + 1}`;
    register(id, splitTeam);
    return id;
  });
  const rightIds = Array.from({ length: countRight }, (_, i) => {
    const id = `${rightTeam}-z3-${i + 1}`;
    register(id, rightTeam);
    return id;
  });
  const fourthIds = fourthTeam
    ? Array.from({ length: resolveTeamTotal(fourthTeam) }, (_, i) => {
        const id = `${fourthTeam}-z4-${i + 1}`;
        register(id, fourthTeam);
        return id;
      })
    : [];
  const jokerIds = Array.from({ length: spec.jokers }, (_, j) => {
    const id = `N-com-${j + 1}`;
    register(id, 'neutral');
    return id;
  });

  // Perimeter slots strictly between vertices (cones only at vertices)
  const leftSlots = samplePerimeter(leftRect, countLeft, spec.onVertices);
  const rightSlots = samplePerimeter(rightRect, countRight, spec.onVertices);
  const fourthSlots = fourthTeam
    ? samplePerimeter(midRect, fourthIds.length, spec.onVertices)
    : [];

  const leftCenter: Vec = {
    x: (leftRect[0].x + leftRect[1].x) / 2,
    y: (topY + botY) / 2,
  };
  const midCenterX = (midRect[0].x + midRect[1].x) / 2;
  const rightCenter: Vec = {
    x: (rightRect[0].x + rightRect[1].x) / 2,
    y: (topY + botY) / 2,
  };

  const corridorY = (idx: number, total: number, shiftY: number): number => {
    const span = botY - topY;
    const t = (idx + 1) / (total + 1);
    return clampNum(topY + span * t + shiftY, topY + 3, botY - 3);
  };

  const pressOffset = (idx: number, total: number, center: Vec, ball: Vec): Vec => {
    const ang = (2 * Math.PI * idx) / Math.max(1, total) + Math.PI / 6;
    const base: Vec = {
      x: center.x + Math.cos(ang) * 5.5,
      y: center.y + Math.sin(ang) * 11,
    };
    return vLerp(base, ball, idx === 0 ? 0.45 : 0.25);
  };

  // 6 dynamic frames: 0..2 circulate in Left Rect, 3 transfer across corridor to Right Rect, 4..5 circulate in Right Rect
  const holderSeq: Array<{ zone: 'left' | 'right'; idx: number }> = [
    { zone: 'left', idx: 0 },
    { zone: 'left', idx: 1 % countLeft },
    { zone: 'left', idx: Math.min(countLeft - 1, 2) },
    { zone: 'right', idx: 0 },
    { zone: 'right', idx: 1 % countRight },
    { zone: 'right', idx: Math.min(countRight - 1, 2) },
  ];

  const snapshots: Snapshot[] = holderSeq.map((step, k) => {
    const players = new Map<string, Vec>();
    const activeLeft = step.zone === 'left';

    leftIds.forEach((id, i) => {
      const base = leftSlots[i];
      const nudge = activeLeft && i === (step.idx + 1) % countLeft ? 1.4 : 0;
      players.set(id, clampAbs({ x: base.x + (base.x < leftCenter.x ? -nudge : nudge), y: base.y }));
    });
    rightIds.forEach((id, i) => {
      const base = rightSlots[i];
      const nudge = !activeLeft && i === (step.idx + 1) % countRight ? 1.4 : 0;
      players.set(
        id,
        clampAbs({ x: base.x + (base.x < rightCenter.x ? -nudge : nudge), y: base.y })
      );
    });

    const holderId = activeLeft ? leftIds[step.idx] : rightIds[step.idx];
    const ballPos = players.get(holderId) ?? leftCenter;
    const shiftY = clampNum((ballPos.y - (topY + botY) / 2) * 0.22, -6, 6);

    if (k < 3) {
      // Initial pressers inside Left Rect; corridor subgroup inside Central Vertical Corridor
      pressIds.forEach((id, i) => {
        players.set(id, clampAbs(pressOffset(i, pressIds.length, leftCenter, ballPos)));
      });
      corridorIds.forEach((id, i) => {
        players.set(id, clampAbs({ x: midCenterX, y: corridorY(i, corridorIds.length, shiftY) }));
      });
    } else {
      // After transfer to Right Rect: corridor subgroup steps into Right Rect to press, former pressers cover central corridor
      corridorIds.forEach((id, i) => {
        players.set(id, clampAbs(pressOffset(i, corridorIds.length, rightCenter, ballPos)));
      });
      pressIds.forEach((id, i) => {
        players.set(id, clampAbs({ x: midCenterX, y: corridorY(i, pressIds.length, shiftY) }));
      });
    }

    fourthIds.forEach((id, i) => {
      players.set(id, clampAbs(fourthSlots[i]));
    });

    jokerIds.forEach((id, j) => {
      const isTop = j % 2 === 0;
      const lateralX = clampNum(
        midCenterX + (ballPos.x - midCenterX) * 0.45 + (j >= 2 ? (j % 2 === 0 ? -8 : 8) : 0),
        s.minX + 6,
        s.maxX - 6
      );
      const y = isTop ? Math.max(s.minY + 1, topY - 4.5) : Math.min(s.maxY - 1, botY + 4.5);
      players.set(id, clampAbs({ x: lateralX, y }));
    });

    return { players, balls: [{ ...ballPos }] };
  });

  const equipment: PitchEquipment[] = [];
  allRects.forEach((rect, rIdx) => {
    rect.forEach((pt, vIdx) => {
      equipment.push({
        id: `ai-rondo-cone-${rIdx}-${vIdx}`,
        tipo: rIdx === 1 ? 'plato' : 'cono',
        x: Number(pt.x.toFixed(2)),
        y: Number(pt.y.toFixed(2)),
        color: rIdx === 1 ? '#facc15' : '#f97316',
        rotation: 0,
        scale: 0.8,
      });
    });
  });

  const zoneColors = ['#38bdf8', '#facc15', '#38bdf8'];
  const zoneLabels = ['Zona Izquierda', 'Pasillo Central', 'Zona Derecha'];

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? { x: 50, y: 50 });
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    const zonas: PitchZone[] = allRects.map((rect, rIdx) =>
      makeZoneFromPoints(`ai-mz-zone-${k}-${rIdx}`, rect, zoneColors[rIdx], rIdx === 1 ? 0.12 : 0.07)
    );
    const textos: PitchTextAnnotation[] = allRects.map((rect, rIdx) => ({
      id: `ai-mz-label-${k}-${rIdx}`,
      text: zoneLabels[rIdx],
      x: Number(((rect[0].x + rect[1].x) / 2).toFixed(2)),
      y: Number(Math.max(s.minY + 1.5, topY - 2.5).toFixed(2)),
      color: '#fde68a',
      fontSize: 11,
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas,
      textos,
    };
  });

  const summary = `3 rectángulos con pasillo vertical central (${teams.length} equipos${
    spec.jokers > 0 ? ` + ${spec.jokers} comodines` : ''
  })`;
  return { frames, equipment, summary };
}

/**
 * Builds a 3- or 4-team reduced-space possession exercise with optional neutral jokers,
 * keeping cones strictly at vertices and perimeter players equidistant on the sides.
 */
function buildMultiTeamReducedFrames(
  spec: RondoSpec,
  options: RondoBuildOptions
): RondoBuildResult {
  const s = options.surface;
  const W = s.maxX - s.minX;
  const H = s.maxY - s.minY;
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, s.minX, s.maxX),
    y: clampNum(p.y, s.minY, s.maxY),
  });

  const padX = W * 0.14;
  const padY = H * 0.14;
  const rect = makeRectPolygon(s.minX + padX, s.minY + padY, s.maxX - padX, s.maxY - padY);
  const center: Vec = { x: (s.minX + s.maxX) / 2, y: (s.minY + s.maxY) / 2 };

  const teams = spec.teamOrder;
  const baseCount = spec.playersPerTeam ?? 4;
  const { metas, orderedIds, register } = buildMetaRegistry();

  // Team 0 & Team 2 (+ Team 3 if 4 teams) around perimeter; Team 1 pressing inside
  const pressingTeam = teams[1] ?? 'B';
  const perimeterTeams = teams.filter((t) => t !== pressingTeam);

  const perimeterIds: string[] = [];
  for (const t of perimeterTeams) {
    const count = spec.colorSplits[t]?.total ?? baseCount;
    for (let i = 0; i < count; i++) {
      const id = `${t}-red-${i + 1}`;
      register(id, t);
      perimeterIds.push(id);
    }
  }

  const pressCount = spec.colorSplits[pressingTeam]?.total ?? baseCount;
  const pressIds = Array.from({ length: pressCount }, (_, i) => {
    const id = `${pressingTeam}-press-${i + 1}`;
    register(id, pressingTeam);
    return id;
  });

  const jokerIds = Array.from({ length: spec.jokers }, (_, j) => {
    const id = `N-com-${j + 1}`;
    register(id, 'neutral');
    return id;
  });

  const ringSlots = samplePerimeter(rect, perimeterIds.length, spec.onVertices);
  const frameCount = 6;
  const snapshots: Snapshot[] = [];

  for (let k = 0; k < frameCount; k++) {
    const players = new Map<string, Vec>();
    const useJoker = jokerIds.length > 0 && k % 3 === 2;
    const holderRingIdx = (k * 2) % Math.max(1, perimeterIds.length);
    const holderJokerIdx = k % Math.max(1, jokerIds.length);

    perimeterIds.forEach((id, i) => {
      const base = ringSlots[i];
      players.set(id, clampAbs(base));
    });

    const refPos = players.get(perimeterIds[holderRingIdx]) ?? center;
    jokerIds.forEach((id, j) => {
      const isTop = j % 2 === 0;
      const x = clampNum(
        center.x + (refPos.x - center.x) * 0.55 + (j >= 2 ? (j % 2 === 0 ? -10 : 10) : 0),
        rect[0].x + 4,
        rect[1].x - 4
      );
      const y = isTop
        ? Math.max(s.minY + 2, rect[0].y - 6)
        : Math.min(s.maxY - 2, rect[2].y + 6);
      players.set(id, clampAbs({ x, y }));
    });

    const holderId = useJoker ? jokerIds[holderJokerIdx] : perimeterIds[holderRingIdx];
    const ballPos = players.get(holderId) ?? center;

    pressIds.forEach((id, i) => {
      const ang = (2 * Math.PI * i) / Math.max(1, pressIds.length) + k * 0.25;
      const base: Vec = {
        x: center.x + Math.cos(ang) * (W * 0.12),
        y: center.y + Math.sin(ang) * (H * 0.14),
      };
      players.set(id, clampAbs(vLerp(base, ballPos, i === 0 ? 0.45 : 0.22)));
    });

    snapshots.push({ players, balls: [{ ...ballPos }] });
  }

  const equipment: PitchEquipment[] = rect.map((pt, v) => ({
    id: `ai-rondo-cone-0-${v}`,
    tipo: 'cono',
    x: Number(pt.x.toFixed(2)),
    y: Number(pt.y.toFixed(2)),
    color: '#f97316',
    rotation: 0,
    scale: 0.85,
  }));

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? center);
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas: [makeZoneFromPoints(`ai-rondo-zone-${k}-0`, rect, '#facc15', 0.08)],
      textos: [],
    };
  });

  const summary = `Espacio reducido ${teams.length} equipos${
    spec.jokers > 0 ? ` + ${spec.jokers} comodines` : ''
  }`;
  return { frames, equipment, summary };
}

/**
 * Builds a complete multi-rondo or multizone reduced-space animation (up to 6 simultaneous
 * circuits, up to 4 teams + orange neutral jokers) with equidistant perimeter placement
 * between corner cones and ball/pass arrows anchored to real player coordinates.
 */
export function buildRondoFrames(spec: RondoSpec, options: RondoBuildOptions): RondoBuildResult {
  if (spec.layoutMode === 'three_rectangles_corridor') {
    return buildThreeRectanglesCorridorFrames(spec, options);
  }
  if (spec.layoutMode === 'four_team_reduced') {
    return buildMultiTeamReducedFrames(spec, options);
  }

  const { lengthM, widthM } = getPitchDimensionsMeters(options.pitchMode);
  const mx = lengthM / 100;
  const my = widthM / 100;
  const goalX = spec.finalization ? options.goalX ?? options.surface.maxX : null;
  const dir = goalX !== null && goalX < (options.surface.minX + options.surface.maxX) / 2 ? -1 : 1;

  // Reserve room in front of the goal for the break-run when finalizing
  const box: RondoSurface = { ...options.surface };
  if (goalX !== null) {
    if (dir === 1) box.maxX = Math.max(box.minX + 24, goalX - 24);
    else box.minX = Math.min(box.maxX - 24, goalX + 24);
  }

  const cells = computeCells(
    spec.modules,
    box,
    mx,
    my,
    getCorridorOrientation(options.pitchMode)
  );
  const geoms = cells.map((cell, i) => buildModuleGeometry(i, cell, spec));

  const toAbs = (g: ModuleGeometry, v: Vec): Vec => ({
    x: g.center.x + v.x / mx,
    y: g.center.y + v.y / my,
  });
  const clampAbs = (p: Vec): Vec => ({
    x: clampNum(p.x, options.surface.minX, options.surface.maxX),
    y: clampNum(p.y, options.surface.minY, options.surface.maxY),
  });

  // Players: support up to 4 team colors + neutral orange jokers
  const { metas, orderedIds, register } = buildMetaRegistry();
  const outerTeams = spec.teamOrder.filter((t) => t !== 'B');
  const primaryOuterTeam: PitchTeamId = outerTeams[0] ?? 'A';
  const pressingTeam: PitchTeamId = spec.teamOrder.includes('B') ? 'B' : spec.teamOrder[1] ?? 'B';

  const states: ModuleState[] = geoms.map((g) => {
    const ring = Array.from({ length: spec.outer }, (_, i) => {
      const teamForSlot: PitchTeamId =
        outerTeams.length > 1 ? outerTeams[i % outerTeams.length] : primaryOuterTeam;
      const id = `${teamForSlot}-r${g.index + 1}-p${i + 1}`;
      register(id, teamForSlot);
      return id;
    });
    const jokers = Array.from({ length: spec.jokers }, (_, j) => {
      const id = `N-r${g.index + 1}-c${j + 1}`;
      register(id, 'neutral');
      return id;
    });
    return {
      geom: g,
      ring,
      jokers,
      holder: { kind: 'ring', i: g.index % spec.outer },
    };
  });

  const presserGroups: string[][] = geoms.map((g) =>
    Array.from({ length: spec.inner }, (_, j) => {
      const id = `${pressingTeam}-r${g.index + 1}-p${j + 1}`;
      register(id, pressingTeam);
      return id;
    })
  );

  const circuitFrames = clampInt(spec.outer + 2, 5, 8);
  const rotationFrame = circuitFrames - 2;
  const snapshots: Snapshot[] = [];
  const lastPasserSlot: number[] = states.map((s) => s.holder.i);

  for (let k = 0; k < circuitFrames; k++) {
    // 1. Advance holder (pass) and apply role swaps for k >= 1
    if (k >= 1) {
      states.forEach((st, m) => {
        const g = st.geom;
        const prev = st.holder;
        const passerSlot = prev.kind === 'ring' ? prev.i : lastPasserSlot[m];
        let next: { kind: 'ring' | 'joker'; i: number };

        if (spec.jokers > 0 && k % 3 === 0) {
          next = { kind: 'joker', i: (k / 3 - 1) % spec.jokers };
        } else if (prev.kind === 'joker') {
          next = {
            kind: 'ring',
            i: (nearestRingSlot(g, g.jokerBases[prev.i].mid) + 1) % spec.outer,
          };
        } else {
          const step = k % 2 === 0 ? 2 : 1;
          let candidate = (prev.i + step) % spec.outer;
          if (candidate === prev.i) candidate = (prev.i + 1) % spec.outer;
          next = { kind: 'ring', i: candidate };
        }

        if (spec.swapRule && spec.jokers > 0) {
          // El que toca sale y el de afuera entra
          const jokerIdx = next.kind === 'joker' ? next.i : (k - 1) % spec.jokers;
          const outgoing = st.ring[passerSlot];
          st.ring[passerSlot] = st.jokers[jokerIdx];
          st.jokers[jokerIdx] = outgoing;
          if (next.kind === 'joker') {
            next = { kind: 'ring', i: passerSlot };
          }
        }

        lastPasserSlot[m] = prev.kind === 'ring' ? prev.i : passerSlot;
        st.holder = next;
      });

      // Single-circuit pressure rotation: the player who lost swaps with a presser
      if (spec.pressureRotation && spec.modules === 1 && k === rotationFrame) {
        const st = states[0];
        const slot = lastPasserSlot[0];
        const outgoing = st.ring[slot];
        st.ring[slot] = presserGroups[0][0];
        presserGroups[0][0] = outgoing;
      }
    }

    // 2. Ring & joker positions first, then anchor balls to the REAL holder coordinates
    const positions = new Map<string, Vec>();
    const ballsRel: Vec[] = [];
    const ballsAbs: Vec[] = [];

    states.forEach((st) => {
      const g = st.geom;
      const nextReceiverSlot = (st.holder.kind === 'ring' ? st.holder.i : 0) + 1;
      const pressCentroid = g.presserBases.reduce(
        (acc, p) => vAdd(acc, vScale(p, 1 / Math.max(1, g.presserBases.length))),
        { x: 0, y: 0 }
      );

      st.ring.forEach((id, i) => {
        let pos = g.ringSlots[i];
        const anticipates =
          i === nextReceiverSlot % spec.outer &&
          !(st.holder.kind === 'ring' && st.holder.i === i);
        if (anticipates) {
          pos = vAdd(pos, vScale(vUnit(vSub(pos, pressCentroid)), 0.1 * g.sideM));
        }
        positions.set(id, toAbs(g, pos));
      });

      const refRel =
        st.holder.kind === 'ring'
          ? g.ringSlots[st.holder.i]
          : g.jokerBases[st.holder.i].mid;

      st.jokers.forEach((id, j) => {
        const anchor = g.jokerBases[j];
        const lateral = clampNum(
          vDot(vSub(refRel, anchor.mid), anchor.tangent),
          -0.35 * g.sideM,
          0.35 * g.sideM
        );
        positions.set(id, toAbs(g, vAdd(anchor.base, vScale(anchor.tangent, lateral * 0.8))));
      });

      // Anchor ball strictly to the actual holder's rendered position
      const holderId =
        st.holder.kind === 'ring' ? st.ring[st.holder.i] : st.jokers[st.holder.i];
      const realHolderAbs = positions.get(holderId) ?? toAbs(g, refRel);
      const realHolderRel: Vec = {
        x: (realHolderAbs.x - g.center.x) * mx,
        y: (realHolderAbs.y - g.center.y) * my,
      };
      ballsRel.push(realHolderRel);
      ballsAbs.push({ ...realHolderAbs });
    });

    // 3. Pressers: centered inside the figure, basculating toward the ball / passing lane
    presserGroups.forEach((group, origin) => {
      const rotated = spec.pressureRotation && spec.modules >= 2 && k >= rotationFrame;
      const hostIdx = rotated ? (origin + 1) % spec.modules : origin;
      const host = states[hostIdx];
      const hg = host.geom;
      const ball = ballsRel[hostIdx];
      const nextSlot =
        hg.ringSlots[((host.holder.kind === 'ring' ? host.holder.i : 0) + 1) % spec.outer];
      group.forEach((id, j) => {
        const base = hg.presserBases[j] ?? { x: 0, y: 0 };
        const target = j === 0 ? vLerp(base, ball, 0.52) : vLerp(base, nextSlot, 0.34);
        const maxR = hg.inradiusM * 0.82;
        const len = vLen(target);
        const bounded = len > maxR ? vScale(target, maxR / len) : target;
        positions.set(id, toAbs(hg, bounded));
      });
    });

    snapshots.push({ players: positions, balls: ballsAbs });
  }

  // 4. Transition to finalization: break-run toward goal after completing the circuit
  if (goalX !== null) {
    const last = snapshots[snapshots.length - 1];

    const runIds = states.map((st) => {
      let bestId = st.ring[0];
      let bestScore = -Infinity;
      st.ring.forEach((id) => {
        const p = last.players.get(id);
        if (!p) return;
        const score = (p.x - st.geom.center.x) * dir;
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      });
      return bestId;
    });

    const advance = (src: Snapshot, units: number, runnerX: (m: number) => number): Snapshot => {
      const players = new Map<string, Vec>();
      src.players.forEach((p, id) => {
        const meta = metas.get(id);
        const step = meta?.equipo === pressingTeam ? units * 0.5 : units;
        players.set(id, clampAbs({ x: p.x + dir * step, y: p.y }));
      });
      runIds.forEach((id, m) => {
        const y = clampNum(
          50 + (m - (spec.modules - 1) / 2) * 7,
          options.surface.minY,
          options.surface.maxY
        );
        players.set(id, clampAbs({ x: runnerX(m), y }));
      });
      return { players, balls: src.balls.map((b) => ({ ...b })) };
    };

    const runFrame = advance(last, 6, () => goalX - dir * 22);
    snapshots.push(runFrame);

    const passFrame: Snapshot = {
      players: new Map(runFrame.players),
      balls: runIds.map((id) => ({ ...(runFrame.players.get(id) as Vec) })),
    };
    snapshots.push(passFrame);

    const shotPlayers = new Map(passFrame.players);
    runIds.forEach((id) => {
      const cur = shotPlayers.get(id) as Vec;
      shotPlayers.set(id, clampAbs({ x: goalX - dir * 14, y: cur.y }));
    });
    snapshots.push({
      players: shotPlayers,
      balls: runIds.map((id, m) => {
        const runnerPos = shotPlayers.get(id) as Vec;
        return m === 0
          ? clampAbs({ x: goalX - dir * 1, y: clampNum(runnerPos.y + 2, 46, 54) })
          : { ...runnerPos };
      }),
    });
  }

  // 5. Static figures (polygon zones, cones strictly at vertices, labels)
  const polygonAbs = geoms.map((g) => g.vertices.map((v) => toAbs(g, v)));
  const buildZones = (frameIdx: number): PitchZone[] =>
    polygonAbs.map((pts, m) => makeZoneFromPoints(`ai-rondo-zone-${frameIdx}-${m}`, pts, '#facc15', 0.08));

  const buildLabels = (frameIdx: number): PitchTextAnnotation[] =>
    spec.modules > 1
      ? geoms.map((g, m) => ({
          id: `ai-rondo-label-${frameIdx}-${m}`,
          text: `Rondo ${m + 1}`,
          x: Number(
            clampNum(g.center.x, options.surface.minX + 4, options.surface.maxX - 4).toFixed(2)
          ),
          y: Number(
            clampNum(
              g.center.y - (g.radiusM + g.sideM * 0.7) / my,
              options.surface.minY + 2,
              options.surface.maxY - 2
            ).toFixed(2)
          ),
          color: '#fde68a',
          fontSize: 12,
        }))
      : [];

  const equipment: PitchEquipment[] = [];
  polygonAbs.forEach((pts, m) => {
    pts.forEach((p, v) => {
      equipment.push({
        id: `ai-rondo-cone-${m}-${v}`,
        tipo: 'cono',
        x: Number(p.x.toFixed(2)),
        y: Number(p.y.toFixed(2)),
        color: '#f97316',
        rotation: 0,
        scale: 0.8,
      });
    });
  });

  const frames: AnimationFrame[] = snapshots.map((snap, k) => {
    const jugadores: PitchPlayer[] = orderedIds.map((id) => {
      const meta = metas.get(id) as PlayerMeta;
      const pos = clampAbs(snap.players.get(id) ?? { x: 50, y: 50 });
      return {
        id,
        dorsal: meta.dorsal,
        nombre: formatTeamPlayerName(meta.equipo, meta.dorsal),
        equipo: meta.equipo,
        ...(meta.customColor ? { customColor: meta.customColor } : {}),
        ...(meta.customTextColor ? { customTextColor: meta.customTextColor } : {}),
        ...(meta.sigla ? { sigla: meta.sigla } : {}),
        x: Number(pos.x.toFixed(2)),
        y: Number(pos.y.toFixed(2)),
      };
    });
    const pelotas: PitchBall[] = snap.balls.map((b, m) => ({
      id: `ai-ball-${m}`,
      x: Number(clampAbs(b).x.toFixed(2)),
      y: Number(clampAbs(b).y.toFixed(2)),
    }));
    return {
      id: `ai-frame-${k}`,
      paso: k + 1,
      jugadores,
      pelotas,
      flechas: buildPassArrowsFromSnapshots(snapshots, k, clampAbs),
      zonas: buildZones(k),
      textos: buildLabels(k),
    };
  });

  const sideLabel = geoms.length > 0 ? geoms[0].sideM.toFixed(1) : '0';
  const shapeLabel: Record<RondoShape, string> = {
    square: 'cuadrado',
    rectangle: 'rectángulo',
    diamond: 'rombo',
    triangle: 'triángulo',
    pentagon: 'pentágono',
    hexagon: 'hexágono',
  };
  const summary =
    `${spec.modules} rondo${spec.modules > 1 ? 's' : ''} ${spec.outer}v${spec.inner}` +
    `${spec.jokers > 0 ? ` + ${spec.jokers} ${spec.jokers > 1 ? 'comodines' : 'comodín'}` : ''}` +
    ` (${shapeLabel[spec.shape]}, lado ${sideLabel} m)`;

  return { frames, equipment, summary };
}
