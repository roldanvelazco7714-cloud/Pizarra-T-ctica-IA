import { PitchArrow, PitchBall, PitchPlayer, PitchZone } from '../types/tactical';
import {
  VIEW_H,
  VIEW_W,
  clampNormSize,
  clampNormX,
  clampNormY,
  computeArrowGeometry,
} from './coordinates';
import { computePolygonBounds } from '../engine/polygonValidation';

export interface Point2D {
  x: number;
  y: number;
}

export type BoxResizeHandle = 'nw' | 'ne' | 'se' | 'sw';
export type ArrowEditHandle = 'start' | 'end' | 'control';

export interface CurvedArrowGeometry {
  pathD: string;
  cx: number;
  cy: number;
  endX: number;
  endY: number;
  tipX: number;
  tipY: number;
  wing1X: number;
  wing1Y: number;
  wing2X: number;
  wing2Y: number;
  hasShaft: boolean;
}

export interface ZigzagArrowGeometry {
  points: Array<{ x: number; y: number }>;
  pointsAttr: string;
  pathD: string;
  tipX: number;
  tipY: number;
  wing1X: number;
  wing1Y: number;
  wing2X: number;
  wing2Y: number;
  hasShaft: boolean;
}

/**
 * Computes a gentle default quadratic Bezier control point in normalized 0..100 space
 * perpendicular to the chord `(x1, y1) -> (x2, y2)`.
 */
export function computeDefaultCurveControlPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { cx: number; cy: number } {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) {
    return { cx: clampNormX(mx), cy: clampNormY(my) };
  }
  const offset = Math.min(18, Math.max(4, dist * 0.28));
  const nx = -dy / dist;
  const ny = dx / dist;
  return {
    cx: clampNormX(mx + nx * offset),
    cy: clampNormY(my + ny * offset),
  };
}

/**
 * Shared exact geometry for curved quadratic Bezier arrows (`'curva_flecha'`)
 * used by PitchSVG, Pitch3DView turf canvas, and Canvas 2D export.
 */
export function computeCurvedArrowGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  scale = 1
): CurvedArrowGeometry | null {
  const chordDist = Math.hypot(x2 - x1, y2 - y1);
  if (!Number.isFinite(chordDist) || chordDist < 2 * scale) return null;

  let tx = x2 - cx;
  let ty = y2 - cy;
  if (Math.hypot(tx, ty) < 1e-2) {
    tx = x2 - x1;
    ty = y2 - y1;
  }

  const angle = Math.atan2(ty, tx);
  const headLen = Math.min(15 * scale, Math.max(8 * scale, chordDist * 0.45));
  const halfAngle = Math.PI / 6.5;
  const headBaseDepth = headLen * Math.cos(halfAngle);
  const shaftStop = Math.max(0, headBaseDepth - 0.5 * scale);
  const endX = x2 - Math.cos(angle) * shaftStop;
  const endY = y2 - Math.sin(angle) * shaftStop;

  return {
    pathD: `M ${x1.toFixed(2)} ${y1.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`,
    cx,
    cy,
    endX,
    endY,
    tipX: x2,
    tipY: y2,
    wing1X: x2 - headLen * Math.cos(angle - halfAngle),
    wing1Y: y2 - headLen * Math.sin(angle - halfAngle),
    wing2X: x2 - headLen * Math.cos(angle + halfAngle),
    wing2Y: y2 - headLen * Math.sin(angle + halfAngle),
    hasShaft: chordDist > headBaseDepth + 2 * scale,
  };
}

/**
 * Shared exact geometry for dribbling zig-zag arrows (`'zigzag'`)
 * used by PitchSVG, Pitch3DView turf canvas, and Canvas 2D export.
 */
