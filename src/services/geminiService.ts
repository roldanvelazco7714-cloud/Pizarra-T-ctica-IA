import { QuotaFeatureKey } from '../types/subscription';
import {
  AnimationFrame,
  ArrowStyleType,
  BoardState,
  EquipmentType,
  GeminiExerciseResponse,
  GeminiScenario,
  GeminiScenarioBaseInheritance,
  GeminiVideoInventory,
  GeminiVideoInventoryAsset,
  GeminiZone,
  PitchMode,
  PitchPlayer,
  PitchTeamId,
  PitchZone,
  TeamAppearance,
} from '../types/tactical';
import { clampNormSize, clampNormX, clampNormY } from '../utils/coordinates';
import { sanitizeAiPlayerName } from '../engine/aiScenarioMapper';
import {
  enforceAdditiveScenarioInheritance,
  requiresFinishingShot,
} from '../engine/tacticalValidationLayer';
import {
  MIN_PLAYER_SEPARATION,
  normalizeMovableGoalRotation,
  resolveContrastingJokerColor,
  resolveFramePlayerCollisions,
} from '../engine/anchoredScenarioMemory';
import { sanitizeZones } from '../engine/polygonValidation';
import {
  sanitizeMultilineText,
  sanitizeSafeColor,
  sanitizeText,
  sanitizeTextList,
} from '../utils/sanitize';

export const GEMINI_VISION_MODEL_ID = 'gemini-3.5-flash';
export const GEMINI_FAST_MODEL_ID = 'gemini-3.5-flash-lite';
export const GEMINI_MODEL_ID = GEMINI_FAST_MODEL_ID;
const AI_PROXY_ENDPOINT = '/api/ai/generate';
const REQUEST_TIMEOUT_MS = 55000;
const MAX_GENERATE_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 8000;

export function isIncrementalEditPrompt(promptText?: string): boolean {
  const normalized = typeof promptText === 'string' ? promptText.trim() : '';
  if (!normalized) return false;
  return /(mantener\s+(?:la\s+)?base|conserva(?:r)?\s+(?:la\s+)?base|sin\s+mover\s+el\s+resto|edici[oó]n\s+incremental|solo\s+(?:cambia|mueve|agrega|quita|reemplaza)|cambia(?:r)?\s+(?:el\s+)?dorsal|mueve\s+(?:al\s+)?#?\d{1,2}|#?(?:3\s*(?:y|e)\s*#?4|4\s*(?:y|e)\s*#?3)|#?(?:7\s*(?:y|e)\s*#?11|11\s*(?:y|e)\s*#?7)|laterales?\s+(?:invertid[oa]s?|por\s+dentro|a\s+carril(?:es)?\s*intern[oa]s?|abiert[oa]s?|por\s+(?:fuera|afuera))|\binvertir\s+(?:a\s+los\s+)?laterales?\b|extremos?\s+(?:cerrad[oa]s?|por\s+dentro|abiert[oa]s?|por\s+(?:fuera|afuera))|cierra\s+(?:a\s+los\s+)?extremos?|abre\s+(?:a\s+los\s+)?extremos?)/i.test(
    normalized
  );
}

export function isDetailedTacticalPrompt(promptText?: string): boolean {
  const normalized = typeof promptText === 'string' ? promptText.trim() : '';
  if (!normalized) return false;
  if (isIncrementalEditPrompt(normalized)) {
    return true;
  }
  if (
    /(\b\d{1,2}\s*(fotogramas?|pasos?|keyframes?|frames?)|\bsecuencia\b|\bcalca\w*|\breplica\w*|\bdesmarque\w*|\btercer\s+hombre\b|\bapoyo[\s-]+ruptura\b|\bmovimientos?\s+progresivos?|\bpaso\s*1\b|\bfotograma\s*1\b|\btortuguitas?\b|\bconos?\b.*\bpase|carril(?:es)?\s*(?:intern|extern)[oa]s?|juego\s+interior|(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*3(?!\d)|trivote|doble\s*(?:cinco|5|pivote))/i.test(
      normalized
    )
  ) {
    return true;
  }
  return (
    normalized.length >= 160 &&
    /(\bpase\b|\bmovimiento\b|\bdesplazamiento\b|\btransici[oó]n\b|\bcarril\b|\bperfilamiento\b|\bfotograma\b)/i.test(
      normalized
    )
  );
}

export interface ClientAiModelResolution {
  modelId: typeof GEMINI_VISION_MODEL_ID | typeof GEMINI_FAST_MODEL_ID;
  mode: 'vision' | 'fast';
  badgeLabel: string;
}

export function resolveClientAiModel(input: {
  hasImage?: boolean;
  hasVideo?: boolean;
  hasBoardCapture?: boolean;
  prompt?: string;
}): ClientAiModelResolution {
  const useVision =
    Boolean(input.hasImage) ||
    Boolean(input.hasVideo) ||
    Boolean(input.hasBoardCapture) ||
    isDetailedTacticalPrompt(input.prompt);

  if (useVision) {
    return {
      modelId: GEMINI_VISION_MODEL_ID,
      mode: 'vision',
      badgeLabel: `${GEMINI_VISION_MODEL_ID} • Visión Táctica`,
    };
  }

  return {
    modelId: GEMINI_FAST_MODEL_ID,
    mode: 'fast',
    badgeLabel: `${GEMINI_FAST_MODEL_ID} • Rápido`,
  };
}

export class QuotaExceededError extends Error {
  readonly feature: QuotaFeatureKey;

  constructor(feature: QuotaFeatureKey, message: string) {
    super(message);
    this.name = 'QuotaExceededError';
    this.feature = feature;
  }
}

class HttpRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'HttpRequestError';
    this.status = status;
    this.code = code;
  }
}

export interface UploadedVideoFrame {
  base64: string;
  mimeType: string;
  timestampSec: number;
}

export interface VideoTimelineMeta {
  durationSec: number;
  keyframeTimestampsSec: number[];
}

export interface CompactBoardSnapshotZone {
  forma: 'rect' | 'ellipse' | 'polygon' | 'triangle';
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<{ x: number; y: number }>;
  color: string;
  fillOpacity?: number;
  etiqueta?: string;
}

export interface CompactBoardSnapshotPlayer {
  id: string;
  dorsal: number;
  nombre: string;
  equipo: PitchTeamId;
  x: number;
  y: number;
  sigla?: string;
  isGK?: boolean;
  customColor?: string;
  customTextColor?: string;
}

export interface CompactBoardSnapshotArrow {
  tipo: ArrowStyleType;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number;
  cy?: number;
  color: string;
}

export interface CompactBoardSnapshotText {
  text: string;
  x: number;
  y: number;
  color: string;
  fontSize?: number;
}

export interface CompactBoardSnapshotFrame {
  paso: number;
  jugadores: CompactBoardSnapshotPlayer[];
  pelotas: Array<{ x: number; y: number }>;
  flechas: CompactBoardSnapshotArrow[];
  zonas?: CompactBoardSnapshotZone[];
  textos?: CompactBoardSnapshotText[];
}

export interface CompactBoardSnapshot {
  tipoCancha: PitchMode;
  pitchMode: PitchMode;
  isPitchFlipped: boolean;
  showThirdsZones: boolean;
  activeFrameIndex: number;
  pasoActivo: number;
  materialesEnCancha: Array<{
    tipo: Exclude<EquipmentType, 'pelota'>;
    x: number;
    y: number;
    color: string;
    rotation?: number;
    scale?: number;
  }>;
  zonasEnCancha?: CompactBoardSnapshotZone[];
  fotogramas: CompactBoardSnapshotFrame[];
}

export interface CompactBoardSnapshotOptions {
  /** When true (e.g. "Analizar mi dibujo"), serialize only the active step matching the captured board image. */
  activeFrameOnly?: boolean;
}

const MAX_COMPACT_SNAPSHOT_CHARS = 13800;

function sanitizeOptionalCoord0To100(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Number(Math.max(0, Math.min(100, val)).toFixed(2));
}

function sanitizeCoord0To100(val: unknown, fallback = 50): number {
  const parsed = sanitizeOptionalCoord0To100(val);
  return parsed !== undefined ? parsed : fallback;
}

function sanitizeOptionalSafeColor(raw: unknown): string | undefined {
  const clean = sanitizeSafeColor(raw, '');
  return clean || undefined;
}

