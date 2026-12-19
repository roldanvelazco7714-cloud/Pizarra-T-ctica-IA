import {
  AnimationFrame,
  BallTrajectoryType,
  BoardState,
  BoardWorkMode,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  SquadPlayer,
  TeamAppearance,
  TeamId,
} from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';
import {
  sampleCurvedTrajectoryBetween,
  sampleZigzagTrajectoryBetween,
} from '../utils/drawingGeometry';
import { FULL_PITCH_TEAM_X_BOUNDS, isFullPitchMode } from '../utils/formations';
import {
  clampEquipmentScale,
  sanitizeBoardState,
  sanitizeTextAnnotation,
  sanitizeTextAnnotations,
  sanitizeZone,
  sanitizeZones,
} from './polygonValidation';
import {
  applySmartPassDestinationsToBalls,
  evaluateSmartPassAt,
  resolveSmartPassTrajectories,
} from './smartPassing';

export type PlaybackSpeed = 0.5 | 1 | 1.5;

export interface InterpolatedPlayer extends PitchPlayer {
  alpha: number;
}

export interface InterpolatedBall extends PitchBall {
  alpha: number;
  elevation: number; // 0..1 parabolic apex factor (0 for ground pass)
  apexHeight: number; // 3D peak height in meters (0 for ground pass)
  arcOffsetY: number; // 2D normalized upward lift (negative = higher on pitch)
  travelDist: number;
}

export interface InterpolatedEquipment extends PitchEquipment {
  alpha: number;
}

export interface PlaybackSegment {
  fromIdx: number;
  toIdx: number;
  durationMs: number;
  isTransition: boolean;
}

export interface ResolvedPlaybackSample {
  fromFrame: AnimationFrame;
  toFrame: AnimationFrame;
  tRaw: number;
  tEased: number;
  displayIdx: number;
  players: InterpolatedPlayer[];
  balls: InterpolatedBall[];
}

/**
 * Deterministic easing curve shared by both live playback and Canvas 2D video export.
 */
export function easeOutQuintic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3.2);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function getTransitionDurationMs(speed: PlaybackSpeed): number {
  return Math.round(600 / speed);
}

export function getStepIntervalMs(speed: PlaybackSpeed): number {
  return Math.round(1150 / speed);
}

export function getFrameStepDurationMs(
  speed: PlaybackSpeed,
  frameDurationMs?: number
): number {
  if (
    typeof frameDurationMs === 'number' &&
    Number.isFinite(frameDurationMs) &&
    frameDurationMs > 0
  ) {
    const clamped = Math.max(350, Math.min(4000, frameDurationMs));
    return Math.round(clamped / speed);
  }
  return getStepIntervalMs(speed);
}

export function getFrameTransitionDurationMs(
  speed: PlaybackSpeed,
  frameDurationMs?: number
): number {
  if (
    typeof frameDurationMs === 'number' &&
    Number.isFinite(frameDurationMs) &&
    frameDurationMs > 0
  ) {
    const stepMs = getFrameStepDurationMs(speed, frameDurationMs);
    return Math.max(250, Math.min(2200, Math.round(stepMs * 0.62)));
  }
  return getTransitionDurationMs(speed);
}

const ZIGZAG_LINK_RADIUS = 7.5;
const CURVE_LINK_RADIUS = 7.5;

/**
 * Matches a moving player or ball `(from -> to)` to a `'zigzag'` arrow in `fromArrows`
 * (either via explicit `linkedBallId` or by matching both origin and destination within
 * `ZIGZAG_LINK_RADIUS`).
 */
function findLinkedZigzagArrow(
  fromPt: { x: number; y: number },
  toPt: { x: number; y: number },
  fromArrows?: ReadonlyArray<PitchArrow>,
  ballId?: string
): PitchArrow | null {
  if (!fromArrows || fromArrows.length === 0) return null;
  const zigzags = fromArrows.filter((a) => a.tipo === 'zigzag');
  if (zigzags.length === 0) return null;

  if (ballId) {
    const explicit = zigzags.find((a) => a.linkedBallId === ballId);
    if (explicit) return explicit;
  }

  let best: PitchArrow | null = null;
  let bestScore = Infinity;
  for (const arrow of zigzags) {
    const dStart = Math.hypot(arrow.x1 - fromPt.x, arrow.y1 - fromPt.y);
    const dEnd = Math.hypot(arrow.x2 - toPt.x, arrow.y2 - toPt.y);
    if (dStart <= ZIGZAG_LINK_RADIUS && dEnd <= ZIGZAG_LINK_RADIUS) {
      const score = dStart + dEnd;
      if (score < bestScore) {
        bestScore = score;
        best = arrow;
      }
    }
  }
  return best;
}

/**
 * Matches a moving player or ball `(from -> to)` to a `'curva_flecha'` arrow in `fromArrows`
 * with full player/ball decoupling:
 * - For a ball (`ballId` provided), checks explicit `linkedBallId` first, then start+end proximity.
 * - For a player (`ballId` omitted), requires BOTH `fromPt` AND `toPt` to match `(x1,y1)` and `(x2,y2)`
 *   within `CURVE_LINK_RADIUS`, so a player running straight while sending a curved pass is NEVER
 *   pulled onto the ball's curve.
 */
