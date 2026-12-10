import { PitchMode } from '../types/tactical';
import { VIEW_H, VIEW_W } from './coordinates';

export type BasePitchMode = 'f11' | 'f9' | 'media' | 'area' | 'liso';

export interface OverlayLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface OverlayLabel {
  text: string;
  x: number;
  y: number;
}

export interface PitchOverlayGeometry {
  playableBox: { xMin: number; xMax: number; yMin: number; yMax: number };
  laneLines: OverlayLine[];
  laneLabels: OverlayLabel[];
  thirdLines: OverlayLine[];
  thirdLabels: OverlayLabel[];
}

export function isHalfOrAreaMode(mode: PitchMode): boolean {
  return mode === 'media' || mode === 'media_carriles' || mode === 'area';
}

export function hasFiveLanes(mode: PitchMode): boolean {
  return mode === 'f11_carriles' || mode === 'f9_carriles' || mode === 'media_carriles';
}

/** Backward-compatible alias for `hasFiveLanes`. */
export const hasFourLanes = hasFiveLanes;

export function getBasePitchMode(mode: PitchMode): BasePitchMode {
  if (mode === 'f11_carriles') return 'f11';
  if (mode === 'f9_carriles') return 'f9';
  if (mode === 'media_carriles') return 'media';
  if (mode === 'liso_pasillos_h' || mode === 'liso_pasillos_v') return 'liso';
  return mode;
}

/** Orientation of the 3 configurable corridors on "Campo Liso - Pasillos". */
export function getCorridorOrientation(mode: PitchMode): 'horizontal' | 'vertical' | null {
  if (mode === 'liso_pasillos_h') return 'horizontal';
  if (mode === 'liso_pasillos_v') return 'vertical';
  return null;
}

export function getPlayableViewBoxRect(
  pitchMode: PitchMode,
  isPitchFlipped = false
): { xMin: number; xMax: number; yMin: number; yMax: number } {
  const base = getBasePitchMode(pitchMode);
  const flipped = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);

  if (base === 'f9') {
    return { xMin: 55, xMax: 945, yMin: 55, yMax: 595 };
  }
  if (base === 'media') {
    return flipped
      ? { xMin: 45, xMax: 960, yMin: 30, yMax: 620 }
      : { xMin: 40, xMax: 955, yMin: 30, yMax: 620 };
  }
  if (base === 'area') {
    return flipped
      ? { xMin: 65, xMax: 965, yMin: 25, yMax: 625 }
      : { xMin: 35, xMax: 935, yMin: 25, yMax: 625 };
  }
  return { xMin: 35, xMax: 965, yMin: 30, yMax: 620 };
}

/**
 * Computes exact non-mirrored 2D/3D/Export overlay geometry (in 1000x650 viewBox space)
 * for 5 clean longitudinal tactical lanes (4 dashed lines aligned with penalty & goal boxes, zero text badges)
 * and 3 equal tactical thirds (Zona 1..3).
 */
export function getPitchOverlayGeometry(
  pitchMode: PitchMode,
  isPitchFlipped = false,
  showThirdsZones = false
): PitchOverlayGeometry {
  const playableBox = getPlayableViewBoxRect(pitchMode, isPitchFlipped);
  const { xMin, xMax, yMin, yMax } = playableBox;
  const spanX = xMax - xMin;

  const laneLines: OverlayLine[] = [];
  const laneLabels: OverlayLabel[] = [];

  const corridorOrientation = getCorridorOrientation(pitchMode);
  if (corridorOrientation === 'horizontal') {
    // 3 horizontal corridors (presión / apoyo interior / amplitud) -> 2 dashed lines
    const bandH = (yMax - yMin) / 3;
    for (let i = 1; i <= 2; i++) {
      const ly = Number((yMin + bandH * i).toFixed(2));
      laneLines.push({ x1: xMin, y1: ly, x2: xMax, y2: ly });
    }
  } else if (corridorOrientation === 'vertical') {
    const bandW = (xMax - xMin) / 3;
    for (let i = 1; i <= 2; i++) {
      const lx = Number((xMin + bandW * i).toFixed(2));
      laneLines.push({ x1: lx, y1: yMin, x2: lx, y2: yMax });
    }
  }

  if (hasFiveLanes(pitchMode)) {
    const base = getBasePitchMode(pitchMode);
    if (base === 'f11') {
      // 4 lines aligned to Área Grande (150, 500) & Área Chica (242, 408) -> 5 clean lanes
      laneLines.push(
        { x1: 35, y1: 150, x2: 965, y2: 150 },
        { x1: 35, y1: 242, x2: 965, y2: 242 },
        { x1: 35, y1: 408, x2: 965, y2: 408 },
        { x1: 35, y1: 500, x2: 965, y2: 500 }
      );
    } else if (base === 'f9') {
      // 4 lines aligned to F9 Área Grande (185, 465) & Área Chica (255, 395) across playable width (55..945) -> 5 clean lanes
      laneLines.push(
        { x1: 55, y1: 185, x2: 945, y2: 185 },
        { x1: 55, y1: 255, x2: 945, y2: 255 },
        { x1: 55, y1: 395, x2: 945, y2: 395 },
        { x1: 55, y1: 465, x2: 945, y2: 465 }
      );
    } else if (base === 'media') {
      // Half pitch: outer lines meet penalty box edge (x=680 normal, x=320 flipped); inner lines run full length
      if (isPitchFlipped) {
        laneLines.push(
          { x1: 320, y1: 120, x2: 960, y2: 120 },
          { x1: 45, y1: 218, x2: 960, y2: 218 },
          { x1: 45, y1: 432, x2: 960, y2: 432 },
          { x1: 320, y1: 530, x2: 960, y2: 530 }
        );
      } else {
        laneLines.push(
          { x1: 40, y1: 120, x2: 680, y2: 120 },
          { x1: 40, y1: 218, x2: 955, y2: 218 },
          { x1: 40, y1: 432, x2: 955, y2: 432 },
          { x1: 40, y1: 530, x2: 680, y2: 530 }
        );
      }
    }
  }

  const thirdLines: OverlayLine[] = [];
  const thirdLabels: OverlayLabel[] = [];

  if (showThirdsZones) {
    const thirdW = spanX / 3;
    for (let i = 1; i <= 2; i++) {
      const lx = Number((xMin + thirdW * i).toFixed(2));
      thirdLines.push({ x1: lx, y1: yMin, x2: lx, y2: yMax });
    }

    const base = getBasePitchMode(pitchMode);
    const labelY = base === 'area' ? yMax - 19 : yMin + 20;
    const flippedAsymmetric = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);
    const zoneOrder = flippedAsymmetric ? [3, 2, 1] : [1, 2, 3];

    for (let i = 0; i < 3; i++) {
      const cx = Number((xMin + thirdW * (i + 0.5)).toFixed(2));
      thirdLabels.push({
        text: `Zona ${zoneOrder[i]}`,
        x: cx,
        y: labelY,
      });
    }
  }

  return {
    playableBox,
    laneLines,
    laneLabels,
    thirdLines,
    thirdLabels,
  };
}