function normalizeSnapshotArrowType(rawTipo: unknown): ArrowStyleType {
  if (typeof rawTipo !== 'string') return 'pase';
  const trimmed = rawTipo.trim();
  if (VALID_ARROW_TYPES.has(trimmed as ArrowStyleType)) {
    return trimmed as ArrowStyleType;
  }
  const lower = trimmed.toLowerCase();
  if (VALID_ARROW_TYPES.has(lower as ArrowStyleType)) {
    return lower as ArrowStyleType;
  }
  if (lower === 'curva' || lower === 'flecha_curva' || lower === 'curva flecha') {
    return 'curva_flecha';
  }
  if (lower === 'zig-zag' || lower === 'zig_zag' || lower === 'zig zag') {
    return 'zigzag';
  }
  if (lower === 'linea continua' || lower === 'línea continua' || lower === 'línea_continua') {
    return 'linea_continua';
  }
  if (
    lower === 'linea discontinua' ||
    lower === 'línea discontinua' ||
    lower === 'línea_discontinua'
  ) {
    return 'linea_discontinua';
  }
  if (lower === 'desmarque' || lower === 'carrera') {
    return 'movimiento';
  }
  return 'pase';
}

function normalizeSnapshotTeamId(
  rawEquipo: unknown,
  player: Pick<PitchPlayer, 'id' | 'nombre' | 'sigla'>
): PitchTeamId {
  const trimmed = typeof rawEquipo === 'string' ? rawEquipo.trim() : '';
  const lower = trimmed.toLowerCase();
  if (trimmed === 'A' || lower === 'a') return 'A';
  if (trimmed === 'B' || lower === 'b' || lower === 'rival' || lower.startsWith('roj')) return 'B';
  if (trimmed === 'C' || lower === 'c' || lower.startsWith('amarill')) return 'C';
  if (
    trimmed === 'D' ||
    lower === 'd' ||
    lower.startsWith('violet') ||
    lower.startsWith('morad')
  ) {
    return 'D';
  }
  if (
    lower === 'neutral' ||
    isJokerLikePlayer({
      id: player.id,
      equipo: trimmed,
      nombre: player.nombre,
      sigla: player.sigla,
    })
  ) {
    return 'neutral';
  }
  return 'A';
}

function isGoalkeeperSnapshotPlayer(
  player: PitchPlayer & { isGK?: boolean }
): boolean {
  if (player.rolEntidad === 'staff') return false;
  if (player.isGK === true) return true;
  if (player.isGK === false) return false;
  if (
    typeof player.posicion === 'string' &&
    /^(?:POR|ARQ|GK|PORTERO|ARQUERO)$/i.test(player.posicion.trim())
  ) {
    return true;
  }
  if (typeof player.sigla === 'string' && /^(?:POR|ARQ|GK)$/i.test(player.sigla.trim())) {
    return true;
  }
  if (
    player.equipo !== 'neutral' &&
    /\b(?:arquero|portero|goalkeeper|gk)\b/i.test(player.nombre || '')
  ) {
    return true;
  }
  return false;
}

function defaultSnapshotPlayerName(equipo: PitchTeamId, dorsal: number): string {
  if (equipo === 'neutral') return `Comodín ${Math.max(1, Math.min(8, dorsal))}`;
  if (equipo === 'B') return `Rival ${dorsal}`;
  if (equipo === 'C') return `Equipo C ${dorsal}`;
  if (equipo === 'D') return `Equipo D ${dorsal}`;
  return `Jugador ${dorsal}`;
}

function serializeSnapshotZones(
  rawZones: ReadonlyArray<PitchZone> | undefined
): CompactBoardSnapshotZone[] {
  if (!Array.isArray(rawZones) || rawZones.length === 0) return [];
  const out: CompactBoardSnapshotZone[] = [];

  for (const rawZone of rawZones) {
    if (!rawZone || typeof rawZone !== 'object') continue;
    const z = rawZone as PitchZone & { etiqueta?: unknown; label?: unknown };
    const forma: CompactBoardSnapshotZone['forma'] =
      z.forma === 'ellipse' || z.forma === 'polygon' || z.forma === 'triangle'
        ? z.forma
        : 'rect';

    const cleanPoints = Array.isArray(z.points)
      ? z.points
          .map((pt) => {
            if (!pt || typeof pt !== 'object') return null;
            const px = sanitizeOptionalCoord0To100(pt.x);
            const py = sanitizeOptionalCoord0To100(pt.y);
            return px !== undefined && py !== undefined ? { x: px, y: py } : null;
          })
          .filter((pt): pt is { x: number; y: number } => pt !== null)
      : [];
    const hasValidPolygon = cleanPoints.length >= 3;

    let x = sanitizeOptionalCoord0To100(z.x);
    let y = sanitizeOptionalCoord0To100(z.y);
    let width = sanitizeOptionalCoord0To100(z.width);
    let height = sanitizeOptionalCoord0To100(z.height);

    if (hasValidPolygon && (x === undefined || y === undefined || width === undefined || height === undefined)) {
      const xs = cleanPoints.map((pt) => pt.x);
      const ys = cleanPoints.map((pt) => pt.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      x = x ?? minX;
      y = y ?? minY;
      width = width ?? Number(Math.max(0, maxX - minX).toFixed(2));
      height = height ?? Number(Math.max(0, maxY - minY).toFixed(2));
    }

    if (x === undefined || y === undefined || width === undefined || height === undefined) {
      continue;
    }
    if (!hasValidPolygon && (width <= 0 || height <= 0)) {
      continue;
    }

    const color = sanitizeSafeColor(z.strokeColor || z.fillColor || z.color, '#facc15');
    const fillOpacity =
      typeof z.fillOpacity === 'number' && Number.isFinite(z.fillOpacity)
        ? Number(Math.max(0.05, Math.min(0.85, z.fillOpacity)).toFixed(2))
        : undefined;
    const rawLabel =
      typeof z.etiqueta === 'string'
        ? z.etiqueta
        : typeof z.label === 'string'
          ? z.label
          : '';
    const etiqueta = sanitizeText(rawLabel, 60);

    out.push({
      forma,
      x,
      y,
      width,
      height,
      ...(hasValidPolygon ? { points: cleanPoints } : {}),
      color,
      ...(fillOpacity !== undefined ? { fillOpacity } : {}),
      ...(etiqueta ? { etiqueta } : {}),
    });
  }

  return out;
}

function serializeSnapshotFrame(
  fg: AnimationFrame,
  fallbackIndex: number
): CompactBoardSnapshotFrame {
  const paso =
    typeof fg.paso === 'number' && Number.isFinite(fg.paso) && fg.paso > 0
      ? Math.round(fg.paso)
      : fallbackIndex + 1;

  const jugadores: CompactBoardSnapshotPlayer[] = (
    Array.isArray(fg.jugadores) ? fg.jugadores : []
  )
    .map((rawPlayer, pIdx): CompactBoardSnapshotPlayer | null => {
      if (!rawPlayer || typeof rawPlayer !== 'object') return null;
      const j = rawPlayer as PitchPlayer & { isGK?: boolean };
      const x = sanitizeOptionalCoord0To100(j.x);
      const y = sanitizeOptionalCoord0To100(j.y);
      if (x === undefined || y === undefined) return null;

      const equipo = normalizeSnapshotTeamId(j.equipo, j);
      const isStaff = j.rolEntidad === 'staff';
      const rawDorsal = typeof j.dorsal === 'number' ? j.dorsal : Number(j.dorsal);
      const dorsal =
        Number.isFinite(rawDorsal) && (isStaff ? rawDorsal >= 0 : rawDorsal >= 1)
          ? Math.max(isStaff ? 0 : 1, Math.min(99, Math.round(rawDorsal)))
          : Math.min(99, pIdx + 1);
      const id = sanitizeText(j.id, 40) || `${equipo}${dorsal}-${pIdx}`;
      const nombre = sanitizeText(j.nombre, 60) || defaultSnapshotPlayerName(equipo, dorsal);
      const sigla = typeof j.sigla === 'string' ? sanitizeText(j.sigla, 12) : '';
      const isGK = isGoalkeeperSnapshotPlayer(j);
      const customColor = sanitizeOptionalSafeColor(j.customColor);
      const customTextColor = sanitizeOptionalSafeColor(j.customTextColor);

      return {
        id,
        dorsal,
        nombre,
        equipo,
        x,
        y,
        ...(sigla ? { sigla } : {}),
        ...(isGK ? { isGK: true } : {}),
        ...(customColor ? { customColor } : {}),
        ...(customTextColor ? { customTextColor } : {}),
      };
    })
    .filter((p): p is CompactBoardSnapshotPlayer => p !== null);

  const pelotas: Array<{ x: number; y: number }> = (
    Array.isArray(fg.pelotas) ? fg.pelotas : []
  )
    .map((b) => {
      if (!b || typeof b !== 'object') return null;
      const x = sanitizeOptionalCoord0To100(b.x);
      const y = sanitizeOptionalCoord0To100(b.y);
      return x !== undefined && y !== undefined ? { x, y } : null;
    })
    .filter((b): b is { x: number; y: number } => b !== null);

  const flechas: CompactBoardSnapshotArrow[] = (
    Array.isArray(fg.flechas) ? fg.flechas : []
  )
    .map((a): CompactBoardSnapshotArrow | null => {
      if (!a || typeof a !== 'object') return null;
      const x1 = sanitizeOptionalCoord0To100(a.x1);
      const y1 = sanitizeOptionalCoord0To100(a.y1);
      const x2 = sanitizeOptionalCoord0To100(a.x2);
      const y2 = sanitizeOptionalCoord0To100(a.y2);
      if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) {
        return null;
      }
      const tipo = normalizeSnapshotArrowType(a.tipo);
      const cx = sanitizeOptionalCoord0To100(a.cx);
      const cy = sanitizeOptionalCoord0To100(a.cy);
      const defaultColor = tipo === 'movimiento' || tipo === 'zigzag' ? '#facc15' : '#ffffff';
      const color = sanitizeSafeColor(a.color, defaultColor);

      return {
        tipo,
        x1,
        y1,
        x2,
        y2,
        ...(cx !== undefined ? { cx } : {}),
        ...(cy !== undefined ? { cy } : {}),
        color,
      };
    })
    .filter((a): a is CompactBoardSnapshotArrow => a !== null);

  const zonas = serializeSnapshotZones(fg.zonas);

  const textos: CompactBoardSnapshotText[] = (
    Array.isArray(fg.textos) ? fg.textos : []
  )
    .map((t): CompactBoardSnapshotText | null => {
      if (!t || typeof t !== 'object') return null;
      const text = sanitizeText(t.text, 80);
      const x = sanitizeOptionalCoord0To100(t.x);
      const y = sanitizeOptionalCoord0To100(t.y);
      if (!text || x === undefined || y === undefined) return null;
      const fontSize =
        typeof t.fontSize === 'number' && Number.isFinite(t.fontSize)
          ? Math.round(Math.max(10, Math.min(28, t.fontSize)))
          : undefined;
      return {
        text,
        x,
        y,
        color: sanitizeSafeColor(t.color, '#ffffff'),
        ...(fontSize !== undefined ? { fontSize } : {}),
      };
    })
    .filter((t): t is CompactBoardSnapshotText => t !== null);

  return {
    paso,
    jugadores,
    pelotas,
    flechas,
    ...(zonas.length > 0 ? { zonas } : {}),
    ...(textos.length > 0 ? { textos } : {}),
  };
}