export function computeZigzagArrowGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  scale = 1
): ZigzagArrowGeometry | null {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (!Number.isFinite(dist) || dist < 3 * scale) return null;

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const nx = -uy;
  const ny = ux;

  const headLen = Math.min(15 * scale, Math.max(7 * scale, dist * 0.45));
  const halfAngle = Math.PI / 6.5;
  const headBaseDepth = headLen * Math.cos(halfAngle);
  const shaftLen = Math.max(0, dist - headBaseDepth + 0.5 * scale);

  const points: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
  if (shaftLen > 2 * scale) {
    const lead = Math.min(6 * scale, shaftLen * 0.15);
    const tail = Math.min(6 * scale, shaftLen * 0.15);
    const zigLen = Math.max(0, shaftLen - lead - tail);

    if (zigLen > 4 * scale) {
      points.push({
        x: x1 + ux * lead,
        y: y1 + uy * lead,
      });

      const halfStep = 9 * scale;
      const steps = Math.max(2, Math.floor(zigLen / halfStep));
      const actualHalfStep = zigLen / steps;
      const amp = Math.min(6.5 * scale, zigLen * 0.25);

      for (let s = 1; s < steps; s++) {
        const along = lead + s * actualHalfStep;
        const side = s % 2 === 1 ? 1 : -1;
        points.push({
          x: x1 + ux * along + nx * amp * side,
          y: y1 + uy * along + ny * amp * side,
        });
      }

      points.push({
        x: x1 + ux * (lead + zigLen),
        y: y1 + uy * (lead + zigLen),
      });
    }

    points.push({
      x: x1 + ux * shaftLen,
      y: y1 + uy * shaftLen,
    });
  }

  const pointsAttr = points
    .map((pt) => `${pt.x.toFixed(2)},${pt.y.toFixed(2)}`)
    .join(' ');
  const pathD = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
    .join(' ');

  return {
    points,
    pointsAttr,
    pathD,
    tipX: x2,
    tipY: y2,
    wing1X: x2 - headLen * Math.cos(angle - halfAngle),
    wing1Y: y2 - headLen * Math.sin(angle - halfAngle),
    wing2X: x2 - headLen * Math.cos(angle + halfAngle),
    wing2Y: y2 - headLen * Math.sin(angle + halfAngle),
    hasShaft: shaftLen > 2 * scale,
  };
}

/**
 * Computes the exact normalized (0..100) polyline for a `'zigzag'` arrow by calling
 * `computeZigzagArrowGeometry` in viewBox space (1000×650), guaranteeing 1:1 geometric
 * parity between visual rendering and animated player/ball motion.
 */
export function computeZigzagNormalizedPolyline(
  x1Norm: number,
  y1Norm: number,
  x2Norm: number,
  y2Norm: number
): Point2D[] {
  const vx1 = (x1Norm / 100) * VIEW_W;
  const vy1 = (y1Norm / 100) * VIEW_H;
  const vx2 = (x2Norm / 100) * VIEW_W;
  const vy2 = (y2Norm / 100) * VIEW_H;
  const geom = computeZigzagArrowGeometry(vx1, vy1, vx2, vy2, 1);
  if (!geom || geom.points.length < 2) {
    return [
      { x: clampNormX(x1Norm), y: clampNormY(y1Norm) },
      { x: clampNormX(x2Norm), y: clampNormY(y2Norm) },
    ];
  }
  const viewPts = [...geom.points];
  const last = viewPts[viewPts.length - 1];
  if (Math.hypot(geom.tipX - last.x, geom.tipY - last.y) > 0.5) {
    viewPts.push({ x: geom.tipX, y: geom.tipY });
  }
  return viewPts.map((pt) => ({
    x: Number(clampNormX((pt.x / VIEW_W) * 100).toFixed(3)),
    y: Number(clampNormY((pt.y / VIEW_H) * 100).toFixed(3)),
  }));
}

/**
 * Samples a point at normalized arc-length parameter `t` (0..1) along a normalized (0..100)
 * polyline using aspect-corrected viewBox arc length so speed along the wave is uniform.
 */
