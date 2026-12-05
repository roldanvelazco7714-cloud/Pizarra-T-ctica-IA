import type { GoogleGenAI, Schema } from '@google/genai';
import {
  EquipmentType,
  GeminiExerciseResponse,
  PitchMode,
  TeamId,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';

export const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';
const API_VERSION = 'v1beta';
const REQUEST_TIMEOUT_MS = 45000;
const MAX_GENERATE_ATTEMPTS = 3;
const MAX_VALIDATE_ATTEMPTS = 2;
const BASE_RETRY_DELAY_MS = 1000;
const MAX_RETRY_DELAY_MS = 8000;

let cachedClientEntry: { apiKey: string; client: GoogleGenAI } | null = null;
let cachedExerciseSchema: Schema | null = null;

export function clearGeminiClientCache(): void {
  cachedClientEntry = null;
}

async function loadGeminiSdk() {
  return import('@google/genai');
}

async function getGeminiClient(apiKey: string): Promise<GoogleGenAI> {
  if (cachedClientEntry && cachedClientEntry.apiKey === apiKey) {
    return cachedClientEntry.client;
  }
  // Drop prior client reference explicitly before allocating a new one
  cachedClientEntry = null;
  const { GoogleGenAI: GoogleGenAICtor } = await loadGeminiSdk();
  const client = new GoogleGenAICtor({
    apiKey,
    apiVersion: API_VERSION,
    httpOptions: { apiVersion: API_VERSION },
  });
  cachedClientEntry = { apiKey, client };
  return client;
}

function createCombinedAbortSignal(externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => {
    controller.abort(new Error('Tiempo de espera agotado (45s). Intenta nuevamente.'));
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

function extractStatusCode(err: unknown): number | undefined {
  const maybe = err as { status?: number; code?: number; message?: string } | null;
  if (typeof maybe?.status === 'number') return maybe.status;
  if (typeof maybe?.code === 'number') return maybe.code;
  const msg = maybe?.message || '';
  const match = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

function isAbortError(err: unknown, externalSignal?: AbortSignal): boolean {
  if (externalSignal?.aborted) return true;
  const maybe = err as { name?: string; message?: string } | null;
  const msg = maybe?.message || '';
  return maybe?.name === 'AbortError' || /abort|cancel|tiempo de espera/i.test(msg);
}

function isRetryableError(err: unknown, externalSignal?: AbortSignal): boolean {
  if (isAbortError(err, externalSignal)) {
    // Only retry timeout if user did not manually abort
    if (externalSignal?.aborted) return false;
    const msg = (err as { message?: string } | null)?.message || '';
    return /tiempo de espera/i.test(msg);
  }
  const status = extractStatusCode(err);
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504) {
    return true;
  }
  const msg = (err as { message?: string } | null)?.message || '';
  return /resource_exhausted|unavailable|overloaded|high demand|failed to fetch|networkerror|network|econnreset|etimedout/i.test(
    msg
  );
}

function computeRetryDelayMs(attemptIndex: number): number {
  const exp = BASE_RETRY_DELAY_MS * Math.pow(2, attemptIndex);
  const jitter = Math.random() * 450;
  return Math.min(MAX_RETRY_DELAY_MS, Math.round(exp + jitter));
}

function formatGeminiError(err: unknown): string {
  const maybe = err as { status?: number; code?: number; name?: string; message?: string } | null;
  const msg = maybe?.message || String(err ?? '');
  const status = extractStatusCode(err);

  if (maybe?.name === 'AbortError' || /abort|cancel|tiempo de espera/i.test(msg)) {
    return msg || 'Solicitud cancelada o tiempo de espera agotado.';
  }
  if (status === 429 || /429|resource_exhausted|quota|rate limit/i.test(msg)) {
    return 'Cuota diaria o límite de peticiones alcanzado (429). Espera unos minutos antes de reintentar.';
  }
  if (status === 503 || /503|unavailable|overloaded|high demand/i.test(msg)) {
    return 'El servicio de Gemini está saturado temporalmente (503). Intenta de nuevo en unos momentos.';
  }
  if (status === 401 || status === 403 || /api key|permission_denied|unauthorized/i.test(msg)) {
    return 'API Key inválida o sin permisos (401/403). Verifica tu clave en Ajustes.';
  }
  if (status === 404 || /404|not found/i.test(msg)) {
    return `El modelo ${GEMINI_MODEL_ID} no está disponible en ${API_VERSION} (404).`;
  }
  return msg || `Error inesperado al consultar ${GEMINI_MODEL_ID}.`;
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
      nombre: typeof esc.nombre === 'string' && esc.nombre.trim() ? esc.nombre.trim() : `Escenario ${sIdx + 1}`,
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
            id: typeof j.id === 'string' && j.id.trim() ? j.id.trim() : `${team}${dorsal}-${jIdx}`,
            dorsal,
            nombre: typeof j.nombre === 'string' && j.nombre.trim() ? j.nombre.trim() : `J${dorsal}`,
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

function getExerciseResponseSchema(
  Type: typeof import('@google/genai').Type
): Schema {
  if (cachedExerciseSchema) return cachedExerciseSchema;
  cachedExerciseSchema = {
    type: Type.OBJECT,
    properties: {
      titulo: { type: Type.STRING },
      metodologia: {
        type: Type.OBJECT,
        properties: {
          objetivoPrincipal: { type: Type.STRING },
          organizacion: { type: Type.STRING },
          materiales: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          reglasDeProvocacion: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          consignasClaves: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          duracionSugerida: { type: Type.STRING },
        },
        required: [
          'objetivoPrincipal',
          'organizacion',
          'materiales',
          'reglasDeProvocacion',
          'consignasClaves',
          'duracionSugerida',
        ],
      },
      escenarios: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            nombre: { type: Type.STRING },
            descripcion: { type: Type.STRING },
            tipoCancha: {
              type: Type.STRING,
              enum: ['f11', 'f9', 'media', 'area', 'liso'],
            },
            materialesEnCancha: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tipo: {
                    type: Type.STRING,
                    enum: ['cono', 'plato', 'pelota', 'arco', 'valla', 'escalera', 'estaca'],
                  },
                  x: { type: Type.NUMBER },
                  y: { type: Type.NUMBER },
                  color: { type: Type.STRING },
                },
                required: ['tipo', 'x', 'y', 'color'],
              },
            },
            fotogramas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  paso: { type: Type.INTEGER },
                  jugadores: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        dorsal: { type: Type.INTEGER },
                        nombre: { type: Type.STRING },
                        equipo: { type: Type.STRING, enum: ['A', 'B'] },
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['id', 'dorsal', 'nombre', 'equipo', 'x', 'y'],
                    },
                  },
                  pelotas: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                      },
                      required: ['x', 'y'],
                    },
                  },
                  flechas: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        tipo: { type: Type.STRING, enum: ['pase', 'movimiento'] },
                        x1: { type: Type.NUMBER },
                        y1: { type: Type.NUMBER },
                        x2: { type: Type.NUMBER },
                        y2: { type: Type.NUMBER },
                        color: { type: Type.STRING },
                      },
                      required: ['tipo', 'x1', 'y1', 'x2', 'y2', 'color'],
                    },
                  },
                  textos: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        text: { type: Type.STRING },
                        x: { type: Type.NUMBER },
                        y: { type: Type.NUMBER },
                        color: { type: Type.STRING },
                        fontSize: { type: Type.INTEGER },
                      },
                      required: ['text', 'x', 'y'],
                    },
                  },
                },
                required: ['paso', 'jugadores', 'pelotas', 'flechas'],
              },
            },
          },
          required: ['nombre', 'descripcion', 'tipoCancha', 'materialesEnCancha', 'fotogramas'],
        },
      },
    },
    required: ['titulo', 'metodologia', 'escenarios'],
  };
  return cachedExerciseSchema;
}

