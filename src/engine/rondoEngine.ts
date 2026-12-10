import {
  AnimationFrame,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  TeamId,
} from '../types/tactical';
import { getBasePitchMode, getCorridorOrientation } from '../utils/pitchOverlays';
import { sanitizeAiPlayerName } from './tacticalValidationLayer';

/* -------------------------------------------------------------------------- */
/* Rondo / possession engine                                                  */
/* Liberar · Ocupar · Aprovechar: comodines externos, juego interior,         */
/* presión con basculación, rotación entre cuadros y transición a finalizar.  */
/* -------------------------------------------------------------------------- */

export type RondoShape = 'square' | 'diamond' | 'triangle' | 'pentagon' | 'hexagon';

export interface RondoSpec {
  modules: number; // 1..6 simultaneous circuits
  shape: RondoShape;
  outer: number; // possession players on the perimeter
  inner: number; // pressing players inside
  jokers: number; // external jokers (comodines) outside the figure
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
};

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

/**
 * Detects a rondo / possession request ("hazme dos rondos 4v1 en cancha 9",
 * "arma cuatro rondos de presión en campo liso") and extracts geometry,
 * group sizes and coach rules. Returns null when the prompt is not a rondo.
 */
export function parseRondoRequest(prompt?: string): RondoSpec | null {
  const raw = (prompt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!/\brondos?\b/.test(raw)) return null;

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

  const shape: RondoShape = /hexagon/.test(raw)
    ? 'hexagon'
    : /pentagon/.test(raw)
      ? 'pentagon'
      : /triangul/.test(raw)
        ? 'triangle'
        : /rombo|diamante/.test(raw)
          ? 'diamond'
          : 'square';

  const swapRule =
    /(que\s+(?:toca|pasa)[^.,;]{0,25}sale|de\s+afuera\s+entra|el\s+de\s+afuera|intercambi)/.test(raw);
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

  return {
    modules,
    shape,
    outer,
    inner,
    jokers,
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
  diamond: 4,
  triangle: 3,
  pentagon: 5,
  hexagon: 6,
};

const SHAPE_START_ANGLE: Readonly<Record<RondoShape, number>> = {
  square: Math.PI / 4,
  diamond: 0,
  triangle: -Math.PI / 2,
  pentagon: -Math.PI / 2,
  hexagon: 0,
};

const SHAPE_DEFAULT_SIDE_M: Readonly<Record<RondoShape, number>> = {
  square: 8,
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
  vertices: Vec[]; // meters, relative to center
  ringSlots: Vec[]; // meters, relative to center
  jokerBases: Array<{ base: Vec; tangent: Vec; mid: Vec }>;
  presserBases: Vec[];
}

interface Cell {
  cx: number;
  cy: number;
  wM: number;
  hM: number;
}

function samplePerimeter(vertices: Vec[], count: number): Vec[] {
  const sides = vertices.length;
  const edges = vertices.map((v, i) => {
    const b = vertices[(i + 1) % sides];
    return { a: v, b, len: vLen(vSub(b, v)) };
  });
  const total = edges.reduce((acc, e) => acc + e.len, 0);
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

  const radiusM = radiusFor(sideM);
  const inradiusM = radiusM * Math.cos(Math.PI / sides);
  const a0 = SHAPE_START_ANGLE[spec.shape];
  const vertices: Vec[] = Array.from({ length: sides }, (_, k) => {
    const ang = a0 + (2 * Math.PI * k) / sides;
    return { x: radiusM * Math.cos(ang), y: radiusM * Math.sin(ang) };
  });

  const ringSlots = samplePerimeter(vertices, spec.outer);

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
  equipo: TeamId;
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

/**
 * Builds a complete multi-rondo animation (up to 6 simultaneous circuits) with
 * behavior driven by the coach's rules: lateral jokers, pressing basculation,
 * swap-in/out rotation, rotation between quadrants and break-run to goal.
 */
export function buildRondoFrames(spec: RondoSpec, options: RondoBuildOptions): RondoBuildResult {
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

  // Players
  const metas = new Map<string, PlayerMeta>();
  const orderedIds: string[] = [];
  let dorsalA = 1;
  let dorsalB = 1;
  const registerPlayer = (id: string, equipo: TeamId) => {
    const dorsal = Math.min(99, equipo === 'A' ? dorsalA++ : dorsalB++);
    metas.set(id, { id, dorsal, equipo });
    orderedIds.push(id);
  };

  const states: ModuleState[] = geoms.map((g) => {
    const ring = Array.from({ length: spec.outer }, (_, i) => {
      const id = `A-r${g.index + 1}-p${i + 1}`;
      registerPlayer(id, 'A');
      return id;
    });
    const jokers = Array.from({ length: spec.jokers }, (_, j) => {
      const id = `A-r${g.index + 1}-c${j + 1}`;
      registerPlayer(id, 'A');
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
      const id = `B-r${g.index + 1}-p${j + 1}`;
      registerPlayer(id, 'B');
      return id;
    })
  );

  const circuitFrames = clampInt(spec.outer + 2, 5, 8);
  const rotationFrame = circuitFrames - 2;
  const snapshots: Snapshot[] = [];
  let lastPasserSlot: number[] = states.map((s) => s.holder.i);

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
            // The incoming joker now occupies the passer's ring slot with the ball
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

    // 2. Ring / joker positions and balls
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
        const anticipates = i === nextReceiverSlot % spec.outer && !(st.holder.kind === 'ring' && st.holder.i === i);
        if (anticipates) {
          // Receiver offers itself away from the pressers (opens the passing lane)
          pos = vAdd(pos, vScale(vUnit(vSub(pos, pressCentroid)), 0.12 * g.sideM));
        }
        positions.set(id, toAbs(g, pos));
      });

      const holderBase =
        st.holder.kind === 'ring'
          ? g.ringSlots[st.holder.i]
          : g.jokerBases[st.holder.i].base;
      ballsRel.push(holderBase);
      ballsAbs.push(toAbs(g, holderBase));
    });

    states.forEach((st, m) => {
      const g = st.geom;
      const ball = ballsRel[m];
      st.jokers.forEach((id, j) => {
        const anchor = g.jokerBases[j];
        const lateral = clampNum(vDot(vSub(ball, anchor.mid), anchor.tangent), -0.35 * g.sideM, 0.35 * g.sideM);
        positions.set(id, toAbs(g, vAdd(anchor.base, vScale(anchor.tangent, lateral * 0.8))));
      });
    });

    // 3. Pressers: basculation toward the ball / lane, rotating between quadrants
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
        const target = j === 0 ? vLerp(base, ball, 0.55) : vLerp(base, nextSlot, 0.35);
        const maxR = hg.inradiusM * 0.85;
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
        const step = meta?.equipo === 'A' ? units : units * 0.5;
        players.set(id, clampAbs({ x: p.x + dir * step, y: p.y }));
      });
      runIds.forEach((id, m) => {
        const y = clampNum(50 + (m - (spec.modules - 1) / 2) * 7, options.surface.minY, options.surface.maxY);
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

  // 5. Static figures (polygon zones, cones, labels)
  const polygonAbs = geoms.map((g) => g.vertices.map((v) => toAbs(g, v)));
  const buildZones = (frameIdx: number): PitchZone[] =>
    polygonAbs.map((pts, m) => {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const minX = Math.min(...xs);
      const minY = Math.min(...ys);
      return {
        id: `ai-rondo-zone-${frameIdx}-${m}`,
        forma: 'polygon',
        x: Number(minX.toFixed(2)),
        y: Number(minY.toFixed(2)),
        width: Number((Math.max(...xs) - minX).toFixed(2)),
        height: Number((Math.max(...ys) - minY).toFixed(2)),
        points: pts.map((p) => ({ x: Number(p.x.toFixed(2)), y: Number(p.y.toFixed(2)) })),
        color: '#facc15',
        fillColor: '#facc15',
        strokeColor: '#facc15',
        fillOpacity: 0.08,
        strokeStyle: 'dashed',
      };
    });

  const buildLabels = (frameIdx: number): PitchTextAnnotation[] =>
    spec.modules > 1
      ? geoms.map((g, m) => ({
          id: `ai-rondo-label-${frameIdx}-${m}`,
          text: `Rondo ${m + 1}`,
          x: Number(clampNum(g.center.x, options.surface.minX + 4, options.surface.maxX - 4).toFixed(2)),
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
        nombre: sanitizeAiPlayerName(undefined, meta.equipo, meta.dorsal),
        equipo: meta.equipo,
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
      flechas: [],
      zonas: buildZones(k),
      textos: buildLabels(k),
    };
  });

  const sideLabel = geoms.length > 0 ? geoms[0].sideM.toFixed(1) : '0';
  const shapeLabel: Record<RondoShape, string> = {
    square: 'cuadrado',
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
