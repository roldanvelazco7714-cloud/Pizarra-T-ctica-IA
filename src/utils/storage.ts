import {
  DEFAULT_SQUAD,
  DEFAULT_STAFF_A,
  DEFAULT_STAFF_B,
  INITIAL_BOARD_STATE,
  STARTER_LIBRARY_EXERCISES,
} from '../data/defaultData';
import { sanitizeBoardState } from '../engine/polygonValidation';
import { isValidImageDataUrl } from './imageCompression';
import { sanitizeMultilineText, sanitizeText, sanitizeTextList } from './sanitize';
import {
  BoardState,
  PhysicalLoadRecord,
  PhysicalStatus,
  PitchMode,
  PlayerPhysicalProfile,
  PreferredFoot,
  SavedExercise,
  SquadPlayer,
  TacticalSystem,
} from '../types/tactical';

const STORAGE_KEYS = {
  SQUAD: 'pizarra_tactica_squad_v1',
  CUSTOM_SYSTEMS: 'pizarra_tactica_custom_systems_v1',
  LIBRARY: 'pizarra_tactica_library_v1',
  BOARD_STATE: 'pizarra_tactica_board_state_v1',
} as const;

export function isQuotaExceededError(err: unknown): boolean {
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }
  if (typeof err === 'object' && err !== null) {
    const record = err as { name?: unknown; code?: unknown };
    return (
      record.name === 'QuotaExceededError' ||
      record.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      record.code === 22 ||
      record.code === 1014
    );
  }
  return false;
}

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const VALID_FEET = new Set<PreferredFoot>(['Derecho', 'Izquierdo', 'Ambidiestro']);
const VALID_PHYSICAL_STATUS = new Set<PhysicalStatus>(['Apto', 'Diferenciado', 'Lesionado']);

function sanitizeLoadRecord(raw: unknown, idx: number): PhysicalLoadRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const rpeRaw = typeof obj.rpe === 'number' && Number.isFinite(obj.rpe) ? obj.rpe : 5;
  const minRaw = typeof obj.minutos === 'number' && Number.isFinite(obj.minutos) ? obj.minutos : 0;
  return {
    id:
      typeof obj.id === 'string' && obj.id.trim()
        ? sanitizeText(obj.id, 60)
        : `load-${Date.now()}-${idx}`,
    fecha:
      typeof obj.fecha === 'string' && obj.fecha.trim()
        ? sanitizeText(obj.fecha, 20)
        : new Date().toISOString().slice(0, 10),
    rpe: Math.round(Math.max(1, Math.min(10, rpeRaw))),
    minutos: Math.round(Math.max(0, Math.min(600, minRaw))),
    notas: sanitizeMultilineText(obj.notas, 240),
  };
}

function sanitizePhysicalProfile(raw: unknown): PlayerPhysicalProfile | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const pesoKg =
    typeof obj.pesoKg === 'number' && Number.isFinite(obj.pesoKg) && obj.pesoKg > 0 && obj.pesoKg <= 250
      ? Number(obj.pesoKg.toFixed(1))
      : undefined;
  const alturaCm =
    typeof obj.alturaCm === 'number' &&
    Number.isFinite(obj.alturaCm) &&
    obj.alturaCm >= 50 &&
    obj.alturaCm <= 250
      ? Math.round(obj.alturaCm)
      : undefined;
  const estadoFisico =
    typeof obj.estadoFisico === 'string' &&
    VALID_PHYSICAL_STATUS.has(obj.estadoFisico as PhysicalStatus)
      ? (obj.estadoFisico as PhysicalStatus)
      : undefined;
  const historialCargas = Array.isArray(obj.historialCargas)
    ? obj.historialCargas
        .map((rec, idx) => sanitizeLoadRecord(rec, idx))
        .filter((rec): rec is PhysicalLoadRecord => rec !== null)
    : undefined;

  if (
    pesoKg === undefined &&
    alturaCm === undefined &&
    estadoFisico === undefined &&
    (!historialCargas || historialCargas.length === 0)
  ) {
    return undefined;
  }

  return {
    ...(pesoKg !== undefined ? { pesoKg } : {}),
    ...(alturaCm !== undefined ? { alturaCm } : {}),
    ...(estadoFisico !== undefined ? { estadoFisico } : {}),
    ...(historialCargas !== undefined ? { historialCargas } : {}),
  };
}

