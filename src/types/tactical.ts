export type PitchMode =
  | 'f11'
  | 'f11_carriles'
  | 'f9'
  | 'f9_carriles'
  | 'media'
  | 'media_carriles'
  | 'area'
  | 'liso'
  | 'liso_pasillos_h'
  | 'liso_pasillos_v';

export type BoardWorkMode = 'static' | 'animation';

export type ArrowStyleType =
  | 'pase'
  | 'movimiento'
  | 'linea_continua'
  | 'linea_discontinua'
  | 'curva_flecha'
  | 'zigzag';

export type BallTrajectoryType = 'raso' | 'aereo';

export type ToolMode =
  | 'mover'
  | 'pase'
  | 'movimiento'
  | 'linea_continua'
  | 'linea_discontinua'
  | 'curva_flecha'
  | 'zigzag'
  | 'zona'
  | 'rectangulo'
  | 'elipse'
  | 'triangulo'
  | 'texto'
  | 'borrador';

export type ZoneStrokeStyle = 'dashed' | 'solid';

export type ZoneShapeMode = 'rect' | 'polygon' | 'ellipse' | 'triangle';

export type EquipmentType =
  | 'pelota'
  | 'cono'
  | 'plato'
  | 'valla'
  | 'escalera'
  | 'arco'
  | 'estaca';

export type TeamId = 'A' | 'B';

export type PitchTeamId = TeamId | 'C' | 'D' | 'neutral';

export const MULTI_TEAM_PALETTE: Readonly<
  Record<PitchTeamId, { fill: string; text: string; label: string }>
> = {
  A: { fill: '#2563EB', text: '#FFFFFF', label: 'Azul' },
  B: { fill: '#DC2626', text: '#FFFFFF', label: 'Rojo' },
  C: { fill: '#EAB308', text: '#0F172A', label: 'Amarillo' },
  D: { fill: '#9333EA', text: '#FFFFFF', label: 'Violeta' },
  neutral: { fill: '#F97316', text: '#FFFFFF', label: 'Comodín' },
};

export function resolvePlayerColors(
  player: Pick<PitchPlayer, 'equipo' | 'customColor' | 'customTextColor'>,
  teamAppearance: TeamAppearance
): { fill: string; text: string } {
  if (player.customColor) {
    const upper = player.customColor.trim().toUpperCase();
    return {
      fill: player.customColor,
      text: player.customTextColor ?? (upper === '#EAB308' ? '#0F172A' : '#FFFFFF'),
    };
  }
  if (player.equipo === 'A') {
    return { fill: teamAppearance.colorA, text: teamAppearance.colorTextoA };
  }
  if (player.equipo === 'B') {
    return { fill: teamAppearance.colorB, text: teamAppearance.colorTextoB };
  }
  const entry = MULTI_TEAM_PALETTE[player.equipo] ?? MULTI_TEAM_PALETTE.neutral;
  return { fill: entry.fill, text: entry.text };
}

export type EntityRole = 'jugador' | 'staff';

export type PreferredFoot = 'Derecho' | 'Izquierdo' | 'Ambidiestro';

export type PhysicalStatus = 'Apto' | 'Diferenciado' | 'Lesionado';

export interface PhysicalLoadRecord {
  id: string;
  fecha: string;
  rpe: number;
  minutos: number;
  notas: string;
}

export interface PlayerPhysicalProfile {
  pesoKg?: number;
  alturaCm?: number;
  estadoFisico?: PhysicalStatus;
  historialCargas?: PhysicalLoadRecord[];
}

export interface SquadPlayer {
  id: string;
  dorsal: number;
  sigla?: string; // e.g. 'DT1', 'DT2', 'PF' for technical staff
  nombre: string;
  apellido?: string;
  edad?: number;
  fechaNacimiento?: string;
  categoria?: string;
  posicion: string;
  pieHabil?: PreferredFoot;
  observacionesTecnicas?: string;
  fotoDataUrl?: string;
  perfilFisico?: PlayerPhysicalProfile;
  equipo: TeamId;
  esTitular: boolean;
  rolEntidad?: EntityRole;
}

export interface PitchPlayer {
  id: string;
  dorsal: number;
  sigla?: string; // e.g. 'DT1', 'DT2', 'PF' for technical staff or 'C1' for neutral joker
  nombre: string;
  posicion?: string;
  equipo: PitchTeamId;
  customColor?: string;
  customTextColor?: string;
  rolEntidad?: EntityRole;
  x: number; // 0..100 normalized
  y: number; // 0..100 normalized
  anchored?: boolean; // kinematic lock in keyframes
  fotoDataUrl?: string;
}