export function buildCompactBoardSnapshot(
  boardState: BoardState,
  options?: CompactBoardSnapshotOptions
): CompactBoardSnapshot {
  const pitchMode: PitchMode = VALID_PITCH_MODES.has(boardState.pitchMode)
    ? boardState.pitchMode
    : 'f11';
  const rawFrames = Array.isArray(boardState.frames) ? boardState.frames : [];
  const rawActiveIdx =
    typeof boardState.activeFrameIndex === 'number' &&
    Number.isFinite(boardState.activeFrameIndex)
      ? Math.trunc(boardState.activeFrameIndex)
      : 0;
  const activeFrameIndex =
    rawFrames.length > 0 ? Math.min(Math.max(0, rawActiveIdx), rawFrames.length - 1) : 0;

  const materialesEnCancha = (
    Array.isArray(boardState.equipment) ? boardState.equipment : []
  )
    .map((eq) => {
      if (!eq || typeof eq !== 'object') return null;
      if (!VALID_NON_BALL_EQUIPMENT_TYPES.has(eq.tipo)) return null;
      const x = sanitizeOptionalCoord0To100(eq.x);
      const y = sanitizeOptionalCoord0To100(eq.y);
      if (x === undefined || y === undefined) return null;
      const rotation =
        typeof eq.rotation === 'number' && Number.isFinite(eq.rotation)
          ? Number((((eq.rotation % 360) + 360) % 360).toFixed(1))
          : undefined;
      const cleanScale =
        typeof eq.scale === 'number' && Number.isFinite(eq.scale)
          ? Number(Math.max(0.5, Math.min(2.2, eq.scale)).toFixed(2))
          : undefined;

      return {
        tipo: eq.tipo,
        x,
        y,
        color: sanitizeSafeColor(eq.color, '#f97316'),
        ...(rotation !== undefined ? { rotation } : {}),
        ...(cleanScale !== undefined && cleanScale !== 1 ? { scale: cleanScale } : {}),
      };
    })
    .filter(
      (
        eq
      ): eq is CompactBoardSnapshot['materialesEnCancha'][number] => eq !== null
    );

  const emptyFrame: CompactBoardSnapshotFrame = {
    paso: 1,
    jugadores: [],
    pelotas: [],
    flechas: [],
  };

  let serializedActiveFrame: CompactBoardSnapshotFrame = emptyFrame;
  let fotogramas: CompactBoardSnapshotFrame[] = [emptyFrame];
  let effectiveActiveIndex = 0;

  if (rawFrames.length > 0) {
    serializedActiveFrame = serializeSnapshotFrame(rawFrames[activeFrameIndex], activeFrameIndex);
    if (options?.activeFrameOnly) {
      fotogramas = [serializedActiveFrame];
      effectiveActiveIndex = activeFrameIndex;
    } else {
      const sliced = rawFrames.slice(0, 30);
      fotogramas = sliced.map((fg, idx) => serializeSnapshotFrame(fg, idx));
      if (activeFrameIndex >= sliced.length) {
        fotogramas[fotogramas.length - 1] = serializedActiveFrame;
      }
      effectiveActiveIndex = activeFrameIndex;
    }
  }

  const activeZones = serializedActiveFrame.zonas ?? [];

  const snapshot: CompactBoardSnapshot = {
    tipoCancha: pitchMode,
    pitchMode,
    isPitchFlipped: Boolean(boardState.isPitchFlipped),
    showThirdsZones: Boolean(boardState.showThirdsZones),
    activeFrameIndex: effectiveActiveIndex,
    pasoActivo: serializedActiveFrame.paso,
    materialesEnCancha,
    ...(activeZones.length > 0 ? { zonasEnCancha: activeZones } : {}),
    fotogramas,
  };

  // Guarantee payload remains within backend's 14,000-character limit while always preserving the active step.
  if (snapshot.fotogramas.length > 1 && JSON.stringify(snapshot).length > MAX_COMPACT_SNAPSHOT_CHARS) {
    const activePos = Math.min(effectiveActiveIndex, snapshot.fotogramas.length - 1);
    const prioritized: CompactBoardSnapshotFrame[] = [snapshot.fotogramas[activePos]];
    snapshot.fotogramas = prioritized;
  }

  return snapshot;
}

const MOVEMENT_ARROW_TYPES: ReadonlySet<ArrowStyleType> = new Set([
  'movimiento',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
]);

export function getActiveSnapshotFrame(
  snapshot?: CompactBoardSnapshot | null
): CompactBoardSnapshotFrame | null {
  if (!snapshot || !Array.isArray(snapshot.fotogramas) || snapshot.fotogramas.length === 0) {
    return null;
  }
  if (snapshot.fotogramas.length === 1) {
    return snapshot.fotogramas[0];
  }
  const byPaso = snapshot.fotogramas.find((f) => f.paso === snapshot.pasoActivo);
  if (byPaso) return byPaso;
  const idx = Math.min(Math.max(0, snapshot.activeFrameIndex), snapshot.fotogramas.length - 1);
  return snapshot.fotogramas[idx] ?? snapshot.fotogramas[0] ?? null;
}