export function sanitizeSquadPlayer(raw: unknown): SquadPlayer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;

  const dorsal =
    typeof obj.dorsal === 'number' && Number.isFinite(obj.dorsal)
      ? Math.max(0, Math.min(99, Math.round(obj.dorsal)))
      : 0;
  const nombre = sanitizeText(obj.nombre, 32) || `Jugador ${dorsal || 1}`;
  const posicion = sanitizeText(obj.posicion, 10).toUpperCase() || 'JUG';
  const equipo = obj.equipo === 'B' ? 'B' : 'A';
  const esTitular = typeof obj.esTitular === 'boolean' ? obj.esTitular : true;
  const rolEntidad = obj.rolEntidad === 'staff' ? 'staff' : 'jugador';
  const sigla = sanitizeText(obj.sigla, 6) || undefined;
  const apellido = sanitizeText(obj.apellido, 40) || undefined;
  const edad =
    typeof obj.edad === 'number' && Number.isFinite(obj.edad) && obj.edad >= 4 && obj.edad <= 80
      ? Math.round(obj.edad)
      : undefined;
  const fechaNacimiento = sanitizeText(obj.fechaNacimiento, 20) || undefined;
  const categoria = sanitizeText(obj.categoria, 32) || undefined;
  const pieHabil =
    typeof obj.pieHabil === 'string' && VALID_FEET.has(obj.pieHabil as PreferredFoot)
      ? (obj.pieHabil as PreferredFoot)
      : undefined;
  const observacionesTecnicas =
    sanitizeMultilineText(obj.observacionesTecnicas, 600) || undefined;
  const fotoDataUrl = isValidImageDataUrl(obj.fotoDataUrl) ? obj.fotoDataUrl : undefined;
  const perfilFisico = sanitizePhysicalProfile(obj.perfilFisico);

  return {
    id: obj.id.trim(),
    dorsal,
    ...(sigla !== undefined ? { sigla } : {}),
    nombre,
    ...(apellido !== undefined ? { apellido } : {}),
    ...(edad !== undefined ? { edad } : {}),
    ...(fechaNacimiento !== undefined ? { fechaNacimiento } : {}),
    ...(categoria !== undefined ? { categoria } : {}),
    posicion,
    ...(pieHabil !== undefined ? { pieHabil } : {}),
    ...(observacionesTecnicas !== undefined ? { observacionesTecnicas } : {}),
    ...(fotoDataUrl !== undefined ? { fotoDataUrl } : {}),
    ...(perfilFisico !== undefined ? { perfilFisico } : {}),
    equipo,
    esTitular,
    rolEntidad,
  };
}

export function sanitizeSquad(raw: unknown): SquadPlayer[] {
  if (!Array.isArray(raw)) return [];
  const out: SquadPlayer[] = [];
  for (const item of raw) {
    const clean = sanitizeSquadPlayer(item);
    if (clean) out.push(clean);
  }
  return out;
}

const LEGACY_PROPER_NAMES = new Set<string>([
  'Martín',
  'López',
  'Gómez',
  'Silva',
  'Acuña',
  'Paredes',
  'Enzo',
  'Messi',
  'Di María',
  'Julián',
  'Nico G.',
  'Rulli',
  'Palacios',
  'Garnacho',
  'Lautaro',
]);

export function ensureSquadHasStaff(squad: SquadPlayer[]): SquadPlayer[] {
  const hasStaffA = squad.some((p) => p.equipo === 'A' && p.rolEntidad === 'staff');
  const hasStaffB = squad.some((p) => p.equipo === 'B' && p.rolEntidad === 'staff');
  if (hasStaffA && hasStaffB) return squad;
  return [
    ...squad,
    ...(hasStaffA ? [] : DEFAULT_STAFF_A),
    ...(hasStaffB ? [] : DEFAULT_STAFF_B),
  ];
}

/**
 * Automatically migrates untouched legacy default squads containing real footballer names
 * into the generic "Jugador 1..15" nomenclature while preserving custom user rosters and
 * guaranteeing DT1/DT2/PF technical staff chips exist for both teams.
 */
export function migrateLegacySquad(rawSquad: unknown): SquadPlayer[] {
  const sanitized = sanitizeSquad(rawSquad);
  if (sanitized.length === 0) {
    return DEFAULT_SQUAD;
  }

  const teamAPlayers = sanitized.filter((p) => p.equipo === 'A' && p.rolEntidad !== 'staff');
  const legacyHitCount = teamAPlayers.filter((p) => LEGACY_PROPER_NAMES.has(p.nombre)).length;

  let migrated = sanitized;
  if (legacyHitCount >= 6) {
    const defaultTeamA = DEFAULT_SQUAD.filter(
      (p) => p.equipo === 'A' && p.rolEntidad !== 'staff'
    );
    const nonTeamA = sanitized.filter((p) => p.equipo !== 'A' || p.rolEntidad === 'staff');
    migrated = [...defaultTeamA, ...nonTeamA];
  }

  return ensureSquadHasStaff(migrated);
}

/**
 * Migrates legacy default proper names inside board keyframes into generic "Jugador <dorsal>"
 * labels when detected, preserving any custom user-authored player names.
 */
export function migrateLegacyBoardState(state: BoardState): BoardState {
  const sanitized = sanitizeBoardState(state);
  const frames = sanitized.frames.map((frame) => {
    const legacyHits = frame.jugadores.filter(
      (p) => p.equipo === 'A' && p.rolEntidad !== 'staff' && LEGACY_PROPER_NAMES.has(p.nombre)
    ).length;
    if (legacyHits < 4) return frame;

    return {
      ...frame,
      jugadores: frame.jugadores.map((p) =>
        p.equipo === 'A' && p.rolEntidad !== 'staff' && LEGACY_PROPER_NAMES.has(p.nombre)
          ? { ...p, nombre: `Jugador ${p.dorsal}` }
          : p
      ),
    };
  });

  return {
    ...sanitized,
    frames,
  };
}

