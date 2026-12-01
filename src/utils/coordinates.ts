export const VIEW_W = 1000;
export const VIEW_H = 650;
export const PITCH_ASPECT_RATIO = VIEW_W / VIEW_H;

export const NORM_BOUNDS = {
  MIN_X: 1.5,
  MAX_X: 98.5,
  MIN_Y: 2,
  MAX_Y: 98,
} as const;

export function clampNormX(val: number, fallback = 50): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Number(Math.max(NORM_BOUNDS.MIN_X, Math.min(NORM_BOUNDS.MAX_X, val)).toFixed(2));
}

export function clampNormY(val: number, fallback = 50): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Number(Math.max(NORM_BOUNDS.MIN_Y, Math.min(NORM_BOUNDS.MAX_Y, val)).toFixed(2));
}

export function clampNormSize(val: number, max = 100): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return Number(Math.max(0, Math.min(max, val)).toFixed(2));
}

export function normToViewX(normX: number, fallback = 50): number {
  const safe = typeof normX === 'number' && Number.isFinite(normX) ? normX : fallback;
  return (safe / 100) * VIEW_W;
}

export function normToViewY(normY: number, fallback = 50): number {
  const safe = typeof normY === 'number' && Number.isFinite(normY) ? normY : fallback;
  return (safe / 100) * VIEW_H;
}

export function clientToViewBoxCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  cachedCtmInverse?: DOMMatrix | null
): { svgX: number; svgY: number } {
  const inverse = cachedCtmInverse ?? svg.getScreenCTM()?.inverse() ?? null;
  if (inverse) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const svgPt = pt.matrixTransform(inverse);
    return { svgX: svgPt.x, svgY: svgPt.y };
  }

  // Exact border-compensated xMidYMid meet fallback if CTM is unavailable
  const rect = svg.getBoundingClientRect();
  const contentLeft = rect.left + svg.clientLeft;
  const contentTop = rect.top + svg.clientTop;
  const contentW = svg.clientWidth || rect.width;
  const contentH = svg.clientHeight || rect.height;
  const scale = Math.min(contentW / VIEW_W, contentH / VIEW_H) || 1;
  const renderedW = VIEW_W * scale;
  const renderedH = VIEW_H * scale;
  const offsetX = contentLeft + (contentW - renderedW) / 2;
  const offsetY = contentTop + (contentH - renderedH) / 2;
  return {
    svgX: (clientX - offsetX) / scale,
    svgY: (clientY - offsetY) / scale,
  };
}

export function isClientInsideSvgPitch(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number
): boolean {
  const { svgX, svgY } = clientToViewBoxCoords(svg, clientX, clientY);
  return svgX >= 0 && svgX <= VIEW_W && svgY >= 0 && svgY <= VIEW_H;
}

export function clientToNormCoords(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
  cachedCtmInverse?: DOMMatrix | null
): { x: number; y: number } {
  const { svgX, svgY } = clientToViewBoxCoords(svg, clientX, clientY, cachedCtmInverse);
  const x = clampNormX((svgX / VIEW_W) * 100);
  const y = clampNormY((svgY / VIEW_H) * 100);
  return { x, y };
}

export interface ArrowGeometry {
  dist: number;
  angle: number;
  headLen: number;
  headBaseDepth: number;
  lineEndX: number;
  lineEndY: number;
  tipX: number;
  tipY: number;
  wing1X: number;
  wing1Y: number;
  wing2X: number;
  wing2Y: number;
  hasShaft: boolean;
}

/**
 * Shared exact arrow & arrowhead geometry for both PitchSVG and Canvas 2D export.
 * Terminates the shaft cleanly at the arrowhead base so dashed lines never protrude
 * into or overlap the semi-transparent arrowhead.
 */
export function computeArrowGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  scale = 1
): ArrowGeometry | null {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (!Number.isFinite(dist) || dist < 1 * scale) return null;

  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.min(15 * scale, dist * 0.6);
  const halfAngle = Math.PI / 6.5;
  const headBaseDepth = headLen * Math.cos(halfAngle);
  const shaftOverlapStop = Math.max(0, headBaseDepth - 0.5 * scale);
  const hasShaft = dist > headBaseDepth + 1.5 * scale;

  return {
    dist,
    angle,
    headLen,
    headBaseDepth,
    lineEndX: x2 - Math.cos(angle) * shaftOverlapStop,
    lineEndY: y2 - Math.sin(angle) * shaftOverlapStop,
    tipX: x2,
    tipY: y2,
    wing1X: x2 - headLen * Math.cos(angle - halfAngle),
    wing1Y: y2 - headLen * Math.sin(angle - halfAngle),
    wing2X: x2 - headLen * Math.cos(angle + halfAngle),
    wing2Y: y2 - headLen * Math.sin(angle + halfAngle),
    hasShaft,
  };
}

export function getDisplayPlayerName(nombre: string): string {
  return (nombre || '').trim().slice(0, 11);
}

export function computePlayerLabelWidth(displayName: string, scale = 1): number {
  const estimated = displayName.length * 6.5 + 16;
  return Math.max(48, estimated) * scale;
}