const SYSTEM_INSTRUCTION = `Eres un Director Metodológico y Entrenador UEFA Pro / CONMEBOL Pro especialista en Fútbol 11 y Fútbol 9.
Tu tarea es diseñar o digitalizar ejercicios tácticos profesionales listos para cargarse en una pizarra táctica interactiva 2D.

REGLAS DE COORDENADAS NORMALIZADAS (MUY IMPORTANTE):
- El campo es HORIZONTAL. Todas las coordenadas (x, y) van estrictamente de 0 a 100.
- x=0 es la línea de fondo izquierda (arco Equipo A) y x=100 es la línea de fondo derecha (arco Equipo B).
- y=0 es la banda superior y y=100 es la banda inferior. Mantén jugadores y materiales dentro de x:[5..95], y:[8..92].
- Si tipoCancha es "media" o "area" (o si se informa goalSide):
  * Si goalSide === "right" (por defecto): el arco está en el borde DERECHO (x alto, ≈93.5..95) y la línea de mediocampo / círculo central está a la IZQUIERDA (x bajo, ≈5).
  * Si goalSide === "left": el arco está en el borde IZQUIERDO (x bajo, ≈5..6.5) y la línea de mediocampo / círculo central está a la DERECHA (x alto, ≈95).
  * El arquero (Jugador 1) y el inicio de salida de balón deben ubicarse SIEMPRE en el lado donde está el arco.
- Mantén coherentes los "id" de los jugadores a través de los fotogramas (ej. "A1", "A4", "B9") para que la animación entre pasos sea fluida y realista.
- Cuando recibas un VIDEO (ya sea una animación de pizarra digital 2D/3D como TacticalPad o una grabación real de entrenamiento en campo), analiza la secuencia cronológica completa: identifica los grupos/equipos por el color de su indumentaria o pechera (Equipo A vs Equipo B), rastrea la trayectoria del balón y los desplazamientos tácticos, y devuelve al menos 3 a 5 fotogramas clave cronológicos (Paso 1, Paso 2, Paso 3...) con coordenadas (x, y) normalizadas (0..100) y flechas de pase/movimiento para poblar automáticamente la línea de tiempo de animación.
- Incluye siempre al menos 2 escenarios (por ejemplo "Ejercicio Base" y "Variante / Progresión") y al menos 2 o 3 fotogramas por escenario mostrando la secuencia táctica (pases con flechas tipo "pase" en #ffffff o #38bdf8, y desmarques/coberturas con flechas tipo "movimiento" en #facc15).
- Todo el texto debe estar en español técnico futbolístico claro y práctico.`;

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
  boardCapture?: { base64: string; mimeType: string } | null;
  onRetry?: (attempt: number, maxAttempts: number, delayMs: number) => void;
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