export function loadSquad(): SquadPlayer[] {
  try {
    const parsed = safeJsonParse<unknown>(
      localStorage.getItem(STORAGE_KEYS.SQUAD),
      DEFAULT_SQUAD
    );
    const cleaned = sanitizeSquad(parsed);
    return cleaned.length > 0 ? migrateLegacySquad(cleaned) : DEFAULT_SQUAD;
  } catch {
    return DEFAULT_SQUAD;
  }
}

export function saveSquad(squad: SquadPlayer[]): { ok: boolean; quotaExceeded: boolean } {
  try {
    const sanitized = sanitizeSquad(squad);
    localStorage.setItem(STORAGE_KEYS.SQUAD, JSON.stringify(sanitized));
    return { ok: true, quotaExceeded: false };
  } catch (err) {
    return { ok: false, quotaExceeded: isQuotaExceededError(err) };
  }
}

export function loadCustomSystems(): TacticalSystem[] {
  try {
    const parsed = safeJsonParse<TacticalSystem[]>(
      localStorage.getItem(STORAGE_KEYS.CUSTOM_SYSTEMS),
      []
    );
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomSystems(systems: TacticalSystem[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.CUSTOM_SYSTEMS, JSON.stringify(systems));
  } catch {
    // Ignore quota errors
  }
}

function sanitizeSavedExercise(ex: SavedExercise): SavedExercise {
  const sanitizedMetodologia = ex.metodologia
    ? {
        ...ex.metodologia,
        objetivoPrincipal: sanitizeMultilineText(ex.metodologia.objetivoPrincipal, 600),
        organizacion: sanitizeMultilineText(ex.metodologia.organizacion, 800),
        materiales: sanitizeTextList(ex.metodologia.materiales, 120, 30),
        reglasDeProvocacion: sanitizeTextList(ex.metodologia.reglasDeProvocacion, 240, 30),
        consignasClaves: sanitizeTextList(ex.metodologia.consignasClaves, 240, 30),
        duracionSugerida: sanitizeText(ex.metodologia.duracionSugerida, 80),
      }
    : undefined;

  return {
    ...ex,
    titulo: sanitizeText(ex.titulo, 120) || 'Ejercicio Táctico',
    fechaCreacion: sanitizeText(ex.fechaCreacion, 20) || new Date().toISOString().slice(0, 10),
    ...(sanitizedMetodologia ? { metodologia: sanitizedMetodologia } : {}),
    ...(ex.boardSnapshot ? { boardSnapshot: sanitizeBoardState(ex.boardSnapshot) } : {}),
  };
}

export function loadExerciseLibrary(): SavedExercise[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LIBRARY);
    if (!raw) return STARTER_LIBRARY_EXERCISES;
    const parsed = safeJsonParse<SavedExercise[]>(raw, STARTER_LIBRARY_EXERCISES);
    if (!Array.isArray(parsed)) return STARTER_LIBRARY_EXERCISES;
    return parsed.map(sanitizeSavedExercise);
  } catch {
    return STARTER_LIBRARY_EXERCISES;
  }
}

export function saveExerciseLibrary(exercises: SavedExercise[]): void {
  try {
    const sanitized = exercises.map(sanitizeSavedExercise);
    localStorage.setItem(STORAGE_KEYS.LIBRARY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota errors
  }
}

const VALID_PERSISTED_PITCH_MODES = new Set<PitchMode>([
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

export function loadBoardState(): BoardState {
  try {
    const parsed = safeJsonParse<BoardState | null>(
      localStorage.getItem(STORAGE_KEYS.BOARD_STATE),
      null
    );
    if (
      parsed &&
      Array.isArray(parsed.frames) &&
      parsed.frames.length > 0 &&
      parsed.teamAppearance
    ) {
      const safePitchMode: PitchMode = VALID_PERSISTED_PITCH_MODES.has(parsed.pitchMode)
        ? parsed.pitchMode
        : INITIAL_BOARD_STATE.pitchMode;
      return migrateLegacyBoardState({
        ...INITIAL_BOARD_STATE,
        ...parsed,
        pitchMode: safePitchMode,
        activeFrameIndex: Math.min(
          Math.max(0, parsed.activeFrameIndex || 0),
          parsed.frames.length - 1
        ),
      });
    }
    return sanitizeBoardState(INITIAL_BOARD_STATE);
  } catch {
    return sanitizeBoardState(INITIAL_BOARD_STATE);
  }
}

export function saveBoardState(state: BoardState): void {
  try {
    localStorage.setItem(
      STORAGE_KEYS.BOARD_STATE,
      JSON.stringify(sanitizeBoardState(state))
    );
  } catch {
    // Ignore quota errors
  }
}

export function clearAllAppStorage(): void {
  try {
    Object.values(STORAGE_KEYS).forEach((k) => {
      localStorage.removeItem(k);
    });
  } catch {
    // Ignore
  }
}
