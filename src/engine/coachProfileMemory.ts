import { BoardState, PitchMode } from '../types/tactical';

export const COACH_PROFILE_MEMORY_STORAGE_KEY = 'ptia_coach_profile_memory_v1';
export const MAX_LEARNED_MEMORY_ITEMS = 12;
export const MAX_SERIALIZED_MEMORY_CHARS = 2700; // Strictly < 750 tokens (~3.6 chars/token)

export interface CoachBaseRule {
  id: string;
  title: string;
  text: string;
  enabled: boolean;
}

export interface CoachModelPattern {
  id: string;
  title: string;
  pitchType: PitchMode;
  modality?: string;
  fieldType?: PitchMode;
  isPitchFlipped?: boolean;
  createdAt: string;
  compactSummary: string;
  boardSnapshot?: BoardState;
}

export interface CoachCorrectedAntipattern {
  id: string;
  errorDetectado: string;
  reglaEvitar: string;
  disposicionCorregidaCompacta: string;
  createdAt: string;
  enabled: boolean;
}

export interface CoachProfileMemory {
  version: 1;
  enabled: boolean;
  reglasBase: CoachBaseRule[];
  patronesModelo: CoachModelPattern[];
  antipatronesCorregidos: CoachCorrectedAntipattern[];
}

export const DEFAULT_COACH_BASE_RULES: ReadonlyArray<CoachBaseRule> = [
  {
    id: 'base-1',
    title: 'Carriles y amplitud',
    text: 'Ocupación racional de los 5 carriles (exteriores, interiores y central); prohibido amontonar fichas en una misma línea o subzona.',
    enabled: true,
  },
  {
    id: 'base-2',
    title: 'Triangulaciones limpias',
    text: 'Garantizar al poseedor 2 a 3 líneas de pase en ángulos distintos sin atravesar rivales.',
    enabled: true,
  },
  {
    id: 'base-3',
    title: 'Secuencia táctica lógica',
    text: 'Sincronizar desmarque y perfilamiento previo antes de cada pase; el balón nunca viaja hacia un receptor estático o mal perfilado.',
    enabled: true,
  },
  {
    id: 'base-4',
    title: 'Rol y contraste de comodines',
    text: 'Ubicar C1..C8 como apoyos neutrales por fuera o entre líneas para dar superioridad numérica, siempre en un color distinto al de los equipos en cancha.',
    enabled: true,
  },
  {
    id: 'base-5',
    title: 'Arcos y arqueros bien orientados',
    text: 'Todo arco móvil apunta siempre hacia el interior del campo (x = 50 / y = 50) y todo arquero o cierre de arco se ubica centrado bajo los tres palos.',
    enabled: true,
  },
  {
    id: 'base-6',
    title: 'Orden posicional y cero caos',
    text: 'Los jugadores o bloques cuyo desplazamiento no fue pedido permanecen en su zona; prohibido inventar presiones desordenadas o cruces sin sentido táctico.',
    enabled: true,
  },
  {
    id: 'base-7',
    title: 'Transiciones inmediatas',
    text: 'Tras recuperar el balón, asegurar el primer pase fuera de la zona de presión; tras perderlo, activar presión inmediata del jugador más cercano.',
    enabled: true,
  },
  {
    id: 'base-8',
    title: 'Coherencia de formato y etapa',
    text: 'Adaptar distancias, dimensiones y cantidad de jugadores a la modalidad elegida (Fútbol 11, Fútbol 9 formativo o espacio reducido).',
    enabled: true,
  },
  {
    id: 'base-9',
    title: 'Limpieza espacial y materiales',
    text: 'Mantener separación mínima (>= 6.5 unidades) entre fichas y utilizar conos o platos exclusivamente para delimitar zonas funcionales claras.',
    enabled: true,
  },
  {
    id: 'base-10',
    title: 'Soporte inteligente para principiantes',
    text: 'Si el prompt del entrenador es corto, vago o incompleto, estructurar automáticamente una tarea válida con superioridad numérica clara, objetivo táctico definido, reglas de provocación simples y consignas pedagógicas accionables.',
    enabled: true,
  },
];