export interface PitchBall {
  id: string;
  x: number; // 0..100
  y: number; // 0..100
  anchored?: boolean; // kinematic lock
  trajectory?: BallTrajectoryType; // 'raso' (default) vs 'aereo' (lofted parabolic arc)
}

export interface PitchEquipment {
  id: string;
  tipo: Exclude<EquipmentType, 'pelota'>;
  x: number; // 0..100
  y: number; // 0..100
  color: string;
  rotation?: number; // degrees
  scale?: number; // volumetric scale factor (default 1, range 0.5..2.2)
  anchored?: boolean; // kinematic lock
}

export interface PitchArrow {
  id: string;
  tipo: ArrowStyleType;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx?: number; // normalized 0..100 quadratic Bezier control point for 'curva_flecha'
  cy?: number;
  color: string;
  linkedBallId?: string; // optional explicit link for Smart Passing
  trajectory?: BallTrajectoryType;
}

export interface PitchZone {
  id: string;
  forma: 'rect' | 'polygon' | 'ellipse' | 'triangle';
  x: number; // bounding box minX (rect, polygon, ellipse & triangle)
  y: number; // bounding box minY (rect, polygon, ellipse & triangle)
  width: number; // bounding box width (rect, polygon, ellipse & triangle)
  height: number; // bounding box height (rect, polygon, ellipse & triangle)
  points?: Array<{ x: number; y: number }>; // for polygon
  color: string; // legacy base color fallback
  fillColor?: string; // configurable fill color
  strokeColor?: string; // configurable stroke color
  fillOpacity?: number; // configurable fill opacity (0..1, default 0.24)
  strokeStyle?: ZoneStrokeStyle; // outline stroke pattern ('dashed' default | 'solid')
}

export type SelectedBoardItem =
  | { kind: 'player'; id: string }
  | { kind: 'ball'; id: string }
  | { kind: 'equipment'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'zone'; id: string }
  | { kind: 'arrow'; id: string };

export interface PitchTextAnnotation {
  id: string;
  text: string;
  x: number; // 0..100 normalized
  y: number; // 0..100 normalized
  color: string;
  backgroundColor?: string;
  fontSize?: number; // viewBox px (10..28, default 14)
  anchored?: boolean;
}

export interface AnimationFrame {
  id: string;
  paso: number;
  durationMs?: number; // dynamic keyframe transition/step duration in ms
  jugadores: PitchPlayer[];
  pelotas: PitchBall[];
  flechas: PitchArrow[];
  zonas: PitchZone[];
  textos?: PitchTextAnnotation[];
}

export type NumberingStyle = 'ARG' | 'ESP';