function findLinkedCurvedArrow(
  fromPt: { x: number; y: number },
  toPt: { x: number; y: number },
  fromArrows?: ReadonlyArray<PitchArrow>,
  ballId?: string
): PitchArrow | null {
  if (!fromArrows || fromArrows.length === 0) return null;
  const curves = fromArrows.filter((a) => a.tipo === 'curva_flecha');
  if (curves.length === 0) return null;

  if (ballId) {
    const explicit = curves.find((a) => a.linkedBallId === ballId);
    if (explicit) return explicit;
  }

  let best: PitchArrow | null = null;
  let bestScore = Infinity;
  for (const arrow of curves) {
    const dStart = Math.hypot(arrow.x1 - fromPt.x, arrow.y1 - fromPt.y);
    const dEnd = Math.hypot(arrow.x2 - toPt.x, arrow.y2 - toPt.y);
    if (dStart <= CURVE_LINK_RADIUS && dEnd <= CURVE_LINK_RADIUS) {
      const score = dStart + dEnd;
      if (score < bestScore) {
        bestScore = score;
        best = arrow;
      }
    }
  }
  return best;
}

/**
 * Deterministic ID-keyed player interpolation with Selective Anchoring (Directive 4)
 * and exact decoupled polyline/Bezier tracking for `'zigzag'` and `'curva_flecha'` arrows.
 */
export function interpolatePlayers(
  fromList: ReadonlyArray<PitchPlayer>,
  toList: ReadonlyArray<PitchPlayer>,
  t: number,
  fromArrows?: ReadonlyArray<PitchArrow>
): InterpolatedPlayer[] {
  const fromMap = new Map(fromList.map((p) => [p.id, p]));
  const toMap = new Map(toList.map((p) => [p.id, p]));
  const result: InterpolatedPlayer[] = [];

  for (const [id, pFrom] of fromMap.entries()) {
    const pTo = toMap.get(id);
    if (pTo) {
      const isAnchored = Boolean(pFrom.anchored || pTo.anchored);
      const unchanged = isAnchored || (pFrom.x === pTo.x && pFrom.y === pTo.y);
      if (unchanged) {
        result.push({
          ...pTo,
          x: pFrom.x,
          y: pFrom.y,
          alpha: 1,
        });
      } else {
        const linkedZigzag = findLinkedZigzagArrow(pFrom, pTo, fromArrows);
        const linkedCurve = linkedZigzag
          ? null
          : findLinkedCurvedArrow(pFrom, pTo, fromArrows);
        const pos = linkedZigzag
          ? sampleZigzagTrajectoryBetween(pFrom, pTo, linkedZigzag, t)
          : linkedCurve
            ? sampleCurvedTrajectoryBetween(pFrom, pTo, linkedCurve, t)
            : { x: lerp(pFrom.x, pTo.x, t), y: lerp(pFrom.y, pTo.y, t) };
        result.push({
          ...pTo,
          x: pos.x,
          y: pos.y,
          alpha: 1,
        });
      }
    } else {
      result.push({ ...pFrom, alpha: 1 - t });
    }
  }

  for (const [id, pTo] of toMap.entries()) {
    if (!fromMap.has(id)) {
      result.push({ ...pTo, alpha: t });
    }
  }

  return result;
}

/**
 * Deterministic ID-keyed ball interpolation with Smart Passing & Selective Anchoring:
 * - Matches balls exclusively by `ball.id` (never by array index).
 * - Respects `anchored === true` (ball stays rigidly locked).
 * - If a ball did not move manually between frames AND `smartPassArrows` contains a
 *   geometrically linked `'pase'` arrow in `fromFrame`, automatically interpolates the ball
 *   strictly along that pass vector (Directive 5: Smart Passing).
 * - Otherwise, stationary balls remain strictly anchored with zero drift.
 */
function computeAerialArcKinematics(
  t: number,
  travelDist: number,
  isAerial: boolean
): { elevation: number; apexHeight: number; arcOffsetY: number } {
  if (!isAerial || travelDist <= 1) {
    return { elevation: 0, apexHeight: 0, arcOffsetY: 0 };
  }
  const clampedT = Math.max(0, Math.min(1, t));
  const elevation = Number((4 * clampedT * (1 - clampedT)).toFixed(4));
  const apexHeight = Number(Math.min(8.5, Math.max(2.6, travelDist * 0.14)).toFixed(2));
  const arcOffsetY = Number(
    (-elevation * Math.min(8.5, Math.max(2.5, travelDist * 0.13))).toFixed(2)
  );
  return { elevation, apexHeight, arcOffsetY };
}