export function createDefaultCoachProfileMemory(): CoachProfileMemory {
  return {
    version: 1,
    enabled: true,
    reglasBase: DEFAULT_COACH_BASE_RULES.map((r) => ({ ...r })),
    patronesModelo: [],
    antipatronesCorregidos: [],
  };
}

export function buildCompactBoardDispositionSummary(boardState: BoardState): string {
  const f0 = boardState.frames[0];
  const players = f0?.jugadores || [];
  const counts: Record<string, number> = {};
  for (const p of players) {
    counts[p.equipo] = (counts[p.equipo] ?? 0) + 1;
  }
  const teamStr = Object.entries(counts)
    .map(([k, v]) => `${k}:${v}`)
    .join(',');
  const goals = boardState.equipment
    .filter((e) => e.tipo === 'arco')
    .map((g) => `arco(${Math.round(g.x)},${Math.round(g.y)},rot=${g.rotation ?? 0})`)
    .join(';');
  const sampleCoords = players
    .slice(0, 12)
    .map((p) => `${p.sigla || `${p.equipo}${p.dorsal}`}(${Math.round(p.x)},${Math.round(p.y)})`)
    .join(' ');
  return `pitch=${boardState.pitchMode};eq=[${teamStr}];${goals ? `goals=[${goals}];` : ''}pos=[${sampleCoords}]`.slice(
    0,
    240
  );
}

function isValidBaseRule(item: unknown): item is CoachBaseRule {
  if (!item || typeof item !== 'object') return false;
  const r = item as Partial<CoachBaseRule>;
  return (
    typeof r.id === 'string' &&
    typeof r.title === 'string' &&
    typeof r.text === 'string' &&
    typeof r.enabled === 'boolean'
  );
}

function isValidPattern(item: unknown): item is CoachModelPattern {
  if (!item || typeof item !== 'object') return false;
  const p = item as Partial<CoachModelPattern>;
  return (
    typeof p.id === 'string' &&
    typeof p.title === 'string' &&
    typeof p.pitchType === 'string' &&
    typeof p.compactSummary === 'string'
  );
}

function isValidAntipattern(item: unknown): item is CoachCorrectedAntipattern {
  if (!item || typeof item !== 'object') return false;
  const a = item as Partial<CoachCorrectedAntipattern>;
  return (
    typeof a.id === 'string' &&
    typeof a.errorDetectado === 'string' &&
    typeof a.reglaEvitar === 'string' &&
    typeof a.disposicionCorregidaCompacta === 'string' &&
    typeof a.enabled === 'boolean'
  );
}

function hydrateModelPattern(raw: CoachModelPattern): CoachModelPattern {
  const fieldType: PitchMode = raw.fieldType ?? raw.pitchType;
  const isPitchFlipped = raw.isPitchFlipped ?? Boolean(raw.boardSnapshot?.isPitchFlipped ?? false);
  const modality =
    raw.modality ??
    (fieldType === 'f9' || fieldType === 'f9_carriles' ? 'Fútbol 9' : 'Fútbol 11');
  return {
    ...raw,
    modality,
    fieldType,
    isPitchFlipped,
  };
}

export function readCoachProfileMemory(): CoachProfileMemory {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return createDefaultCoachProfileMemory();
    }
    const raw = window.localStorage.getItem(COACH_PROFILE_MEMORY_STORAGE_KEY);
    if (!raw) return createDefaultCoachProfileMemory();
    const parsed = JSON.parse(raw) as Partial<CoachProfileMemory>;
    if (!parsed || typeof parsed !== 'object') {
      return createDefaultCoachProfileMemory();
    }
    const validRules = Array.isArray(parsed.reglasBase)
      ? parsed.reglasBase.filter(isValidBaseRule)
      : [];
    const reglasBase =
      validRules.length > 0 ? validRules : DEFAULT_COACH_BASE_RULES.map((r) => ({ ...r }));
    const patronesModelo = Array.isArray(parsed.patronesModelo)
      ? parsed.patronesModelo
          .filter(isValidPattern)
          .slice(0, MAX_LEARNED_MEMORY_ITEMS)
          .map(hydrateModelPattern)
      : [];
    const antipatronesCorregidos = Array.isArray(parsed.antipatronesCorregidos)
      ? parsed.antipatronesCorregidos
          .filter(isValidAntipattern)
          .slice(0, MAX_LEARNED_MEMORY_ITEMS)
      : [];
    return {
      version: 1,
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      reglasBase,
      patronesModelo,
      antipatronesCorregidos,
    };
  } catch {
    return createDefaultCoachProfileMemory();
  }
}

