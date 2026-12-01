export type PitchMode = 'f11' | 'f9' | 'media' | 'liso';

export type ToolMode = 'mover' | 'pase' | 'movimiento' | 'zona' | 'borrador';

export type ZoneShapeMode = 'rect' | 'polygon';

export type EquipmentType = 'pelota' | 'cono' | 'plato' | 'valla' | 'escalera' | 'arco';

export type TeamId = 'A' | 'B';

export interface SquadPlayer {
  id: string;
  dorsal: number;
  nombre: string;
  posicion: string;
  equipo: TeamId;
  esTitular: boolean;
}

export interface PitchPlayer {
  id: string;
  dorsal: number;
  nombre: string;
  posicion?: string;
  equipo: TeamId;
  x: number; // 0..100 normalized
  y: number; // 0..100 normalized
}

export interface PitchBall {
  id: string;
  x: number; // 0..100
  y: number; // 0..100
}

export interface PitchEquipment {
  id: string;
  tipo: Exclude<EquipmentType, 'pelota'>;
  x: number; // 0..100
  y: number; // 0..100
  color: string;
  rotation?: number; // degrees
}

export interface PitchArrow {
  id: string;
  tipo: 'pase' | 'movimiento';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface PitchZone {
  id: string;
  forma: 'rect' | 'polygon';
  x: number; // for rect
  y: number; // for rect
  width: number; // for rect
  height: number; // for rect
  points?: Array<{ x: number; y: number }>; // for polygon
  color: string;
}

export interface AnimationFrame {
  id: string;
  paso: number;
  jugadores: PitchPlayer[];
  pelotas: PitchBall[];
  flechas: PitchArrow[];
  zonas: PitchZone[];
}

export interface TacticalSystem {
  id: string;
  nombre: string;
  esquema: string; // e.g. "1-4-3-3" or "1-3-3-2"
  modalidad: 'f11' | 'f9' | 'custom';
  esPersonalizado: boolean;
  posiciones: Array<{
    dorsal: number;
    posicion: string;
    x: number; // 0..100 (for Team A left-to-right; mirrored for Team B)
    y: number; // 0..100
  }>;
}

export interface TeamAppearance {
  nombreA: string;
  colorA: string;
  colorTextoA: string;
  nombreB: string;
  colorB: string;
  colorTextoB: string;
}

export interface BoardState {
  pitchMode: PitchMode;
  equipment: PitchEquipment[];
  frames: AnimationFrame[];
  activeFrameIndex: number;
  teamAppearance: TeamAppearance;
}

export interface GeminiMethodology {
  objetivoPrincipal: string;
  organizacion: string;
  materiales: string[];
  reglasDeProvocacion: string[];
  consignasClaves: string[];
  duracionSugerida: string;
}

export interface GeminiScenario {
  nombre: string;
  descripcion: string;
  tipoCancha: PitchMode;
  materialesEnCancha: Array<{
    tipo: EquipmentType;
    x: number;
    y: number;
    color?: string;
  }>;
  fotogramas: Array<{
    paso: number;
    jugadores: Array<{
      id: string;
      dorsal: number;
      nombre: string;
      equipo: TeamId;
      x: number;
      y: number;
    }>;
    pelotas: Array<{ x: number; y: number }>;
    flechas: Array<{
      tipo: 'pase' | 'movimiento';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color?: string;
    }>;
  }>;
}

export interface GeminiExerciseResponse {
  titulo: string;
  metodologia: GeminiMethodology;
  escenarios: GeminiScenario[];
}

export interface SavedExercise {
  id: string;
  titulo: string;
  fechaCreacion: string;
  modalidad: PitchMode;
  origen: 'manual' | 'ia';
  metodologia?: GeminiMethodology;
  escenario?: GeminiScenario;
  boardSnapshot?: BoardState;
}
