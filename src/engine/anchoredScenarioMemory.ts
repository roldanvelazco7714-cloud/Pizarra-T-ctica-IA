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

export const ANCHORED_VARIANT_SYSTEM_RULE =
  'MODO VARIANTE UNIVERSAL SOBRE BASE ANCLADA: Está terminantemente PROHIBIDO cambiar el `pitchType`, mover o eliminar arcos, conos, materiales o líneas demarcadas, borrar equipos/colores o inventar jugadores extra. Debes partir exactamente de los mismos jugadores, arqueros, colores, dorsales (`1..N`) y coordenadas iniciales `(x, y)` del Paso 1 del JSON base entregado, y construir únicamente la nueva secuencia de pasos (`steps`) que resuelve la variante táctico-metodológica solicitada.';

export const ANCHORED_VARIANT_ANIMATION_RULE =
  'Genera la secuencia completa de fotogramas (`steps`) necesaria para representar toda la variante táctica descrita por el entrenador (puedes usar desde 5 hasta 30 pasos según la duración de la jugada). El `Paso 1` debe coincidir exactamente con las posiciones iniciales del JSON anclado; a partir del `Paso 2` hasta el final, debes mover fluidamente a los jugadores y el balón paso a paso para ejecutar cada pase, interceptación, cambio de zona, presión y basculación solicitada.';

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

  const shieldedFrames: GeminiScenario['fotogramas'] = rawFrames.map((fg, frameIdx) => {
    const rawPlayers = Array.isArray(fg.jugadores) ? fg.jugadores : [];
    const byId = new Map<string, (typeof rawPlayers)[number]>();
    const byTeamDorsal = new Map<string, (typeof rawPlayers)[number]>();
    const byTeamList = new Map<PitchTeamId, Array<(typeof rawPlayers)[number]>>();

    rawPlayers.forEach((rp) => {
      const team = normalizeVariantTeamId(rp.equipo);
      const dorsalNum = Number(rp.dorsal);
      if (rp.id) byId.set(rp.id, rp);
      if (Number.isFinite(dorsalNum)) {
        byTeamDorsal.set(`${team}:${Math.round(dorsalNum)}`, rp);
      }
      const list = byTeamList.get(team) ?? [];
      list.push(rp);
      byTeamList.set(team, list);
    });

    // Strictly map ONLY anchored.players (1..N), discarding any phantom players invented by AI.
    // Paso 1 (frameIdx === 0) locks to exact base starting coords; Pasos 2..30 move freely!
    const shieldedPlayers = anchored.players.map((baseP) => {
      const prev = prevCoords.get(baseP.id) ?? { x: baseP.x, y: baseP.y };
      let nextX = baseP.x;
      let nextY = baseP.y;

      if (frameIdx > 0) {
        const ordinal = teamOrdinalMap.get(baseP.id) ?? 0;
        const teamCandidates = byTeamList.get(baseP.equipo);
        const match =
          byId.get(baseP.id) ??
          byTeamDorsal.get(`${baseP.equipo}:${baseP.dorsal}`) ??
          (teamCandidates && teamCandidates.length === teamCounter[baseP.equipo]
            ? teamCandidates[ordinal]
            : undefined);

        if (match && Number.isFinite(match.x) && Number.isFinite(match.y)) {
          nextX = clampNormX(match.x);
          nextY = clampNormY(match.y);
          // Keep goalkeepers tethered near their anchored goal area while outfield moves freely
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

      prevCoords.set(baseP.id, { x: nextX, y: nextY });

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
    materialesEnCancha: anchored.equipment.map((eq) => ({
      tipo: eq.tipo,
      x: eq.x,
      y: eq.y,
      color: eq.color,
      ...(typeof eq.scale === 'number' ? { scale: eq.scale } : {}),
      ...(typeof eq.rotation === 'number' ? { rotation: eq.rotation } : {}),
    })),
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
 * Cleanly appends a shielded variant to the existing `GeminiExerciseResponse` without ever
 * overwriting the Base Exercise or previous variants (Base -> Variante 1 -> Variante 2 -> Variante 3...).
 */
export function appendVariantToExerciseResponse(
  existingResponse: GeminiExerciseResponse | null,
  variantResponse: GeminiExerciseResponse,
  anchored: AnchoredScenario,
  variantNumber: number,
  userVariantInstruction?: string
): GeminiExerciseResponse {
  const rawCandidate = variantResponse.escenarios[0];
  const shieldedVariant = shieldVariantScenarioAgainstAnchor(
    rawCandidate ?? anchoredScenarioToBaseGeminiScenario(anchored),
    anchored,
    variantNumber,
    userVariantInstruction
  );

  const baseList: GeminiScenario[] =
    existingResponse && existingResponse.escenarios.length > 0
      ? [...existingResponse.escenarios]
      : [anchoredScenarioToBaseGeminiScenario(anchored)];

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
    escenarios: [...baseList, shieldedVariant],
    modelUsed: variantResponse.modelUsed || existingResponse?.modelUsed,
    usedFallback: variantResponse.usedFallback,
  };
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
