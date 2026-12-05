import { QuotaFeatureKey } from '../types/subscription';
import {
  EquipmentType,
  GeminiExerciseResponse,
  PitchMode,
  TeamId,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';

export const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';
const AI_PROXY_ENDPOINT = '/api/ai/generate';
const REQUEST_TIMEOUT_MS = 55000;
const MAX_GENERATE_ATTEMPTS = 3;
const BASE_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 8000;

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

export interface CoachAiPromptInput {
  prompt: string;
  modalidad?: string;
  cantidadJugadores?: string;
  espacio?: string;
  objetivoTactico?: string;
  lineasTrabajo?: string;
  materialesDisponibles?: string;
  pitchModeActual?: PitchMode;
  goalSide?: 'right' | 'left';
  uploadedImage?: { base64: string; mimeType: string } | null;
  uploadedVideo?: { base64: string; mimeType: string; fileName?: string } | null;
  uploadedVideoFrames?: UploadedVideoFrame[] | null;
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

const VALID_PITCH_MODES = new Set<PitchMode>(['f11', 'f9', 'media', 'area', 'liso']);
const VALID_EQUIPMENT_TYPES = new Set<EquipmentType>([
  'pelota',
  'cono',
  'plato',
  'valla',
  'escalera',
  'arco',
  'estaca',
]);

function sanitizeExerciseResponse(raw: GeminiExerciseResponse): GeminiExerciseResponse {
  const met = raw.metodologia || ({} as GeminiExerciseResponse['metodologia']);

  return {
    titulo: typeof raw.titulo === 'string' && raw.titulo.trim() ? raw.titulo.trim() : 'Ejercicio Táctico',
    metodologia: {
      objetivoPrincipal: String(met.objetivoPrincipal || 'Trabajo técnico-táctico en campo.'),
      organizacion: String(met.organizacion || 'Distribución según diagrama.'),
      materiales: Array.isArray(met.materiales) ? met.materiales.map(String).filter(Boolean) : [],
      reglasDeProvocacion: Array.isArray(met.reglasDeProvocacion)
        ? met.reglasDeProvocacion.map(String).filter(Boolean)
        : [],
      consignasClaves: Array.isArray(met.consignasClaves)
        ? met.consignasClaves.map(String).filter(Boolean)
        : [],
      duracionSugerida: String(met.duracionSugerida || '2 x 10 min'),
    },
    escenarios: (Array.isArray(raw.escenarios) ? raw.escenarios : []).map((esc, sIdx) => ({
      nombre:
        typeof esc.nombre === 'string' && esc.nombre.trim()
          ? esc.nombre.trim()
          : `Escenario ${sIdx + 1}`,
      descripcion: String(esc.descripcion || ''),
      tipoCancha: VALID_PITCH_MODES.has(esc.tipoCancha) ? esc.tipoCancha : 'f11',
      materialesEnCancha: (Array.isArray(esc.materialesEnCancha) ? esc.materialesEnCancha : []).map(
        (m) => ({
          tipo: VALID_EQUIPMENT_TYPES.has(m.tipo) ? m.tipo : 'cono',
          x: clampNormX(m.x),
          y: clampNormY(m.y),
          color: typeof m.color === 'string' && m.color.trim() ? m.color : '#f97316',
        })
      ),
      fotogramas: (Array.isArray(esc.fotogramas) ? esc.fotogramas : []).map((fg, idx) => ({
        paso: typeof fg.paso === 'number' && Number.isFinite(fg.paso) ? fg.paso : idx + 1,
        jugadores: (Array.isArray(fg.jugadores) ? fg.jugadores : []).map((j, jIdx) => {
          const team: TeamId = j.equipo === 'B' ? 'B' : 'A';
          const dorsal =
            typeof j.dorsal === 'number' && Number.isFinite(j.dorsal) ? j.dorsal : jIdx + 1;
          return {
            id:
              typeof j.id === 'string' && j.id.trim()
                ? j.id.trim()
                : `${team}${dorsal}-${jIdx}`,
            dorsal,
            nombre:
              typeof j.nombre === 'string' && j.nombre.trim() ? j.nombre.trim() : `J${dorsal}`,
            equipo: team,
            x: clampNormX(j.x),
            y: clampNormY(j.y),
          };
        }),
        pelotas: (Array.isArray(fg.pelotas) ? fg.pelotas : []).map((b) => ({
          x: clampNormX(b.x),
          y: clampNormY(b.y),
        })),
        flechas: (Array.isArray(fg.flechas) ? fg.flechas : []).map((a) => ({
          tipo: a.tipo === 'movimiento' ? 'movimiento' : 'pase',
          x1: clampNormX(a.x1),
          y1: clampNormY(a.y1),
          x2: clampNormX(a.x2),
          y2: clampNormY(a.y2),
          color:
            typeof a.color === 'string' && a.color.trim()
              ? a.color
              : a.tipo === 'movimiento'
                ? '#facc15'
                : '#ffffff',
        })),
        textos: (Array.isArray(fg.textos) ? fg.textos : [])
          .filter((t) => typeof t?.text === 'string' && t.text.trim().length > 0)
          .map((t) => ({
            text: t.text.trim().slice(0, 80),
            x: clampNormX(t.x),
            y: clampNormY(t.y),
            color: typeof t.color === 'string' && t.color.trim() ? t.color : '#ffffff',
            fontSize:
              typeof t.fontSize === 'number' && Number.isFinite(t.fontSize)
                ? Math.round(Math.max(10, Math.min(28, t.fontSize)))
                : 14,
          })),
      })),
    })),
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

  const payload = {
    prompt: input.prompt,
    modalidad: input.modalidad,
    cantidadJugadores: input.cantidadJugadores,
    espacio: input.espacio,
    objetivoTactico: input.objetivoTactico,
    lineasTrabajo: input.lineasTrabajo,
    materialesDisponibles: input.materialesDisponibles,
    pitchModeActual: input.pitchModeActual,
    goalSide: input.goalSide,
    uploadedImage: input.uploadedImage ?? null,
    uploadedVideo: input.uploadedVideo ?? null,
    uploadedVideoFrames: input.uploadedVideoFrames ?? null,
    boardCapture: input.boardCapture ?? null,
  };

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
          error?: string;
          code?: string;
          feature?: string;
        } | null = null;

        try {
          bodyJson = (await response.json()) as {
            exercise?: GeminiExerciseResponse;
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

        return bodyJson.exercise;
      },
      input.onRetry
    );

    return sanitizeExerciseResponse(exercise);
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      throw err;
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(`Error inesperado al consultar ${GEMINI_MODEL_ID}.`);
  }
}