export async function validateGeminiApiKey(
  apiKey: string,
  externalSignal?: AbortSignal
): Promise<{ ok: boolean; message: string }> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    clearGeminiClientCache();
    return { ok: false, message: 'Ingresa una API Key primero.' };
  }

  try {
    const ai = await getGeminiClient(cleanKey);
    const responseText = await withExponentialRetry(
      MAX_VALIDATE_ATTEMPTS,
      externalSignal,
      async (signal) => {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL_ID,
          contents: 'Responde únicamente con la palabra OK.',
          config: { abortSignal: signal },
        });
        return response.text;
      }
    );

    if (responseText) {
      return {
        ok: true,
        message: `API Key validada correctamente con ${GEMINI_MODEL_ID} (${API_VERSION}).`,
      };
    }
    return { ok: false, message: 'No se recibió respuesta del modelo.' };
  } catch (err) {
    return { ok: false, message: `Error al validar: ${formatGeminiError(err)}` };
  }
}

export async function generateTacticalExercise(
  apiKey: string,
  input: CoachAiPromptInput,
  externalSignal?: AbortSignal
): Promise<GeminiExerciseResponse> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Configura tu Google Gemini API Key en Ajustes antes de consultar al asistente.');
  }

  const [{ Type }, ai] = await Promise.all([
    loadGeminiSdk(),
    getGeminiClient(cleanKey),
  ]);
  const exerciseSchema = getExerciseResponseSchema(Type);

  const structuredContext = [
    input.modalidad ? `- Modalidad: ${input.modalidad}` : '',
    input.cantidadJugadores ? `- Cantidad de jugadores: ${input.cantidadJugadores}` : '',
    input.espacio ? `- Espacio de trabajo: ${input.espacio}` : '',
    input.objetivoTactico ? `- Objetivo táctico: ${input.objetivoTactico}` : '',
    input.lineasTrabajo ? `- Líneas a trabajar: ${input.lineasTrabajo}` : '',
    input.materialesDisponibles ? `- Materiales disponibles: ${input.materialesDisponibles}` : '',
    input.pitchModeActual ? `- Cancha activa actual en pantalla: ${input.pitchModeActual}` : '',
    input.goalSide
      ? `- Orientación del arco (goalSide): ${input.goalSide} (${
          input.goalSide === 'left'
            ? 'arco en el borde IZQUIERDO, x bajo (~5..6.5); mediocampo / círculo central a la DERECHA, x alto (~95)'
            : 'arco en el borde DERECHO, x alto (~93.5..95); mediocampo / círculo central a la IZQUIERDA, x bajo (~5)'
        })`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const textPrompt = `${
    input.boardCapture
      ? 'Misión: Analiza la imagen capturada de la pizarra táctica actual del entrenador. Digitaliza con precisión las posiciones de los jugadores, materiales y flechas observadas en el Escenario 1 ("Digitalización y Orden"), y propón un Escenario 2 ("Variante Metodológica") con mejoras y progresión táctica.\n\n'
      : ''
  }${
    input.uploadedImage
      ? 'Se adjunta una foto/diagrama táctico de referencia. Interprétalo y transfórmalo en un ejercicio estructurado y animable.\n\n'
      : ''
  }${
    input.uploadedVideo
      ? 'Misión de Video Multimodal: Se adjunta un archivo de video (puede ser una animación de pizarra digital 2D/3D como TacticalPad o una grabación real de entrenamiento en campo). Identifica a los equipos/grupos por color de indumentaria o pechera, rastrea la trayectoria del balón y reconstruye la jugada en una secuencia cronológica de fotogramas clave (Paso 1, Paso 2, Paso 3, Paso 4...) con coordenadas (x, y) normalizadas (0..100) listas para reproducirse en la línea de tiempo.\n\n'
      : ''
  }Parámetros del Entrenador:
${structuredContext || '- Diseño libre según solicitud.'}

Solicitud del Entrenador:
${input.prompt.trim() || 'Diseña una tarea táctica coherente, práctica y progresiva según los parámetros indicados.'}`;

  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [{ text: textPrompt }];

  if (input.boardCapture?.base64) {
    parts.push({
      inlineData: {
        data: input.boardCapture.base64,
        mimeType: input.boardCapture.mimeType || 'image/jpeg',
      },
    });
  }

  if (input.uploadedImage?.base64) {
    parts.push({
      inlineData: {
        data: input.uploadedImage.base64,
        mimeType: input.uploadedImage.mimeType || 'image/jpeg',
      },
    });
  }

  if (input.uploadedVideo?.base64) {
    parts.push({
      inlineData: {
        data: input.uploadedVideo.base64,
        mimeType: input.uploadedVideo.mimeType || 'video/mp4',
      },
    });
  }

  try {
    const rawText = await withExponentialRetry(
      MAX_GENERATE_ATTEMPTS,
      externalSignal,
      async (signal) => {
        const response = await ai.models.generateContent({
          model: GEMINI_MODEL_ID,
          contents: [{ role: 'user', parts }],
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: exerciseSchema,
            temperature: 0.55,
            abortSignal: signal,
          },
        });
        const text = response.text;
        if (!text) {
          throw new Error('Gemini no devolvió contenido JSON.');
        }
        return text;
      },
      input.onRetry
    );

    let parsed: GeminiExerciseResponse;
    try {
      parsed = JSON.parse(rawText) as GeminiExerciseResponse;
    } catch {
      throw new Error('La respuesta de Gemini no tuvo formato JSON válido. Intenta nuevamente.');
    }

    return sanitizeExerciseResponse(parsed);
  } catch (err) {
    throw new Error(formatGeminiError(err));
  } finally {
    // Release inline base64 buffers promptly on completion, retry exhaustion, or abort
    parts.length = 0;
  }
}