export function samplePolylineAt(points: ReadonlyArray<Point2D>, t: number): Point2D {
  if (points.length === 0) return { x: 50, y: 50 };
  if (points.length === 1 || t <= 0) {
    return { x: Number(points[0].x.toFixed(2)), y: Number(points[0].y.toFixed(2)) };
  }
  const lastPt = points[points.length - 1];
  if (t >= 1) {
    return { x: Number(lastPt.x.toFixed(2)), y: Number(lastPt.y.toFixed(2)) };
  }

  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = ((points[i + 1].x - points[i].x) / 100) * VIEW_W;
    const dy = ((points[i + 1].y - points[i].y) / 100) * VIEW_H;
    const len = Math.hypot(dx, dy);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 1e-6) {
    return { x: Number(lastPt.x.toFixed(2)), y: Number(lastPt.y.toFixed(2)) };
  }

  let remaining = Math.max(0, Math.min(1, t)) * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (remaining <= len || i === segLens.length - 1) {
      const localT = len < 1e-6 ? 1 : Math.max(0, Math.min(1, remaining / len));
      return {
        x: Number((points[i].x + (points[i + 1].x - points[i].x) * localT).toFixed(2)),
        y: Number((points[i].y + (points[i + 1].y - points[i].y) * localT).toFixed(2)),
      };
    }
    remaining -= len;
  }
  return { x: Number(lastPt.x.toFixed(2)), y: Number(lastPt.y.toFixed(2)) };
}

/**
 * Evaluates a point directly along a `'zigzag'` arrow's drawn polyline at parameter `t` (0..1).
 */
export function sampleZigzagArrowAt(
  x1Norm: number,
  y1Norm: number,
  x2Norm: number,
  y2Norm: number,
  t: number
): Point2D {
  const poly = computeZigzagNormalizedPolyline(x1Norm, y1Norm, x2Norm, y2Norm);
  return samplePolylineAt(poly, t);
}

/**
 * Evaluates a player/ball transition from `from` to `to` linked to a `'zigzag'` arrow,
 * blending tiny start/end offsets smoothly so the entity follows the exact drawn wave
 * without jumping at `t = 0` or `t = 1`.
 */
export function sampleZigzagTrajectoryBetween(
  from: Point2D,
  to: Point2D,
  arrow: Pick<PitchArrow, 'x1' | 'y1' | 'x2' | 'y2'>,
  t: number
): Point2D {
  const clampedT = Math.max(0, Math.min(1, t));
  const wavePt = sampleZigzagArrowAt(arrow.x1, arrow.y1, arrow.x2, arrow.y2, clampedT);
  const startOffX = from.x - arrow.x1;
  const startOffY = from.y - arrow.y1;
  const endOffX = to.x - arrow.x2;
  const endOffY = to.y - arrow.y2;
  const offX = startOffX + (endOffX - startOffX) * clampedT;
  const offY = startOffY + (endOffY - startOffY) * clampedT;
  return {
    x: Number(clampNormX(wavePt.x + offX).toFixed(2)),
    y: Number(clampNormY(wavePt.y + offY).toFixed(2)),
  };
}

/**
 * Resolves the normalized (0..100) quadratic Bezier control point for a `'curva_flecha'` arrow,
 * using explicit `(cx, cy)` when finite or falling back to `computeDefaultCurveControlPoint`.
 */
export function resolveCurveControlPoint(
  arrow: Pick<PitchArrow, 'x1' | 'y1' | 'x2' | 'y2' | 'cx' | 'cy'>
): { cx: number; cy: number } {
  const def = computeDefaultCurveControlPoint(arrow.x1, arrow.y1, arrow.x2, arrow.y2);
  return {
    cx: typeof arrow.cx === 'number' && Number.isFinite(arrow.cx) ? clampNormX(arrow.cx) : def.cx,
    cy: typeof arrow.cy === 'number' && Number.isFinite(arrow.cy) ? clampNormY(arrow.cy) : def.cy,
  };
}

/**
 * Samples a normalized (0..100) quadratic Bezier polyline matching the exact SVG `<path Q ...>`
 * rendered for `'curva_flecha'` arrows, enabling uniform arc-length motion sampling.
 */
