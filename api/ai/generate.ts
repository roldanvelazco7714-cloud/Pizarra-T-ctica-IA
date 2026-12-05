import type { VercelRequest, VercelResponse } from '@vercel/node';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI, Type, type Schema } from '@google/genai';

const GEMINI_MODEL_ID = 'gemini-3.5-flash-lite';
const API_VERSION = 'v1beta';
const FREE_IA_LIMIT = 6;
const USERS_COLLECTION = 'users';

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
- Cuando recibas un VIDEO o una secuencia de fotogramas de video (ya sea una animación de pizarra digital 2D/3D como TacticalPad o una grabación real de entrenamiento en campo), analiza la secuencia cronológica completa: identifica los grupos/equipos por el color de su indumentaria o pechera (Equipo A vs Equipo B), rastrea la trayectoria del balón y los desplazamientos tácticos, y devuelve al menos 3 a 5 fotogramas clave cronológicos (Paso 1, Paso 2, Paso 3...) con coordenadas (x, y) normalizadas (0..100) y flechas de pase/movimiento para poblar automáticamente la línea de tiempo de animación.
- Incluye siempre al menos 2 escenarios (por ejemplo "Ejercicio Base" y "Variante / Progresión") y al menos 2 o 3 fotogramas por escenario mostrando la secuencia táctica (pases con flechas tipo "pase" en #ffffff o #38bdf8, y desmarques/coberturas con flechas tipo "movimiento" en #facc15).
- Todo el texto debe estar en español técnico futbolístico claro y práctico.`;

interface InlineMediaPayload {
  base64: string;
  mimeType: string;
}

interface VideoFramePayload extends InlineMediaPayload {
  timestampSec: number;
}

interface GenerateRequestBody {
  prompt?: string;
  modalidad?: string;
  cantidadJugadores?: string;
  espacio?: string;
  objetivoTactico?: string;
  lineasTrabajo?: string;
  materialesDisponibles?: string;
  pitchModeActual?: string;
  goalSide?: 'right' | 'left';
  uploadedImage?: InlineMediaPayload | null;
  uploadedVideo?: (InlineMediaPayload & { fileName?: string }) | null;
  uploadedVideoFrames?: VideoFramePayload[] | null;
  boardCapture?: InlineMediaPayload | null;
}

let cachedSchema: Schema | null = null;

function getExerciseResponseSchema(): Schema {
  if (cachedSchema) return cachedSchema;
  cachedSchema = {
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
  return cachedSchema;
}

function getAdminServices() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || '';
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const rawPrivateKey = process.env.FIREBASE_PRIVATE_KEY?.trim() || '';
  const privateKey = rawPrivateKey.replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      'Configuración incompleta de Firebase Admin en el servidor (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).'
    );
  }

  const app =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({
          credential: cert({ projectId, clientEmail, privateKey }),
        });

  return {
    auth: getAuth(app),
    db: getFirestore(app),
  };
}

function readIaCountFromDoc(data: Record<string, unknown> | undefined): {
  plan: 'free' | 'pro';
  iaCount: number;
} {
  if (!data) return { plan: 'free', iaCount: 0 };
  const plan = data.plan === 'pro' ? 'pro' : 'free';
  const usage =
    data.usage && typeof data.usage === 'object'
      ? (data.usage as Record<string, unknown>)
      : null;
  const rawIa = usage?.iaCount;
  const iaCount =
    typeof rawIa === 'number' && Number.isFinite(rawIa)
      ? Math.max(0, Math.floor(rawIa))
      : 0;
  return { plan, iaCount };
}

function parseRequestBody(raw: unknown): GenerateRequestBody {
  if (typeof raw === 'string') {
    return JSON.parse(raw) as GenerateRequestBody;
  }
  if (raw && typeof raw === 'object') {
    return raw as GenerateRequestBody;
  }
  return {};
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Método no permitido.' });
    return;
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!geminiApiKey) {
    res.status(500).json({
      error: 'GEMINI_API_KEY no está configurada en el servidor.',
      code: 'SERVER_MISCONFIGURED',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  const token =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';

  if (!token) {
    res.status(401).json({
      error: 'Debes iniciar sesión para utilizar el Asistente IA.',
      code: 'UNAUTHORIZED',
    });
    return;
  }

  let uid = '';
  let userEmail = '';
  let userName = '';
  let db: ReturnType<typeof getFirestore>;

  try {
    const adminServices = getAdminServices();
    db = adminServices.db;
    const decoded = await adminServices.auth.verifyIdToken(token);
    uid = decoded.uid;
    userEmail = typeof decoded.email === 'string' ? decoded.email : '';
    userName = typeof decoded.name === 'string' ? decoded.name : '';
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Configuración incompleta de Firebase Admin')) {
      res.status(500).json({ error: msg, code: 'SERVER_MISCONFIGURED' });
      return;
    }
    res.status(401).json({
      error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.',
      code: 'UNAUTHORIZED',
    });
    return;
  }

  const userRef = db.collection(USERS_COLLECTION).doc(uid);

  // Verify user quota BEFORE calling Gemini
  try {
    const preCheck = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) {
        tx.set(userRef, {
          uid,
          email: userEmail,
          displayName: userName,
          photoURL: '',
          plan: 'free',
          usage: {
            iaCount: 0,
            savedCount: 0,
            mp4Count: 0,
            pdfCount: 0,
            pngCount: 0,
            pptCount: 0,
            playerSheetDownloadCount: 0,
          },
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        return { allowed: true, plan: 'free' as const, iaCount: 0 };
      }

      const { plan, iaCount } = readIaCountFromDoc(
        snap.data() as Record<string, unknown> | undefined
      );
      if (plan !== 'pro' && iaCount >= FREE_IA_LIMIT) {
        return { allowed: false, plan, iaCount };
      }
      return { allowed: true, plan, iaCount };
    });

    if (!preCheck.allowed) {
      res.status(403).json({
        error: `Has alcanzado el límite de ${FREE_IA_LIMIT} ejercicios con IA del Plan Gratis.`,
        code: 'QUOTA_EXCEEDED',
        feature: 'ia',
      });
      return;
    }
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? `No se pudo verificar el cupo de usuario: ${err.message}`
          : 'Error al verificar el cupo de usuario.',
      code: 'QUOTA_CHECK_FAILED',
    });
    return;
  }

  let input: GenerateRequestBody;
  try {
    input = parseRequestBody(req.body);
  } catch {
    res.status(400).json({ error: 'Cuerpo JSON inválido en la solicitud.' });
    return;
  }

  const hasVideoFrames =
    Array.isArray(input.uploadedVideoFrames) && input.uploadedVideoFrames.length > 0;
  const hasVideo = Boolean(input.uploadedVideo?.base64) || hasVideoFrames;

  const structuredContext = [
    input.modalidad ? `- Modalidad: ${input.modalidad}` : '',
    input.cantidadJugadores ? `- Cantidad de jugadores: ${input.cantidadJugadores}` : '',
    input.espacio ? `- Espacio de trabajo: ${input.espacio}` : '',
    input.objetivoTactico ? `- Objetivo táctico: ${input.objetivoTactico}` : '',
    input.lineasTrabajo ? `- Líneas a trabajar: ${input.lineasTrabajo}` : '',
    input.materialesDisponibles
      ? `- Materiales disponibles: ${input.materialesDisponibles}`
      : '',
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
    hasVideo
      ? 'Misión de Video Multimodal: Se adjunta un video o secuencia cronológica de fotogramas de entrenamiento/animación (p. ej. TacticalPad o grabación real). Identifica a los equipos/grupos por color de indumentaria o pechera, rastrea la trayectoria del balón y reconstruye la jugada en una secuencia cronológica de fotogramas clave (Paso 1, Paso 2, Paso 3, Paso 4...) con coordenadas (x, y) normalizadas (0..100) listas para reproducirse en la línea de tiempo.\n\n'
      : ''
  }Parámetros del Entrenador:
${structuredContext || '- Diseño libre según solicitud.'}

Solicitud del Entrenador:
${(input.prompt || '').trim() || 'Diseña una tarea táctica coherente, práctica y progresiva según los parámetros indicados.'}`;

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
  } else if (hasVideoFrames && input.uploadedVideoFrames) {
    for (const frame of input.uploadedVideoFrames.slice(0, 8)) {
      if (!frame.base64) continue;
      parts.push({
        text: `Fotograma clave del video en ${Number(frame.timestampSec || 0).toFixed(1)}s:`,
      });
      parts.push({
        inlineData: {
          data: frame.base64,
          mimeType: frame.mimeType || 'image/jpeg',
        },
      });
    }
  }

  try {
    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      apiVersion: API_VERSION,
      httpOptions: { apiVersion: API_VERSION },
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL_ID,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: getExerciseResponseSchema(),
        temperature: 0.55,
      },
    });

    const rawText = response.text;
    if (!rawText) {
      res.status(502).json({
        error: 'Gemini no devolvió contenido JSON.',
        code: 'EMPTY_AI_RESPONSE',
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error: 'La respuesta de Gemini no tuvo formato JSON válido. Intenta nuevamente.',
        code: 'INVALID_AI_JSON',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object') {
      res.status(502).json({
        error: 'La respuesta de Gemini tuvo una estructura inesperada.',
        code: 'INVALID_AI_JSON',
      });
      return;
    }

    // Atomically increment usage only after a valid Gemini JSON response
    const commitResult = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef);
      const { plan, iaCount } = readIaCountFromDoc(
        snap.exists ? (snap.data() as Record<string, unknown>) : undefined
      );

      if (plan !== 'pro' && iaCount >= FREE_IA_LIMIT) {
        return { allowed: false, plan, remainingIa: 0 };
      }

      tx.set(
        userRef,
        {
          usage: {
            iaCount: iaCount + 1,
          },
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );

      const nextCount = iaCount + 1;
      return {
        allowed: true,
        plan,
        remainingIa: plan === 'pro' ? null : Math.max(0, FREE_IA_LIMIT - nextCount),
      };
    });

    if (!commitResult.allowed) {
      res.status(403).json({
        error: `Has alcanzado el límite de ${FREE_IA_LIMIT} ejercicios con IA del Plan Gratis.`,
        code: 'QUOTA_EXCEEDED',
        feature: 'ia',
      });
      return;
    }

    res.status(200).json({
      exercise: parsed,
      remainingIa: commitResult.remainingIa,
    });
  } catch (err) {
    const maybe = err as { status?: number; code?: number; message?: string } | null;
    const status =
      typeof maybe?.status === 'number'
        ? maybe.status
        : typeof maybe?.code === 'number'
          ? maybe.code
          : 500;
    const msg = maybe?.message || `Error inesperado al consultar ${GEMINI_MODEL_ID}.`;

    if (status === 429 || /429|resource_exhausted|rate limit/i.test(msg)) {
      res.status(429).json({
        error:
          'Cuota temporal o límite de peticiones de Gemini alcanzado (429). Espera unos momentos antes de reintentar.',
        code: 'UPSTREAM_RATE_LIMIT',
      });
      return;
    }
    if (status === 503 || /503|unavailable|overloaded|high demand/i.test(msg)) {
      res.status(503).json({
        error:
          'El servicio de Gemini está saturado temporalmente (503). Intenta de nuevo en unos momentos.',
        code: 'UPSTREAM_UNAVAILABLE',
      });
      return;
    }

    res.status(502).json({
      error: msg,
      code: 'UPSTREAM_ERROR',
    });
  } finally {
    parts.length = 0;
  }
}