export function saveCoachProfileMemory(profile: CoachProfileMemory): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(COACH_PROFILE_MEMORY_STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    // Handle QuotaExceededError gracefully by stripping heavy boardSnapshots while preserving rules & summaries
    try {
      const compactProfile: CoachProfileMemory = {
        ...profile,
        patronesModelo: profile.patronesModelo.map((p) => ({
          ...p,
          boardSnapshot: undefined,
        })),
      };
      window.localStorage.setItem(COACH_PROFILE_MEMORY_STORAGE_KEY, JSON.stringify(compactProfile));
      return true;
    } catch {
      return false;
    }
  }
}

export function addModelPatternToProfile(
  profile: CoachProfileMemory,
  title: string,
  boardState: BoardState,
  modality?: string
): CoachProfileMemory {
  const cleanTitle = title.trim().slice(0, 80) || `Patrón ${profile.patronesModelo.length + 1}`;
  const inferredModality =
    modality?.trim() ||
    (boardState.pitchMode === 'f9' || boardState.pitchMode === 'f9_carriles'
      ? 'Fútbol 9'
      : 'Fútbol 11');
  const entry: CoachModelPattern = {
    id: `pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    pitchType: boardState.pitchMode,
    modality: inferredModality,
    fieldType: boardState.pitchMode,
    isPitchFlipped: Boolean(boardState.isPitchFlipped),
    createdAt: new Date().toISOString().slice(0, 10),
    compactSummary: buildCompactBoardDispositionSummary(boardState),
    boardSnapshot: JSON.parse(JSON.stringify(boardState)) as BoardState,
  };
  const maxPatterns = Math.max(
    1,
    MAX_LEARNED_MEMORY_ITEMS - profile.antipatronesCorregidos.filter((a) => a.enabled).length
  );
  return {
    ...profile,
    patronesModelo: [entry, ...profile.patronesModelo].slice(0, maxPatterns),
  };
}

export function buildCorrectionDiffSummary(
  beforeSnapshot: BoardState | null | undefined,
  afterSnapshot: BoardState
): string {
  const afterSummary = buildCompactBoardDispositionSummary(afterSnapshot);
  if (!beforeSnapshot) return afterSummary;
  const beforePlayers = beforeSnapshot.frames[0]?.jugadores || [];
  const afterPlayers = afterSnapshot.frames[0]?.jugadores || [];
  const beforeById = new Map(beforePlayers.map((p) => [p.id, p]));
  const afterById = new Map(afterPlayers.map((p) => [p.id, p]));

  const moved: string[] = [];
  const removed: string[] = [];
  for (const bp of beforePlayers) {
    const ap = afterById.get(bp.id);
    const lbl = bp.sigla || `${bp.equipo}${bp.dorsal}`;
    if (!ap) {
      removed.push(lbl);
    } else if (Math.hypot(ap.x - bp.x, ap.y - bp.y) >= 2.5) {
      moved.push(`${lbl}:(${Math.round(bp.x)},${Math.round(bp.y)})->(${Math.round(ap.x)},${Math.round(ap.y)})`);
    }
  }
  const added: string[] = [];
  for (const ap of afterPlayers) {
    if (!beforeById.has(ap.id)) {
      const lbl = ap.sigla || `${ap.equipo}${ap.dorsal}`;
      added.push(`${lbl}@(${Math.round(ap.x)},${Math.round(ap.y)})`);
    }
  }

  const diffParts: string[] = [];
  if (removed.length > 0) diffParts.push(`del=[${removed.slice(0, 6).join(',')}]`);
  if (moved.length > 0) diffParts.push(`mov=[${moved.slice(0, 5).join(' ')}]`);
  if (added.length > 0) diffParts.push(`add=[${added.slice(0, 4).join(',')}]`);

  return diffParts.length > 0
    ? `${diffParts.join('; ')} | ${afterSummary}`.slice(0, 260)
    : afterSummary;
}

export function addCorrectedAntipatternToProfile(
  profile: CoachProfileMemory,
  errorDetectado: string,
  boardState: BoardState,
  beforeAiSnapshot?: BoardState | null
): CoachProfileMemory {
  const cleanError = errorDetectado.trim().slice(0, 160) || 'Error táctico corregido por el DT';
  const entry: CoachCorrectedAntipattern = {
    id: `anti-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    errorDetectado: cleanError,
    reglaEvitar: `PROHIBIDO repetir: ${cleanError}`,
    disposicionCorregidaCompacta: buildCorrectionDiffSummary(beforeAiSnapshot, boardState),
    createdAt: new Date().toISOString().slice(0, 10),
    enabled: true,
  };
  const maxAnti = Math.max(1, MAX_LEARNED_MEMORY_ITEMS - profile.patronesModelo.length);
  return {
    ...profile,
    antipatronesCorregidos: [entry, ...profile.antipatronesCorregidos].slice(0, maxAnti),
  };
}