export function computeCurvedNormalizedPolyline(
  x1Norm: number,
  y1Norm: number,
  x2Norm: number,
  y2Norm: number,
  cxNorm?: number,
  cyNorm?: number,
  segments = 24
): Point2D[] {
  const ctrl = resolveCurveControlPoint({
    x1: x1Norm,
    y1: y1Norm,
    x2: x2Norm,
    y2: y2Norm,
    cx: cxNorm,
    cy: cyNorm,
  });
  const count = Math.max(8, Math.round(segments));
  const pts: Point2D[] = [];
  for (let i = 0; i <= count; i++) {
    const u = i / count;
    const inv = 1 - u;
    const x = inv * inv * x1Norm + 2 * inv * u * ctrl.cx + u * u * x2Norm;
    const y = inv * inv * y1Norm + 2 * inv * u * ctrl.cy + u * u * y2Norm;
    pts.push({
      x: Number(clampNormX(x).toFixed(3)),
      y: Number(clampNormY(y).toFixed(3)),
    });
  }
  return pts;
}

/**
 * Evaluates a point directly along a `'curva_flecha'` quadratic Bezier curve at uniform
 * arc-length parameter `t` (0..1).
 */
export function sampleCurvedArrowAt(
  x1Norm: number,
  y1Norm: number,
  x2Norm: number,
  y2Norm: number,
  cxNorm: number | undefined,
  cyNorm: number | undefined,
  t: number
): Point2D {
  const poly = computeCurvedNormalizedPolyline(x1Norm, y1Norm, x2Norm, y2Norm, cxNorm, cyNorm, 24);
  return samplePolylineAt(poly, t);
}

/**
 * Evaluates a player/ball transition from `from` to `to` linked to a `'curva_flecha'` arrow,
 * blending tiny start/end offsets smoothly so the entity follows the exact drawn Bezier curve
 * without jumping at `t = 0` or `t = 1`.
 */
export function sampleCurvedTrajectoryBetween(
  from: Point2D,
  to: Point2D,
  arrow: Pick<PitchArrow, 'x1' | 'y1' | 'x2' | 'y2' | 'cx' | 'cy'>,
  t: number
): Point2D {
  const clampedT = Math.max(0, Math.min(1, t));
  const curvePt = sampleCurvedArrowAt(
    arrow.x1,
    arrow.y1,
    arrow.x2,
    arrow.y2,
    arrow.cx,
    arrow.cy,
    clampedT
  );
  const startOffX = from.x - arrow.x1;
  const startOffY = from.y - arrow.y1;
  const endOffX = to.x - arrow.x2;
  const endOffY = to.y - arrow.y2;
  const offX = startOffX + (endOffX - startOffX) * clampedT;
  const offY = startOffY + (endOffY - startOffY) * clampedT;
  return {
    x: Number(clampNormX(curvePt.x + offX).toFixed(2)),
    y: Number(clampNormY(curvePt.y + offY).toFixed(2)),
  };
}

export interface BallVisualOffset {
  dxPx: number;
  dyPx: number;
  dxNorm: number;
  dyNorm: number;
  visualXNorm: number;
  visualYNorm: number;
  applied: boolean;
}

const BALL_PLAYER_VISUAL_SEP_PX = 24.5;
const BALL_PLAYER_OVERLAP_CUTOFF_PX = 26;

/**
 * Computes a deterministic visual offset in viewBox pixels (`1000×650`) when a ball sits on top
 * of a player token so the ball NEVER covers the player's dorsal number.
 * - Orients toward an outgoing pass/curve arrow from that holder when present, otherwise toward
 *   the interior centroid of the other players / pitch center (respecting `isPitchFlipped`).
 * - Smoothly decays to zero once the ball is mid-flight (`distPx >= 26px`).
 */
