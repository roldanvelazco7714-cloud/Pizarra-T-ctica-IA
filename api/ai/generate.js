'use strict';

const GEMINI_MODEL_ID = 'gemini-2.5-flash-lite';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const FIREBASE_LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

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

const EXERCISE_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    titulo: { type: 'STRING' },
    metodologia: {
      type: 'OBJECT',
      properties: {
        objetivoPrincipal: { type: 'STRING' },
        organizacion: { type: 'STRING' },
        materiales: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        reglasDeProvocacion: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        consignasClaves: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        duracionSugerida: { type: 'STRING' },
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
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          nombre: { type: 'STRING' },
          descripcion: { type: 'STRING' },
          tipoCancha: {
            type: 'STRING',
            enum: ['f11', 'f9', 'media', 'area', 'liso'],
          },
          materialesEnCancha: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                tipo: {
                  type: 'STRING',
                  enum: ['cono', 'plato', 'pelota', 'arco', 'valla', 'escalera', 'estaca'],
                },
                x: { type: 'NUMBER' },
                y: { type: 'NUMBER' },
                color: { type: 'STRING' },
              },
              required: ['tipo', 'x', 'y', 'color'],
            },
          },
          fotogramas: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                paso: { type: 'INTEGER' },
                jugadores: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      id: { type: 'STRING' },
                      dorsal: { type: 'INTEGER' },
                      nombre: { type: 'STRING' },
                      equipo: { type: 'STRING', enum: ['A', 'B'] },
                      x: { type: 'NUMBER' },
                      y: { type: 'NUMBER' },
                    },
                    required: ['id', 'dorsal', 'nombre', 'equipo', 'x', 'y'],
                  },
                },
                pelotas: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      x: { type: 'NUMBER' },
                      y: { type: 'NUMBER' },
                    },
                    required: ['x', 'y'],
                  },
                },
                flechas: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      tipo: { type: 'STRING', enum: ['pase', 'movimiento'] },
                      x1: { type: 'NUMBER' },
                      y1: { type: 'NUMBER' },
                      x2: { type: 'NUMBER' },
                      y2: { type: 'NUMBER' },
                      color: { type: 'STRING' },
                    },
                    required: ['tipo', 'x1', 'y1', 'x2', 'y2', 'color'],
                  },
                },
                textos: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      text: { type: 'STRING' },
                      x: { type: 'NUMBER' },
                      y: { type: 'NUMBER' },
                      color: { type: 'STRING' },
                      fontSize: { type: 'INTEGER' },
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

function parseRequestBody(raw) {
  if (typeof raw === 'string') {
    return raw.trim() ? JSON.parse(raw) : {};
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
    const text = raw.toString('utf8');
    return text.trim() ? JSON.parse(text) : {};
  }
  if (raw && typeof raw === 'object') {
    return raw;
  }
  return {};
}

function cleanBase64(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/^data:[^;]+;base64,/i, '').trim();
}