export function interpolateBalls(
  fromList: ReadonlyArray<PitchBall>,
  toList: ReadonlyArray<PitchBall>,
  t: number,
  fromArrows?: ReadonlyArray<PitchArrow>,
  smartPassingEnabled = true,
  isFinalSegment = false
): InterpolatedBall[] {
  const fromMap = new Map(fromList.map((b) => [b.id, b]));
  const toMap = new Map(toList.map((b) => [b.id, b]));
  const smartPassMap =
    smartPassingEnabled && fromArrows && fromArrows.length > 0
      ? resolveSmartPassTrajectories({ pelotas: [...fromList], flechas: [...fromArrows] })
      : null;
  const arrowById = new Map((fromArrows || []).map((a) => [a.id, a]));

  const result: InterpolatedBall[] = [];

  for (const [id, bFrom] of fromMap.entries()) {
    const bTo = toMap.get(id);
    if (bTo) {
      const isAnchored = Boolean(bFrom.anchored || bTo.anchored);
      if (isAnchored) {
        result.push({
          ...bTo,
          x: bFrom.x,
          y: bFrom.y,
          alpha: 1,
          elevation: 0,
          apexHeight: 0,
          arcOffsetY: 0,
          travelDist: 0,
        });
        continue;
      }

      const smartTraj = smartPassMap?.get(id);
      const linkedArrow = smartTraj ? arrowById.get(smartTraj.arrowId) : undefined;
      const isAerial =
        bFrom.trajectory === 'aereo' ||
        (isFinalSegment && bTo.trajectory === 'aereo') ||
        linkedArrow?.trajectory === 'aereo';

      const manuallyMoved = bFrom.x !== bTo.x || bFrom.y !== bTo.y;
      if (manuallyMoved) {
        const linkedZigzag = findLinkedZigzagArrow(bFrom, bTo, fromArrows, id);
        const linkedCurve = linkedZigzag
          ? null
          : findLinkedCurvedArrow(bFrom, bTo, fromArrows, id);
        const travelDist = Math.hypot(bTo.x - bFrom.x, bTo.y - bFrom.y);
        const arc = computeAerialArcKinematics(t, travelDist, isAerial);
        const pos = linkedZigzag
          ? sampleZigzagTrajectoryBetween(bFrom, bTo, linkedZigzag, t)
          : linkedCurve
            ? sampleCurvedTrajectoryBetween(bFrom, bTo, linkedCurve, t)
            : { x: lerp(bFrom.x, bTo.x, t), y: lerp(bFrom.y, bTo.y, t) };
        result.push({
          ...bTo,
          x: pos.x,
          y: pos.y,
          alpha: 1,
          travelDist,
          ...arc,
        });
      } else if (smartTraj) {
        const pos = evaluateSmartPassAt(smartTraj, t);
        const arc = computeAerialArcKinematics(t, smartTraj.length, isAerial);
        result.push({
          ...bTo,
          x: pos.x,
          y: pos.y,
          alpha: 1,
          travelDist: smartTraj.length,
          ...arc,
        });
      } else {
        result.push({
          ...bTo,
          x: bFrom.x,
          y: bFrom.y,
          alpha: 1,
          elevation: 0,
          apexHeight: 0,
          arcOffsetY: 0,
          travelDist: 0,
        });
      }
    } else {
      result.push({
        ...bFrom,
        alpha: 1 - t,
        elevation: 0,
        apexHeight: 0,
        arcOffsetY: 0,
        travelDist: 0,
      });
    }
  }

  for (const [id, bTo] of toMap.entries()) {
    if (!fromMap.has(id)) {
      result.push({
        ...bTo,
        alpha: t,
        elevation: 0,
        apexHeight: 0,
        arcOffsetY: 0,
        travelDist: 0,
      });
    }
  }

  return result;
}

/**
 * Deterministic equipment interpolation respecting `anchored` lock and dynamic `scale` / `rotation`.
 */
export function interpolateEquipment(
  fromList: ReadonlyArray<PitchEquipment>,
  toList: ReadonlyArray<PitchEquipment>,
  t: number
): InterpolatedEquipment[] {
  const fromMap = new Map(fromList.map((e) => [e.id, e]));
  const toMap = new Map(toList.map((e) => [e.id, e]));
  const result: InterpolatedEquipment[] = [];

  for (const [id, eFrom] of fromMap.entries()) {
    const eTo = toMap.get(id);
    if (eTo) {
      const isAnchored = Boolean(eFrom.anchored || eTo.anchored);
      const sFrom = clampEquipmentScale(eFrom.scale);
      const sTo = clampEquipmentScale(eTo.scale);
      const rFrom = eFrom.rotation || 0;
      const rTo = eTo.rotation || 0;
      result.push({
        ...eTo,
        x: isAnchored || eFrom.x === eTo.x ? eFrom.x : lerp(eFrom.x, eTo.x, t),
        y: isAnchored || eFrom.y === eTo.y ? eFrom.y : lerp(eFrom.y, eTo.y, t),
        rotation: isAnchored || rFrom === rTo ? rFrom : lerp(rFrom, rTo, t),
        scale: isAnchored || sFrom === sTo ? sFrom : lerp(sFrom, sTo, t),
        alpha: 1,
      });
    } else {
      result.push({ ...eFrom, alpha: 1 - t });
    }
  }

  for (const [id, eTo] of toMap.entries()) {
    if (!fromMap.has(id)) {
      result.push({ ...eTo, alpha: t });
    }
  }

  return result;
}

/**
 * Resolves a single deterministic interpolated sample between two keyframes.
 * Keeps player kinematics and ball kinematics strictly isolated while supporting
 * selective anchoring and Smart Passing trajectories.
 */
export function resolveInterpolatedSample(
  fromFrame: AnimationFrame,
  toFrame: AnimationFrame,
  tRaw: number,
  displayIdx: number,
  smartPassingEnabled = true
): ResolvedPlaybackSample {
  const clampedT = Math.max(0, Math.min(1, tRaw));
  const tEased = easeOutQuintic(clampedT);
  const sameFrame = fromFrame.id === toFrame.id || clampedT <= 0;

  return {
    fromFrame,
    toFrame,
    tRaw: clampedT,
    tEased,
    displayIdx,
    players: sameFrame
      ? fromFrame.jugadores.map((p) => ({ ...p, alpha: 1 }))
      : interpolatePlayers(fromFrame.jugadores, toFrame.jugadores, tEased, fromFrame.flechas),
    balls: sameFrame
      ? fromFrame.pelotas.map((b) => ({
          ...b,
          alpha: 1,
          elevation: 0,
          apexHeight: 0,
          arcOffsetY: 0,
          travelDist: 0,
        }))
      : interpolateBalls(
          fromFrame.pelotas,
          toFrame.pelotas,
          tEased,
          fromFrame.flechas,
          smartPassingEnabled,
          true
        ),
  };
}

