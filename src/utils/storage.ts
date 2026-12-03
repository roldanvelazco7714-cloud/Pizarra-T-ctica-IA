import {
  DEFAULT_SQUAD,
  DEFAULT_STAFF_A,
  DEFAULT_STAFF_B,
  INITIAL_BOARD_STATE,
  STARTER_LIBRARY_EXERCISES,
} from '../data/defaultData';
import { sanitizeBoardState } from '../engine/polygonValidation';
import {
  BoardState,
  SavedExercise,
  SquadPlayer,
  TacticalSystem,
} from '../types/tactical';

const STORAGE_KEYS = {
  API_KEY: 'pizarra_tactica_gemini_api_key',
  SQUAD: 'pizarra_tactica_squad_v1',
  CUSTOM_SYSTEMS: 'pizarra_tactica_custom_systems_v1',
  LIBRARY: 'pizarra_tactica_library_v1',
  BOARD_STATE: 'pizarra_tactica_board_state_v1',
} as const;

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadApiKey(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.API_KEY) || '';
  } catch {
    return '';
  }
}

export function saveApiKey(key: string): void {
  try {
    if (key.trim()) {
      localStorage.setItem(STORAGE_KEYS.API_KEY, key.trim());
    } else {
      localStorage.removeItem(STORAGE_KEYS.API_KEY);
    }
  } catch {
    // Ignore quota errors
  }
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
export function migrateLegacySquad(squad: SquadPlayer[]): SquadPlayer[] {
  const teamAPlayers = squad.filter((p) => p.equipo === 'A' && p.rolEntidad !== 'staff');
  const legacyHitCount = teamAPlayers.filter((p) => LEGACY_PROPER_NAMES.has(p.nombre)).length;

  let migrated = squad;
  if (legacyHitCount >= 6) {
    const defaultTeamA = DEFAULT_SQUAD.filter(
      (p) => p.equipo === 'A' && p.rolEntidad !== 'staff'
    );
    const nonTeamA = squad.filter((p) => p.equipo !== 'A' || p.rolEntidad === 'staff');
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
    const parsed = safeJsonParse<SquadPlayer[]>(
      localStorage.getItem(STORAGE_KEYS.SQUAD),
      DEFAULT_SQUAD
    );
    return Array.isArray(parsed) && parsed.length > 0
      ? migrateLegacySquad(parsed)
      : DEFAULT_SQUAD;
  } catch {
    return DEFAULT_SQUAD;
  }
}

export function saveSquad(squad: SquadPlayer[]): void {
  try {
    localStorage.setItem(STORAGE_KEYS.SQUAD, JSON.stringify(squad));
  } catch {
    // Ignore quota errors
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

export function loadExerciseLibrary(): SavedExercise[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LIBRARY);
    if (!raw) return STARTER_LIBRARY_EXERCISES;
    const parsed = safeJsonParse<SavedExercise[]>(raw, STARTER_LIBRARY_EXERCISES);
    if (!Array.isArray(parsed)) return STARTER_LIBRARY_EXERCISES;
    return parsed.map((ex) =>
      ex.boardSnapshot
        ? { ...ex, boardSnapshot: sanitizeBoardState(ex.boardSnapshot) }
        : ex
    );
  } catch {
    return STARTER_LIBRARY_EXERCISES;
  }
}

export function saveExerciseLibrary(exercises: SavedExercise[]): void {
  try {
    const sanitized = exercises.map((ex) =>
      ex.boardSnapshot
        ? { ...ex, boardSnapshot: sanitizeBoardState(ex.boardSnapshot) }
        : ex
    );
    localStorage.setItem(STORAGE_KEYS.LIBRARY, JSON.stringify(sanitized));
  } catch {
    // Ignore quota errors
  }
}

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
      return migrateLegacyBoardState({
        ...INITIAL_BOARD_STATE,
        ...parsed,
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
      if (k !== STORAGE_KEYS.API_KEY) {
        localStorage.removeItem(k);
      }
    });
  } catch {
    // Ignore
  }
}