export function computeBallVisualOffsetPx(
  ball: Pick<PitchBall, 'id' | 'x' | 'y'>,
  players: ReadonlyArray<Pick<PitchPlayer, 'id' | 'x' | 'y' | 'rolEntidad'>>,
  arrows?: ReadonlyArray<Pick<PitchArrow, 'tipo' | 'x1' | 'y1' | 'x2' | 'y2' | 'cx' | 'cy' | 'linkedBallId'>>
): BallVisualOffset {
  const bx = (ball.x / 100) * VIEW_W;
  const by = (ball.y / 100) * VIEW_H;

  let nearest: Pick<PitchPlayer, 'id' | 'x' | 'y' | 'rolEntidad'> | null = null;
  let minDistPx = Infinity;

  for (const p of players) {
    if (p.rolEntidad === 'staff') continue;
    const px = (p.x / 100) * VIEW_W;
    const py = (p.y / 100) * VIEW_H;
    const d = Math.hypot(bx - px, by - py);
    if (d < minDistPx) {
      minDistPx = d;
      nearest = p;
    }
  }

  if (!nearest || minDistPx >= BALL_PLAYER_OVERLAP_CUTOFF_PX) {
    return {
      dxPx: 0,
      dyPx: 0,
      dxNorm: 0,
      dyNorm: 0,
      visualXNorm: ball.x,
      visualYNorm: ball.y,
      applied: false,
    };
  }

  const px = (nearest.x / 100) * VIEW_W;
  const py = (nearest.y / 100) * VIEW_H;

  // Determine natural forward/interior foot direction (ux, uy) in viewBox pixel space
  let dirX = 0;
  let dirY = 0;

  if (arrows && arrows.length > 0) {
    const outgoing = arrows.find(
      (a) =>
        (a.tipo === 'pase' || a.tipo === 'curva_flecha' || a.tipo === 'zigzag') &&
        (a.linkedBallId === ball.id ||
          Math.hypot(a.x1 - ball.x, a.y1 - ball.y) <= 5.5 ||
          Math.hypot(a.x1 - nearest!.x, a.y1 - nearest!.y) <= 5.5)
    );
    if (outgoing) {
      const targetX =
        outgoing.tipo === 'curva_flecha' && typeof outgoing.cx === 'number' && Number.isFinite(outgoing.cx)
          ? outgoing.cx
          : outgoing.x2;
      const targetY =
        outgoing.tipo === 'curva_flecha' && typeof outgoing.cy === 'number' && Number.isFinite(outgoing.cy)
          ? outgoing.cy
          : outgoing.y2;
      dirX = ((targetX - outgoing.x1) / 100) * VIEW_W;
      dirY = ((targetY - outgoing.y1) / 100) * VIEW_H;
    }
  }

  if (Math.hypot(dirX, dirY) < 4) {
    if (minDistPx >= 5) {
      // Preserve existing manual directional offset away from player center
      dirX = bx - px;
      dirY = by - py;
    } else {
      // Face toward the play interior (centroid of other players, or pitch center)
      const others = players.filter((p) => p.id !== nearest!.id && p.rolEntidad !== 'staff');
      const refX =
        others.length > 0
          ? (others.reduce((s, o) => s + o.x, 0) / others.length / 100) * VIEW_W
          : VIEW_W / 2;
      const refY =
        others.length > 0
          ? (others.reduce((s, o) => s + o.y, 0) / others.length / 100) * VIEW_H
          : VIEW_H / 2;
      dirX = refX - px;
      dirY = refY - py;
    }
  }

  const dirLen = Math.hypot(dirX, dirY);
  const ux = dirLen >= 2 ? dirX / dirLen : 0.86;
  const uy = dirLen >= 2 ? dirY / dirLen : 0.51;

  const targetX = Math.max(16, Math.min(VIEW_W - 16, px + ux * BALL_PLAYER_VISUAL_SEP_PX));
  const targetY = Math.max(16, Math.min(VIEW_H - 16, py + uy * BALL_PLAYER_VISUAL_SEP_PX));

  const blend =
    minDistPx <= 16
      ? 1
      : Math.max(0, Math.min(1, (BALL_PLAYER_OVERLAP_CUTOFF_PX - minDistPx) / 10));

  const visX = bx + (targetX - bx) * blend;
  const visY = by + (targetY - by) * blend;
  const dxPx = Number((visX - bx).toFixed(2));
  const dyPx = Number((visY - by).toFixed(2));
  const dxNorm = Number(((dxPx / VIEW_W) * 100).toFixed(2));
  const dyNorm = Number(((dyPx / VIEW_H) * 100).toFixed(2));

  return {
    dxPx,
    dyPx,
    dxNorm,
    dyNorm,
    visualXNorm: Number(clampNormX((visX / VIEW_W) * 100).toFixed(2)),
    visualYNorm: Number(clampNormY((visY / VIEW_H) * 100).toFixed(2)),
    applied: Math.hypot(dxPx, dyPx) >= 0.5,
  };
}