function drawPillLabelCanvas(
  ctx: CanvasRenderingContext2D,
  label: OverlayLabel,
  accentStroke: string,
  textColor: string,
  scale: number
) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.font = `700 ${11.5 * scale}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const px = (label.x / VIEW_W) * (VIEW_W * scale);
  const py = (label.y / VIEW_H) * (VIEW_H * scale);
  const textW = ctx.measureText(label.text).width;
  const pillW = Math.max(58 * scale, textW + 18 * scale);
  const pillH = 20 * scale;
  const rx = px - pillW / 2;
  const ry = py - pillH / 2;
  const r = 6 * scale;

  ctx.beginPath();
  ctx.moveTo(rx + r, ry);
  ctx.lineTo(rx + pillW - r, ry);
  ctx.quadraticCurveTo(rx + pillW, ry, rx + pillW, ry + r);
  ctx.lineTo(rx + pillW, ry + pillH - r);
  ctx.quadraticCurveTo(rx + pillW, ry + pillH, rx + pillW - r, ry + pillH);
  ctx.lineTo(rx + r, ry + pillH);
  ctx.quadraticCurveTo(rx, ry + pillH, rx, ry + pillH - r);
  ctx.lineTo(rx, ry + r);
  ctx.quadraticCurveTo(rx, ry, rx + r, ry);
  ctx.closePath();

  ctx.fillStyle = 'rgba(2, 6, 23, 0.68)';
  ctx.fill();
  ctx.strokeStyle = accentStroke;
  ctx.lineWidth = 1 * scale;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.fillText(label.text, px, py + 0.5 * scale);
  ctx.restore();
}

/**
 * Renders 5-lane dividers (without text labels) & 3-thirds tactical dividers onto a 2D canvas
 * (used by Pitch3DView turf texture and Canvas 2D video/PDF/PNG export).
 */
export function drawPitchOverlaysCanvas(
  ctx: CanvasRenderingContext2D,
  pitchMode: PitchMode,
  isPitchFlipped = false,
  showThirdsZones = false,
  scale = 1
): void {
  const geom = getPitchOverlayGeometry(pitchMode, isPitchFlipped, showThirdsZones);

  if (geom.laneLines.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
    ctx.lineWidth = 1.8 * scale;
    ctx.setLineDash([9 * scale, 7 * scale]);
    ctx.lineDashOffset = 0;
    for (const line of geom.laneLines) {
      ctx.beginPath();
      ctx.moveTo(line.x1 * scale, line.y1 * scale);
      ctx.lineTo(line.x2 * scale, line.y2 * scale);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (geom.thirdLines.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.55)';
    ctx.lineWidth = 2.1 * scale;
    ctx.setLineDash([10 * scale, 7 * scale]);
    ctx.lineDashOffset = 0;
    for (const line of geom.thirdLines) {
      ctx.beginPath();
      ctx.moveTo(line.x1 * scale, line.y1 * scale);
      ctx.lineTo(line.x2 * scale, line.y2 * scale);
      ctx.stroke();
    }
    ctx.restore();

    for (const lbl of geom.thirdLabels) {
      drawPillLabelCanvas(
        ctx,
        lbl,
        'rgba(250, 204, 21, 0.48)',
        'rgba(254, 240, 138, 0.96)',
        scale
      );
    }
  }
}
