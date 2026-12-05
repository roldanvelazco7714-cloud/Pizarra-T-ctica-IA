import {
  DEFAULT_SQUAD,
  DEFAULT_TEAM_APPEARANCE,
  INITIAL_BOARD_STATE,
  STARTER_LIBRARY_EXERCISES,
} from '../data/defaultData';
import { sanitizeBoardState } from '../engine/polygonValidation';
import {
  isQuotaExceededError,
  migrateLegacyBoardState,
  migrateLegacySquad,
  sanitizeSquad,
} from './storage';
import {
  BoardState,
  SavedExercise,
  SquadPlayer,
  TacticalSystem,
  TeamAppearance,
  TrainerProfile,
  TrainerProfilePreferences,
} from '../types/tactical';

const PROFILES_KEY = 'pizarra_tactica_trainer_profiles_v1';
const ACTIVE_PROFILE_ID_KEY = 'pizarra_tactica_active_profile_id_v1';

export interface ProfilePersistenceAdapter {
  loadAll: () => TrainerProfile[];
  saveAll: (profiles: TrainerProfile[]) => void;
  getActiveProfileId: () => string | null;
  setActiveProfileId: (id: string) => void;
  /** Optional remote sync hook for cloud identity backends */
  syncRemote?: (profile: TrainerProfile) => Promise<void>;
}

export const DEFAULT_TRAINER_PREFERENCES: TrainerProfilePreferences = {
  defaultPitchMode: 'f11',
  defaultBoardMode: 'animation',
  preferredFormation: '1-4-3-3',
  aiContextualMemory: '',
  smartPassingEnabled: true,
};

function sanitizeProfile(profile: TrainerProfile): TrainerProfile {
  const cleanSquad = sanitizeSquad(profile.squad);
  return {
    ...profile,
    preferences: {
      ...DEFAULT_TRAINER_PREFERENCES,
      ...(profile.preferences || {}),
    },
    teamAppearance: profile.teamAppearance || DEFAULT_TEAM_APPEARANCE,
    squad: cleanSquad.length > 0 ? migrateLegacySquad(cleanSquad) : DEFAULT_SQUAD,
    customSystems: Array.isArray(profile.customSystems) ? profile.customSystems : [],
    library: Array.isArray(profile.library)
      ? profile.library.map((ex) =>
          ex.boardSnapshot
            ? { ...ex, boardSnapshot: sanitizeBoardState(ex.boardSnapshot) }
            : ex
        )
      : STARTER_LIBRARY_EXERCISES,
    boardState: migrateLegacyBoardState(profile.boardState || INITIAL_BOARD_STATE),
  };
}

export function createDefaultTrainerProfile(
  overrides?: Partial<Pick<TrainerProfile, 'nombre' | 'rol' | 'club'>> & {
    boardState?: BoardState;
    squad?: SquadPlayer[];
    customSystems?: TacticalSystem[];
    library?: SavedExercise[];
    teamAppearance?: TeamAppearance;
  }
): TrainerProfile {
  return sanitizeProfile({
    id: `prof-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    nombre: overrides?.nombre || 'Entrenador Principal',
    rol: overrides?.rol || 'Director Técnico',
    club: overrides?.club || 'Plantel Superior',
    updatedAt: new Date().toISOString(),
    preferences: { ...DEFAULT_TRAINER_PREFERENCES },
    teamAppearance: overrides?.teamAppearance || { ...DEFAULT_TEAM_APPEARANCE },
    squad: overrides?.squad || DEFAULT_SQUAD,
    customSystems: overrides?.customSystems || [],
    library: overrides?.library || STARTER_LIBRARY_EXERCISES,
    boardState: sanitizeBoardState(overrides?.boardState || INITIAL_BOARD_STATE),
  });
}

export const localProfilePersistenceAdapter: ProfilePersistenceAdapter = {
  loadAll(): TrainerProfile[] {
    try {
      const raw = localStorage.getItem(PROFILES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as TrainerProfile[];
      if (!Array.isArray(parsed)) return [];
      return parsed.map(sanitizeProfile);
    } catch {
      return [];
    }
  },
  saveAll(profiles: TrainerProfile[]): void {
    try {
      const clean = profiles.map(sanitizeProfile);
      localStorage.setItem(PROFILES_KEY, JSON.stringify(clean));
    } catch (err) {
      if (isQuotaExceededError(err)) {
        // Fallback: persist profiles without embedded base64 photos so session state never fails
        try {
          const compact = profiles.map((prof) =>
            sanitizeProfile({
              ...prof,
              squad: prof.squad.map(({ fotoDataUrl: _omit, ...rest }) => rest),
            })
          );
          localStorage.setItem(PROFILES_KEY, JSON.stringify(compact));
        } catch {
          // Ignore nested quota errors
        }
      }
    }
  },
  getActiveProfileId(): string | null {
    try {
      return localStorage.getItem(ACTIVE_PROFILE_ID_KEY);
    } catch {
      return null;
    }
  },
  setActiveProfileId(id: string): void {
    try {
      localStorage.setItem(ACTIVE_PROFILE_ID_KEY, id);
    } catch {
      // Ignore quota errors
    }
  },
};

export function ensureTrainerProfiles(
  seedState: {
    boardState: BoardState;
    squad: SquadPlayer[];
    customSystems: TacticalSystem[];
    library: SavedExercise[];
  },
  adapter: ProfilePersistenceAdapter = localProfilePersistenceAdapter
): { profiles: TrainerProfile[]; activeProfile: TrainerProfile } {
  let profiles = adapter.loadAll();
  if (profiles.length === 0) {
    const initial = createDefaultTrainerProfile({
      boardState: seedState.boardState,
      squad: seedState.squad,
      customSystems: seedState.customSystems,
      library: seedState.library,
      teamAppearance: seedState.boardState.teamAppearance,
    });
    profiles = [initial];
    adapter.saveAll(profiles);
    adapter.setActiveProfileId(initial.id);
    return { profiles, activeProfile: initial };
  }

  const activeId = adapter.getActiveProfileId();
  const activeProfile =
    profiles.find((p) => p.id === activeId) || profiles[0];
  adapter.setActiveProfileId(activeProfile.id);
  return { profiles, activeProfile };
}

export function upsertTrainerProfile(
  profiles: TrainerProfile[],
  updated: TrainerProfile,
  adapter: ProfilePersistenceAdapter = localProfilePersistenceAdapter
): TrainerProfile[] {
  const clean = sanitizeProfile({
    ...updated,
    updatedAt: new Date().toISOString(),
  });
  const exists = profiles.some((p) => p.id === clean.id);
  const next = exists
    ? profiles.map((p) => (p.id === clean.id ? clean : p))
    : [...profiles, clean];
  adapter.saveAll(next);
  return next;
}
