import {
  AnimationFrame,
  BoardState,
  PitchTextAnnotation,
  PitchZone,
  ZoneStrokeStyle,
} from '../types/tactical';
import { clampNormSize, clampNormX, clampNormY } from '../utils/coordinates';
import { sanitizeSafeColor, sanitizeText } from '../utils/sanitize';

export function clampFillOpacity(val: number | undefined, fallback = 0.24): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Number(Math.max(0, Math.min(1, val)).toFixed(2));
}

export function clampTextFontSize(val: number | undefined, fallback = 14): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.round(Math.max(10, Math.min(28, val)));
}

export interface PolygonBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/** Minimum normalized width/height (0..100) for a zone to be considered geometrically valid. */
export const MIN_ZONE_DIMENSION = 0.5;

/**
 * Computes the exact axis-aligned bounding box (minX, minY, width, height)
 * of a polygon in normalized pitch coordinates (0..100).
 * Returns null if the polygon has fewer than 3 finite vertices or collapses
 * to a degenerate zero-area/sub-threshold shape.
 */
export function computePolygonBounds(
  points: ReadonlyArray<{ x: number; y: number }> | undefined | null
): PolygonBounds | null {
  if (!Array.isArray(points) || points.length < 3) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let validCount = 0;

  for (const pt of points) {
    if (
      !pt ||
      typeof pt.x !== 'number' ||
      typeof pt.y !== 'number' ||
      !Number.isFinite(pt.x) ||
      !Number.isFinite(pt.y)
    ) {
      continue;
    }
    const cx = clampNormX(pt.x);
    const cy = clampNormY(pt.y);
    if (cx < minX) minX = cx;
    if (cy < minY) minY = cy;
    if (cx > maxX) maxX = cx;
    if (cy > maxY) maxY = cy;
    validCount++;
  }

  if (validCount < 3) return null;

  const width = Number((maxX - minX).toFixed(2));
  const height = Number((maxY - minY).toFixed(2));

  if (width < MIN_ZONE_DIMENSION || height < MIN_ZONE_DIMENSION) {
    return null;
  }

  return {
    minX: Number(minX.toFixed(2)),
    minY: Number(minY.toFixed(2)),
    maxX: Number(maxX.toFixed(2)),
    maxY: Number(maxY.toFixed(2)),
    width,
    height,
  };
}

/**
 * Validates raw polygon draft vertices and constructs a complete PitchZone payload
 * with real bounding-box metadata (minX, minY, width, height).
 * Returns null when the draft is incomplete or degenerate so it is never persisted.
 */
export function buildValidatedPolygonZone(
  rawPoints: ReadonlyArray<{ x: number; y: number }> | undefined | null,
  color: string,
  style?: {
    fillColor?: string;
    strokeColor?: string;
    fillOpacity?: number;
    strokeStyle?: ZoneStrokeStyle;
  }
): Omit<PitchZone, 'id'> | null {
  if (!Array.isArray(rawPoints) || rawPoints.length < 3) return null;

  const sanitizedPoints: Array<{ x: number; y: number }> = [];
  for (const pt of rawPoints) {
    if (
      pt &&
      typeof pt.x === 'number' &&
      typeof pt.y === 'number' &&
      Number.isFinite(pt.x) &&
      Number.isFinite(pt.y)
    ) {
      sanitizedPoints.push({
        x: clampNormX(pt.x),
        y: clampNormY(pt.y),
      });
    }
  }

  const bounds = computePolygonBounds(sanitizedPoints);
  if (!bounds) return null;

  const baseColor = typeof color === 'string' && color.trim() ? color.trim() : '#ffffff';
  const fillColor =
    typeof style?.fillColor === 'string' && style.fillColor.trim()
      ? style.fillColor.trim()
      : baseColor;
  const strokeColor =
    typeof style?.strokeColor === 'string' && style.strokeColor.trim()
      ? style.strokeColor.trim()
      : baseColor;

  return {
    forma: 'polygon',
    x: bounds.minX,
    y: bounds.minY,
    width: bounds.width,
    height: bounds.height,
    points: sanitizedPoints,
    color: strokeColor,
    fillColor,
    strokeColor,
    fillOpacity: clampFillOpacity(style?.fillOpacity, 0.24),
    strokeStyle: style?.strokeStyle === 'solid' ? 'solid' : 'dashed',
  };
}

/**
 * Sanitizes a single PitchZone (rect, ellipse, triangle, or polygon):
 * - Polygons with <3 valid vertices or zero/degenerate bounds are purged (returns null).
 * - Valid polygons always have their real bounding box (minX, minY, width, height) recalculated,
 *   eliminating any legacy zeroed metadata.
 * - Rectangles, ellipses, and triangles with zero/degenerate width or height are purged.
 * - Preserves configurable fillColor, strokeColor, fillOpacity, and strokeStyle.
 */