/**
 * Builds the deterministic timeline segment schedule for video export or sequential playback,
 * supporting per-frame dynamic durations when derived from video/AI pacing.
 */
export function buildPlaybackSegments(
  frameCount: number,
  speed: PlaybackSpeed,
  frameDurationsMs?: ReadonlyArray<number | undefined>
): { segments: PlaybackSegment[]; totalDurationMs: number } {
  const defaultTransitionMs = getTransitionDurationMs(speed);
  const defaultHoldMs = Math.round(550 / speed);
  const initialHoldMs = Math.round(650 / speed);

  const segments: PlaybackSegment[] = [
    {
      fromIdx: 0,
      toIdx: 0,
      durationMs: frameCount <= 1 ? 2000 : initialHoldMs,
      isTransition: false,
    },
  ];

  for (let i = 0; i < frameCount - 1; i++) {
    const customDuration = frameDurationsMs?.[i];
    const hasCustomDuration =
      typeof customDuration === 'number' &&
      Number.isFinite(customDuration) &&
      customDuration > 0;

    const transitionMs = hasCustomDuration
      ? getFrameTransitionDurationMs(speed, customDuration)
      : defaultTransitionMs;
    const stepTotalMs = hasCustomDuration
      ? getFrameStepDurationMs(speed, customDuration)
      : defaultTransitionMs + defaultHoldMs;
    const holdMs =
      i === frameCount - 2
        ? Math.max(Math.round(900 / speed), Math.max(150, stepTotalMs - transitionMs))
        : Math.max(150, stepTotalMs - transitionMs);

    segments.push({
      fromIdx: i,
      toIdx: i + 1,
      durationMs: transitionMs,
      isTransition: true,
    });
    segments.push({
      fromIdx: i + 1,
      toIdx: i + 1,
      durationMs: holdMs,
      isTransition: false,
    });
  }

  const totalDurationMs = segments.reduce((acc, s) => acc + s.durationMs, 0);
  return { segments, totalDurationMs };
}

/* -------------------------------------------------------------------------- */
/* Pure, Decoupled Domain State Transitions (Zero Coupling Between Entities)  */
/* -------------------------------------------------------------------------- */

function updateFrameAt(
  state: BoardState,
  frameIndex: number,
  updater: (frame: AnimationFrame) => AnimationFrame
): BoardState {
  if (frameIndex < 0 || frameIndex >= state.frames.length) return state;
  const nextFrames = state.frames.map((f, idx) =>
    idx === frameIndex ? updater(f) : f
  );
  return { ...state, frames: nextFrames };
}

/**
 * Moves a single non-anchored player in the active frame without touching `pelotas` or `equipment`.
 */
export function movePlayerInState(
  state: BoardState,
  playerId: string,
  x: number,
  y: number
): BoardState {
  const safeX = clampNormX(x);
  const safeY = clampNormY(y);
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    jugadores: frame.jugadores.map((p) =>
      p.id === playerId && !p.anchored ? { ...p, x: safeX, y: safeY } : p
    ),
  }));
}

/**
 * Moves a single non-anchored ball in the active frame without touching `jugadores` or `equipment`.
 */
export function moveBallInState(
  state: BoardState,
  ballId: string,
  x: number,
  y: number
): BoardState {
  const safeX = clampNormX(x);
  const safeY = clampNormY(y);
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    pelotas: frame.pelotas.map((b) =>
      b.id === ballId && !b.anchored ? { ...b, x: safeX, y: safeY } : b
    ),
  }));
}

/**
 * Moves a single non-anchored equipment object globally without touching `pelotas` or `jugadores`.
 */
export function moveEquipmentInState(
  state: BoardState,
  equipmentId: string,
  x: number,
  y: number
): BoardState {
  const safeX = clampNormX(x);
  const safeY = clampNormY(y);
  return {
    ...state,
    equipment: state.equipment.map((eq) =>
      eq.id === equipmentId && !eq.anchored ? { ...eq, x: safeX, y: safeY } : eq
    ),
  };
}

/**
 * Toggles kinematic anchor lock on a player in the active frame.
 */
export function togglePlayerAnchorInState(state: BoardState, playerId: string): BoardState {
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    jugadores: frame.jugadores.map((p) =>
      p.id === playerId ? { ...p, anchored: !p.anchored } : p
    ),
  }));
}

/**
 * Toggles kinematic anchor lock on a ball in the active frame.
 */
export function toggleBallAnchorInState(state: BoardState, ballId: string): BoardState {
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    pelotas: frame.pelotas.map((b) =>
      b.id === ballId ? { ...b, anchored: !b.anchored } : b
    ),
  }));
}

/**
 * Sets trajectory physics ('raso' vs 'aereo') on a ball in the active frame.
 */
export function setBallTrajectoryInState(
  state: BoardState,
  ballId: string,
  trajectory: BallTrajectoryType
): BoardState {
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    pelotas: frame.pelotas.map((b) =>
      b.id === ballId ? { ...b, trajectory } : b
    ),
  }));
}

/**
 * Toggles kinematic anchor lock on an equipment item.
 */
