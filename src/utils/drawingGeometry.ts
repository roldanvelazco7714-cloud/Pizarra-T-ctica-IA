import { PitchArrow } from '../types/tactical';
import {
  VIEW_H,
  VIEW_W,
  clampNormX,
  clampNormY,
  computeArrowGeometry,
} from './coordinates';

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