export function sanitizeZone(zone: PitchZone | null | undefined): PitchZone | null {
  if (!zone || typeof zone !== 'object') return null;
  const color =
    typeof zone.color === 'string' && zone.color.trim() ? zone.color.trim() : '#ffffff';
  const fillColor =
    typeof zone.fillColor === 'string' && zone.fillColor.trim()
      ? zone.fillColor.trim()
      : color;
  const strokeColor =
    typeof zone.strokeColor === 'string' && zone.strokeColor.trim()
      ? zone.strokeColor.trim()
      : color;
  const fillOpacity = clampFillOpacity(zone.fillOpacity, 0.24);
  const strokeStyle: ZoneStrokeStyle = zone.strokeStyle === 'solid' ? 'solid' : 'dashed';

  if (zone.forma === 'polygon') {
    const validated = buildValidatedPolygonZone(zone.points, color, {
      fillColor,
      strokeColor,
      fillOpacity,
      strokeStyle,
    });
    if (!validated) return null;
    return {
      ...validated,
      id: typeof zone.id === 'string' && zone.id.trim() ? zone.id : `zn-${Date.now()}`,
    };
  }

  if (zone.forma === 'rect' || zone.forma === 'ellipse' || zone.forma === 'triangle') {
    if (
      typeof zone.x !== 'number' ||
      typeof zone.y !== 'number' ||
      typeof zone.width !== 'number' ||
      typeof zone.height !== 'number' ||
      !Number.isFinite(zone.x) ||
      !Number.isFinite(zone.y) ||
      !Number.isFinite(zone.width) ||
      !Number.isFinite(zone.height)
    ) {
      return null;
    }

    const width = clampNormSize(zone.width);
    const height = clampNormSize(zone.height);
    if (width < MIN_ZONE_DIMENSION || height < MIN_ZONE_DIMENSION) {
      return null;
    }

    return {
      id: typeof zone.id === 'string' && zone.id.trim() ? zone.id : `zn-${Date.now()}`,
      forma: zone.forma,
      x: clampNormX(zone.x),
      y: clampNormY(zone.y),
      width,
      height,
      color: strokeColor,
      fillColor,
      strokeColor,
      fillOpacity,
      strokeStyle,
    };
  }

  return null;
}

export function sanitizeZones(zones: ReadonlyArray<PitchZone> | undefined | null): PitchZone[] {
  if (!Array.isArray(zones)) return [];
  const result: PitchZone[] = [];
  for (const z of zones) {
    const clean = sanitizeZone(z);
    if (clean) result.push(clean);
  }
  return result;
}

export function sanitizeTextAnnotation(
  item: PitchTextAnnotation | null | undefined
): PitchTextAnnotation | null {
  if (!item || typeof item !== 'object') return null;
  const text = sanitizeText(item.text, 80);
  if (!text) return null;
  const color = sanitizeSafeColor(item.color, '#ffffff');
  const backgroundColor = sanitizeSafeColor(
    item.backgroundColor,
    'rgba(2, 6, 23, 0.82)'
  );

  return {
    id:
      typeof item.id === 'string' && item.id.trim()
        ? item.id
        : `txt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    text,
    x: clampNormX(item.x),
    y: clampNormY(item.y),
    color,
    backgroundColor,
    fontSize: clampTextFontSize(item.fontSize, 14),
    anchored: Boolean(item.anchored),
  };
}

export function sanitizeTextAnnotations(
  list: ReadonlyArray<PitchTextAnnotation> | undefined | null
): PitchTextAnnotation[] {
  if (!Array.isArray(list)) return [];
  const out: PitchTextAnnotation[] = [];
  for (const item of list) {
    const clean = sanitizeTextAnnotation(item);
    if (clean) out.push(clean);
  }
  return out;
}

export function sanitizeAnimationFrame(frame: AnimationFrame): AnimationFrame {
  return {
    ...frame,
    zonas: sanitizeZones(frame.zonas),
    textos: sanitizeTextAnnotations(frame.textos),
  };
}

export function clampEquipmentScale(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Number(Math.max(0.5, Math.min(2.2, val)).toFixed(2));
}

/**
 * Returns a sanitized copy of BoardState where all frames have validated zones
 * (no incomplete polygons or zeroed bounding-box metadata), clamped equipment scales,
 * and a valid activeFrameIndex.
 */
export function sanitizeBoardState(state: BoardState): BoardState {
  const frames = Array.isArray(state.frames)
    ? state.frames.map(sanitizeAnimationFrame)
    : [];
  const equipment = Array.isArray(state.equipment)
    ? state.equipment.map((eq) => ({
        ...eq,
        x: clampNormX(eq.x),
        y: clampNormY(eq.y),
        scale: clampEquipmentScale(eq.scale),
      }))
    : [];
  const safeActiveIndex =
    frames.length > 0
      ? Math.min(Math.max(0, state.activeFrameIndex || 0), frames.length - 1)
      : 0;

  return {
    ...state,
    isPitchFlipped: Boolean(state.isPitchFlipped),
    showThirdsZones: Boolean(state.showThirdsZones),
    showPlayerNames: Boolean(state.showPlayerNames),
    boardMode: state.boardMode === 'static' ? 'static' : 'animation',
    equipment,
    frames,
    activeFrameIndex: safeActiveIndex,
  };
}