/**
 * Deterministic Canvas 2D renderer for all 6 tactical stroke styles
 * (`pase`, `movimiento`, `linea_continua`, `linea_discontinua`, `curva_flecha`, `zigzag`).
 */
export function drawTacticalArrowCanvas(
  ctx: CanvasRenderingContext2D,
  arrow: PitchArrow,
  scale = 1
): void {
  const x1 = (arrow.x1 / 100) * VIEW_W * scale;
  const y1 = (arrow.y1 / 100) * VIEW_H * scale;
  const x2 = (arrow.x2 / 100) * VIEW_W * scale;
  const y2 = (arrow.y2 / 100) * VIEW_H * scale;

  ctx.save();
  ctx.strokeStyle = arrow.color;
  ctx.fillStyle = arrow.color;
  ctx.lineWidth = 3.6 * scale;
  ctx.lineDashOffset = 0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (arrow.tipo === 'linea_continua' || arrow.tipo === 'linea_discontinua') {
    if (Math.hypot(x2 - x1, y2 - y1) >= 2 * scale) {
      if (arrow.tipo === 'linea_discontinua') {
        ctx.setLineDash([10 * scale, 7 * scale]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (arrow.tipo === 'curva_flecha') {
    const defCtrl = computeDefaultCurveControlPoint(arrow.x1, arrow.y1, arrow.x2, arrow.y2);
    const cxNorm =
      typeof arrow.cx === 'number' && Number.isFinite(arrow.cx) ? arrow.cx : defCtrl.cx;
    const cyNorm =
      typeof arrow.cy === 'number' && Number.isFinite(arrow.cy) ? arrow.cy : defCtrl.cy;
    const cx = (cxNorm / 100) * VIEW_W * scale;
    const cy = (cyNorm / 100) * VIEW_H * scale;

    const geom = computeCurvedArrowGeometry(x1, y1, x2, y2, cx, cy, scale);
    if (geom) {
      if (geom.hasShaft) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(cx, cy, geom.endX, geom.endY);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(geom.tipX, geom.tipY);
      ctx.lineTo(geom.wing1X, geom.wing1Y);
      ctx.lineTo(geom.wing2X, geom.wing2Y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (arrow.tipo === 'zigzag') {
    const geom = computeZigzagArrowGeometry(x1, y1, x2, y2, scale);
    if (geom) {
      if (geom.hasShaft && geom.points.length >= 2) {
        ctx.setLineDash([]);
        ctx.beginPath();
        geom.points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(geom.tipX, geom.tipY);
      ctx.lineTo(geom.wing1X, geom.wing1Y);
      ctx.lineTo(geom.wing2X, geom.wing2Y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  // Standard straight arrows: 'pase' & 'movimiento'
  const geom = computeArrowGeometry(x1, y1, x2, y2, scale);
  if (geom) {
    if (geom.hasShaft) {
      if (arrow.tipo === 'movimiento') {
        ctx.setLineDash([10 * scale, 7 * scale]);
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(geom.lineEndX, geom.lineEndY);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(geom.tipX, geom.tipY);
    ctx.lineTo(geom.wing1X, geom.wing1Y);
    ctx.lineTo(geom.wing2X, geom.wing2Y);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Returns the 3 normalized vertices of an upright isosceles tactical triangle
 * inscribed inside `(x, y, width, height)`.
 */
export function getTriangleVertices(
  x: number,
  y: number,
  width: number,
  height: number
): [Point2D, Point2D, Point2D] {
  return [
    { x: Number((x + width / 2).toFixed(2)), y: Number(y.toFixed(2)) },
    { x: Number((x + width).toFixed(2)), y: Number((y + height).toFixed(2)) },
    { x: Number(x.toFixed(2)), y: Number((y + height).toFixed(2)) },
  ];
}

/**
 * Translates any PitchZone (`rect`, `ellipse`, `triangle`, `polygon`) by `(dx, dy)`
 * in normalized `0..100` pitch coordinates while clamping rigidly inside bounds.
 */
export function translateZone(zone: PitchZone, dx: number, dy: number): PitchZone {
  if (zone.forma === 'polygon' && Array.isArray(zone.points) && zone.points.length >= 3) {
    let minPx = Infinity;
    let minPy = Infinity;
    let maxPx = -Infinity;
    let maxPy = -Infinity;
    for (const pt of zone.points) {
      if (pt.x < minPx) minPx = pt.x;
      if (pt.y < minPy) minPy = pt.y;
      if (pt.x > maxPx) maxPx = pt.x;
      if (pt.y > maxPy) maxPy = pt.y;
    }
    const safeDx = Math.max(-minPx, Math.min(100 - maxPx, dx));
    const safeDy = Math.max(-minPy, Math.min(100 - maxPy, dy));
    const nextPoints = zone.points.map((pt) => ({
      x: Number(clampNormX(pt.x + safeDx).toFixed(2)),
      y: Number(clampNormY(pt.y + safeDy).toFixed(2)),
    }));
    const bounds = computePolygonBounds(nextPoints);
    if (!bounds) return zone;
    return {
      ...zone,
      x: bounds.minX,
      y: bounds.minY,
      width: bounds.width,
      height: bounds.height,
      points: nextPoints,
    };
  }

  const maxX = Math.max(0, 100 - zone.width);
  const maxY = Math.max(0, 100 - zone.height);
  const nextX = Number(Math.max(0, Math.min(maxX, zone.x + dx)).toFixed(2));
  const nextY = Number(Math.max(0, Math.min(maxY, zone.y + dy)).toFixed(2));
  return {
    ...zone,
    x: nextX,
    y: nextY,
  };
}

/**
 * Resizes a box-based zone (`rect`, `ellipse`, `triangle`) by dragging one of its
 * four corner handles while keeping the opposite corner anchored.
 */
export function resizeBoxZone(
  zone: PitchZone,
  handle: BoxResizeHandle,
  targetX: number,
  targetY: number,
  minSize = 3
): PitchZone {
  if (zone.forma === 'polygon') return zone;
  const cx = clampNormX(targetX);
  const cy = clampNormY(targetY);

  let nextX = zone.x;
  let nextY = zone.y;
  let nextW = zone.width;
  let nextH = zone.height;

  if (handle === 'nw') {
    const anchorX = zone.x + zone.width;
    const anchorY = zone.y + zone.height;
    nextX = Math.min(anchorX - minSize, Math.max(0, cx));
    nextY = Math.min(anchorY - minSize, Math.max(0, cy));
    nextW = anchorX - nextX;
    nextH = anchorY - nextY;
  } else if (handle === 'ne') {
    const anchorX = zone.x;
    const anchorY = zone.y + zone.height;
    const right = Math.max(anchorX + minSize, Math.min(100, cx));
    nextY = Math.min(anchorY - minSize, Math.max(0, cy));
    nextX = anchorX;
    nextW = right - anchorX;
    nextH = anchorY - nextY;
  } else if (handle === 'se') {
    const anchorX = zone.x;
    const anchorY = zone.y;
    const right = Math.max(anchorX + minSize, Math.min(100, cx));
    const bottom = Math.max(anchorY + minSize, Math.min(100, cy));
    nextX = anchorX;
    nextY = anchorY;
    nextW = right - anchorX;
    nextH = bottom - anchorY;
  } else {
    const anchorX = zone.x + zone.width;
    const anchorY = zone.y;
    nextX = Math.min(anchorX - minSize, Math.max(0, cx));
    const bottom = Math.max(anchorY + minSize, Math.min(100, cy));
    nextY = anchorY;
    nextW = anchorX - nextX;
    nextH = bottom - anchorY;
  }

  return {
    ...zone,
    x: Number(clampNormX(nextX).toFixed(2)),
    y: Number(clampNormY(nextY).toFixed(2)),
    width: Number(clampNormSize(Math.max(minSize, nextW)).toFixed(2)),
    height: Number(clampNormSize(Math.max(minSize, nextH)).toFixed(2)),
  };
}

/**
 * Moves a single vertex of a free-form polygon zone and updates its bounding box.
 */
export function movePolygonVertex(
  zone: PitchZone,
  vertexIndex: number,
  targetX: number,
  targetY: number
): PitchZone {
  if (
    zone.forma !== 'polygon' ||
    !Array.isArray(zone.points) ||
    vertexIndex < 0 ||
    vertexIndex >= zone.points.length
  ) {
    return zone;
  }
  const nextPoints = zone.points.map((pt, idx) =>
    idx === vertexIndex
      ? {
          x: Number(clampNormX(targetX).toFixed(2)),
          y: Number(clampNormY(targetY).toFixed(2)),
        }
      : pt
  );
  const bounds = computePolygonBounds(nextPoints);
  if (!bounds) return zone;
  return {
    ...zone,
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.width,
    height: bounds.height,
    points: nextPoints,
  };
}

/**
 * Translates any tactical arrow/line/curve/zig-zag uniformly within `0..100` bounds.
 */
export function translateArrow(arrow: PitchArrow, dx: number, dy: number): PitchArrow {
  const hasCtrl =
    arrow.tipo === 'curva_flecha' &&
    typeof arrow.cx === 'number' &&
    Number.isFinite(arrow.cx) &&
    typeof arrow.cy === 'number' &&
    Number.isFinite(arrow.cy);

  const xs = hasCtrl ? [arrow.x1, arrow.x2, arrow.cx!] : [arrow.x1, arrow.x2];
  const ys = hasCtrl ? [arrow.y1, arrow.y2, arrow.cy!] : [arrow.y1, arrow.y2];
  const safeDx = Math.max(-Math.min(...xs), Math.min(100 - Math.max(...xs), dx));
  const safeDy = Math.max(-Math.min(...ys), Math.min(100 - Math.max(...ys), dy));

  return {
    ...arrow,
    x1: Number(clampNormX(arrow.x1 + safeDx).toFixed(2)),
    y1: Number(clampNormY(arrow.y1 + safeDy).toFixed(2)),
    x2: Number(clampNormX(arrow.x2 + safeDx).toFixed(2)),
    y2: Number(clampNormY(arrow.y2 + safeDy).toFixed(2)),
    ...(hasCtrl
      ? {
          cx: Number(clampNormX(arrow.cx! + safeDx).toFixed(2)),
          cy: Number(clampNormY(arrow.cy! + safeDy).toFixed(2)),
        }
      : {}),
  };
}

/**
 * Updates an endpoint or curve control handle of an existing arrow/stroke.
 */
export function updateArrowHandle(
  arrow: PitchArrow,
  handle: ArrowEditHandle,
  targetX: number,
  targetY: number
): PitchArrow {
  const nx = Number(clampNormX(targetX).toFixed(2));
  const ny = Number(clampNormY(targetY).toFixed(2));

  if (handle === 'start') {
    if (Math.hypot(arrow.x2 - nx, arrow.y2 - ny) < 2) return arrow;
    return { ...arrow, x1: nx, y1: ny };
  }
  if (handle === 'end') {
    if (Math.hypot(nx - arrow.x1, ny - arrow.y1) < 2) return arrow;
    return { ...arrow, x2: nx, y2: ny };
  }
  return { ...arrow, cx: nx, cy: ny };
}