export function toggleEquipmentAnchorInState(
  state: BoardState,
  equipmentId: string
): BoardState {
  return {
    ...state,
    equipment: state.equipment.map((eq) =>
      eq.id === equipmentId ? { ...eq, anchored: !eq.anchored } : eq
    ),
  };
}

/**
 * Scales an equipment object volumetrically (clamped 0.5..2.2) without altering ball positions.
 */
export function scaleEquipmentInState(
  state: BoardState,
  equipmentId: string,
  nextScale: number
): BoardState {
  const safeScale = clampEquipmentScale(nextScale);
  return {
    ...state,
    equipment: state.equipment.map((eq) =>
      eq.id === equipmentId ? { ...eq, scale: safeScale } : eq
    ),
  };
}

/**
 * Anchors/places a squad player on the pitch in the active frame without altering ball positions.
 */
export function placeSquadPlayerInState(
  state: BoardState,
  player: SquadPlayer,
  x: number,
  y: number
): { nextState: BoardState; rejectedReason?: string } {
  const frame = state.frames[state.activeFrameIndex];
  if (!frame) return { nextState: state };

  const exists = frame.jugadores.some((p) => p.id === player.id);
  const isStaff = player.rolEntidad === 'staff';
  if (!exists && !isStaff && player.equipo === 'A') {
    const teamACount = frame.jugadores.filter(
      (p) => p.equipo === 'A' && p.rolEntidad !== 'staff'
    ).length;
    if (teamACount >= 11) {
      return {
        nextState: state,
        rejectedReason: 'Máximo 11 jugadores de Equipo A en cancha.',
      };
    }
  }

  const safeX = clampNormX(x);
  const safeY = clampNormY(y);
  const updatedPlayers: PitchPlayer[] = exists
    ? frame.jugadores.map((p) =>
        p.id === player.id && !p.anchored ? { ...p, x: safeX, y: safeY } : p
      )
    : [
        ...frame.jugadores,
        {
          id: player.id,
          dorsal: player.dorsal,
          sigla: player.sigla,
          nombre: player.nombre,
          posicion: player.posicion,
          equipo: player.equipo,
          rolEntidad: player.rolEntidad || 'jugador',
          x: safeX,
          y: safeY,
        },
      ];

  return {
    nextState: updateFrameAt(state, state.activeFrameIndex, (f) => ({
      ...f,
      jugadores: updatedPlayers,
    })),
  };
}

/**
 * Adds a validated zone (rect, polygon, or ellipse) to the active frame.
 * Rejects incomplete or zero-bounds zones.
 */
export function addValidatedZoneToState(
  state: BoardState,
  zoneDraft: Omit<PitchZone, 'id'>
): BoardState {
  const id = `zn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const validated = sanitizeZone({ ...zoneDraft, id });
  if (!validated) return state;

  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    zonas: [...sanitizeZones(frame.zonas), validated],
  }));
}

/**
 * Updates an existing zone in place without changing array length/order so undo remains intact.
 */
export function updateZoneInState(state: BoardState, updatedZone: PitchZone): BoardState {
  const validated = sanitizeZone(updatedZone);
  if (!validated) return state;

  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    zonas: frame.zonas.map((z) => (z.id === validated.id ? validated : z)),
  }));
}

/**
 * Updates an existing arrow/stroke in place without changing array length/order so undo remains intact.
 */
export function updateArrowInState(state: BoardState, updatedArrow: PitchArrow): BoardState {
  const safeArrow: PitchArrow = {
    ...updatedArrow,
    x1: clampNormX(updatedArrow.x1),
    y1: clampNormY(updatedArrow.y1),
    x2: clampNormX(updatedArrow.x2),
    y2: clampNormY(updatedArrow.y2),
    ...(typeof updatedArrow.cx === 'number' && Number.isFinite(updatedArrow.cx)
      ? { cx: clampNormX(updatedArrow.cx) }
      : {}),
    ...(typeof updatedArrow.cy === 'number' && Number.isFinite(updatedArrow.cy)
      ? { cy: clampNormY(updatedArrow.cy) }
      : {}),
  };

  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    flechas: frame.flechas.map((a) => (a.id === safeArrow.id ? safeArrow : a)),
  }));
}

/**
 * Adds a validated free-text annotation to the active frame (Directive 12).
 */
export function addTextAnnotationToState(
  state: BoardState,
  draft: Omit<PitchTextAnnotation, 'id'>
): BoardState {
  const id = `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const validated = sanitizeTextAnnotation({ ...draft, id });
  if (!validated) return state;

  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    textos: [...sanitizeTextAnnotations(frame.textos), validated],
  }));
}

export function moveTextAnnotationInState(
  state: BoardState,
  textId: string,
  x: number,
  y: number
): BoardState {
  const safeX = clampNormX(x);
  const safeY = clampNormY(y);
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    textos: sanitizeTextAnnotations(frame.textos).map((t) =>
      t.id === textId && !t.anchored ? { ...t, x: safeX, y: safeY } : t
    ),
  }));
}

export function deleteTextAnnotationInState(state: BoardState, textId: string): BoardState {
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    textos: sanitizeTextAnnotations(frame.textos).filter((t) => t.id !== textId),
  }));
}

export function toggleTextAnchorInState(state: BoardState, textId: string): BoardState {
  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    textos: sanitizeTextAnnotations(frame.textos).map((t) =>
      t.id === textId ? { ...t, anchored: !t.anchored } : t
    ),
  }));
}

