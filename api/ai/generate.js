'use strict';

const GEMINI_VISION_MODEL_ID = 'gemini-3.5-flash';
const GEMINI_FAST_MODEL_ID = 'gemini-3.5-flash-lite';
const VISION_THINKING_BUDGET = 2048;
const VISION_MAX_OUTPUT_TOKENS = 16384;
const FAST_MAX_OUTPUT_TOKENS = 12288;
const MAX_COACH_RULES_CHARS = 2900;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const FIREBASE_LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';

const VALID_TEAM_IDS = new Set(['A', 'B', 'C', 'D', 'neutral']);
const ALL_ARROW_TYPES = [
  'pase',
  'movimiento',
  'linea_continua',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
];
const VALID_ARROW_TYPES = new Set(ALL_ARROW_TYPES);
const ALL_PITCH_MODES = [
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
];
const VALID_PITCH_MODES = new Set(ALL_PITCH_MODES);

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_COLOR_RE =
  /^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/;

const ALL_EQUIPMENT_TYPES = [
  'cono',
  'plato',
  'pelota',
  'arco',
  'valla',
  'escalera',
  'estaca',
];

const NON_BALL_EQUIPMENT_TYPES = [
  'cono',
  'plato',
  'arco',
  'valla',
  'escalera',
  'estaca',
];

function isIncrementalEditPrompt(promptText) {
  const normalized = typeof promptText === 'string' ? promptText.trim() : '';
  if (!normalized) return false;
  return /(mantener\s+(?:la\s+)?base|conserva(?:r)?\s+(?:la\s+)?base|sin\s+mover\s+el\s+resto|edici[oó]n\s+incremental|solo\s+(?:cambia|mueve|agrega|quita|reemplaza)|cambia(?:r)?\s+(?:el\s+)?dorsal|mueve\s+(?:al\s+)?#?\d{1,2}|#?(?:3\s*(?:y|e)\s*#?4|4\s*(?:y|e)\s*#?3)|#?(?:7\s*(?:y|e)\s*#?11|11\s*(?:y|e)\s*#?7)|laterales?\s+(?:invertid[oa]s?|por\s+dentro|a\s+carril(?:es)?\s*intern[oa]s?|abiert[oa]s?|por\s+(?:fuera|afuera))|\binvertir\s+(?:a\s+los\s+)?laterales?\b|extremos?\s+(?:cerrad[oa]s?|por\s+dentro|abiert[oa]s?|por\s+(?:fuera|afuera))|cierra\s+(?:a\s+los\s+)?extremos?|abre\s+(?:a\s+los\s+)?extremos?)/i.test(
    normalized
  );
}

function isDetailedTacticalPrompt(promptText) {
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

function buildDynamicLaneMatrixBlock(pitchMode, isPitchFlipped) {
  const attackingLeft = Boolean(isPitchFlipped);
  const c1 = attackingLeft ? 'y: 4..18 (Superior)' : 'y: 82..96 (Inferior)';
  const c2 = attackingLeft ? 'y: 21..38' : 'y: 62..79';
  const c3 = 'y: 41..59 (Central)';
  const c4 = attackingLeft ? 'y: 62..79' : 'y: 21..38';
  const c5 = attackingLeft ? 'y: 82..96 (Inferior)' : 'y: 4..18 (Superior)';
  const dirLabel = attackingLeft
    ? 'INVERTIDA ("Invertir campo" ACTIVO — Equipo Azul ataca DERECHA -> IZQUIERDA; derecha del equipo = borde SUPERIOR y izquierda = borde INFERIOR)'
    : 'ESTÁNDAR (Equipo Azul ataca IZQUIERDA -> DERECHA; derecha del equipo = borde INFERIOR y izquierda = borde SUPERIOR)';

  return [
    `MATRIZ ACTIVA DE 5 CARRILES PARA ESTE LIENZO (${pitchMode || 'f11'} | ${dirLabel}):`,
    `- Carril 1 (Exterior Derecho): ${c1} -> Lateral derecho (#4) en línea de 4 o Extremo derecho (#7) en amplitud pura.`,
    `- Carril 2 (Interior Derecho / Half-space derecho): ${c2} -> Primer central (#2), lateral derecho invertido (#4), extremo derecho cerrado (#7) o interior derecho (#8 en 1-4-3-3).`,
    `- Carril 3 (Central): ${c3} -> Arquero (#1), doble cinco paralelo (#5 y #8 estrictamente en línea horizontal con misma X en 1-4-2-3-1 / 1-4-4-2 / 1-3-4-3), pivote único (#5 en 1-4-3-3), enganche (#10) y #9.`,
    `- Carril 4 (Interior Izquierdo / Half-space izquierdo): ${c4} -> Segundo central (#6), lateral izquierdo invertido (#3), extremo izquierdo cerrado (#11) o interior izquierdo (#10 en 1-4-3-3).`,
    `- Carril 5 (Exterior Izquierdo): ${c5} -> Lateral izquierdo (#3) en línea de 4 o Extremo izquierdo (#11) en amplitud pura.`,
  ].join('\n');
}

function resolveSystemCodeFromPrompt(promptText) {
  const text = typeof promptText === 'string' ? promptText.trim() : '';
  if (!text) return null;
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*3\s*-\s*1(?!\d)/i.test(text)) return '1-4-2-3-1';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*2\s*-\s*2\s*-\s*2(?!\d)/i.test(text)) return '1-4-2-2-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*1\s*-\s*4\s*-\s*1(?!\d)/i.test(text)) return '1-4-1-4-1';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*2\s*-\s*1(?!\d)/i.test(text)) return '1-3-4-2-1';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*4\s*-\s*3(?!\d)/i.test(text)) return '1-3-4-3';
  if (/(?<!\d)(?:1\s*-\s*)?3\s*-\s*5\s*-\s*2(?!\d)/i.test(text)) return '1-3-5-2';
  if (/(?<!\d)(?:1\s*-\s*)?5\s*-\s*3\s*-\s*2(?!\d)/i.test(text)) return '1-5-3-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*4\s*-\s*2(?!\d)/i.test(text)) return '1-4-4-2';
  if (/(?<!\d)(?:1\s*-\s*)?4\s*-\s*3\s*-\s*3(?!\d)/i.test(text)) return '1-4-3-3';
  return null;
}