export function isMinimalAnalyzeBoardPrompt(promptText?: string): boolean {
  const clean = typeof promptText === 'string' ? promptText.trim() : '';
  if (!clean) return true;
  if (clean.length > 28) return false;
  return !/\b(?:rondo|1-?\d-\d|conos?|platos?|setas?|chinos?|tortuguitas?|arco|porteria|comodin|variante|sistema|salida|presion)\b/i.test(
    clean
  );
}

export function buildAnalyzeBoardDefaultPrompt(
  snapshot?: CompactBoardSnapshot | null,
  userPrompt?: string
): string {
  const clean = typeof userPrompt === 'string' ? userPrompt.trim() : '';
  const activeFrame = getActiveSnapshotFrame(snapshot);
  const players = activeFrame?.jugadores ?? [];
  const movementArrows = (activeFrame?.flechas ?? []).filter((a) =>
    MOVEMENT_ARROW_TYPES.has(a.tipo)
  );
  const boardHasConesOrPlates = Boolean(
    snapshot?.materialesEnCancha?.some((m) => m.tipo === 'cono' || m.tipo === 'plato')
  );

  if (players.length > 0 && movementArrows.length > 0 && isMinimalAnalyzeBoardPrompt(clean)) {
    const arrowsSummary = movementArrows
      .slice(0, 6)
      .map((a) => `(${a.x1},${a.y1})→(${a.x2},${a.y2}) [${a.tipo}]`)
      .join(', ');
    const minimalPrefix = clean ? `Indicación breve del entrenador: "${clean}". ` : '';
    const noMarkersClause = boardHasConesOrPlates
      ? ''
      : ' El dibujo original NO tiene conos ni platos en cancha: mantén materialesEnCancha vacío ([]) y NO agregues conos ni platos.';
    return `${minimalPrefix}Analiza fielmente el dibujo actual de mi pizarra (${players.length} jugadores y ${movementArrows.length} flechas de desmarque/movimiento: ${arrowsSummary}). En el Escenario 1, ANIMA el desplazamiento real y progresivo de esos jugadores en múltiples fotogramas siguiendo EXACTAMENTE las flechas de desmarque/movimiento trazadas en el tablero (desde cada origen hasta su destino), conservando los mismos jugadores y tipo de cancha. PROHIBIDO reemplazar los desmarques dibujados por conos nuevos, platos o circuitos estáticos inventados.${noMarkersClause} En el Escenario 2 propón una variante progresiva coherente a partir de esos mismos desmarques.`;
  }

  if (!clean) {
    if (snapshot && !boardHasConesOrPlates) {
      return 'Digitaliza y ordena este boceto táctico de mi pizarra actual respetando exactamente los jugadores, flechas y zonas dibujadas (sin agregar conos ni platos que no existan en el lienzo) y propón una variante progresiva.';
    }
    return 'Digitaliza y ordena este boceto táctico de mi pizarra actual y propón una variante progresiva.';
  }

  return clean;
}

export function resolveAnalyzeBoardEquipmentFilter(input: {
  snapshot?: CompactBoardSnapshot | null;
  allowedEquipmentTypes?: ReadonlyArray<EquipmentType>;
  materialesDisponibles?: string;
  userPrompt?: string;
}): {
  allowedEquipmentTypes?: EquipmentType[];
  materialesDisponibles?: string;
  suppressedUnplacedMarkers: boolean;
} {
  const { snapshot, allowedEquipmentTypes, materialesDisponibles, userPrompt } = input;
  if (!snapshot) {
    return {
      allowedEquipmentTypes: allowedEquipmentTypes ? [...allowedEquipmentTypes] : undefined,
      materialesDisponibles,
      suppressedUnplacedMarkers: false,
    };
  }

  const cleanPrompt = typeof userPrompt === 'string' ? userPrompt.trim() : '';
  const boardEqTypes = new Set<EquipmentType>(
    (snapshot.materialesEnCancha ?? []).map((m) => m.tipo)
  );
  const boardHasConesOrPlates = boardEqTypes.has('cono') || boardEqTypes.has('plato');
  const promptForbidsConesOrPlates =
    /\b(?:prohibido\b[^.\n]{0,90}\b(?:conos?|platos?)|sin\s+(?:agregar\s+)?(?:conos?|platos?)|no\s+(?:tiene|agregues?|agregar|poner|usar|incluir)\s+(?:conos?|platos?))\b/i.test(
      cleanPrompt
    );
  const promptRequestsConesOrPlates =
    !promptForbidsConesOrPlates &&
    /\b(?:conos?|platos?|setas?|chinos?|tortuguitas?|circuito\s+de\s+conos?|delimitar\s+con\s+(?:conos?|platos?))\b/i.test(
      cleanPrompt
    );

  if (boardHasConesOrPlates || promptRequestsConesOrPlates) {
    return {
      allowedEquipmentTypes: allowedEquipmentTypes ? [...allowedEquipmentTypes] : undefined,
      materialesDisponibles,
      suppressedUnplacedMarkers: false,
    };
  }

  const isMinimal = isMinimalAnalyzeBoardPrompt(cleanPrompt) || promptForbidsConesOrPlates;
  const filteredAllowed: EquipmentType[] | undefined =
    allowedEquipmentTypes !== undefined
      ? isMinimal && boardEqTypes.size === 0
        ? allowedEquipmentTypes.filter((t) => t === 'pelota')
        : allowedEquipmentTypes.filter((t) => t !== 'cono' && t !== 'plato')
      : undefined;

  let filteredMaterials = materialesDisponibles;
  if (typeof materialesDisponibles === 'string' && materialesDisponibles.trim()) {
    const keptLabels = materialesDisponibles
      .split(',')
      .map((s) => s.trim())
      .filter((label) => {
        if (!label) return false;
        const lower = label.toLowerCase();
        if (isMinimal && boardEqTypes.size === 0) {
          return /pelota|bal[oó]n/.test(lower);
        }
        return !/cono|plato|seta|chino|tortuguita/.test(lower);
      });
    filteredMaterials =
      keptLabels.length > 0
        ? keptLabels.join(', ')
        : 'Ninguno (respetar dibujo original sin conos ni platos)';
  }

  return {
    allowedEquipmentTypes: filteredAllowed,
    materialesDisponibles: filteredMaterials,
    suppressedUnplacedMarkers: true,
  };
}

export interface ResolveBaseBoardSnapshotParams {
  analyzeBoard: boolean;
  isEditingActiveVariant: boolean;
  currentBoardState?: BoardState;
  activeVariantAnchorBoard?: BoardState | null;
  cleanPrompt: string;
  fallbackPitchMode: PitchMode;
  fallbackIsPitchFlipped: boolean;
  fallbackTeamAppearance: TeamAppearance;
}

export function resolveBaseBoardSnapshotForAiRequest(
  params: ResolveBaseBoardSnapshotParams
): CompactBoardSnapshot | null {
  if (params.analyzeBoard) {
    const liveBoard: BoardState = params.currentBoardState ?? {
      pitchMode: params.fallbackPitchMode,
      isPitchFlipped: params.fallbackIsPitchFlipped,
      showThirdsZones: false,
      showPlayerNames: false,
      boardMode: 'static',
      equipment: [],
      frames: [
        {
          id: 'frame-1',
          paso: 1,
          jugadores: [],
          pelotas: [],
          flechas: [],
          zonas: [],
        },
      ],
      activeFrameIndex: 0,
      teamAppearance: params.fallbackTeamAppearance,
    };

    return params.isEditingActiveVariant
      ? buildCompactBoardSnapshot(liveBoard)
      : buildCompactBoardSnapshot(liveBoard, { activeFrameOnly: true });
  }

  if (params.isEditingActiveVariant && params.currentBoardState) {
    return buildCompactBoardSnapshot(params.currentBoardState);
  }

  if (params.activeVariantAnchorBoard) {
    return buildCompactBoardSnapshot(params.activeVariantAnchorBoard);
  }

  if (
    params.currentBoardState &&
    (params.currentBoardState.equipment.length > 0 ||
      params.currentBoardState.frames.some((f) => f.jugadores.length > 0)) &&
    (isIncrementalEditPrompt(params.cleanPrompt) || /mantener|base/i.test(params.cleanPrompt))
  ) {
    return buildCompactBoardSnapshot(params.currentBoardState);
  }

  return null;
}

