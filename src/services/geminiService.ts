import { QuotaFeatureKey } from '../types/subscription';
import {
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
  PitchTeamId,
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

export interface CompactBoardSnapshot {
  pitchMode: PitchMode;
  isPitchFlipped: boolean;
  showThirdsZones: boolean;
  materialesEnCancha: Array<{
    tipo: Exclude<EquipmentType, 'pelota'>;
    x: number;
    y: number;
    color: string;
    rotation?: number;
  }>;
  fotogramas: Array<{
    paso: number;
    jugadores: Array<{
      id: string;
      dorsal: number;
      nombre: string;
      equipo: PitchTeamId;
      x: number;
      y: number;
    }>;
    pelotas: Array<{ x: number; y: number }>;
    flechas: Array<{
      tipo: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx?: number;
      cy?: number;
      color: string;
    }>;
  }>;
}

export function buildCompactBoardSnapshot(boardState: BoardState): CompactBoardSnapshot {
  return {
    pitchMode: boardState.pitchMode,
    isPitchFlipped: Boolean(boardState.isPitchFlipped),
    showThirdsZones: Boolean(boardState.showThirdsZones),
    materialesEnCancha: boardState.equipment.map((eq) => ({
      tipo: eq.tipo,
      x: eq.x,
      y: eq.y,
      color: eq.color,
      ...(typeof eq.rotation === 'number' ? { rotation: eq.rotation } : {}),
    })),
    fotogramas: boardState.frames.slice(0, 30).map((fg) => ({
      paso: fg.paso,
      jugadores: fg.jugadores.map((j) => ({
        id: j.id,
        dorsal: j.dorsal,
        nombre: j.nombre,
        equipo: j.equipo,
        x: j.x,
        y: j.y,
      })),
      pelotas: fg.pelotas.map((b) => ({ x: b.x, y: b.y })),
      flechas: fg.flechas.map((a) => ({
        tipo: a.tipo,
        x1: a.x1,
        y1: a.y1,
        x2: a.x2,
        y2: a.y2,
        ...(typeof a.cx === 'number' && Number.isFinite(a.cx)
          ? { cx: Number(Math.max(0, Math.min(100, a.cx)).toFixed(2)) }
          : {}),
        ...(typeof a.cy === 'number' && Number.isFinite(a.cy)
          ? { cy: Number(Math.max(0, Math.min(100, a.cy)).toFixed(2)) }
          : {}),
        color: a.color,
      })),
    })),
  };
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
  return {
    nombre: 'Base',
    descripcion: 'Estado base del lienzo',
    tipoCancha: snapshot.pitchMode,
    dividirEnTercios: snapshot.showThirdsZones,
    materialesEnCancha: snapshot.materialesEnCancha.map((m) => ({ ...m })),
    fotogramas: snapshot.fotogramas.map((fg) => ({
      paso: fg.paso,
      jugadores: fg.jugadores.map((j) => ({
        ...j,
        ...(j.equipo === 'neutral' ? { sigla: `C${Math.max(1, Math.min(8, j.dorsal))}` } : {}),
      })),
      pelotas: fg.pelotas.map((b) => ({ ...b })),
      flechas: fg.flechas.map((a) => {
        const rawTipo = typeof a.tipo === 'string' ? (a.tipo.trim() as ArrowStyleType) : 'pase';
        const tipo: ArrowStyleType = VALID_ARROW_TYPES.has(rawTipo) ? rawTipo : 'pase';
        return {
          tipo,
          x1: clampNormX(a.x1),
          y1: clampNormY(a.y1),
          x2: clampNormX(a.x2),
          y2: clampNormY(a.y2),
          ...(clampControlCoord(a.cx) !== undefined ? { cx: clampControlCoord(a.cx) } : {}),
          ...(clampControlCoord(a.cy) !== undefined ? { cy: clampControlCoord(a.cy) } : {}),
          color: a.color,
        };
      }),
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
  const cleanBasePrompt =
    typeof context?.prompt === 'string' && context.prompt.trim()
      ? context.prompt.trim()
      : undefined;

  const inheritedScenarios: GeminiScenario[] = sanitizedScenarios.map((esc, idx) => {
    if (snapshotBase) {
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
  const forbidsJokers =
    /\b(?:sin\s+comodines?|0\s+comodines?|cero\s+comodines?|ning[uú]n\s+comod[ií]n|no\s+(?:usar|poner|colocar)\s+comodines?)\b/i.test(
      input.prompt
    );
  const mentionsJokers =
    !forbidsJokers &&
    /\b(?:comodin(?:es)?|comodín|apoyos?\s+neutral(?:es)?|jokers?)\b/i.test(input.prompt);
  let promptWithConstraints = forbidsJokers
    ? `${input.prompt}\n\n[RESTRICCIÓN COMODINES]: El entrenador pidió explícitamente SIN COMODINES (0 comodines). PROHIBIDO crear jugadores con equipo="neutral" o sigla C1..C8.`
    : mentionsJokers
      ? `${input.prompt}\n\n[ESQUEMA CANÓNICO COMODINES]: Representa cada comodín o apoyo neutral exactamente con equipo="neutral", id="neutral-c1".."neutral-c8", dorsal=1..8, sigla="C1".."C8", nombre="Comodín 1".."Comodín 8", customColor="#fb923c" (salvo otro color pedido explícitamente) y customTextColor="#0F172A".`
      : input.prompt;
  if (/\brect[aá]ngul/i.test(input.prompt)) {
    promptWithConstraints +=
      '\n\n[FIDELIDAD RECTÁNGULO]: El entrenador pidió explícitamente un RECTÁNGULO: usa proporción rectangular clara (ancho ≈ 1.6x alto, nunca cuadrado 1:1).';
  }
  if (/(?<!\d)[2-6]\s*[x×]\s*[2-6](?!\d)|\bgrilla\b|\bcuadr[ií]cula\b/i.test(input.prompt)) {
    promptWithConstraints +=
      '\n\n[FIDELIDAD GRILLA NxM]: Respeta exactamente las N×M sub-zonas solicitadas y la cantidad de jugadores pedida por celda/zona sin colapsar en un único rondo.';
  }
  if (requiresFinishingShot(input.prompt)) {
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
    materialesDisponibles: input.materialesDisponibles,
    ...(cleanRules ? { coachMethodologyRules: cleanRules } : {}),
    ...(input.allowedEquipmentTypes !== undefined
      ? { allowedEquipmentTypes: input.allowedEquipmentTypes }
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

    return sanitizeExerciseResponse(exercise, input.allowedEquipmentTypes, {
      prompt: input.prompt,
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