function buildDynamicIntentBlock(promptText, isPitchFlipped) {
  const text = typeof promptText === 'string' ? promptText.trim() : '';
  const systemCode = resolveSystemCodeFromPrompt(text);
  const attackingLeft = Boolean(isPitchFlipped);
  const c1 = attackingLeft ? 'y: 4..18' : 'y: 82..96';
  const c2 = attackingLeft ? 'y: 21..38' : 'y: 62..79';
  const c3 = 'y: 41..59';
  const c4 = attackingLeft ? 'y: 62..79' : 'y: 21..38';
  const c5 = attackingLeft ? 'y: 82..96' : 'y: 4..18';

  const directives = [];
  if (systemCode) {
    directives.push(`- NOMENCLATURA EXACTA RECONOCIDA: "${systemCode}" (prohibido confundirlo o sustituirlo por otra variante).`);
    if (systemCode === '1-3-4-3') {
      directives.push(
        `- ESTRUCTURA 1-3-4-3 OBLIGATORIA: Defensa de 3 (#4 en ${c2}, #2 en ${c3}, #6 en ${c4}), mediocampo con doble cinco paralelo (#5 y #8 en Carril 3 ${c3} con misma X) y carrileros abiertos (#10 en ${c1}, #3 en ${c5}), y ataque con #7 y #11 cerrados a half-spaces (${c2} y ${c4}) acompañando al #9 (${c3}).`
      );
    } else if (systemCode === '1-4-2-3-1' || systemCode === '1-4-4-2' || systemCode === '1-4-2-2-2') {
      directives.push(
        `- DOBLE CINCO PARALELO EN ${systemCode}: #5 y #8 van ESTRICTAMENTE EN LÍNEA (misma coordenada X) dentro del Carril 3 (${c3}). En 1-4-4-2 / 1-4-2-2-2, #10 sube a la línea ofensiva como segunda punta acompañando al #9.`
      );
    } else if (systemCode === '1-4-3-3') {
      directives.push(
        `- TRIVOTE Y AMPLITUD 1-4-3-3: #5 pivote central (${c3}), #8 (${c2}) y #10 (${c4}) escalonados, con #7 (${c1}) y #11 (${c5}) abiertos en amplitud salvo orden contraria.`
      );
    }
  }

  const clauses = text
    .split(
      /[,.;\n]+|\s+(?:y|e|con)\s+(?=(?:#?3\s*y\s*#?4|#?4\s*y\s*#?3|#?7\s*y\s*#?11|#?11\s*y\s*#?7|laterales?|extremos?)\b)/i
    )
    .map((c) => c.trim())
    .filter(Boolean);

  let fbMode = null;
  let wingerMode = null;
  for (const clause of clauses) {
    if (/\b(?:#?(?:3\s*(?:y|e)\s*#?4|4\s*(?:y|e)\s*#?3)|laterales?)\b/i.test(clause)) {
      if (/(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|intern[oa]s?|cerrad[oa]s?|invertid[oa]s?)/i.test(clause)) {
        fbMode = 'interno';
      } else if (/(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera))/i.test(clause)) {
        fbMode = 'externo';
      }
      continue;
    }
    if (/\b(?:#?(?:7\s*(?:y|e)\s*#?11|11\s*(?:y|e)\s*#?7)|extremos?)\b/i.test(clause)) {
      if (/(?:abiert[oa]s?|carril(?:es)?\s*extern[oa]s?|por\s+(?:fuera|afuera)|amplitud|banda)/i.test(clause)) {
        wingerMode = 'amplitud';
      } else if (/(?:carril(?:es)?\s*intern[oa]s?|por\s+dentro|cerrad[oa]s?|half[\s-]*spaces?|juego\s+interior)/i.test(clause)) {
        wingerMode = 'interno';
      }
    }
  }

  if (fbMode === 'interno') {
    directives.push(
      `- INVERSIÓN DE LATERALES ACTIVA (#3 y #4 por dentro): Adelanta y cierra únicamente a #4 (Carril 2: ${c2}) y #3 (Carril 4: ${c4}) por delante de #2/#6. REGLA ANTI-COLISIÓN: #5 y #8 mantienen dominio exclusivo del Carril 3 (${c3}) sin moverse hacia afuera, mientras #4 y #3 se escalonan a distinta altura en sus half-spaces sin superponerse con #5, #8 ni #10 (distancia mínima >= 6.5).`
    );
  } else if (fbMode === 'externo') {
    directives.push(
      `- LATERALES ABIERTOS: Ubica a #4 en Carril 1 (${c1}) y #3 en Carril 5 (${c5}) sin cambiar el esquema base.`
    );
  }

  if (wingerMode === 'interno') {
    directives.push(
      `- EXTREMOS CERRADOS (#7 y #11 por dentro): Desplaza únicamente a #7 a Carril 2 (${c2}) y a #11 a Carril 4 (${c4}), manteniendo intacto el resto de la estructura base.`
    );
  } else if (wingerMode === 'amplitud') {
    directives.push(
      `- EXTREMOS ABIERTOS (#7 y #11 en amplitud): Ubica a #7 en Carril 1 (${c1}) y a #11 en Carril 5 (${c5}) pegados a la banda sin destruir la estructura base.`
    );
  }

  if (directives.length === 0) return '';
  return `ANALIZADOR DE INTENCIÓN TÁCTICA ACTIVA (PRIORIDAD MÁXIMA):\n${directives.join('\n')}`;
}

function resolveGeminiRouting(input, hasVisualInput) {
  const hasVisual = Boolean(hasVisualInput);
  const isDetailed = isDetailedTacticalPrompt(input?.prompt);
  if (hasVisual || isDetailed) {
    return {
      model: GEMINI_VISION_MODEL_ID,
      fallbackModel: GEMINI_FAST_MODEL_ID,
      temperature: 0.2,
      maxOutputTokens: VISION_MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingBudget: VISION_THINKING_BUDGET },
      mode: 'vision',
    };
  }
  return {
    model: GEMINI_FAST_MODEL_ID,
    fallbackModel: null,
    temperature: 0.5,
    maxOutputTokens: FAST_MAX_OUTPUT_TOKENS,
    thinkingConfig: null,
    mode: 'fast',
  };
}

function sanitizeSafeColorServer(rawColor) {
  if (typeof rawColor !== 'string') return undefined;
  const candidate = rawColor.replace(CONTROL_CHARS_RE, '').trim();
  if (!candidate) return undefined;
  if (HEX_COLOR_RE.test(candidate) || RGB_COLOR_RE.test(candidate)) {
    return candidate;
  }
  return undefined;
}

function sanitizeCoachRulesServer(rawRules) {
  if (typeof rawRules !== 'string') return '';
  return rawRules
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .slice(0, MAX_COACH_RULES_CHARS);
}

function isJokerLikePlayerServer(player) {
  if (!player || typeof player !== 'object') return false;
  const rawTeam = typeof player.equipo === 'string' ? player.equipo.trim().toLowerCase() : '';
  if (
    rawTeam === 'neutral' ||
    rawTeam === 'neutro' ||
    rawTeam === 'neutra' ||
    rawTeam === 'n' ||
    rawTeam.startsWith('neutral') ||
    rawTeam.startsWith('neutr') ||
    rawTeam.startsWith('comodin') ||
    rawTeam.startsWith('comodín') ||
    rawTeam.startsWith('joker') ||
    rawTeam.startsWith('apoyo')
  ) {
    return true;
  }
  const rawSigla = typeof player.sigla === 'string' ? player.sigla.trim() : '';
  if (/^c[1-8]$/i.test(rawSigla)) return true;
  const rawName = typeof player.nombre === 'string' ? player.nombre.trim().toLowerCase() : '';
  if (/\b(?:comodin|comodín|joker)\b/.test(rawName)) return true;
  const rawId = typeof player.id === 'string' ? player.id.trim().toLowerCase() : '';
  if (/^(?:neutral-c|comodin|joker)[-_]?[1-8]$/.test(rawId)) return true;
  return false;
}

function normalizeTeamIdServer(rawEquipo, playerContext) {
  const trimmed = typeof rawEquipo === 'string' ? rawEquipo.trim() : '';
  const lower = trimmed.toLowerCase();

  if (
    lower === 'neutral' ||
    lower === 'neutro' ||
    lower === 'neutra' ||
    lower === 'n' ||
    lower.startsWith('neutral') ||
    lower.startsWith('neutr') ||
    lower.startsWith('comodin') ||
    lower.startsWith('comodín') ||
    lower.startsWith('joker') ||
    lower.startsWith('apoyo')
  ) {
    return 'neutral';
  }
  if (
    trimmed === 'B' ||
    lower === 'b' ||
    lower === 'equipo b' ||
    lower === 'rival' ||
    lower.startsWith('roj')
  ) {
    return 'B';
  }
  if (
    trimmed === 'C' ||
    lower === 'c' ||
    lower === 'equipo c' ||
    lower.startsWith('amarill')
  ) {
    return 'C';
  }
  if (
    trimmed === 'D' ||
    lower === 'd' ||
    lower === 'equipo d' ||
    lower.startsWith('violet') ||
    lower.startsWith('morad')
  ) {
    return 'D';
  }
  if (isJokerLikePlayerServer(playerContext)) {
    return 'neutral';
  }
  return 'A';
}

function normalizeArrowTypeServer(rawTipo) {
  if (typeof rawTipo !== 'string') return 'pase';
  const trimmed = rawTipo.trim();
  if (VALID_ARROW_TYPES.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (VALID_ARROW_TYPES.has(lower)) return lower;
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

function clampNormCoordServer(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return undefined;
  if (typeof val === 'string' && !val.trim()) return undefined;
  const num = Number(val);
  if (!Number.isFinite(num)) return undefined;
  return Math.round(Math.max(0, Math.min(100, num)) * 100) / 100;
}

function sanitizeAiPlayerLabel(equipo, dorsal) {
  const numericDorsal =
    typeof dorsal === 'number' && Number.isFinite(dorsal)
      ? Math.max(1, Math.min(99, Math.round(dorsal)))
      : 1;
  if (equipo === 'neutral') return `Comodín ${Math.min(8, numericDorsal)}`;
  if (equipo === 'B') return `Rival ${numericDorsal}`;
  if (equipo === 'C') return `Equipo C ${numericDorsal}`;
  if (equipo === 'D') return `Equipo D ${numericDorsal}`;
  return `Jugador ${numericDorsal}`;
}

const SYSTEM_INSTRUCTION = `Eres un Director Metodológico y Entrenador UEFA Pro / CONMEBOL Pro especialista en Fútbol 11 y Fútbol 9.
Tu tarea es diseñar o digitalizar ejercicios tácticos profesionales listos para cargarse en una pizarra táctica interactiva 2D.

MAPA EXACTO DE COORDENADAS NORMALIZADAS (0..100) Y MATRIZ ESTRICTA DE 5 CARRILES (PROHIBIDO IMPROVISAR):
- El campo es HORIZONTAL. Todas las coordenadas (x, y) representan el espacio jugable real normalizado estrictamente de 0 a 100.
- Eje X (Longitudinal - 3 Zonas): Zona 1 (Salida/Propio): x=0..33 | Zona 2 (Creación/Medio): x=33..67 | Zona 3 (Finalización/Rival): x=67..100. En "Media Cancha (5 Carriles)", la acción se desarrolla entre x: 5..95 según la orientación del arco activo.
- Eje Y (Transversal — 5 Carriles mapeados de DERECHA a IZQUIERDA según el sentido de ataque del Equipo A Azul):
  * En orientación ESTÁNDAR (Equipo A ataca de Izquierda x=0 a Derecha x=100):
    - Carril 1 (Exterior Derecho / Inferior): y: 82..96 -> Lateral derecho (#4) o Extremo derecho (#7) en amplitud.
    - Carril 2 (Interior Derecho / Half-space derecho): y: 62..79 -> Primer central (#2), interior derecho (#8), enganche (#10) o extremo derecho (#7) cuando se cierra por dentro ("carril interno derecho").
    - Carril 3 (Central): y: 41..59 -> Arquero (#1 en área propia), volante central eje (#5) o centrodelantero (#9).
    - Carril 4 (Interior Izquierdo / Half-space izquierdo): y: 21..38 -> Segundo central (#6), interior izquierdo (#10/#8), #5 en doble cinco o extremo izquierdo (#11) cuando se cierra por dentro ("carril interno izquierdo").
    - Carril 5 (Exterior Izquierdo / Superior): y: 4..18 -> Lateral izquierdo (#3) o Extremo izquierdo (#11) en amplitud.
  * En orientación INVERTIDA ("Invertir campo" ACTIVO, ejes X/Y invertidos 180°): invierte obligatoriamente ambos ejes (Carril 1 pasa a y: 4..18 y Carril 5 pasa a y: 82..96; consulta siempre la matriz activa adjunta en el prompt).

REGLAS OBLIGATORIAS DE ESTRUCTURA Y NOMENCLATURA POR SISTEMA (PROHIBIDO INVENTAR O CONFUNDIR VARIANTES):
- Nomenclatura Exacta: si el usuario pide un sistema específico (ej. 1-4-3-3, 1-4-2-3-1, 1-4-4-2, 1-3-4-3 / 3-4-3, 1-3-5-2, 1-3-4-2-1), respeta exactamente ese código táctico sin sustituirlo ni confundirlo con otras variantes.
- Línea de 4 defensores: #4 (Carril 1), #2 (Carril 2), #6 (Carril 4), #3 (Carril 5) salvo orden de inversión lateral. NUNCA inviertas #2 con #6 ni #4 con #3.
- Línea de 3 defensores (1-3-4-3, 1-3-5-2, 1-3-4-2-1): #4 (Carril 2 / stopper derecho), #2 (Carril 3 / líbero), #6 (Carril 4 / stopper izquierdo).
- Sistemas con Doble Cinco (1-4-2-3-1, 1-4-4-2, 1-3-4-3):
  * Mediocentros (#5 y #8): DEBEN ubicarse estrictamente EN LÍNEA (paralelos, misma coordenada X) dentro del Carril 3 (eje central, y: 41..59). Nunca escalonados uno detrás del otro salvo indicación explícita.
  * Enganche / Segunda Punta (#10): En 1-4-4-2 o variantes ofensivas de 2 delanteros, el #10 sube a la línea del #9 como segunda punta; en 1-4-2-3-1 actúa como enlace por delante de #5/#8. En 1-3-4-3 los carrileros/bandas de la línea de 4 media van abiertos (#10 en Carril 1 y #3 en Carril 5).
  * Extremos (#7 y #11): en 1-4-3-3 se mantienen abiertos en carriles exteriores (Carril 1 y Carril 5); en 1-3-4-3 se cierran por defecto a carriles internos / half-spaces (Carril 2 y Carril 4) liberando las bandas a los carrileros; en 1-4-2-3-1 o 1-4-4-2 también se cierran a carriles internos si se pide cierre o juego interior.
- Trivote (1-4-3-3): #5 pivote central en Carril 3; interiores #8 (Carril 2) y #10 (Carril 4) escalonados entre líneas.

CAPA DINÁMICA DE INVERSIÓN TÁCTICA (SIN DESTRUIR EL SISTEMA BASE):
- Extremos por dentro / por fuera: si el entrenador pide "7 y 11 a carriles internos" (o "extremos cerrados"), desplaza únicamente #7 (Carril 2) y #11 (Carril 4) a los half-spaces; si pide "7 y 11 abiertos" ("carriles externos"), pegados a la banda (Carril 1 y Carril 5).
- Laterales invertidos ("3 y 4 a carriles internos" o "laterales por dentro"): adelanta y cierra #4 (Carril 2) y #3 (Carril 4) por delante de #2/#6.
  * REGLA ANTI-COLISIÓN (JERARQUÍA ESPACIAL): #5 y #8 conservan el dominio del Carril 3 (central) sin ser desplazados a bandas; #3 y #4 se escalonan en los half-spaces contiguos a distinta altura para NO superponerse ni chocar con #5, #8 ni #10 (separación >= 6.5).
- Mapea proporcionalmente todos los elementos detectados (jugadores, conos, platos, picas/estacas, vallas, escaleras, zonas/cuadros delimitados y balones) al rectángulo exacto del campo activo evitando amontonamientos.
- Mantén coherentes los "id" de los jugadores a través de los fotogramas (ej. "A1", "A4", "B9") para que la interpolación entre pasos sea continua.

EDICIÓN INCREMENTAL ("MANTENER LA BASE"):
- Si el usuario indica "mantener la base", pide modificar dorsales concretos, mover una ficha a otro carril o añadir/quitar conos específicos partiendo del "ESTADO BASE ACTUAL DEL LIENZO", DEBES devolver los mismos fotogramas conservando EXACTAS las coordenadas (x, y), balones, flechas de pase/movimiento y zonas del resto de entidades intactas, modificando exclusivamente lo solicitado.

PROTOCOLO OBLIGATORIO DE CALCO FIEL EN 2 FASES (VIDEO, BOCETO O DESCRIPCIÓN DETALLADA):
- FASE 1 (Inventario Espacial Obligatorio en "videoInventory"): Antes de construir "escenarios" y "fotogramas", registra en "videoInventory": (a) cantidad exacta de jugadores detectados en Equipo A ("teamACount") y Equipo B ("teamBCount"), (b) ubicación exacta (x, y) de cada cono, plato, tortuguita y pelota observada en el fotograma 1 ("initialAssets"), y (c) secuencia cronológica completa de acciones ("sequentialActions").
- FASE 2 (Continuidad Física y Fidelidad Total): PROHIBIDO teletransportar jugadores o balón. En cada paso sucesivo ("Paso 1".."Paso N"), los desplazamientos deben ser progresivos (máximo 8..15 unidades por fotograma), sincronizando el viaje del balón ("pelotas[].x, y") hacia el receptor y el desmarque de apoyo hacia los conos o tortuguitas.
- RESPETO ESTRICTO DE FOTOGRAMAS: Si el entrenador pide N fotogramas (ej. 15 o 20) o el video muestra múltiples secuencias de pases y desmarques, genera entre 12 y 20 fotogramas reales (NUNCA comprimas un drill largo en 3 o 4 pasos genéricos).

PROHIBICIÓN ABSOLUTA DE NOMBRES DE PUESTOS EN JUGADORES:
- NUNCA escribas nombres de posiciones tácticas ("Mediocentro", "Lateral Der", "Lateral Izq", "Enganche", "Extremo", "Delantero", "Central", "Pivote", "Volante", "Arquero", "Portero", "Carrilero", "Interior", "DFC", "MCD", "MCO", etc.) en "jugadores[].nombre".
- Cada jugador DEBE conservar exclusivamente su dorsal numérico y etiqueta genérica limpia: "Jugador 1".."Jugador 11" para equipo "A", "Rival 1".."Rival 11" para equipo "B", "Equipo C <n>" para equipo "C", "Equipo D <n>" para equipo "D", y "Comodín 1".."Comodín 8" con equipo "neutral" y sigla "C1".."C8" para comodines/apoyos neutrales. Usa "equipo": "neutral" para comodines, "equipo": "C" / "D" si la imagen, el video o la consigna tiene 3 o 4 equipos, e "isGK": true para arqueros.

CERO DUPLICACIÓN DE ACTIVOS FIJOS (MUY IMPORTANTE):
- Las modalidades "f11", "f11_carriles", "f9", "f9_carriles", "media", "media_carriles" y "area" YA TIENEN ARCOS REGLAMENTARIOS FIJOS dibujados en sus líneas de fondo.
- NUNCA instancies un activo móvil "arco" encima o cerca de un arco reglamentario fijo ya existente: mapea los remates, salidas y posicionamiento del arquero directamente sobre el arco reglamentario existente.
- Solo añade "tipo": "arco" en "materialesEnCancha" si el usuario habilitó "arco" en su inventario Y además corresponde a un mini-arco interior o a un campo "liso" ("liso", "liso_pasillos_h", "liso_pasillos_v") sin arcos fijos. Si "Arcos móviles" NO está en el inventario, está terminantemente prohibido agregar arcos extra.

CARRILES Y ZONAS EN TERCIOS:
- Si el entrenador solicita o el boceto/video muestra 5 carriles tácticos longitudinales (2 externos + 3 internos alineados al área grande), usa "tipoCancha": "f11_carriles" (Fútbol 11), "f9_carriles" (Fútbol 9) o "media_carriles" (media cancha).
- Si solicita o requiere división en 3 zonas tácticas iguales / tercios (tercio defensivo, medio y ofensivo), establece "dividirEnTercios": true en el escenario.

RESPETO ESTRICTO DEL INVENTARIO:
- Si el usuario especifica un inventario de materiales permitidos, TIENES ESTRICTAMENTE PROHIBIDO añadir en "materialesEnCancha" (o en "metodologia.materiales") cualquier tipo de utilería que no haya sido explícitamente seleccionado.
- Si "pelota" no está en los materiales permitidos, deja "pelotas": [] en todos los fotogramas.

PROCESAMIENTO UNIVERSAL (VIDEO Y BOCETOS / IMÁGENES):
- Bocetos a mano alzada (fotos de papel/pizarrón) o capturas: si el dibujo está en vertical u oblicuo, normalízalo al campo horizontal (0..100). Reconoce marcas como X / O / círculos (Equipo A vs B), líneas sólidas o punteadas (flechas "pase" en #ffffff / #38bdf8, "movimiento" o "zigzag" de conducción en #facc15, "curva_flecha" con punto de control opcional cx/cy, o divisores "linea_continua" / "linea_discontinua"), áreas o cuadros delimitados (ej. cuadro/triángulo amarillo de presión o rondo -> "zonasEnCancha" o "zonas" con "forma": "rect" | "ellipse" | "triangle" | "polygon") y etiquetas breves en "textos" (máximo 6 por fotograma, sin desorden visual).
- Videos o secuencias de fotogramas: analiza el progreso cronológico completo y genera la secuencia fiel de fotogramas clave ("fotogramas") necesarios para reproducir cada cambio de posesión, pase, desmarque, cobertura o transición real. Incluye "timestampSec" creciente y "duracionMs" (400..3200 ms) acorde al ritmo real de cada transición para lograr una animación fluida sin saltos bruscos.
- Devuelve al menos 2 escenarios cuando se diseñe o digitalice un ejercicio ("Ejercicio Base" / "Digitalización" y "Variante / Progresión") con texto técnico en español neutro.`;

const ZONE_ITEM_SCHEMA = {
  type: 'OBJECT',
  properties: {
    forma: { type: 'STRING', enum: ['rect', 'ellipse', 'polygon', 'triangle'] },
    x: { type: 'NUMBER' },
    y: { type: 'NUMBER' },
    width: { type: 'NUMBER' },
    height: { type: 'NUMBER' },
    points: {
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
    color: { type: 'STRING' },
    fillOpacity: { type: 'NUMBER' },
  },
  required: ['forma', 'x', 'y', 'width', 'height'],
};

function buildExerciseResponseSchema(allowedNonBallEquipment, includeRequiredInventory = false) {
  const equipmentEnum =
    Array.isArray(allowedNonBallEquipment) && allowedNonBallEquipment.length > 0
      ? allowedNonBallEquipment
      : NON_BALL_EQUIPMENT_TYPES;

  return {
    type: 'OBJECT',
    properties: {
      titulo: { type: 'STRING' },
      videoInventory: {
        type: 'OBJECT',
        properties: {
          teamACount: { type: 'INTEGER' },
          teamBCount: { type: 'INTEGER' },
          initialAssets: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                kind: { type: 'STRING' },
                x: { type: 'NUMBER' },
                y: { type: 'NUMBER' },
                note: { type: 'STRING' },
              },
              required: ['kind', 'x', 'y'],
            },
          },
          sequentialActions: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
        },
        required: ['teamACount', 'teamBCount', 'initialAssets', 'sequentialActions'],
      },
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
              enum: ALL_PITCH_MODES,
            },
            dividirEnTercios: {
              type: 'BOOLEAN',
            },
            zonasEnCancha: {
              type: 'ARRAY',
              items: ZONE_ITEM_SCHEMA,
            },
            materialesEnCancha: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  tipo: {
                    type: 'STRING',
                    enum: equipmentEnum,
                  },
                  x: { type: 'NUMBER' },
                  y: { type: 'NUMBER' },
                  color: { type: 'STRING' },
                  rotation: { type: 'NUMBER' },
                  scale: { type: 'NUMBER' },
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
                  timestampSec: { type: 'NUMBER' },
                  duracionMs: { type: 'INTEGER' },
                  jugadores: {
                    type: 'ARRAY',
                    items: {
                      type: 'OBJECT',
                      properties: {
                        id: { type: 'STRING' },
                        dorsal: { type: 'INTEGER' },
                        nombre: {
                          type: 'STRING',
                          description:
                            'Etiqueta genérica obligatoria: "Jugador <n>" (A), "Rival <n>" (B), "Equipo C <n>" (C), "Equipo D <n>" (D) o "Comodín <n>" (neutral). Prohibido usar nombres de puestos.',
                        },
                        equipo: { type: 'STRING', enum: ['A', 'B', 'C', 'D', 'neutral'] },
                        customColor: {
                          type: 'STRING',
                          description: 'Color hexadecimal opcional de camiseta/ficha (ej. "#F97316" para comodines).',
                        },
                        customTextColor: {
                          type: 'STRING',
                          description: 'Color hexadecimal opcional del texto/dorsal sobre la ficha (ej. "#0F172A").',
                        },
                        sigla: { type: 'STRING' },
                        isGK: { type: 'BOOLEAN' },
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
                        tipo: {
                          type: 'STRING',
                          enum: ALL_ARROW_TYPES,
                        },
                        x1: { type: 'NUMBER' },
                        y1: { type: 'NUMBER' },
                        x2: { type: 'NUMBER' },
                        y2: { type: 'NUMBER' },
                        cx: { type: 'NUMBER' },
                        cy: { type: 'NUMBER' },
                        color: { type: 'STRING' },
                      },
                      required: ['tipo', 'x1', 'y1', 'x2', 'y2', 'color'],
                    },
                  },
                  zonas: {
                    type: 'ARRAY',
                    items: ZONE_ITEM_SCHEMA,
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
    required: includeRequiredInventory
      ? ['titulo', 'videoInventory', 'metodologia', 'escenarios']
      : ['titulo', 'metodologia', 'escenarios'],
  };
}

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

function parseAllowedEquipmentTypes(input) {
  if (!Array.isArray(input?.allowedEquipmentTypes)) {
    return null;
  }
  const validSet = new Set(ALL_EQUIPMENT_TYPES);
  const out = [];
  const seen = new Set();
  for (const item of input.allowedEquipmentTypes) {
    if (typeof item === 'string' && validSet.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function getPitchSurfaceDescription(pitchMode, goalSide) {
  const side = goalSide === 'left' ? 'left' : 'right';
  switch (pitchMode) {
    case 'f9':
      return 'Fútbol 9 (f9): Campo adaptado. Arcos reglamentarios FIJOS YA PRESENTES en x=5.5 (izquierda, y:44.6..55.4) y x=94.5 (derecha, y:44.6..55.4). NO crear arcos en las líneas de fondo.';
    case 'f9_carriles':
      return 'Fútbol 9 (5 Carriles Tácticos, f9_carriles): Campo adaptado de Fútbol 9 con 4 líneas longitudinales discontinuas limpias sin etiquetas. Arcos reglamentarios FIJOS YA PRESENTES en x=5.5 (izquierda, y:44.6..55.4) y x=94.5 (derecha, y:44.6..55.4). NO crear arcos móviles encima de ellos.';
    case 'f11_carriles':
      return 'Fútbol 11 (5 Carriles Tácticos, f11_carriles): Campo completo con 4 líneas longitudinales discontinuas limpias sin etiquetas (2 carriles externos y 3 internos alineados al área grande). Arcos reglamentarios FIJOS YA PRESENTES en x=3.5 (izquierda, y:44.2..55.8) y x=96.5 (derecha, y:44.2..55.8). NO crear arcos móviles encima de ellos.';
    case 'media':
      return side === 'left'
        ? 'Media Cancha (media, arco izquierdo): Arco reglamentario FIJO YA PRESENTE en borde IZQUIERDO (x≈4.5, y:42.3..57.7) y círculo central a la DERECHA (x≈96). NO duplicar el arco.'
        : 'Media Cancha (media, arco derecho): Arco reglamentario FIJO YA PRESENTE en borde DERECHO (x≈95.5, y:42.3..57.7) y círculo central a la IZQUIERDA (x≈4). NO duplicar el arco.';
    case 'media_carriles':
      return side === 'left'
        ? 'Media Cancha (5 Carriles Tácticos, media_carriles, arco izquierdo): 4 líneas longitudinales discontinuas limpias alineadas al área grande y chica sin etiquetas. Arco reglamentario FIJO YA PRESENTE en borde IZQUIERDO (x≈4.5, y:42.3..57.7) y círculo central a la DERECHA (x≈96). NO duplicar el arco.'
        : 'Media Cancha (5 Carriles Tácticos, media_carriles, arco derecho): 4 líneas longitudinales discontinuas limpias alineadas al área grande y chica sin etiquetas. Arco reglamentario FIJO YA PRESENTE en borde DERECHO (x≈95.5, y:42.3..57.7) y círculo central a la IZQUIERDA (x≈4). NO duplicar el arco.';
    case 'area':
      return side === 'left'
        ? 'Área Grande / Pelota Parada (area, arco izquierdo): Arco reglamentario FIJO YA PRESENTE en borde IZQUIERDO (x≈6.5, y:38.5..61.5). NO duplicar el arco.'
        : 'Área Grande / Pelota Parada (area, arco derecho): Arco reglamentario FIJO YA PRESENTE en borde DERECHO (x≈93.5, y:38.5..61.5). NO duplicar el arco.';
    case 'liso':
      return 'Campo Liso (liso): Superficie limpia sin arcos reglamentarios fijos; usa zonas ("zonasEnCancha"/"zonas") y materiales del inventario autorizado para delimitar.';
    case 'liso_pasillos_h':
      return 'Campo Liso con 3 Pasillos Horizontales (liso_pasillos_h): Superficie limpia sin arcos reglamentarios fijos dividida en 3 bandas horizontales; usa zonas y materiales del inventario autorizado.';
    case 'liso_pasillos_v':
      return 'Campo Liso con 3 Pasillos Verticales (liso_pasillos_v): Superficie limpia sin arcos reglamentarios fijos dividida en 3 bandas verticales; usa zonas y materiales del inventario autorizado.';
    case 'f11':
    default:
      return 'Fútbol 11 (f11): Campo completo. Arcos reglamentarios FIJOS YA PRESENTES en x=3.5 (izquierda, y:44.2..55.8) y x=96.5 (derecha, y:44.2..55.8). NO crear arcos móviles encima de ellos.';
  }
}

function getFixedGoalAnchorsForServer(pitchMode, goalSide) {
  const flipped = goalSide === 'left';
  if (pitchMode === 'f9' || pitchMode === 'f9_carriles') {
    return [
      { lineX: 5.5, yMin: 44.62, yMax: 55.38, dedupRadiusX: 11, dedupMarginY: 16 },
      { lineX: 94.5, yMin: 44.62, yMax: 55.38, dedupRadiusX: 11, dedupMarginY: 16 },
    ];
  }
  if (pitchMode === 'media' || pitchMode === 'media_carriles') {
    return [
      {
        lineX: flipped ? 4.5 : 95.5,
        yMin: 42.31,
        yMax: 57.69,
        dedupRadiusX: 13,
        dedupMarginY: 20,
      },
    ];
  }
  if (pitchMode === 'area') {
    return [
      {
        lineX: flipped ? 6.5 : 93.5,
        yMin: 38.46,
        yMax: 61.54,
        dedupRadiusX: 13,
        dedupMarginY: 20,
      },
    ];
  }
  if (pitchMode === 'liso' || pitchMode === 'liso_pasillos_h' || pitchMode === 'liso_pasillos_v') {
    return [];
  }
  return [
    { lineX: 3.5, yMin: 44.15, yMax: 55.85, dedupRadiusX: 11, dedupMarginY: 16 },
    { lineX: 96.5, yMin: 44.15, yMax: 55.85, dedupRadiusX: 11, dedupMarginY: 16 },
  ];
}

function isOverlappingFixedGoalServer(x, y, anchors) {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return false;
  return anchors.some(
    (g) =>
      Math.abs(nx - g.lineX) <= g.dedupRadiusX &&
      ny >= g.yMin - g.dedupMarginY &&
      ny <= g.yMax + g.dedupMarginY
  );
}

function enforceServerConstraints(parsed, input, allowedEquipmentTypes) {
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.escenarios)) {
    return parsed;
  }

  const allowedSet =
    allowedEquipmentTypes !== null ? new Set(allowedEquipmentTypes) : null;
  const goalSide = input?.goalSide === 'left' ? 'left' : 'right';
  const espacioLower = String(input?.espacio || '').toLowerCase();
  const promptLower = String(input?.prompt || '').toLowerCase();
  const wantsLanes =
    /(?:5|cinco|4|cuatro)\s*carriles/.test(espacioLower) ||
    /(?:5|cinco|4|cuatro)\s*carriles/.test(promptLower);
  const wantsThirds =
    /3\s*zonas|tercios/.test(espacioLower) || /\btercios\b|3\s*zonas/.test(promptLower);

  parsed.escenarios = parsed.escenarios.map((esc) => {
    if (!esc || typeof esc !== 'object') return esc;
    const rawPitchMode = typeof esc.tipoCancha === 'string' ? esc.tipoCancha.trim() : '';
    const rawInputPitchMode =
      typeof input?.pitchModeActual === 'string' ? input.pitchModeActual.trim() : '';
    let pitchMode = VALID_PITCH_MODES.has(rawPitchMode)
      ? rawPitchMode
      : VALID_PITCH_MODES.has(rawInputPitchMode)
        ? rawInputPitchMode
        : 'f11';
    if (wantsLanes) {
      if (pitchMode === 'media' || espacioLower.includes('media cancha')) {
        pitchMode = 'media_carriles';
      } else if (pitchMode === 'f9') {
        pitchMode = 'f9_carriles';
      } else if (pitchMode === 'f11') {
        pitchMode = 'f11_carriles';
      }
    }
    const dividirEnTercios =
      typeof esc.dividirEnTercios === 'boolean' ? esc.dividirEnTercios || wantsThirds : wantsThirds;
    const fixedGoals = getFixedGoalAnchorsForServer(pitchMode, goalSide);

    const rawMaterials = Array.isArray(esc.materialesEnCancha)
      ? esc.materialesEnCancha
      : [];

    const filteredMaterials = rawMaterials.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (item.tipo === 'pelota') return false;
      if (allowedSet !== null && !allowedSet.has(item.tipo)) return false;
      if (
        item.tipo === 'arco' &&
        isOverlappingFixedGoalServer(item.x, item.y, fixedGoals)
      ) {
        return false;
      }
      return true;
    });

    const rawFrames = Array.isArray(esc.fotogramas) ? esc.fotogramas : [];
    const ballsAllowed = allowedSet === null || allowedSet.has('pelota');
    const filteredFrames = rawFrames.map((fg) => {
      if (!fg || typeof fg !== 'object') return fg;
      const sanitizedPlayers = Array.isArray(fg.jugadores)
        ? fg.jugadores.map((player, pIdx) => {
            if (!player || typeof player !== 'object') return player;
            const equipo = normalizeTeamIdServer(player.equipo, player);
            const rawDorsal = Number(player.dorsal);
            const dorsal =
              Number.isFinite(rawDorsal) && rawDorsal > 0
                ? Math.max(1, Math.min(99, Math.round(rawDorsal)))
                : Math.min(99, pIdx + 1);
            const cleanCustomColor = sanitizeSafeColorServer(player.customColor);
            const cleanCustomTextColor = sanitizeSafeColorServer(player.customTextColor);
            const cleanSigla =
              typeof player.sigla === 'string' && player.sigla.trim()
                ? player.sigla.trim().slice(0, 6)
                : equipo === 'neutral'
                  ? `C${Math.min(8, dorsal)}`
                  : undefined;
            const outPlayer = {
              ...player,
              equipo,
              dorsal,
              nombre: sanitizeAiPlayerLabel(equipo, dorsal),
            };
            if (cleanCustomColor) {
              outPlayer.customColor = cleanCustomColor;
            } else {
              delete outPlayer.customColor;
            }
            if (cleanCustomTextColor) {
              outPlayer.customTextColor = cleanCustomTextColor;
            } else {
              delete outPlayer.customTextColor;
            }
            if (cleanSigla) {
              outPlayer.sigla = cleanSigla;
            } else {
              delete outPlayer.sigla;
            }
            if (player.isGK === true) {
              outPlayer.isGK = true;
            } else {
              delete outPlayer.isGK;
            }
            return outPlayer;
          })
        : [];
      const sanitizedArrows = Array.isArray(fg.flechas)
        ? fg.flechas
            .filter((arrow) => arrow && typeof arrow === 'object')
            .map((arrow) => {
              const tipo = normalizeArrowTypeServer(arrow.tipo);
              const x1 = clampNormCoordServer(arrow.x1);
              const y1 = clampNormCoordServer(arrow.y1);
              const x2 = clampNormCoordServer(arrow.x2);
              const y2 = clampNormCoordServer(arrow.y2);
              if (
                x1 === undefined ||
                y1 === undefined ||
                x2 === undefined ||
                y2 === undefined
              ) {
                return null;
              }
              const cx = clampNormCoordServer(arrow.cx);
              const cy = clampNormCoordServer(arrow.cy);
              const cleanColor = sanitizeSafeColorServer(arrow.color);
              const outArrow = {
                ...arrow,
                tipo,
                x1,
                y1,
                x2,
                y2,
                color:
                  cleanColor ||
                  (tipo === 'movimiento' || tipo === 'zigzag' ? '#facc15' : '#ffffff'),
              };
              if (cx !== undefined) {
                outArrow.cx = cx;
              } else {
                delete outArrow.cx;
              }
              if (cy !== undefined) {
                outArrow.cy = cy;
              } else {
                delete outArrow.cy;
              }
              return outArrow;
            })
            .filter(Boolean)
        : [];
      return {
        ...fg,
        jugadores: sanitizedPlayers,
        pelotas: ballsAllowed && Array.isArray(fg.pelotas) ? fg.pelotas : [],
        flechas: sanitizedArrows,
      };
    });

    const nextScenario = {
      ...esc,
      tipoCancha: pitchMode,
      dividirEnTercios,
      materialesEnCancha: filteredMaterials,
      fotogramas: filteredFrames,
    };

    if (allowedEquipmentTypes !== null) {
      nextScenario.allowedEquipmentTypes = allowedEquipmentTypes;
    }

    return nextScenario;
  });

  return parsed;
}

function buildTextPrompt(input, hasVideo, allowedEquipmentTypes) {
  const surfaceSummary = getPitchSurfaceDescription(
    input.pitchModeActual || 'f11',
    input.goalSide
  );

  const inventoryRule =
    allowedEquipmentTypes !== null
      ? allowedEquipmentTypes.length > 0
        ? `- INVENTARIO ESTRICTO PERMITIDO (PROHIBIDO usar otros): ${allowedEquipmentTypes.join(', ')}`
        : '- INVENTARIO ESTRICTO: Ningún material auxiliar permitido ("materialesEnCancha": [], "pelotas": []).'
      : input.materialesDisponibles
        ? `- Materiales disponibles: ${input.materialesDisponibles}`
        : '';

  const timelineHint =
    input.videoTimelineMeta &&
    typeof input.videoTimelineMeta.durationSec === 'number' &&
    Array.isArray(input.videoTimelineMeta.keyframeTimestampsSec)
      ? `- Metadatos temporales del video: duración ${Number(
          input.videoTimelineMeta.durationSec
        ).toFixed(2)}s; puntos de cambio detectados en [${input.videoTimelineMeta.keyframeTimestampsSec
          .map((t) => `${Number(t).toFixed(2)}s`)
          .join(', ')}].`
      : '';

  const espacioStr = String(input.espacio || '');
  const overlayHint =
    /carril|tercio|3\s*zonas/i.test(espacioStr)
      ? `- Configuración espacial solicitada: ${espacioStr}. Activa "f11_carriles"/"f9_carriles"/"media_carriles" si pide 5 carriles (sin etiquetas) y "dividirEnTercios": true si pide 3 zonas/tercios.`
      : '';

  const structuredContext = [
    input.modalidad ? `- Modalidad: ${input.modalidad}` : '',
    input.cantidadJugadores ? `- Cantidad de jugadores: ${input.cantidadJugadores}` : '',
    input.espacio ? `- Espacio de trabajo: ${input.espacio}` : '',
    input.objetivoTactico ? `- Objetivo táctico: ${input.objetivoTactico}` : '',
    input.lineasTrabajo ? `- Líneas a trabajar: ${input.lineasTrabajo}` : '',
    inventoryRule,
    `- Superficie activa en pizarra: ${surfaceSummary}`,
    overlayHint,
    timelineHint,
  ]
    .filter(Boolean)
    .join('\n');

  const coachRules = sanitizeCoachRulesServer(input.coachMethodologyRules);

  const dynamicLaneMatrix = buildDynamicLaneMatrixBlock(
    input.pitchModeActual || 'f11',
    Boolean(input.isPitchFlipped)
  );
  const dynamicIntentBlock = buildDynamicIntentBlock(
    typeof input.prompt === 'string' ? input.prompt : '',
    Boolean(input.isPitchFlipped)
  );

  let baseBoardBlock = '';
  if (
    input.baseBoardSnapshot &&
    typeof input.baseBoardSnapshot === 'object' &&
    !Array.isArray(input.baseBoardSnapshot)
  ) {
    try {
      const serialized = JSON.stringify(input.baseBoardSnapshot);
      if (serialized && serialized.length <= 14000) {
        baseBoardBlock = `ESTADO BASE ACTUAL DEL LIENZO (para edición incremental: conserva intactas todas las entidades, coordenadas, flechas y zonas que no deban cambiar):\n${serialized}\n\n`;
      }
    } catch {
      baseBoardBlock = '';
    }
  }

  const promptBody =
    typeof input.prompt === 'string' && input.prompt.trim()
      ? input.prompt.trim()
      : 'Diseña una tarea táctica coherente, práctica y progresiva según los parámetros indicados.';

  return `${
    input.boardCapture
      ? 'Misión de Digitalización de Pizarra: Analiza la imagen capturada de la pizarra táctica actual. Digitaliza con exactitud las posiciones de jugadores, materiales autorizados, áreas/zonas delimitadas y flechas en el Escenario 1 ("Digitalización y Orden"), mapeando jugadas hacia los arcos fijos existentes sin duplicarlos, y propón un Escenario 2 ("Variante Metodológica").\n\n'
      : ''
  }${
    input.uploadedImage
      ? 'Misión de Visión (Boceto / Foto / Diagrama): Interpreta este boceto a mano alzada o diagrama táctico. Traduce jugadores, líneas de pase/carrera, áreas delimitadas (zonas/cuadros en "zonasEnCancha"/"zonas") y materiales autorizados a coordenadas horizontales exactas (0..100) sin desorden visual.\n\n'
      : ''
  }${
    hasVideo
      ? 'Misión de Video Multimodal: Se adjunta un video o secuencia cronológica de fotogramas clave. Completa primero "videoInventory" (cantidad exacta de jugadores por equipo, ubicación de conos/platos/pelotas en el fotograma 1 y acciones secuenciales). Luego reproduce entre 12 y 20 fotogramas reales con desplazamientos progresivos sin teletransportaciones, sincronizando "timestampSec" y "duracionMs".\n\n'
      : ''
  }${dynamicLaneMatrix}\n\n${
    dynamicIntentBlock ? `${dynamicIntentBlock}\n\n` : ''
  }${baseBoardBlock}${
    coachRules
      ? `REGLAS METODOLÓGICAS PERMANENTES DEL DT (APLICAR SIEMPRE):\n${coachRules}\n\n`
      : ''
  }Parámetros del Entrenador:
${structuredContext || '- Diseño libre según solicitud.'}

Solicitud del Entrenador:
${promptBody}`;
}

function buildMultimodalParts(input, hasVideo, hasVideoFrames, allowedEquipmentTypes) {
  const parts = [{ text: buildTextPrompt(input, hasVideo, allowedEquipmentTypes) }];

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
    const frames = input.uploadedVideoFrames.slice(0, 12);
    for (let i = 0; i < frames.length; i++) {
      const frame = frames[i];
      const frameBase64 = cleanBase64(frame?.base64);
      if (!frameBase64) continue;
      const ts = Number(frame.timestampSec || 0);
      const prevTs = i > 0 ? Number(frames[i - 1]?.timestampSec || 0) : ts;
      const delta = i > 0 ? Math.max(0, ts - prevTs) : 0;
      parts.push({
        text:
          i === 0
            ? `Fotograma clave 1/${frames.length} en t=${ts.toFixed(2)}s:`
            : `Fotograma clave ${i + 1}/${frames.length} en t=${ts.toFixed(
                2
              )}s (+${delta.toFixed(2)}s desde el anterior):`,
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

async function callGeminiEndpoint({
  apiKey,
  model,
  parts,
  responseSchema,
  temperature,
  maxOutputTokens,
  thinkingConfig,
}) {
  const endpoint = `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const generationConfig = {
    responseMimeType: 'application/json',
    responseSchema,
    temperature,
    maxOutputTokens:
      typeof maxOutputTokens === 'number' && Number.isFinite(maxOutputTokens) && maxOutputTokens > 0
        ? Math.round(maxOutputTokens)
        : FAST_MAX_OUTPUT_TOKENS,
  };

  if (thinkingConfig && typeof thinkingConfig === 'object') {
    generationConfig.thinkingConfig = thinkingConfig;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_INSTRUCTION }],
      },
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
  });

  const data = await response.json().catch(() => null);
  return { response, data };
}

async function handler(req, res) {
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

    const allowedEquipmentTypes = parseAllowedEquipmentTypes(input);
    const allowedNonBallEquipment =
      allowedEquipmentTypes !== null
        ? allowedEquipmentTypes.filter((t) => t !== 'pelota')
        : null;

    const hasVideoFrames =
      Array.isArray(input.uploadedVideoFrames) && input.uploadedVideoFrames.length > 0;
    const hasVideo = Boolean(cleanBase64(input.uploadedVideo?.base64)) || hasVideoFrames;
    const hasVisualInput =
      hasVideo ||
      Boolean(cleanBase64(input.uploadedImage?.base64)) ||
      Boolean(cleanBase64(input.boardCapture?.base64));

    const routing = resolveGeminiRouting(input, hasVisualInput);
    const parts = buildMultimodalParts(
      input,
      hasVideo,
      hasVideoFrames,
      allowedEquipmentTypes
    );
    const primarySchema = buildExerciseResponseSchema(
      allowedNonBallEquipment,
      routing.mode === 'vision'
    );

    let modelUsed = routing.model;
    let usedFallback = false;
    let geminiRes;
    let geminiData;
    try {
      const primaryAttempt = await callGeminiEndpoint({
        apiKey: geminiKey,
        model: routing.model,
        parts,
        responseSchema: primarySchema,
        temperature: routing.temperature,
        maxOutputTokens: routing.maxOutputTokens,
        thinkingConfig: routing.thinkingConfig,
      });
      geminiRes = primaryAttempt.response;
      geminiData = primaryAttempt.data;

      if (!geminiRes.ok && routing.fallbackModel) {
        const fallbackSchema = buildExerciseResponseSchema(allowedNonBallEquipment, false);
        const fallbackAttempt = await callGeminiEndpoint({
          apiKey: geminiKey,
          model: routing.fallbackModel,
          parts,
          responseSchema: fallbackSchema,
          temperature: hasVisualInput ? 0.25 : 0.5,
          maxOutputTokens: hasVisualInput ? VISION_MAX_OUTPUT_TOKENS : FAST_MAX_OUTPUT_TOKENS,
          thinkingConfig: null,
        });
        if (fallbackAttempt.response.ok || fallbackAttempt.data) {
          geminiRes = fallbackAttempt.response;
          geminiData = fallbackAttempt.data;
        }
        if (geminiRes.ok) {
          modelUsed = routing.fallbackModel;
          usedFallback = true;
        }
      }
    } finally {
      parts.length = 0;
    }

    if (!geminiRes.ok) {
      const upstreamMsg =
        (geminiData &&
          geminiData.error &&
          typeof geminiData.error.message === 'string' &&
          geminiData.error.message) ||
        `Error HTTP ${geminiRes.status} al consultar ${modelUsed}.`;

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

    const enforced = enforceServerConstraints(parsed, input, allowedEquipmentTypes);
    const responsePayload = {
      ...enforced,
      modelUsed,
      usedFallback,
    };
    res.status(200).json({
      exercise: responsePayload,
      modelUsed,
      usedFallback,
    });
  } catch (err) {
    if (res && !res.headersSent) {
      res.status(500).json({
        error: (err && err.message) || 'Error interno',
      });
    }
  }
}

handler.GEMINI_VISION_MODEL_ID = GEMINI_VISION_MODEL_ID;
handler.GEMINI_FAST_MODEL_ID = GEMINI_FAST_MODEL_ID;
handler.VISION_THINKING_BUDGET = VISION_THINKING_BUDGET;
handler.VISION_MAX_OUTPUT_TOKENS = VISION_MAX_OUTPUT_TOKENS;
handler.FAST_MAX_OUTPUT_TOKENS = FAST_MAX_OUTPUT_TOKENS;
handler.MAX_COACH_RULES_CHARS = MAX_COACH_RULES_CHARS;
handler.ALL_PITCH_MODES = ALL_PITCH_MODES;
handler.ALL_ARROW_TYPES = ALL_ARROW_TYPES;
handler.isIncrementalEditPrompt = isIncrementalEditPrompt;
handler.isDetailedTacticalPrompt = isDetailedTacticalPrompt;
handler.buildDynamicLaneMatrixBlock = buildDynamicLaneMatrixBlock;
handler.buildDynamicIntentBlock = buildDynamicIntentBlock;
handler.resolveSystemCodeFromPrompt = resolveSystemCodeFromPrompt;
handler.resolveGeminiRouting = resolveGeminiRouting;
handler.normalizeTeamIdServer = normalizeTeamIdServer;
handler.normalizeArrowTypeServer = normalizeArrowTypeServer;
handler.sanitizeSafeColorServer = sanitizeSafeColorServer;
handler.sanitizeCoachRulesServer = sanitizeCoachRulesServer;
handler.sanitizeAiPlayerLabel = sanitizeAiPlayerLabel;
handler.enforceServerConstraints = enforceServerConstraints;
handler.buildTextPrompt = buildTextPrompt;
handler.buildExerciseResponseSchema = buildExerciseResponseSchema;

module.exports = handler;