export interface CoachAiPromptInput {
  prompt: string;
  modalidad?: string;
  cantidadJugadores?: string;
  espacio?: string;
  objetivoTactico?: string;
  lineasTrabajo?: string;
  materialesDisponibles?: string;
  coachMethodologyRules?: string;
  allowedEquipmentTypes?: EquipmentType[];
  pitchModeActual?: PitchMode;
  isPitchFlipped?: boolean;
  baseBoardSnapshot?: CompactBoardSnapshot | null;
  goalSide?: 'right' | 'left';
  uploadedImage?: { base64: string; mimeType: string } | null;
  uploadedVideo?: { base64: string; mimeType: string; fileName?: string } | null;
  uploadedVideoFrames?: UploadedVideoFrame[] | null;
  videoTimelineMeta?: VideoTimelineMeta | null;
  boardCapture?: { base64: string; mimeType: string } | null;
  onRetry?: (attempt: number, maxAttempts: number, delayMs: number) => void;
}

function createCombinedAbortSignal(externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => {
    controller.abort(new Error('Tiempo de espera agotado (55s). Intenta nuevamente.'));
  }, REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function sleepWithAbort(delayMs: number, externalSignal?: AbortSignal): Promise<void> {
  if (externalSignal?.aborted) {
    return Promise.reject(
      externalSignal.reason instanceof Error
        ? externalSignal.reason
        : new Error('Solicitud cancelada por el usuario.')
    );
  }
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      externalSignal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);

    const onAbort = () => {
      window.clearTimeout(timer);
      reject(
        externalSignal?.reason instanceof Error
          ? externalSignal.reason
          : new Error('Solicitud cancelada por el usuario.')
      );
    };

    externalSignal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(err: unknown, externalSignal?: AbortSignal): boolean {
  if (externalSignal?.aborted) return true;
  const maybe = err as { name?: string; message?: string } | null;
  const msg = maybe?.message || '';
  return maybe?.name === 'AbortError' || /abort|cancel|tiempo de espera/i.test(msg);
}

function isRetryableError(err: unknown, externalSignal?: AbortSignal): boolean {
  if (err instanceof QuotaExceededError) return false;
  if (err instanceof HttpRequestError) {
    if (err.status === 400 || err.status === 401 || err.status === 403 || err.status === 413) {
      return false;
    }
    return err.status === 429 || err.status >= 500;
  }
  if (isAbortError(err, externalSignal)) {
    if (externalSignal?.aborted) return false;
    const msg = (err as { message?: string } | null)?.message || '';
    return /tiempo de espera/i.test(msg);
  }
  const msg = (err as { message?: string } | null)?.message || '';
  return /failed to fetch|networkerror|network|econnreset|etimedout|503|429/i.test(msg);
}

function computeRetryDelayMs(attemptIndex: number): number {
  const exp = BASE_RETRY_DELAY_MS * Math.pow(2, attemptIndex);
  const jitter = Math.random() * 450;
  return Math.min(MAX_RETRY_DELAY_MS, Math.round(exp + jitter));
}

async function withExponentialRetry<T>(
  maxAttempts: number,
  externalSignal: AbortSignal | undefined,
  fn: (attemptSignal: AbortSignal) => Promise<T>,
  onRetry?: (attempt: number, maxAttempts: number, delayMs: number) => void
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (externalSignal?.aborted) {
      throw externalSignal.reason instanceof Error
        ? externalSignal.reason
        : new Error('Solicitud cancelada por el usuario.');
    }

    const { signal, cleanup } = createCombinedAbortSignal(externalSignal);
    try {
      return await fn(signal);
    } catch (err) {
      lastError = err;
      const hasMoreAttempts = attempt < maxAttempts - 1;
      if (!hasMoreAttempts || !isRetryableError(err, externalSignal)) {
        throw err;
      }

      const delayMs = computeRetryDelayMs(attempt);
      onRetry?.(attempt + 2, maxAttempts, delayMs);
      await sleepWithAbort(delayMs, externalSignal);
    } finally {
      cleanup();
    }
  }

  throw lastError;
}

const VALID_PITCH_MODES = new Set<PitchMode>([
  'f11',
  'f11_carriles',
  'f9',
  'f9_carriles',
  'media',
  'media_carriles',
  'area',
  'liso',
  'liso_pasillos_h',
  'liso_pasillos_v',
]);
const VALID_EQUIPMENT_TYPES = new Set<EquipmentType>([
  'pelota',
  'cono',
  'plato',
  'valla',
  'escalera',
  'arco',
  'estaca',
]);
const VALID_NON_BALL_EQUIPMENT_TYPES = new Set<Exclude<EquipmentType, 'pelota'>>([
  'cono',
  'plato',
  'valla',
  'escalera',
  'arco',
  'estaca',
]);
const VALID_ARROW_TYPES = new Set<ArrowStyleType>([
  'pase',
  'movimiento',
  'linea_continua',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
]);

function sanitizeGeminiZones(rawZones: unknown): GeminiZone[] {
  if (!Array.isArray(rawZones)) return [];
  const candidates = rawZones
    .filter((z): z is Record<string, unknown> => Boolean(z && typeof z === 'object'))
    .map((z, idx) => ({
      id: `gz-${idx}`,
      forma:
        z.forma === 'ellipse' || z.forma === 'polygon' || z.forma === 'triangle'
          ? (z.forma as 'ellipse' | 'polygon' | 'triangle')
          : ('rect' as const),
      x: clampNormX(Number(z.x), 0),
      y: clampNormY(Number(z.y), 0),
      width: clampNormSize(Number(z.width)),
      height: clampNormSize(Number(z.height)),
      points: Array.isArray(z.points)
        ? z.points
            .filter(
              (pt): pt is { x: number; y: number } =>
                Boolean(
                  pt &&
                    typeof pt === 'object' &&
                    typeof (pt as { x?: unknown }).x === 'number' &&
                    typeof (pt as { y?: unknown }).y === 'number'
                )
            )
            .map((pt) => ({ x: clampNormX(pt.x), y: clampNormY(pt.y) }))
        : undefined,
      color: sanitizeSafeColor(typeof z.color === 'string' ? z.color : undefined, '#facc15'),
      fillOpacity:
        typeof z.fillOpacity === 'number' && Number.isFinite(z.fillOpacity)
          ? Math.max(0.05, Math.min(0.85, z.fillOpacity))
          : 0.24,
    }));

  return sanitizeZones(candidates).map((z) => ({
    forma: z.forma,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    ...(z.points ? { points: z.points } : {}),
    color: z.strokeColor || z.color,
    fillOpacity: z.fillOpacity,
  }));
}

function sanitizeVideoInventory(raw: unknown): GeminiVideoInventory | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const obj = raw as {
    teamACount?: unknown;
    teamBCount?: unknown;
    initialAssets?: unknown;
    sequentialActions?: unknown;
  };
  const teamACount =
    typeof obj.teamACount === 'number' && Number.isFinite(obj.teamACount)
      ? Math.max(0, Math.min(22, Math.round(obj.teamACount)))
      : 0;
  const teamBCount =
    typeof obj.teamBCount === 'number' && Number.isFinite(obj.teamBCount)
      ? Math.max(0, Math.min(22, Math.round(obj.teamBCount)))
      : 0;

  const initialAssets: GeminiVideoInventoryAsset[] = Array.isArray(obj.initialAssets)
    ? obj.initialAssets
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object')
        )
        .slice(0, 60)
        .map((item) => {
          const note = sanitizeText(typeof item.note === 'string' ? item.note : undefined, 80);
          return {
            kind:
              sanitizeText(typeof item.kind === 'string' ? item.kind : undefined, 32) ||
              'asset',
            x: clampNormX(Number(item.x)),
            y: clampNormY(Number(item.y)),
            ...(note ? { note } : {}),
          };
        })
    : [];

  const sequentialActions = Array.isArray(obj.sequentialActions)
    ? sanitizeTextList(obj.sequentialActions, 180, 30)
    : [];

  return {
    teamACount,
    teamBCount,
    initialAssets,
    sequentialActions,
  };
}

const DEFAULT_JOKER_TEXT_COLOR = '#0F172A';

function isJokerLikePlayer(j: {
  id?: string;
  equipo?: string;
  nombre?: string;
  sigla?: string;
}): boolean {
  const rawTeam = String(j.equipo ?? '').trim().toLowerCase();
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
  const rawSigla = String(j.sigla ?? '').trim();
  if (/^c[1-8]$/i.test(rawSigla)) return true;
  const rawName = String(j.nombre ?? '').trim().toLowerCase();
  if (/\b(?:comodin|comodín|joker)\b/.test(rawName)) return true;
  const rawId = String(j.id ?? '').trim().toLowerCase();
  if (/^(?:neutral-c|comodin|joker)[-_]?[1-8]$|^c[1-8]$/.test(rawId)) return true;
  return false;
}

