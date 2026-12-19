import { AnimationFrame, PitchArrow, PitchBall } from '../types/tactical';
import { clampNormX, clampNormY } from '../utils/coordinates';
import {
  resolveCurveControlPoint,
  sampleCurvedArrowAt,
  sampleZigzagArrowAt,
} from '../utils/drawingGeometry';

/** Maximum normalized distance (0..100) from a pass arrow's origin to auto-link a ball. */
export const SMART_PASS_LINK_RADIUS = 14;
/** Tighter capture radius for zig-zag & curved arrows so solo-player runs never grab a distant ball. */
export const ZIGZAG_SMART_LINK_RADIUS = 5.8;
export const CURVE_SMART_LINK_RADIUS = 5.8;

export interface SmartPassTrajectory {
  ballId: string;
  arrowId: string;
  arrowTipo?: 'pase' | 'zigzag' | 'curva_flecha';
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  cx?: number;
  cy?: number;
  length: number;
  angleRad: number;
}

/**
 * Finds the best geometrically linked pass/dribble/curve arrow (`tipo === 'pase' | 'zigzag' | 'curva_flecha'`)
 * for each non-anchored ball in a frame. Links either via explicit `linkedBallId` or by nearest origin
 * `(x1, y1)` within the arrow's capture radius.
 *
 * Strictly preserves ball independence: if no linked arrow originates near a ball, that ball
 * has no Smart Pass trajectory and will NOT be translated automatically.
 */
export function resolveSmartPassTrajectories(
  frame: Pick<AnimationFrame, 'pelotas' | 'flechas'>
): Map<string, SmartPassTrajectory> {
  const trajectories = new Map<string, SmartPassTrajectory>();
  const passArrows = (frame.flechas || []).filter(
    (a) => a.tipo === 'pase' || a.tipo === 'zigzag' || a.tipo === 'curva_flecha'
  );
  if (passArrows.length === 0 || !frame.pelotas || frame.pelotas.length === 0) {
    return trajectories;
  }

  const usedArrowIds = new Set<string>();

  for (const ball of frame.pelotas) {
    if (ball.anchored) continue;

    // 1. Check explicit linkedBallId first
    let matchedArrow: PitchArrow | null =
      passArrows.find((a) => !usedArrowIds.has(a.id) && a.linkedBallId === ball.id) ?? null;

    // 2. Otherwise find closest pass/zigzag/curve arrow origin within its capture radius
    if (!matchedArrow) {
      let bestDist = Infinity;
      for (const arrow of passArrows) {
        if (usedArrowIds.has(arrow.id)) continue;
        const maxRadius =
          arrow.tipo === 'zigzag'
            ? ZIGZAG_SMART_LINK_RADIUS
            : arrow.tipo === 'curva_flecha'
              ? CURVE_SMART_LINK_RADIUS
              : SMART_PASS_LINK_RADIUS;
        const dist = Math.hypot(arrow.x1 - ball.x, arrow.y1 - ball.y);
        if (dist <= maxRadius && dist < bestDist) {
          bestDist = dist;
          matchedArrow = arrow;
        }
      }
    }

    if (matchedArrow) {
      const dx = matchedArrow.x2 - matchedArrow.x1;
      const dy = matchedArrow.y2 - matchedArrow.y1;
      const length = Math.hypot(dx, dy);
      if (length >= 1) {
        usedArrowIds.add(matchedArrow.id);
        const isCurve = matchedArrow.tipo === 'curva_flecha';
        const ctrl = isCurve ? resolveCurveControlPoint(matchedArrow) : null;
        trajectories.set(ball.id, {
          ballId: ball.id,
          arrowId: matchedArrow.id,
          arrowTipo:
            matchedArrow.tipo === 'zigzag'
              ? 'zigzag'
              : isCurve
                ? 'curva_flecha'
                : 'pase',
          startX: clampNormX(matchedArrow.x1),
          startY: clampNormY(matchedArrow.y1),
          endX: clampNormX(matchedArrow.x2),
          endY: clampNormY(matchedArrow.y2),
          ...(ctrl ? { cx: ctrl.cx, cy: ctrl.cy } : {}),
          length: Number(length.toFixed(2)),
          angleRad: Math.atan2(dy, dx),
        });
      }
    }
  }

  return trajectories;
}

/**
 * Evaluates a point along a Smart Pass / Zig-Zag / Curved trajectory at eased parameter `t` (0..1),
 * sampling the real zig-zag polyline for `'zigzag'`, quadratic Bezier for `'curva_flecha'`,
 * and straight vector for `'pase'`.
 */
export function evaluateSmartPassAt(
  traj: SmartPassTrajectory,
  t: number
): { x: number; y: number } {
  const clampedT = Math.max(0, Math.min(1, t));
  if (traj.arrowTipo === 'zigzag') {
    return sampleZigzagArrowAt(traj.startX, traj.startY, traj.endX, traj.endY, clampedT);
  }
  if (traj.arrowTipo === 'curva_flecha') {
    return sampleCurvedArrowAt(
      traj.startX,
      traj.startY,
      traj.endX,
      traj.endY,
      traj.cx,
      traj.cy,
      clampedT
    );
  }
  return {
    x: Number((traj.startX + (traj.endX - traj.startX) * clampedT).toFixed(2)),
    y: Number((traj.startY + (traj.endY - traj.startY) * clampedT).toFixed(2)),
  };
}

/**
 * Computes the destination ball list for a newly cloned keyframe when Smart Passing is enabled:
 * any non-anchored ball linked to a `'pase'` arrow automatically arrives at `(arrow.x2, arrow.y2)`
 * without forcing the coach to manually drag the ball in the next keyframe.
 */
export function applySmartPassDestinationsToBalls(
  frame: Pick<AnimationFrame, 'pelotas' | 'flechas'>
): PitchBall[] {
  const trajectories = resolveSmartPassTrajectories(frame);
  return frame.pelotas.map((b) => {
    const traj = trajectories.get(b.id);
    if (!traj || b.anchored) return { ...b };
    return {
      ...b,
      x: traj.endX,
      y: traj.endY,
    };
  });
}