export interface TacticalSystem {
  id: string;
  nombre: string;
  esquema: string; // e.g. "1-4-3-3" or "1-3-3-2"
  modalidad: 'f11' | 'f9' | 'custom';
  esPersonalizado: boolean;
  numberingStyle?: NumberingStyle;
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
  isPitchFlipped?: boolean;
  showThirdsZones?: boolean;
  showPlayerNames?: boolean;
  boardMode?: BoardWorkMode; // 'static' (free canvas) vs 'animation' (timeline keyframes)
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

export interface GeminiZone {
  forma: 'rect' | 'ellipse' | 'polygon' | 'triangle';
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<{ x: number; y: number }>;
  color?: string;
  fillOpacity?: number;
}

export interface GeminiScenarioBaseInheritance {
  jugadores: Array<{
    id: string;
    dorsal: number;
    nombre: string;
    equipo: PitchTeamId;
    customColor?: string;
    customTextColor?: string;
    sigla?: string;
    posicion?: string;
    isGK?: boolean;
    x: number;
    y: number;
  }>;
  materialesEnCancha: Array<{
    tipo: EquipmentType;
    x: number;
    y: number;
    color?: string;
    scale?: number;
    rotation?: number;
  }>;
  zonasEnCancha?: GeminiZone[];
}

export interface GeminiScenario {
  nombre: string;
  descripcion: string;
  tipoCancha: PitchMode;
  dividirEnTercios?: boolean;
  tacticalPrompt?: string;
  basePrompt?: string;
  baseInheritance?: GeminiScenarioBaseInheritance;
  anchoredVariantLock?: boolean;
  allowedEquipmentTypes?: EquipmentType[];
  zonasEnCancha?: GeminiZone[];
  materialesEnCancha: Array<{
    tipo: EquipmentType;
    x: number;
    y: number;
    color?: string;
    scale?: number;
    rotation?: number;
  }>;
  fotogramas: Array<{
    paso: number;
    timestampSec?: number;
    duracionMs?: number;
    jugadores: Array<{
      id: string;
      dorsal: number;
      nombre: string;
      equipo: PitchTeamId;
      customColor?: string;
      customTextColor?: string;
      sigla?: string;
      posicion?: string;
      isGK?: boolean;
      x: number;
      y: number;
    }>;
    pelotas: Array<{ x: number; y: number }>;
    flechas: Array<{
      tipo: ArrowStyleType;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      cx?: number;
      cy?: number;
      color?: string;
    }>;
    zonas?: GeminiZone[];
    textos?: Array<{
      text: string;
      x: number;
      y: number;
      color?: string;
      fontSize?: number;
    }>;
  }>;
}

export interface GeminiVideoInventoryAsset {
  kind: string;
  x: number;
  y: number;
  note?: string;
}

export interface GeminiVideoInventory {
  teamACount: number;
  teamBCount: number;
  initialAssets: GeminiVideoInventoryAsset[];
  sequentialActions: string[];
}

export interface GeminiExerciseResponse {
  titulo: string;
  videoInventory?: GeminiVideoInventory;
  metodologia: GeminiMethodology;
  escenarios: GeminiScenario[];
  modelUsed?: string;
  usedFallback?: boolean;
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
  /** Complete progression bundle (Base + stacked Variants) persisted in localStorage */
  anchoredBase?: {
    id: string;
    title: string;
    category: string;
    modality: string;
    pitchType: PitchMode;
    isPitchFlipped: boolean;
    showThirdsZones: boolean;
    goals: PitchEquipment[];
    equipment: PitchEquipment[];
    lines: Array<{
      id: string;
      tipo: 'linea_discontinua' | 'linea_continua';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
    }>;
    zones: PitchZone[];
    players: Array<{
      id: string;
      dorsal: number;
      nombre: string;
      equipo: PitchTeamId;
      customColor?: string;
      customTextColor?: string;
      sigla?: string;
      posicion?: string;
      isGK: boolean;
      x: number;
      y: number;
    }>;
    baseSteps: AnimationFrame[];
    capturedAt: string;
  };
  variantes?: GeminiScenario[];
  aiProgressionResponse?: GeminiExerciseResponse;
}

/* -------------------------------------------------------------------------- */
/* Telemetry & Tracking Data Contracts (Directives 9 & 10)                    */
/* -------------------------------------------------------------------------- */

export type TelemetrySourceKind = 'gps' | 'optical' | 'imu';

export interface TelemetryEntitySample {
  entityId: string;
  kind: 'player' | 'ball';
  equipo?: PitchTeamId;
  dorsal?: number;
  nombre?: string;
  /** Position in real pitch meters (0..pitchLengthM, 0..pitchWidthM) or normalized 0..100 */
  x: number;
  y: number;
  z?: number; // elevation in meters (optional for 3D Digital Twin)
  speedMps?: number;
  unit?: 'meters' | 'normalized';
}

export interface TelemetryPacket {
  timestampMs: number;
  source: TelemetrySourceKind;
  pitchLengthM?: number; // default 105m
  pitchWidthM?: number; // default 68m
  samples: TelemetryEntitySample[];
}

/* -------------------------------------------------------------------------- */
/* Trainer Profiles & Modular Persistence Contracts (Directive 11)            */
/* -------------------------------------------------------------------------- */

export interface TrainerProfilePreferences {
  defaultPitchMode: PitchMode;
  defaultBoardMode: BoardWorkMode;
  preferredFormation: string;
  aiContextualMemory: string;
  smartPassingEnabled: boolean;
}

export interface TrainerProfile {
  id: string;
  nombre: string;
  rol: string;
  club: string;
  updatedAt: string;
  preferences: TrainerProfilePreferences;
  teamAppearance: TeamAppearance;
  squad: SquadPlayer[];
  customSystems: TacticalSystem[];
  library: SavedExercise[];
  boardState: BoardState;
}