function clampControlCoord(val: unknown): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Number(Math.max(0, Math.min(100, val)).toFixed(2));
}

function buildBaseInheritanceFromScenario(
  base: GeminiScenario
): GeminiScenarioBaseInheritance {
  return {
    jugadores: (base.fotogramas[0]?.jugadores || []).map((p) => ({ ...p })),
    materialesEnCancha: (base.materialesEnCancha || []).map((m) => ({ ...m })),
    ...(base.zonasEnCancha && base.zonasEnCancha.length > 0
      ? {
          zonasEnCancha: base.zonasEnCancha.map((z) => ({
            ...z,
            ...(z.points ? { points: z.points.map((pt) => ({ ...pt })) } : {}),
          })),
        }
      : {}),
  };
}

function snapshotToBaseScenario(snapshot: CompactBoardSnapshot): GeminiScenario {
  const mapZone = (z: CompactBoardSnapshotZone): GeminiZone => ({
    forma: z.forma,
    x: z.x,
    y: z.y,
    width: z.width,
    height: z.height,
    ...(z.points && z.points.length >= 3
      ? { points: z.points.map((pt) => ({ x: pt.x, y: pt.y })) }
      : {}),
    color: z.color,
    ...(z.fillOpacity !== undefined ? { fillOpacity: z.fillOpacity } : {}),
  });

  const activeZones = Array.isArray(snapshot.zonasEnCancha)
    ? snapshot.zonasEnCancha.map(mapZone)
    : [];

  return {
    nombre: 'Base',
    descripcion: 'Estado base del lienzo',
    tipoCancha: snapshot.tipoCancha ?? snapshot.pitchMode,
    dividirEnTercios: snapshot.showThirdsZones,
    ...(activeZones.length > 0 ? { zonasEnCancha: activeZones } : {}),
    materialesEnCancha: snapshot.materialesEnCancha.map((m) => ({ ...m })),
    fotogramas: snapshot.fotogramas.map((fg) => ({
      paso: fg.paso,
      jugadores: fg.jugadores.map((j) => ({
        ...j,
        ...(j.equipo === 'neutral' && !j.sigla
          ? { sigla: `C${Math.max(1, Math.min(8, j.dorsal))}` }
          : {}),
      })),
      pelotas: fg.pelotas.map((b) => ({ ...b })),
      flechas: fg.flechas.map((a) => {
        const tipo: ArrowStyleType = normalizeSnapshotArrowType(a.tipo);
        const cx = sanitizeOptionalCoord0To100(a.cx);
        const cy = sanitizeOptionalCoord0To100(a.cy);
        return {
          tipo,
          x1: sanitizeCoord0To100(a.x1),
          y1: sanitizeCoord0To100(a.y1),
          x2: sanitizeCoord0To100(a.x2),
          y2: sanitizeCoord0To100(a.y2),
          ...(cx !== undefined ? { cx } : {}),
          ...(cy !== undefined ? { cy } : {}),
          color: a.color,
        };
      }),
      ...(fg.zonas && fg.zonas.length > 0 ? { zonas: fg.zonas.map(mapZone) } : {}),
      ...(fg.textos && fg.textos.length > 0
        ? { textos: fg.textos.map((t) => ({ ...t })) }
        : {}),
    })),
  };
}

