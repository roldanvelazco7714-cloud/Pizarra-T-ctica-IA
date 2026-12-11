import { BoardState, PitchMode, PitchTeamId, resolvePlayerColors } from '../types/tactical';
import { getBasePitchMode } from '../utils/pitchOverlays';
import { FIFA_PITCH_LENGTH_M, FIFA_PITCH_WIDTH_M } from './telemetryAdapter';
import { clampEquipmentScale, sanitizeBoardState } from './polygonValidation';
import { resolveSmartPassTrajectories } from './smartPassing';

export type DigitalTwinCameraPreset = 'tactical-high' | 'broadcast' | 'behind-goal';

export interface Vec3M {
  xM: number; // -52.5 .. +52.5 (center origin)
  yM: number; // -34 .. +34 (center origin)
  zM: number; // elevation above turf in meters
}

export interface DigitalTwinEntity3D {
  id: string;
  kind: 'player' | 'ball' | 'equipment';
  position: Vec3M;
  rotationDeg: number;
  scale: number;
  anchored: boolean;
  meta: {
    equipo?: PitchTeamId;
    dorsal?: number;
    nombre?: string;
    equipmentType?: string;
    color?: string;
  };
}

export interface DigitalTwinPassArc3D {
  arrowId: string;
  ballId: string;
  controlPoints: Vec3M[];
  apexHeightM: number;
}

export interface DigitalTwinScene3D {
  pitchMode: PitchMode;
  pitchDimensionsM: { lengthM: number; widthM: number };
  cameraPreset: DigitalTwinCameraPreset;
  cameraPosition: Vec3M;
  cameraLookAt: Vec3M;
  frameIndex: number;
  entities: DigitalTwinEntity3D[];
  passArcs: DigitalTwinPassArc3D[];
}

/**
 * Converts normalized 0..100 pitch coordinates into FIFA metric 3D world space
 * centered at midfield (0, 0, 0).
 */
export function normToWorld3D(
  normX: number,
  normY: number,
  zM = 0,
  lengthM = FIFA_PITCH_LENGTH_M,
  widthM = FIFA_PITCH_WIDTH_M
): Vec3M {
  return {
    xM: Number((((normX / 100) - 0.5) * lengthM).toFixed(2)),
    yM: Number((((normY / 100) - 0.5) * widthM).toFixed(2)),
    zM: Number(zM.toFixed(2)),
  };
}

/**
 * Builds a deterministic 3D Digital Twin scene graph (Directive 10) from the current
 * sanitized BoardState, ready for Three.js / WebGL rendering or kinematic replay export.
 */
export function buildDigitalTwinScene3D(
  boardState: BoardState,
  frameIndex = boardState.activeFrameIndex,
  cameraPreset: DigitalTwinCameraPreset = 'tactical-high'
): DigitalTwinScene3D {
  const clean = sanitizeBoardState(boardState);
  const frame = clean.frames[frameIndex] || clean.frames[0];

  const baseMode = getBasePitchMode(clean.pitchMode);
  const lengthM =
    baseMode === 'f9'
      ? 75
      : baseMode === 'media'
        ? 52.5
        : baseMode === 'area'
          ? 36
          : FIFA_PITCH_LENGTH_M;
  const widthM = baseMode === 'f9' ? 50 : baseMode === 'area' ? 56 : FIFA_PITCH_WIDTH_M;

  const entities: DigitalTwinEntity3D[] = [];

  if (frame) {
    for (const p of frame.jugadores) {
      entities.push({
        id: p.id,
        kind: 'player',
        position: normToWorld3D(p.x, p.y, 0, lengthM, widthM),
        rotationDeg: p.equipo === 'A' ? 0 : 180,
        scale: 1,
        anchored: Boolean(p.anchored),
        meta: {
          equipo: p.equipo,
          dorsal: p.dorsal,
          nombre: p.nombre,
          color: resolvePlayerColors(p, clean.teamAppearance).fill,
        },
      });
    }

    for (const b of frame.pelotas) {
      entities.push({
        id: b.id,
        kind: 'ball',
        position: normToWorld3D(b.x, b.y, 0.11, lengthM, widthM),
        rotationDeg: 0,
        scale: 1,
        anchored: Boolean(b.anchored),
        meta: {},
      });
    }
  }

  for (const eq of clean.equipment) {
    entities.push({
      id: eq.id,
      kind: 'equipment',
      position: normToWorld3D(eq.x, eq.y, 0, lengthM, widthM),
      rotationDeg: eq.rotation || 0,
      scale: clampEquipmentScale(eq.scale),
      anchored: Boolean(eq.anchored),
      meta: {
        equipmentType: eq.tipo,
        color: eq.color,
      },
    });
  }

  // Generate parabolic 3D pass arcs from Smart Passing trajectories
  const passArcs: DigitalTwinPassArc3D[] = [];
  if (frame) {
    const ballById = new Map(frame.pelotas.map((b) => [b.id, b]));
    const trajectories = resolveSmartPassTrajectories(frame);
    for (const traj of trajectories.values()) {
      const ball = ballById.get(traj.ballId);
      const isAerial = ball?.trajectory === 'aereo';
      const apexHeightM = isAerial
        ? Number(Math.min(8.5, Math.max(2.6, traj.length * 0.14)).toFixed(2))
        : 0.11;
      const start = normToWorld3D(traj.startX, traj.startY, 0.11, lengthM, widthM);
      const mid = normToWorld3D(
        (traj.startX + traj.endX) / 2,
        (traj.startY + traj.endY) / 2,
        apexHeightM,
        lengthM,
        widthM
      );
      const end = normToWorld3D(traj.endX, traj.endY, 0.11, lengthM, widthM);
      passArcs.push({
        arrowId: traj.arrowId,
        ballId: traj.ballId,
        controlPoints: [start, mid, end],
        apexHeightM,
      });
    }
  }

  const cameraRig: Record<DigitalTwinCameraPreset, { pos: Vec3M; look: Vec3M }> = {
    'tactical-high': {
      pos: { xM: 0, yM: -54, zM: 48 },
      look: { xM: 0, yM: 0, zM: 0 },
    },
    broadcast: {
      pos: { xM: 0, yM: -62, zM: 24 },
      look: { xM: 0, yM: 4, zM: 0 },
    },
    'behind-goal': {
      pos: { xM: -lengthM * 0.62, yM: 0, zM: 14 },
      look: { xM: 10, yM: 0, zM: 0 },
    },
  };

  return {
    pitchMode: clean.pitchMode,
    pitchDimensionsM: { lengthM, widthM },
    cameraPreset,
    cameraPosition: cameraRig[cameraPreset].pos,
    cameraLookAt: cameraRig[cameraPreset].look,
    frameIndex,
    entities,
    passArcs,
  };
}
