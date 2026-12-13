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
      ? parsed.patronesModelo.filter(isValidPattern).slice(0, MAX_LEARNED_MEMORY_ITEMS)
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
  boardState: BoardState
): CoachProfileMemory {
  const cleanTitle = title.trim().slice(0, 80) || `Patrón ${profile.patronesModelo.length + 1}`;
  const entry: CoachModelPattern = {
    id: `pat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    pitchType: boardState.pitchMode,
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

export function addCorrectedAntipatternToProfile(
  profile: CoachProfileMemory,
  errorDetectado: string,
  boardState: BoardState
): CoachProfileMemory {
  const cleanError = errorDetectado.trim().slice(0, 160) || 'Error táctico corregido por el DT';
  const entry: CoachCorrectedAntipattern = {
    id: `anti-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    errorDetectado: cleanError,
    reglaEvitar: `PROHIBIDO repetir: ${cleanError}`,
    disposicionCorregidaCompacta: buildCompactBoardDispositionSummary(boardState),
    createdAt: new Date().toISOString().slice(0, 10),
    enabled: true,
  };
  const maxAnti = Math.max(1, MAX_LEARNED_MEMORY_ITEMS - profile.patronesModelo.length);
  return {
    ...profile,
    antipatronesCorregidos: [entry, ...profile.antipatronesCorregidos].slice(0, maxAnti),
  };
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
  extraCustomNotes?: string
): string {
  if (!profile.enabled) return '';
  const sections: string[] = [];

  const activeBase = profile.reglasBase.filter((r) => r.enabled);
  if (activeBase.length > 0) {
    sections.push(
      '[REGLAS METODOLÓGICAS BASE DEL DT]:\n' +
        activeBase.map((r, i) => `${i + 1}. ${r.title}: ${r.text}`).join('\n')
    );
  }

  // Enforce combined cap of MAX_LEARNED_MEMORY_ITEMS (12) for learned patterns + antipatterns
  const activeAnti = profile.antipatronesCorregidos
    .filter((a) => a.enabled)
    .slice(0, MAX_LEARNED_MEMORY_ITEMS);
  const remainingSlots = Math.max(0, MAX_LEARNED_MEMORY_ITEMS - activeAnti.length);
  const activePatterns = profile.patronesModelo.slice(0, remainingSlots);

  if (activeAnti.length > 0) {
    sections.push(
      '[PROHIBICIONES APRENDIDAS 🚫]:\n' +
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

  const cleanExtra = (extraCustomNotes || '').trim();
  if (cleanExtra) {
    sections.push(`[NOTAS ADICIONALES DEL DT]:\n${cleanExtra}`);
  }

  const combined = sections.join('\n\n').trim();
  return combined.length > MAX_SERIALIZED_MEMORY_CHARS
    ? `${combined.slice(0, MAX_SERIALIZED_MEMORY_CHARS - 3)}...`
    : combined;
}