export function sanitizeExerciseResponse(
  raw: GeminiExerciseResponse,
  allowedEquipmentTypes?: EquipmentType[],
  context?: {
    prompt?: string;
    baseBoardSnapshot?: CompactBoardSnapshot | null;
    hasVisualInput?: boolean;
  }
): GeminiExerciseResponse {
  const met = raw.metodologia || ({} as GeminiExerciseResponse['metodologia']);
  const allowedSet =
    allowedEquipmentTypes !== undefined ? new Set<EquipmentType>(allowedEquipmentTypes) : null;
  const ballsAllowed = allowedSet === null || allowedSet.has('pelota');
  const videoInventory = sanitizeVideoInventory(raw.videoInventory);
  const modelUsed = sanitizeText(raw.modelUsed, 64);

  const sanitizedScenarios: GeminiScenario[] = (
    Array.isArray(raw.escenarios) ? raw.escenarios : []
  ).map((esc, sIdx) => ({
      nombre: sanitizeText(esc.nombre, 180) || `Escenario ${sIdx + 1}`,
      descripcion: sanitizeMultilineText(esc.descripcion, 800),
      tipoCancha: VALID_PITCH_MODES.has(esc.tipoCancha) ? esc.tipoCancha : 'f11',
      ...(esc.dividirEnTercios ? { dividirEnTercios: true } : {}),
      ...(allowedEquipmentTypes !== undefined
        ? { allowedEquipmentTypes: [...allowedEquipmentTypes] }
        : {}),
      zonasEnCancha: sanitizeGeminiZones(esc.zonasEnCancha),
      materialesEnCancha: (Array.isArray(esc.materialesEnCancha) ? esc.materialesEnCancha : [])
        .filter((m) => {
          if (!m || !VALID_EQUIPMENT_TYPES.has(m.tipo) || m.tipo === 'pelota') {
            return false;
          }
          return allowedSet === null || allowedSet.has(m.tipo);
        })
        .map((m) => {
          const x = clampNormX(m.x);
          const y = clampNormY(m.y);
          const rotation =
            m.tipo === 'arco'
              ? normalizeMovableGoalRotation(
                  x,
                  y,
                  typeof m.rotation === 'number' && Number.isFinite(m.rotation)
                    ? m.rotation
                    : undefined
                )
              : typeof m.rotation === 'number' && Number.isFinite(m.rotation)
                ? ((m.rotation % 360) + 360) % 360
                : undefined;
          return {
            tipo: m.tipo,
            x,
            y,
            color: sanitizeSafeColor(m.color, '#f97316'),
            ...(rotation !== undefined ? { rotation } : {}),
            ...(typeof m.scale === 'number' && Number.isFinite(m.scale)
              ? { scale: Math.max(0.5, Math.min(2.2, Number(m.scale.toFixed(2)))) }
              : {}),
          };
        }),
      fotogramas: (Array.isArray(esc.fotogramas) ? esc.fotogramas : []).slice(0, 30).map((fg, idx) => {
        const frameZones = sanitizeGeminiZones(fg.zonas);
        const scenarioZones = sanitizeGeminiZones(esc.zonasEnCancha);
        const hasYellowInFrame = (Array.isArray(fg.jugadores) ? fg.jugadores : []).some((jp) => {
          const t = String(jp.equipo ?? '').trim().toLowerCase();
          const c = String(jp.customColor ?? '').trim().toLowerCase();
          return t === 'c' || t.startsWith('amarill') || c === '#eab308' || c === '#facc15';
        });
        const frameDefaultJokerColor = resolveContrastingJokerColor(
          null,
          hasYellowInFrame ? [{ equipo: 'C' }] : []
        );
        let neutralCounter = 0;
        const rawFramePlayers = (Array.isArray(fg.jugadores) ? fg.jugadores : []).map((j, jIdx) => {
          const rawTeam = String(j.equipo ?? 'A').trim().toLowerCase();
          const team: PitchTeamId = isJokerLikePlayer(j)
            ? 'neutral'
            : rawTeam === 'b' || rawTeam.startsWith('roj')
              ? 'B'
              : rawTeam === 'c' || rawTeam.startsWith('amarill')
                ? 'C'
                : rawTeam === 'd' || rawTeam.startsWith('violet') || rawTeam.startsWith('morad')
                  ? 'D'
                  : 'A';
          const parsedDorsal =
            typeof j.dorsal === 'number' && Number.isFinite(j.dorsal)
              ? j.dorsal
              : Number.isFinite(Number(j.dorsal))
                ? Number(j.dorsal)
                : jIdx + 1;

          if (team === 'neutral') {
            neutralCounter += 1;
            const jokerIndex = Math.max(1, Math.min(8, neutralCounter));
            const jokerColor =
              typeof j.customColor === 'string' && j.customColor.trim()
                ? sanitizeSafeColor(j.customColor, frameDefaultJokerColor)
                : frameDefaultJokerColor;
            const jokerTextColor =
              typeof j.customTextColor === 'string' && j.customTextColor.trim()
                ? sanitizeSafeColor(j.customTextColor, DEFAULT_JOKER_TEXT_COLOR)
                : DEFAULT_JOKER_TEXT_COLOR;
            return {
              id: `neutral-c${jokerIndex}`,
              dorsal: jokerIndex,
              sigla: `C${jokerIndex}`,
              nombre: `Comodín ${jokerIndex}`,
              equipo: 'neutral' as PitchTeamId,
              customColor: jokerColor,
              customTextColor: jokerTextColor,
              x: clampNormX(j.x),
              y: clampNormY(j.y),
            };
          }

          const dorsal = Math.max(1, Math.round(parsedDorsal));
          const nombre =
            team === 'A' || team === 'B'
              ? sanitizeAiPlayerName(j.nombre, team, dorsal)
              : `Equipo ${team} ${dorsal}`;
          return {
            id: sanitizeText(j.id, 40) || `${team}${dorsal}-${jIdx}`,
            dorsal,
            nombre,
            equipo: team,
            ...(typeof j.customColor === 'string' && j.customColor.trim()
              ? { customColor: sanitizeSafeColor(j.customColor, '#2563EB') }
              : {}),
            ...(typeof j.customTextColor === 'string' && j.customTextColor.trim()
              ? { customTextColor: sanitizeSafeColor(j.customTextColor, '#FFFFFF') }
              : {}),
            ...(typeof j.sigla === 'string' && j.sigla.trim()
              ? { sigla: sanitizeText(j.sigla, 6) }
              : {}),
            ...(typeof j.posicion === 'string' && j.posicion.trim()
              ? { posicion: sanitizeText(j.posicion, 12) }
              : {}),
            ...(j.isGK ? { isGK: true } : {}),
            x: clampNormX(j.x),
            y: clampNormY(j.y),
          };
        });
        const jugadores = resolveFramePlayerCollisions(
          rawFramePlayers,
          frameZones.length > 0 ? frameZones : scenarioZones,
          MIN_PLAYER_SEPARATION
        );

        return {
          paso: typeof fg.paso === 'number' && Number.isFinite(fg.paso) ? fg.paso : idx + 1,
          ...(typeof fg.timestampSec === 'number' &&
          Number.isFinite(fg.timestampSec) &&
          fg.timestampSec >= 0
            ? { timestampSec: Number(fg.timestampSec.toFixed(2)) }
            : {}),
          ...(typeof fg.duracionMs === 'number' &&
          Number.isFinite(fg.duracionMs) &&
          fg.duracionMs > 0
            ? { duracionMs: Math.round(Math.max(400, Math.min(3200, fg.duracionMs))) }
            : {}),
          jugadores,
          pelotas: ballsAllowed
            ? (Array.isArray(fg.pelotas) ? fg.pelotas : []).map((b) => ({
                x: clampNormX(b.x),
                y: clampNormY(b.y),
              }))
            : [],
          flechas: (Array.isArray(fg.flechas) ? fg.flechas : []).map((a) => {
            const rawTipo =
              typeof a?.tipo === 'string' ? (a.tipo.trim() as ArrowStyleType) : 'pase';
            const tipo: ArrowStyleType = VALID_ARROW_TYPES.has(rawTipo) ? rawTipo : 'pase';
            const cx = clampControlCoord(a?.cx);
            const cy = clampControlCoord(a?.cy);
            const defaultColor =
              tipo === 'movimiento' || tipo === 'zigzag' ? '#facc15' : '#ffffff';
            return {
              tipo,
              x1: clampNormX(a.x1),
              y1: clampNormY(a.y1),
              x2: clampNormX(a.x2),
              y2: clampNormY(a.y2),
              ...(cx !== undefined ? { cx } : {}),
              ...(cy !== undefined ? { cy } : {}),
              color: sanitizeSafeColor(a.color, defaultColor),
            };
          }),
          zonas: frameZones,
          textos: (Array.isArray(fg.textos) ? fg.textos : [])
            .map((t) => ({
              text: sanitizeText(t?.text, 80),
              x: clampNormX(t?.x),
              y: clampNormY(t?.y),
              color: sanitizeSafeColor(t?.color, '#ffffff'),
              fontSize:
                typeof t?.fontSize === 'number' && Number.isFinite(t.fontSize)
                  ? Math.round(Math.max(10, Math.min(28, t.fontSize)))
                  : 14,
            }))
            .filter((t) => t.text.length > 0),
        };
      }),
    }));

  const snapshotBase = context?.baseBoardSnapshot
    ? snapshotToBaseScenario(context.baseBoardSnapshot)
    : null;
  const snapshotHasBaseEntities = Boolean(
    snapshotBase &&
      ((snapshotBase.materialesEnCancha && snapshotBase.materialesEnCancha.length > 0) ||
        (snapshotBase.zonasEnCancha && snapshotBase.zonasEnCancha.length > 0) ||
        snapshotBase.fotogramas.some(
          (fg) =>
            fg.jugadores.length > 0 ||
            fg.pelotas.length > 0 ||
            fg.flechas.length > 0 ||
            (fg.zonas && fg.zonas.length > 0)
        ))
  );
  const cleanBasePrompt =
    typeof context?.prompt === 'string' && context.prompt.trim()
      ? context.prompt.trim()
      : undefined;

  const inheritedScenarios: GeminiScenario[] = sanitizedScenarios.map((esc, idx) => {
    if (snapshotBase && snapshotHasBaseEntities) {
      const inherited = enforceAdditiveScenarioInheritance(snapshotBase, esc, cleanBasePrompt);
      return {
        ...inherited,
        ...(cleanBasePrompt ? { basePrompt: cleanBasePrompt } : {}),
        baseInheritance: buildBaseInheritanceFromScenario(snapshotBase),
      };
    }
    if (idx >= 1 && sanitizedScenarios[0]) {
      const baseScen = sanitizedScenarios[0];
      const variantPrompt = `${esc.nombre || ''} ${esc.descripcion || ''}`.trim();
      const inherited = enforceAdditiveScenarioInheritance(baseScen, esc, variantPrompt);
      return {
        ...inherited,
        ...(cleanBasePrompt ? { basePrompt: cleanBasePrompt } : {}),
        baseInheritance: buildBaseInheritanceFromScenario(baseScen),
      };
    }
    if (idx === 0 && context?.hasVisualInput) {
      return {
        ...esc,
        basePrompt: cleanBasePrompt ? `__VISION_SOURCE__ ${cleanBasePrompt}` : '__VISION_SOURCE__',
      };
    }
    return esc;
  });

  return {
    titulo: sanitizeText(raw.titulo, 120) || 'Ejercicio Táctico',
    ...(videoInventory ? { videoInventory } : {}),
    ...(modelUsed ? { modelUsed } : {}),
    ...(typeof raw.usedFallback === 'boolean' ? { usedFallback: raw.usedFallback } : {}),
    metodologia: {
      objetivoPrincipal:
        sanitizeMultilineText(met.objetivoPrincipal, 600) || 'Trabajo técnico-táctico en campo.',
      organizacion:
        sanitizeMultilineText(met.organizacion, 800) || 'Distribución según diagrama.',
      materiales: sanitizeTextList(met.materiales, 120, 30),
      reglasDeProvocacion: sanitizeTextList(met.reglasDeProvocacion, 240, 30),
      consignasClaves: sanitizeTextList(met.consignasClaves, 240, 30),
      duracionSugerida: sanitizeText(met.duracionSugerida, 80) || '2 x 10 min',
    },
    escenarios: inheritedScenarios,
  };
}