export function updateModelPatternTitleInProfile(
  profile: CoachProfileMemory,
  patternId: string,
  newTitle: string
): CoachProfileMemory {
  const clean = newTitle.trim().slice(0, 80);
  if (!clean) return profile;
  return {
    ...profile,
    patronesModelo: profile.patronesModelo.map((p) =>
      p.id === patternId ? { ...p, title: clean } : p
    ),
  };
}

export function updateAntipatternInProfile(
  profile: CoachProfileMemory,
  antipatternId: string,
  newErrorText: string
): CoachProfileMemory {
  const clean = newErrorText.trim().slice(0, 160);
  if (!clean) return profile;
  return {
    ...profile,
    antipatronesCorregidos: profile.antipatronesCorregidos.map((a) =>
      a.id === antipatternId
        ? { ...a, errorDetectado: clean, reglaEvitar: `PROHIBIDO repetir: ${clean}` }
        : a
    ),
  };
}

const PATTERN_STOPWORDS = new Set([
  'de',
  'la',
  'el',
  'en',
  'con',
  'sin',
  'para',
  'por',
  'los',
  'las',
  'del',
  'una',
  'uno',
  'que',
  'sobre',
  'contra',
  'equipo',
  'ejercicio',
  'tarea',
]);

function normalizeKeywordTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !PATTERN_STOPWORDS.has(tok));
}

/**
 * Matches the user prompt against saved ⭐ Model Patterns by intent or overlapping keywords
 * (e.g. "mi salida", "salida de balón", "Fútbol 9") so saved Team A coordinates can be injected.
 */