/**
 * Clones the active keyframe deterministically, preserving exact ball IDs, applying
 * Smart Passing destinations when enabled, and sanitizing all zones before persistence.
 */
export function cloneActiveFrameInState(
  state: BoardState,
  smartPassingEnabled = true
): BoardState {
  const active = state.frames[state.activeFrameIndex];
  if (!active) return state;

  const nextBalls = (smartPassingEnabled
    ? applySmartPassDestinationsToBalls(active)
    : active.pelotas.map((b) => ({ ...b }))
  ).map((b) => ({
    ...b,
    trajectory: 'raso' as const,
  }));

  const cloned: AnimationFrame = {
    id: `frame-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    paso: state.frames.length + 1,
    jugadores: active.jugadores.map((p) => ({ ...p })),
    pelotas: nextBalls,
    flechas: active.flechas.map((a) => ({ ...a })),
    zonas: sanitizeZones(active.zonas).map((z) => ({
      ...z,
      points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
    })),
    textos: sanitizeTextAnnotations(active.textos).map((t) => ({ ...t })),
  };

  const nextFrames = [...state.frames, cloned];
  return {
    ...state,
    boardMode: 'animation',
    frames: nextFrames,
    activeFrameIndex: nextFrames.length - 1,
  };
}

/**
 * Strict separation of Static Board Mode vs Animation Timeline Mode (Directive 6):
 * - Switching to `'static'` preserves the active canvas layout without temporal progression.
 * - Switching explicitly from `'static'` to `'animation'` consolidates the current static
 *   disposition as Keyframe 1 (index 0) before allowing sequence editing.
 */
export function setBoardWorkModeInState(
  state: BoardState,
  targetMode: BoardWorkMode
): BoardState {
  const clean = sanitizeBoardState(state);
  const currentMode: BoardWorkMode = clean.boardMode === 'static' ? 'static' : 'animation';
  if (currentMode === targetMode) return clean;

  if (targetMode === 'static') {
    return {
      ...clean,
      boardMode: 'static',
    };
  }

  // Consolidate static disposition strictly as Keyframe 1 (Marco Inicial)
  const active = clean.frames[clean.activeFrameIndex] || clean.frames[0];
  const consolidatedFrame: AnimationFrame = active
    ? {
        id: `frame-init-${Date.now()}`,
        paso: 1,
        jugadores: active.jugadores.map((p) => ({ ...p })),
        pelotas: active.pelotas.map((b) => ({ ...b })),
        flechas: active.flechas.map((a) => ({ ...a })),
        zonas: sanitizeZones(active.zonas).map((z) => ({
          ...z,
          points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
        })),
        textos: sanitizeTextAnnotations(active.textos).map((t) => ({ ...t })),
      }
    : {
        id: `frame-init-${Date.now()}`,
        paso: 1,
        jugadores: [],
        pelotas: [],
        flechas: [],
        zonas: [],
        textos: [],
      };

  return {
    ...clean,
    boardMode: 'animation',
    frames: [consolidatedFrame],
    activeFrameIndex: 0,
  };
}

export function applyTeamFormationInState(
  state: BoardState,
  team: TeamId,
  placedPlayers: PitchPlayer[]
): BoardState {
  const enforceHalfBounds = isFullPitchMode(state.pitchMode);
  const halfBounds = FULL_PITCH_TEAM_X_BOUNDS[team];
  const guardedPlayers = enforceHalfBounds
    ? placedPlayers.map((p) => {
        if (p.equipo !== team || p.rolEntidad === 'staff') {
          return p;
        }
        const lockedX = Math.max(halfBounds.minX, Math.min(halfBounds.maxX, p.x));
        return {
          ...p,
          x: Number(lockedX.toFixed(1)),
        };
      })
    : placedPlayers;

  return updateFrameAt(state, state.activeFrameIndex, (frame) => ({
    ...frame,
    jugadores: [
      ...frame.jugadores.filter((p) => p.equipo !== team || p.rolEntidad === 'staff'),
      ...guardedPlayers,
    ],
  }));
}

/**
 * Toggles visibility of player name labels across 2D, 3D, and exporters.
 */
export function toggleShowPlayerNamesInState(
  state: BoardState,
  nextValue?: boolean
): BoardState {
  return {
    ...state,
    showPlayerNames:
      typeof nextValue === 'boolean' ? nextValue : !Boolean(state.showPlayerNames),
  };
}

/**
 * Removes all pitch tokens of the specified team in the active frame without
 * altering the opposing team, balls, equipment, arrows, zones, or texts.
 */
export function removeTeamFromBoardState(
  state: BoardState,
  team: TeamId
): { nextState: BoardState; removedPlayers: PitchPlayer[]; frameId: string } {
  const active = state.frames[state.activeFrameIndex];
  if (!active) {
    return { nextState: state, removedPlayers: [], frameId: '' };
  }
  const removedPlayers = active.jugadores.filter((p) => p.equipo === team);
  if (removedPlayers.length === 0) {
    return { nextState: state, removedPlayers: [], frameId: active.id };
  }
  const nextState = {
    ...state,
    frames: state.frames.map((frame, idx) =>
      idx >= state.activeFrameIndex
        ? {
            ...frame,
            jugadores: frame.jugadores.filter((p) => p.equipo !== team),
          }
        : frame
    ),
  };
  return { nextState, removedPlayers, frameId: active.id };
}

/**
 * Restores previously removed team tokens back into their origin frame without
 * overwriting existing tokens or affecting the opposing team.
 */
export function restoreTeamToBoardState(
  state: BoardState,
  frameId: string,
  playersToRestore: ReadonlyArray<PitchPlayer>
): BoardState {
  if (playersToRestore.length === 0) return state;
  const targetIdx = state.frames.findIndex((f) => f.id === frameId);
  const resolvedIdx = targetIdx >= 0 ? targetIdx : state.activeFrameIndex;
  return updateFrameAt(state, resolvedIdx, (frame) => {
    const existingIds = new Set(frame.jugadores.map((p) => p.id));
    const uniqueRestored = playersToRestore
      .filter((p) => !existingIds.has(p.id))
      .map((p) => ({ ...p }));
    return {
      ...frame,
      jugadores: [...frame.jugadores, ...uniqueRestored],
    };
  });
}

export function rotateEquipmentInState(
  state: BoardState,
  equipmentId: string,
  deltaDegrees = 45
): BoardState {
  return {
    ...state,
    equipment: state.equipment.map((eq: PitchEquipment) =>
      eq.id === equipmentId
        ? { ...eq, rotation: ((eq.rotation || 0) + deltaDegrees) % 360 }
        : eq
    ),
  };
}

function mirrorHorizontalEquipmentRotation(
  tipo: BoardState['equipment'][number]['tipo'],
  rotation?: number
): number | undefined {
  if (typeof rotation !== 'number' || !Number.isFinite(rotation)) {
    return rotation;
  }
  // Cones, platos, vallas, escaleras and estacas MUST remain upright (never rotated 180°).
  // Only movable goals ('arco') mirror their left/right opening horizontally (90° <-> 270°).
  if (tipo === 'arco') {
    const norm = ((Math.round(rotation) % 360) + 360) % 360;
    return (360 - norm) % 360;
  }
  return rotation;
}

/**
 * Toggles `isPitchFlipped` and applies a PURE horizontal mirror (`newX = 100 - x`, `Y` untouched)
 * across all frames and equipment so cones/platos/vallas stay upright and left/right wingers
 * preserve their upper/lower tactical lanes.
 */
export function flipBoardState180(state: BoardState): BoardState {
  const flipX = (x: number) => clampNormX(100 - x);

  const mirrorZoneHorizontal = (z: PitchZone): PitchZone => {
    if (Array.isArray(z.points) && z.points.length > 0) {
      const mirroredPoints = z.points.map((pt) => ({
        x: flipX(pt.x),
        y: pt.y,
      }));
      const xs = mirroredPoints.map((pt) => pt.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      return {
        ...z,
        x: Number(minX.toFixed(2)),
        width: Number(Math.max(1, maxX - minX).toFixed(2)),
        points: mirroredPoints,
      };
    }

    const nextX = Math.max(0, Math.min(100 - z.width, 100 - (z.x + z.width)));
    return {
      ...z,
      x: Number(nextX.toFixed(2)),
    };
  };

  return {
    ...state,
    isPitchFlipped: !Boolean(state.isPitchFlipped),
    equipment: state.equipment.map((eq) => {
      const nextRot = mirrorHorizontalEquipmentRotation(eq.tipo, eq.rotation);
      return {
        ...eq,
        x: flipX(eq.x),
        ...(typeof nextRot === 'number' ? { rotation: nextRot } : {}),
      };
    }),
    frames: state.frames.map((frame) => ({
      ...frame,
      jugadores: frame.jugadores.map((p) => ({
        ...p,
        x: flipX(p.x),
      })),
      pelotas: frame.pelotas.map((b) => ({
        ...b,
        x: flipX(b.x),
      })),
      flechas: frame.flechas.map((a) => ({
        ...a,
        x1: flipX(a.x1),
        x2: flipX(a.x2),
        ...(typeof a.cx === 'number' && Number.isFinite(a.cx)
          ? { cx: flipX(a.cx) }
          : {}),
      })),
      zonas: sanitizeZones(frame.zonas).map(mirrorZoneHorizontal),
      textos: sanitizeTextAnnotations(frame.textos).map((t) => ({
        ...t,
        x: flipX(t.x),
      })),
    })),
  };
}

function isFullSymmetricPitchMode(mode: PitchMode): boolean {
  return mode === 'f11' || mode === 'f11_carriles' || mode === 'f9' || mode === 'f9_carriles';
}

function isHalfPitchSurfaceMode(mode: PitchMode): boolean {
  return mode === 'media' || mode === 'media_carriles' || mode === 'area';
}

/**
 * Bidirectional calibrated multi-step coordinate remapper between Half-Pitch (`media` / `media_carriles`)
 * and Full-Pitch (`f9`, `f11`, `f9_carriles`, `f11_carriles`), applied to ALL frames (`Paso 1..N`)
 * and all entities while preserving vertical `Y` coordinates (including the 5 tactical lanes):
 * - Half -> Full: maps useful half-pitch span (88 units from goal at 94 or 6 to midfield) to
 *   left half of full pitch (`X = 6..52`), forcing `isPitchFlipped = false`.
 * - Full -> Half: detects initiating half from Team A's GK or ball (`x_ref <= 52` vs `x_ref > 52`)
 *   and projects proportionally back to `X = 6..94` (`isPitchFlipped = false`) without folding
 *   advanced players onto the penalty box.
 */
export function remapBoardStateForPitchModeChange(
  prev: BoardState,
  nextMode: PitchMode
): BoardState {
  const prevIsHalf = isHalfPitchSurfaceMode(prev.pitchMode);
  const nextIsHalf = isHalfPitchSurfaceMode(nextMode);
  const prevIsFull = isFullSymmetricPitchMode(prev.pitchMode);
  const nextIsFull = isFullSymmetricPitchMode(nextMode);

  const hasAnyEntities =
    prev.equipment.length > 0 ||
    prev.frames.some(
      (f) =>
        f.jugadores.length > 0 ||
        f.pelotas.length > 0 ||
        f.flechas.length > 0 ||
        f.zonas.length > 0 ||
        (f.textos && f.textos.length > 0)
    );

  // Only rescale horizontally on Half <-> Full transitions when entities exist
  const isHalfToFull = prevIsHalf && nextIsFull;
  const isFullToHalf = prevIsFull && nextIsHalf;

  if (!hasAnyEntities || (!isHalfToFull && !isFullToHalf)) {
    return {
      ...prev,
      pitchMode: nextMode,
      ...(nextIsHalf ? {} : { isPitchFlipped: false }),
    };
  }

  const wasFlipped = Boolean(prev.isPitchFlipped);

  // For Full -> Half, detect which half initiates the action from Team A's GK or Frame 0 ball
  let refInRightHalf = false;
  if (isFullToHalf && prev.frames[0]) {
    const f0 = prev.frames[0];
    const gkA = f0.jugadores.find(
      (p) =>
        p.equipo === 'A' &&
        p.rolEntidad !== 'staff' &&
        (p.dorsal === 1 || (p.posicion && /^(?:POR|ARQ|GK)$/i.test(p.posicion.trim())))
    );
    const refX = gkA?.x ?? f0.pelotas[0]?.x ?? 25;
    refInRightHalf = refX > 52;
  }

  const mapX = (x: number): number => {
    if (isHalfToFull) {
      const relX = wasFlipped
        ? Math.max(0, (x - 6) / 88)
        : Math.max(0, (94 - x) / 88);
      const xFull = 6 + relX * 46;
      return Number(clampNormX(xFull).toFixed(2));
    }
    // Full -> Half (isPitchFlipped = false, real goal on right at X ≈ 94)
    const relX = refInRightHalf
      ? Math.min(1.02, Math.max(0, (94 - x) / 46))
      : Math.min(1.02, Math.max(0, (x - 6) / 46));
    const xHalf = Math.max(6, 94 - relX * 88);
    return Number(clampNormX(xHalf).toFixed(2));
  };

  // Horizontal orientation flips when mapping right-goal half <-> left-half full
  const flipGoalOrientation =
    (isHalfToFull && !wasFlipped) || (isFullToHalf && !refInRightHalf);

  const mapZoneX = (z: PitchZone): PitchZone => {
    if (Array.isArray(z.points) && z.points.length > 0) {
      const nextPoints = z.points.map((pt) => ({ x: mapX(pt.x), y: pt.y }));
      const xs = nextPoints.map((pt) => pt.x);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      return {
        ...z,
        x: Number(minX.toFixed(2)),
        width: Number(Math.max(1, maxX - minX).toFixed(2)),
        points: nextPoints,
      };
    }
    const x1 = mapX(z.x);
    const x2 = mapX(z.x + z.width);
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    return {
      ...z,
      x: Number(minX.toFixed(2)),
      width: Number(Math.max(1, maxX - minX).toFixed(2)),
    };
  };

  return {
    ...prev,
    pitchMode: nextMode,
    isPitchFlipped: false,
    equipment: prev.equipment.map((eq) => {
      const nextRot = flipGoalOrientation
        ? mirrorHorizontalEquipmentRotation(eq.tipo, eq.rotation)
        : eq.rotation;
      return {
        ...eq,
        x: mapX(eq.x),
        ...(typeof nextRot === 'number' ? { rotation: nextRot } : {}),
      };
    }),
    frames: prev.frames.map((frame) => ({
      ...frame,
      jugadores: frame.jugadores.map((p) => ({
        ...p,
        x: mapX(p.x),
      })),
      pelotas: frame.pelotas.map((b) => ({
        ...b,
        x: mapX(b.x),
      })),
      flechas: frame.flechas.map((a) => ({
        ...a,
        x1: mapX(a.x1),
        x2: mapX(a.x2),
        ...(typeof a.cx === 'number' && Number.isFinite(a.cx) ? { cx: mapX(a.cx) } : {}),
      })),
      zonas: sanitizeZones(frame.zonas).map(mapZoneX),
      textos: sanitizeTextAnnotations(frame.textos).map((t) => ({
        ...t,
        x: mapX(t.x),
      })),
    })),
  };
}

/**
 * Deterministic Total Reset (Directive 8):
 * Synchronously produces a brand-new, pristine, zero-leak BoardState clearing all players,
 * rivals, equipment, zones, vectors, and keyframes cleanly.
 */
export function createPristineBoardState(
  teamAppearance: TeamAppearance,
  pitchMode: PitchMode = 'f11',
  boardMode: BoardWorkMode = 'static'
): BoardState {
  return {
    pitchMode,
    isPitchFlipped: false,
    showPlayerNames: false,
    boardMode,
    equipment: [],
    teamAppearance: { ...teamAppearance },
    activeFrameIndex: 0,
    frames: [
      {
        id: `frame-pristine-${Date.now()}`,
        paso: 1,
        jugadores: [],
        pelotas: [],
        flechas: [],
        zonas: [],
        textos: [],
      },
    ],
  };
}