export function buildAiGeneratePayload(
  input: CoachAiPromptInput
): Record<string, unknown> {
  const cleanRules = sanitizeMultilineText(input.coachMethodologyRules, 2900);
  const isAnalyzeBoardRun = Boolean(input.boardCapture) && Boolean(input.baseBoardSnapshot);
  const resolvedPromptInput = isAnalyzeBoardRun
    ? isMinimalAnalyzeBoardPrompt(input.prompt)
      ? buildAnalyzeBoardDefaultPrompt(input.baseBoardSnapshot, input.prompt)
      : input.prompt
    : input.prompt;

  const analyzeEquipFilter = isAnalyzeBoardRun
    ? resolveAnalyzeBoardEquipmentFilter({
        snapshot: input.baseBoardSnapshot,
        allowedEquipmentTypes: input.allowedEquipmentTypes,
        materialesDisponibles: input.materialesDisponibles,
        userPrompt: resolvedPromptInput,
      })
    : {
        allowedEquipmentTypes: input.allowedEquipmentTypes,
        materialesDisponibles: input.materialesDisponibles,
        suppressedUnplacedMarkers: false,
      };

  const forbidsJokers =
    /\b(?:sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ning[uú]n\s+comod[ií]n|no\s+(?:usar|poner|colocar)\s+comodines?)\b/i.test(
      resolvedPromptInput
    );
  const mentionsJokers =
    !forbidsJokers &&
    /\b(?:comodin(?:es)?|comodín|apoyos?\s+neutral(?:es)?|jokers?)\b/i.test(resolvedPromptInput);
  let promptWithConstraints = forbidsJokers
    ? `${resolvedPromptInput}\n\n[RESTRICCIÓN COMODINES]: El entrenador pidió explícitamente SIN COMODINES (0 comodines). PROHIBIDO crear jugadores con equipo="neutral" o sigla C1..C8.`
    : mentionsJokers
      ? `${resolvedPromptInput}\n\n[ESQUEMA CANÓNICO COMODINES]: Representa cada comodín o apoyo neutral exactamente con equipo="neutral", id="neutral-c1".."neutral-c8", dorsal=1..8, sigla="C1".."C8", nombre="Comodín 1".."Comodín 8", customColor="#fb923c" (salvo otro color pedido explícitamente) y customTextColor="#0F172A".`
      : resolvedPromptInput;

  if (isAnalyzeBoardRun && input.baseBoardSnapshot) {
    const activeFrame = getActiveSnapshotFrame(input.baseBoardSnapshot);
    const hasPlayersAndMovementArrows = Boolean(
      activeFrame &&
        activeFrame.jugadores.length > 0 &&
        activeFrame.flechas.some((a) => MOVEMENT_ARROW_TYPES.has(a.tipo))
    );
    if (
      hasPlayersAndMovementArrows &&
      !/\[FIDELIDAD DIBUJO \/ DESMARQUES\]/i.test(promptWithConstraints)
    ) {
      promptWithConstraints +=
        '\n\n[FIDELIDAD DIBUJO / DESMARQUES]: Anima los desplazamientos reales de los jugadores dibujados siguiendo exactamente las flechas de desmarque/movimiento del lienzo. PROHIBIDO sustituir esas trayectorias por conos nuevos o circuitos estáticos inventados.';
    }
  }

  if (/\brect[aá]ngul/i.test(resolvedPromptInput)) {
    promptWithConstraints +=
      '\n\n[FIDELIDAD RECTÁNGULO]: El entrenador pidió explícitamente un RECTÁNGULO: usa proporción rectangular clara (ancho ≈ 1.6x alto, nunca cuadrado 1:1).';
  }
  if (/(?<!\d)[2-6]\s*[x×]\s*[2-6](?!\d)|\bgrilla\b|\bcuadr[ií]cula\b/i.test(resolvedPromptInput)) {
    promptWithConstraints +=
      '\n\n[FIDELIDAD GRILLA NxM]: Respeta exactamente las N×M sub-zonas solicitadas y la cantidad de jugadores pedida por celda/zona sin colapsar en un único rondo.';
  }
  if (requiresFinishingShot(resolvedPromptInput)) {
    promptWithConstraints +=
      '\n\n[FINALIZACIÓN AL ARCO]: El entrenador pidió explícitamente finalización/disparo al arco. El último paso DEBE terminar con un vector del balón (flecha de pase/remate) cruzando la línea de gol hacia dentro de la boca del arco, nunca frenado delante del defensor ni en sentido contrario.';
  }
  return {
    prompt: promptWithConstraints,
    modalidad: input.modalidad,
    cantidadJugadores: input.cantidadJugadores,
    espacio: input.espacio,
    objetivoTactico: input.objetivoTactico,
    lineasTrabajo: input.lineasTrabajo,
    materialesDisponibles: analyzeEquipFilter.materialesDisponibles,
    ...(cleanRules ? { coachMethodologyRules: cleanRules } : {}),
    ...(analyzeEquipFilter.allowedEquipmentTypes !== undefined
      ? { allowedEquipmentTypes: analyzeEquipFilter.allowedEquipmentTypes }
      : {}),
    pitchModeActual: input.pitchModeActual,
    isPitchFlipped: Boolean(input.isPitchFlipped),
    ...(input.baseBoardSnapshot ? { baseBoardSnapshot: input.baseBoardSnapshot } : {}),
    goalSide: input.goalSide,
    uploadedImage: input.uploadedImage ?? null,
    uploadedVideo: input.uploadedVideo ?? null,
    uploadedVideoFrames: input.uploadedVideoFrames ?? null,
    videoTimelineMeta: input.videoTimelineMeta ?? null,
    boardCapture: input.boardCapture ?? null,
  };
}

export async function generateTacticalExercise(
  idToken: string,
  input: CoachAiPromptInput,
  externalSignal?: AbortSignal
): Promise<GeminiExerciseResponse> {
  const cleanToken = idToken.trim();
  if (!cleanToken) {
    throw new Error('Debes iniciar sesión para consultar al Asistente IA.');
  }

  const payload = buildAiGeneratePayload(input);

  try {
    const exercise = await withExponentialRetry(
      MAX_GENERATE_ATTEMPTS,
      externalSignal,
      async (signal) => {
        const response = await fetch(AI_PROXY_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cleanToken}`,
          },
          body: JSON.stringify(payload),
          signal,
        });

        let bodyJson: {
          exercise?: GeminiExerciseResponse;
          modelUsed?: string;
          usedFallback?: boolean;
          error?: string;
          code?: string;
          feature?: string;
        } | null = null;

        try {
          bodyJson = (await response.json()) as {
            exercise?: GeminiExerciseResponse;
            modelUsed?: string;
            usedFallback?: boolean;
            error?: string;
            code?: string;
            feature?: string;
          };
        } catch {
          bodyJson = null;
        }

        if (!response.ok) {
          if (response.status === 403 && bodyJson?.code === 'QUOTA_EXCEEDED') {
            throw new QuotaExceededError(
              'ia',
              bodyJson.error || 'Has alcanzado el límite de ejercicios con IA del Plan Gratis.'
            );
          }
          if (response.status === 413) {
            throw new HttpRequestError(
              413,
              'El archivo adjunto supera el tamaño máximo permitido por el servidor (4.5 MB).',
              'PAYLOAD_TOO_LARGE'
            );
          }
          throw new HttpRequestError(
            response.status,
            bodyJson?.error || `Error del servidor (${response.status}) al consultar IA.`,
            bodyJson?.code
          );
        }

        if (!bodyJson?.exercise) {
          throw new HttpRequestError(502, 'El servidor no devolvió un ejercicio válido.');
        }

        return {
          ...bodyJson.exercise,
          ...(bodyJson.modelUsed && !bodyJson.exercise.modelUsed
            ? { modelUsed: bodyJson.modelUsed }
            : {}),
          ...(typeof bodyJson.usedFallback === 'boolean' &&
          bodyJson.exercise.usedFallback === undefined
            ? { usedFallback: bodyJson.usedFallback }
            : {}),
        };
      },
      input.onRetry
    );

    const effectiveAllowedEquipment = Array.isArray(payload.allowedEquipmentTypes)
      ? (payload.allowedEquipmentTypes as EquipmentType[])
      : input.allowedEquipmentTypes;

    return sanitizeExerciseResponse(exercise, effectiveAllowedEquipment, {
      prompt: typeof payload.prompt === 'string' ? payload.prompt : input.prompt,
      baseBoardSnapshot: input.baseBoardSnapshot,
      hasVisualInput: Boolean(
        input.uploadedImage || input.uploadedVideo || input.uploadedVideoFrames?.length
      ),
    });
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      throw err;
    }
    if (err instanceof Error) {
      throw err;
    }
    const routing = resolveClientAiModel({
      hasImage: Boolean(input.uploadedImage),
      hasVideo: Boolean(input.uploadedVideo || input.uploadedVideoFrames?.length),
      hasBoardCapture: Boolean(input.boardCapture),
      prompt: input.prompt,
    });
    throw new Error(`Error inesperado al consultar ${routing.modelId}.`);
  }
}