export function findMatchingModelPattern(
  profile: CoachProfileMemory | undefined | null,
  promptText?: string,
  activePitchMode?: PitchMode
): CoachModelPattern | null {
  if (!profile || !profile.enabled || profile.patronesModelo.length === 0) return null;
  const rawPrompt = (promptText || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (!rawPrompt) return null;

  // Never inject build-out Model Patterns ⭐ when the prompt explicitly asks for a multizone /
  // corridor reduced game (e.g. "3 rectángulos", "3 zonas", "pasillo central", "multizona", "dividido en")
  if (
    /\b(?:(?:3|tres)\s+rectangulos?|(?:3|tres)\s+zonas?|pasillo\s+(?:vertical\s+)?central|multizona|dividid[oa]\s+en)\b/.test(
      rawPrompt
    )
  ) {
    return null;
  }

  const promptTokens = new Set(normalizeKeywordTokens(rawPrompt));
  const explicitPersonalRef =
    /\b(?:mi\s+(?:salida|patron|estructura|modelo|sistema|presion)|patron\s+(?:guardado|modelo)|como\s+siempre)\b/.test(
      rawPrompt
    );

  let best: { pattern: CoachModelPattern; score: number } | null = null;
  for (const pat of profile.patronesModelo) {
    if (!pat.boardSnapshot || !pat.boardSnapshot.frames[0]?.jugadores?.length) continue;
    const normTitle = pat.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    const titleTokens = normalizeKeywordTokens(
      `${pat.title} ${pat.modality || ''} ${pat.fieldType || pat.pitchType}`
    );

    let score = 0;
    if (normTitle.length >= 4 && rawPrompt.includes(normTitle)) {
      score += 6;
    }
    let overlap = 0;
    for (const tok of titleTokens) {
      if (promptTokens.has(tok)) overlap += 1;
    }
    score += overlap * 2;
    if (explicitPersonalRef && overlap >= 1) {
      score += 4;
    }
    if (activePitchMode && (pat.fieldType ?? pat.pitchType) === activePitchMode && overlap >= 1) {
      score += 1;
    }

    const threshold = explicitPersonalRef ? 4 : 4;
    if (score >= threshold && (!best || score > best.score)) {
      best = { pattern: pat, score };
    }
  }

  return best ? best.pattern : null;
}

export interface AntipatternPostConstraints {
  forbidThirdsZonesOverlay: boolean;
  forbidAutoFillRivals: boolean;
  exactRivalCap: number | null;
}

/**
 * Extracts deterministic post-processor guardrails from active 🚫 Learned Prohibitions
 * so the TypeScript post-processor enforces them even if the LLM forgets.
 */
export function extractActiveAntipatternConstraints(
  profile: CoachProfileMemory | undefined | null
): AntipatternPostConstraints {
  if (!profile || !profile.enabled) {
    return { forbidThirdsZonesOverlay: false, forbidAutoFillRivals: false, exactRivalCap: null };
  }

  let forbidThirdsZonesOverlay = false;
  let forbidAutoFillRivals = false;
  let exactRivalCap: number | null = null;

  for (const anti of profile.antipatronesCorregidos) {
    if (!anti.enabled) continue;
    const norm = `${anti.errorDetectado} ${anti.reglaEvitar}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (
      /\b(?:zona\s*1|zona\s*2|zona\s*3|tercios|dividir\s+en\s+zonas|zonas\s+sobre|etiquetas\s+de\s+zona)\b/.test(
        norm
      )
    ) {
      forbidThirdsZonesOverlay = true;
    }
    if (
      /\b(?:rellenar|auto[\s-]?rellen|9\s*\/\s*9|11\s*\/\s*11|rivales\s+extra|mas\s+rivales|agregar\s+rivales|completar\s+(?:equipo\s*b|rivales))\b/.test(
        norm
      )
    ) {
      forbidAutoFillRivals = true;
    }
    // Only extract a total rival cap if the prohibition doesn't describe split sub-groups
    // (e.g. ignore partial counts like "ubicar 3 rojos arriba y un rojo atrás").
    const describesSplitSubgroup =
      /\b(?:y\s+(?:un|una|uno|dos|tres|\d)\s+(?:roj[oa]s?|rivales?|jugadores?)|mas\s+(?:un|una|uno|\d)\s+(?:roj[oa]s?|rivales?|jugadores?))\b/.test(
        norm
      );
    const capMatch = describesSplitSubgroup
      ? null
      : norm.match(/\b(?:solo|unicamente|maximo|exactamente)\s+(\d{1,2})\s+rivales?\b/);
    if (capMatch) {
      const n = parseInt(capMatch[1], 10);
      if (Number.isFinite(n) && n >= 1 && n <= 10) {
        exactRivalCap = exactRivalCap === null ? n : Math.min(exactRivalCap, n);
        forbidAutoFillRivals = true;
      }
    }
  }

  return { forbidThirdsZonesOverlay, forbidAutoFillRivals, exactRivalCap };
}

export function resetBaseRulesInProfile(profile: CoachProfileMemory): CoachProfileMemory {
  return {
    ...profile,
    reglasBase: DEFAULT_COACH_BASE_RULES.map((r) => ({ ...r })),
  };
}

/**
 * Serializes active Base Rules + ⭐ Model Patterns + 🚫 Corrected Antipatterns into a compact
 * prompt block strictly capped under MAX_SERIALIZED_MEMORY_CHARS (< 750 tokens).
 */
export function serializeCoachProfileForPrompt(
  profile: CoachProfileMemory,
  extraCustomNotes?: string,
  options?: {
    promptText?: string;
    activePitchMode?: PitchMode;
    isPitchFlipped?: boolean;
  }
): string {
  if (!profile.enabled) return '';
  const sections: string[] = [];

  const matchedPattern = options?.promptText
    ? findMatchingModelPattern(profile, options.promptText, options.activePitchMode)
    : null;
  if (matchedPattern && matchedPattern.boardSnapshot?.frames[0]?.jugadores?.length) {
    const shouldMirrorX =
      Boolean(options?.isPitchFlipped ?? false) !== Boolean(matchedPattern.isPitchFlipped ?? false);
    const teamACoords = matchedPattern.boardSnapshot.frames[0].jugadores
      .filter((p) => p.equipo === 'A')
      .map((p) => {
        const px = shouldMirrorX ? Number((100 - p.x).toFixed(1)) : Number(p.x.toFixed(1));
        const py = Number(p.y.toFixed(1));
        return `#${p.dorsal}(${px},${py})`;
      })
      .join(' ');
    if (teamACoords) {
      sections.push(
        `[PLANTILLA BASE OBLIGATORIA ⭐ "${matchedPattern.title}" (${matchedPattern.modality || matchedPattern.pitchType})]:\nUsa estas coordenadas exactas de Equipo A como base obligatoria y adapta solo los elementos nuevos pedidos en el prompt: ${teamACoords}`
      );
    }
  }

  // Enforce combined cap of MAX_LEARNED_MEMORY_ITEMS (12) for learned patterns + antipatterns
  const activeAnti = profile.antipatronesCorregidos
    .filter((a) => a.enabled)
    .slice(0, MAX_LEARNED_MEMORY_ITEMS);
  const remainingSlots = Math.max(0, MAX_LEARNED_MEMORY_ITEMS - activeAnti.length);
  const activePatterns = profile.patronesModelo.slice(0, remainingSlots);

  if (activeAnti.length > 0) {
    sections.push(
      '[PROHIBICIONES APRENDIDAS 🚫 — PRIORIDAD ABSOLUTA]:\n' +
        activeAnti
          .map((a) => `- ${a.reglaEvitar} | Ref corregida: ${a.disposicionCorregidaCompacta}`)
          .join('\n')
    );
  }

  if (activePatterns.length > 0) {
    sections.push(
      '[PATRONES MODELO APROBADOS ⭐]:\n' +
        activePatterns.map((p) => `- ${p.title}: ${p.compactSummary}`).join('\n')
    );
  }

  const activeBase = profile.reglasBase.filter((r) => r.enabled);
  if (activeBase.length > 0) {
    sections.push(
      '[REGLAS METODOLÓGICAS BASE DEL DT]:\n' +
        activeBase.map((r, i) => `${i + 1}. ${r.title}: ${r.text}`).join('\n')
    );
  }

  const cleanExtra = (extraCustomNotes || '').trim();
  if (cleanExtra) {
    sections.push(`[NOTAS ADICIONALES DEL DT]:\n${cleanExtra}`);
  }

  const combined = sections.join('\n\n').trim();
  return combined.length > MAX_SERIALIZED_MEMORY_CHARS
    ? `${combined.slice(0, MAX_SERIALIZED_MEMORY_CHARS - 3)}...`
    : combined;
}