function extractGeminiText(geminiData) {
  const parts = geminiData?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const nonThought = parts
    .filter((p) => p && typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();

  if (nonThought) return nonThought;

  return parts
    .filter((p) => p && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function stripJsonFences(text) {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

function buildTextPrompt(input, hasVideo) {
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

  const promptBody =
    typeof input.prompt === 'string' && input.prompt.trim()
      ? input.prompt.trim()
      : 'Diseña una tarea táctica coherente, práctica y progresiva según los parámetros indicados.';

  return `${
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
${promptBody}`;
}

function buildMultimodalParts(input, hasVideo, hasVideoFrames) {
  const parts = [{ text: buildTextPrompt(input, hasVideo) }];

  const boardBase64 = cleanBase64(input.boardCapture?.base64);
  if (boardBase64) {
    parts.push({
      inlineData: {
        data: boardBase64,
        mimeType: input.boardCapture.mimeType || 'image/jpeg',
      },
    });
  }

  const imageBase64 = cleanBase64(input.uploadedImage?.base64);
  if (imageBase64) {
    parts.push({
      inlineData: {
        data: imageBase64,
        mimeType: input.uploadedImage.mimeType || 'image/jpeg',
      },
    });
  }

  const videoBase64 = cleanBase64(input.uploadedVideo?.base64);
  if (videoBase64) {
    parts.push({
      inlineData: {
        data: videoBase64,
        mimeType: input.uploadedVideo.mimeType || 'video/mp4',
      },
    });
  } else if (hasVideoFrames) {
    for (const frame of input.uploadedVideoFrames.slice(0, 8)) {
      const frameBase64 = cleanBase64(frame?.base64);
      if (!frameBase64) continue;
      parts.push({
        text: `Fotograma clave del video en ${Number(frame.timestampSec || 0).toFixed(1)}s:`,
      });
      parts.push({
        inlineData: {
          data: frameBase64,
          mimeType: frame.mimeType || 'image/jpeg',
        },
      });
    }
  }

  return parts;
}

module.exports = async function handler(req, res) {
  try {
    if (!req || req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).json({ error: 'Método no permitido.' });
      return;
    }

    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!geminiKey) {
      res.status(500).json({
        error: 'Falta configurar GEMINI_API_KEY en Vercel',
        code: 'SERVER_MISCONFIGURED',
      });
      return;
    }

    const authHeader = req.headers?.authorization || req.headers?.Authorization;
    const idToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

    const firebaseApiKey = (
      process.env.VITE_FIREBASE_API_KEY ||
      process.env.FIREBASE_API_KEY ||
      ''
    ).trim();

    if (idToken && firebaseApiKey) {
      const verifyRes = await fetch(
        `${FIREBASE_LOOKUP_URL}?key=${encodeURIComponent(firebaseApiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      const verifyData = await verifyRes.json().catch(() => null);

      if (
        !verifyRes.ok ||
        !verifyData ||
        verifyData.error ||
        !Array.isArray(verifyData.users) ||
        verifyData.users.length === 0
      ) {
        res.status(401).json({
          error: 'Sesión inválida o expirada. Vuelve a iniciar sesión.',
          code: 'UNAUTHORIZED',
        });
        return;
      }
    }

    let input;
    try {
      input = parseRequestBody(req.body);
    } catch {
      res.status(400).json({ error: 'Cuerpo JSON inválido en la solicitud.' });
      return;
    }

    const hasVideoFrames =
      Array.isArray(input.uploadedVideoFrames) && input.uploadedVideoFrames.length > 0;
    const hasVideo = Boolean(cleanBase64(input.uploadedVideo?.base64)) || hasVideoFrames;
    const parts = buildMultimodalParts(input, hasVideo, hasVideoFrames);

    let geminiRes;
    let geminiData;
    try {
      const endpoint = `${GEMINI_API_BASE}/${GEMINI_MODEL_ID}:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`;

      geminiRes = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_INSTRUCTION }],
          },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: EXERCISE_RESPONSE_SCHEMA,
            temperature: 0.55,
          },
        }),
      });

      geminiData = await geminiRes.json().catch(() => null);
    } finally {
      parts.length = 0;
    }

    if (!geminiRes.ok) {
      const upstreamMsg =
        (geminiData &&
          geminiData.error &&
          typeof geminiData.error.message === 'string' &&
          geminiData.error.message) ||
        `Error HTTP ${geminiRes.status} al consultar ${GEMINI_MODEL_ID}.`;

      if (
        geminiRes.status === 429 ||
        /429|resource_exhausted|rate limit/i.test(upstreamMsg)
      ) {
        res.status(429).json({
          error:
            'Cuota temporal o límite de peticiones de Gemini alcanzado (429). Espera unos momentos antes de reintentar.',
          code: 'UPSTREAM_RATE_LIMIT',
        });
        return;
      }

      if (
        geminiRes.status === 503 ||
        /503|unavailable|overloaded|high demand/i.test(upstreamMsg)
      ) {
        res.status(503).json({
          error:
            'El servicio de Gemini está saturado temporalmente (503). Intenta de nuevo en unos momentos.',
          code: 'UPSTREAM_UNAVAILABLE',
        });
        return;
      }

      res.status(502).json({
        error: upstreamMsg,
        code: 'UPSTREAM_ERROR',
      });
      return;
    }

    const rawText = extractGeminiText(geminiData);
    if (!rawText) {
      res.status(502).json({
        error: 'Gemini no devolvió contenido JSON.',
        code: 'EMPTY_AI_RESPONSE',
      });
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(stripJsonFences(rawText));
    } catch {
      res.status(502).json({
        error: 'La respuesta de Gemini no tuvo formato JSON válido. Intenta nuevamente.',
        code: 'INVALID_AI_JSON',
      });
      return;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      res.status(502).json({
        error: 'La respuesta de Gemini tuvo una estructura inesperada.',
        code: 'INVALID_AI_JSON',
      });
      return;
    }

    res.status(200).json({ exercise: parsed });
  } catch (err) {
    if (res && !res.headersSent) {
      res.status(500).json({
        error: (err && err.message) || 'Error interno',
      });
    }
  }
};
