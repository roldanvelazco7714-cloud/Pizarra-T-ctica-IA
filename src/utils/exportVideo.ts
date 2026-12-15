import {
  AnimationFrame,
  BoardState,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  TeamAppearance,
  resolvePlayerColors,
} from '../types/tactical';
import {
  VIEW_W,
  clampNormSize,
  getDisplayPlayerName,
  normToViewX,
  normToViewY,
} from './coordinates';
import {
  InterpolatedBall,
  PlaybackSpeed,
  buildPlaybackSegments,
  resolveInterpolatedSample,
} from '../engine/animationEngine';
import {
  drawPitchOverlaysCanvas,
  getBasePitchMode,
  isHalfOrAreaMode,
} from './pitchOverlays';
import { drawTacticalArrowCanvas, getTriangleVertices } from './drawingGeometry';
import {
  clampEquipmentScale,
  clampFillOpacity,
  clampTextFontSize,
  sanitizeBoardState,
  sanitizeTextAnnotations,
  sanitizeZones,
} from '../engine/polygonValidation';
import { preloadAvatarImages } from './imageCompression';

const CANVAS_W = 1600;
const CANVAS_H = 1040;
const SCALE = CANVAS_W / VIEW_W; // 1.6

function sx(normX: number, fallback = 50): number {
  return normToViewX(normX, fallback) * SCALE;
}

function sy(normY: number, fallback = 50): number {
  return normToViewY(normY, fallback) * SCALE;
}

function sv(units: number): number {
  return units * SCALE;
}

function pickSupportedVideoMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  const candidates: Array<{ mime: string; ext: 'mp4' | 'webm' }> = [
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];

  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mime)) {
      return { mimeType: c.mime, extension: c.ext };
    }
  }
  return { mimeType: '', extension: 'mp4' };
}

/**
 * Fully resets all Canvas 2D state before rendering a frame or compositing layer
 * so no stroke dash, lineCap, alpha, filter, shadow, or composite mode leaks.
 */
function resetCanvasState(ctx: CanvasRenderingContext2D, fillBackdrop: string | null = '#020617') {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 10;
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  ctx.font = `600 ${sv(12)}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  if (fillBackdrop) {
    // Solid opaque backdrop prevents alpha macroblock ghosting in MP4/WebM encoders
    ctx.fillStyle = fillBackdrop;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const radius = Math.max(0, Math.min(r, safeW / 2, safeH / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + safeW - radius, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + radius);
  ctx.lineTo(x + safeW, y + safeH - radius);
  ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - radius, y + safeH);
  ctx.lineTo(x + radius, y + safeH);
  ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawGoalNetPattern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  frameColor = '#e2e8f0',
  frameLineWidth = sv(2.6),
  cornerRadius = 0
) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  if (cornerRadius > 0) {
    drawRoundedRect(ctx, x, y, w, h, cornerRadius);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }

  ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
  ctx.lineWidth = sv(0.8);
  const step = sv(8);
  ctx.beginPath();
  for (let gx = x + step; gx < x + w; gx += step) {
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
  }
  for (let gy = y + step; gy < y + h; gy += step) {
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
  }
  ctx.stroke();

  ctx.strokeStyle = frameColor;
  ctx.lineWidth = frameLineWidth;
  if (cornerRadius > 0) {
    drawRoundedRect(ctx, x, y, w, h, cornerRadius);
    ctx.stroke();
  } else {
    ctx.strokeRect(x, y, w, h);
  }
  ctx.restore();
}

function drawPitchBackground(
  ctx: CanvasRenderingContext2D,
  pitchMode: PitchMode,
  isPitchFlipped = false,
  showThirdsZones = false
) {
  const baseMode = getBasePitchMode(pitchMode);
  const flipAsymmetric = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);
  const stripeW = sv(50);
  for (let i = 0; i < 20; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#0d663f' : '#0b5b38';
    ctx.fillRect(i * stripeW, 0, stripeW + 0.5, CANVAS_H);
  }

  ctx.save();
  ctx.strokeStyle = 'rgba(5, 46, 22, 0.35)';
  ctx.lineWidth = sv(18);
  ctx.strokeRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();

  ctx.save();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = sv(2.5);

  if (baseMode === 'f11') {
    ctx.lineWidth = sv(2.8);
    ctx.strokeRect(sv(35), sv(30), sv(930), sv(590));
    ctx.lineWidth = sv(2.5);

    ctx.beginPath();
    ctx.moveTo(sv(500), sv(30));
    ctx.lineTo(sv(500), sv(620));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sv(500), sv(325), sv(80), 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sv(500), sv(325), sv(4), 0, Math.PI * 2);
    ctx.fill();

    const f11ArcAngle = Math.acos(49 / 78);

    ctx.strokeRect(sv(35), sv(150), sv(148), sv(350));
    ctx.strokeRect(sv(35), sv(242), sv(52), sv(166));
    ctx.beginPath();
    ctx.arc(sv(134), sv(325), sv(3.8), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sv(134), sv(325), sv(78), -f11ArcAngle, f11ArcAngle);
    ctx.stroke();
    drawGoalNetPattern(ctx, sv(15), sv(287), sv(20), sv(76), '#e2e8f0', sv(2.5));

    ctx.strokeRect(sv(817), sv(150), sv(148), sv(350));
    ctx.strokeRect(sv(913), sv(242), sv(52), sv(166));
    ctx.beginPath();
    ctx.arc(sv(866), sv(325), sv(3.8), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sv(866), sv(325), sv(78), Math.PI - f11ArcAngle, Math.PI + f11ArcAngle);
    ctx.stroke();
    drawGoalNetPattern(ctx, sv(965), sv(287), sv(20), sv(76), '#e2e8f0', sv(2.5));

    ctx.lineWidth = sv(2);
    ctx.beginPath();
    ctx.arc(sv(35), sv(30), sv(16), 0, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(35), sv(620), sv(16), -Math.PI / 2, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(965), sv(30), sv(16), Math.PI / 2, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(965), sv(620), sv(16), Math.PI, Math.PI * 1.5);
    ctx.stroke();
  } else if (baseMode === 'f9') {
    ctx.lineWidth = sv(2.8);
    ctx.strokeRect(sv(55), sv(55), sv(890), sv(540));
    ctx.lineWidth = sv(2.5);

    ctx.beginPath();
    ctx.moveTo(sv(500), sv(55));
    ctx.lineTo(sv(500), sv(595));
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sv(500), sv(325), sv(66), 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(sv(500), sv(325), sv(4), 0, Math.PI * 2);
    ctx.fill();

    const f9ArcAngle = Math.acos(34 / 56);

    ctx.strokeRect(sv(55), sv(185), sv(115), sv(280));
    ctx.strokeRect(sv(55), sv(255), sv(42), sv(140));
    ctx.beginPath();
    ctx.arc(sv(136), sv(325), sv(3.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sv(136), sv(325), sv(56), -f9ArcAngle, f9ArcAngle);
    ctx.stroke();
    drawGoalNetPattern(ctx, sv(35), sv(290), sv(20), sv(70), '#e2e8f0', sv(2.5));

    ctx.strokeRect(sv(830), sv(185), sv(115), sv(280));
    ctx.strokeRect(sv(903), sv(255), sv(42), sv(140));
    ctx.beginPath();
    ctx.arc(sv(864), sv(325), sv(3.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sv(864), sv(325), sv(56), Math.PI - f9ArcAngle, Math.PI + f9ArcAngle);
    ctx.stroke();
    drawGoalNetPattern(ctx, sv(945), sv(290), sv(20), sv(70), '#e2e8f0', sv(2.5));

    ctx.lineWidth = sv(2);
    ctx.beginPath();
    ctx.arc(sv(55), sv(55), sv(15), 0, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(55), sv(595), sv(15), -Math.PI / 2, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(945), sv(55), sv(15), Math.PI / 2, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(945), sv(595), sv(15), Math.PI, Math.PI * 1.5);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.font = `700 ${sv(13)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('FÚTBOL 9 — CAMPO ADAPTADO', sv(500), sv(43));
  } else if (baseMode === 'media') {
    if (flipAsymmetric) {
      ctx.save();
      ctx.translate(CANVAS_W, 0);
      ctx.scale(-1, 1);
    }
    ctx.lineWidth = sv(3);
    ctx.strokeRect(sv(40), sv(30), sv(915), sv(590));
    ctx.lineWidth = sv(2.8);

    ctx.beginPath();
    ctx.arc(sv(40), sv(325), sv(110), -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(40), sv(325), sv(4.5), 0, Math.PI * 2);
    ctx.fill();

    const mediaArcAngle = Math.acos(92 / 122);

    ctx.strokeRect(sv(680), sv(120), sv(275), sv(410));
    ctx.strokeRect(sv(855), sv(218), sv(100), sv(214));
    ctx.beginPath();
    ctx.arc(sv(772), sv(325), sv(4.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sv(772), sv(325), sv(122), Math.PI - mediaArcAngle, Math.PI + mediaArcAngle);
    ctx.stroke();
    drawGoalNetPattern(ctx, sv(955), sv(275), sv(26), sv(100), '#e2e8f0', sv(3));

    ctx.lineWidth = sv(2.2);
    ctx.beginPath();
    ctx.arc(sv(955), sv(30), sv(18), Math.PI / 2, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(955), sv(620), sv(18), Math.PI, Math.PI * 1.5);
    ctx.stroke();
    if (flipAsymmetric) {
      ctx.restore();
    }
  } else if (baseMode === 'area') {
    if (flipAsymmetric) {
      ctx.save();
      ctx.translate(CANVAS_W, 0);
      ctx.scale(-1, 1);
    }
    ctx.lineWidth = sv(3.2);
    ctx.beginPath();
    ctx.moveTo(sv(35), sv(25));
    ctx.lineTo(sv(935), sv(25));
    ctx.lineTo(sv(935), sv(625));
    ctx.lineTo(sv(35), sv(625));
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = sv(1.8);
    ctx.setLineDash([sv(10), sv(8)]);
    ctx.beginPath();
    ctx.moveTo(sv(35), sv(25));
    ctx.lineTo(sv(35), sv(625));
    ctx.stroke();
    ctx.restore();

    ctx.lineWidth = sv(3);
    ctx.strokeRect(sv(395), sv(75), sv(540), sv(500));
    ctx.strokeRect(sv(755), sv(195), sv(180), sv(260));
    ctx.beginPath();
    ctx.arc(sv(575), sv(325), sv(5), 0, Math.PI * 2);
    ctx.fill();

    const areaArcAngle = Math.acos(180 / 215);
    ctx.beginPath();
    ctx.arc(sv(575), sv(325), sv(215), Math.PI - areaArcAngle, Math.PI + areaArcAngle);
    ctx.stroke();

    drawGoalNetPattern(ctx, sv(935), sv(250), sv(36), sv(150), '#ffffff', sv(4));

    ctx.lineWidth = sv(2.6);
    ctx.beginPath();
    ctx.arc(sv(935), sv(25), sv(26), Math.PI / 2, Math.PI);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sv(935), sv(625), sv(26), Math.PI, Math.PI * 1.5);
    ctx.stroke();
    if (flipAsymmetric) {
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.48)';
    ctx.font = `700 ${sv(13)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('ÁREA GRANDE — PELOTA PARADA', sv(flipAsymmetric ? 515 : 485), sv(46));
  } else {
    // Clean Campo Liso turf with subtle outer boundary only (no area lines or unwanted grids)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.lineWidth = sv(2.2);
    ctx.setLineDash([sv(10), sv(6)]);
    ctx.strokeRect(sv(35), sv(30), sv(930), sv(590));
  }

  ctx.restore();
  ctx.save();
  ctx.setLineDash([]);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
  drawPitchOverlaysCanvas(ctx, pitchMode, isPitchFlipped, showThirdsZones, SCALE);
  ctx.restore();
}

function drawZonesDirect(ctx: CanvasRenderingContext2D, zones: PitchZone[]) {
  const validZones = sanitizeZones(zones);
  for (const zone of validZones) {
    const fillCol = zone.fillColor || zone.color;
    const strokeCol = zone.strokeColor || zone.color;
    const fillOp = clampFillOpacity(zone.fillOpacity, 0.24);

    ctx.save();
    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = fillCol;
    ctx.lineWidth = sv(2.5);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(zone.strokeStyle === 'solid' ? [] : [sv(7), sv(5)]);
    ctx.lineDashOffset = 0;

    if (zone.forma === 'rect') {
      const w = sx(clampNormSize(zone.width), 0);
      const h = sy(clampNormSize(zone.height), 0);
      if (w < 1 || h < 1) {
        ctx.restore();
        continue;
      }
      drawRoundedRect(ctx, sx(zone.x), sy(zone.y), w, h, sv(8));
    } else if (zone.forma === 'ellipse') {
      const w = sx(clampNormSize(zone.width), 0);
      const h = sy(clampNormSize(zone.height), 0);
      if (w < 1 || h < 1) {
        ctx.restore();
        continue;
      }
      ctx.beginPath();
      ctx.ellipse(sx(zone.x) + w / 2, sy(zone.y) + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.closePath();
    } else if (zone.forma === 'triangle') {
      const wNorm = clampNormSize(zone.width);
      const hNorm = clampNormSize(zone.height);
      if (wNorm < 0.5 || hNorm < 0.5) {
        ctx.restore();
        continue;
      }
      const triPts = getTriangleVertices(zone.x, zone.y, wNorm, hNorm);
      ctx.beginPath();
      triPts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(sx(pt.x), sy(pt.y));
        else ctx.lineTo(sx(pt.x), sy(pt.y));
      });
      ctx.closePath();
    } else if (zone.points && zone.points.length >= 3) {
      ctx.beginPath();
      zone.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(sx(pt.x), sy(pt.y));
        else ctx.lineTo(sx(pt.x), sy(pt.y));
      });
      ctx.closePath();
    } else {
      ctx.restore();
      continue;
    }

    if (fillOp > 0) {
      ctx.globalAlpha = fillOp;
      ctx.fill();
    }
    ctx.globalAlpha = 0.88;
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Composites semi-transparent zone fades via an isolated scratch canvas so
 * the fill and dashed outline never double-blend at the border seam.
 */
function drawZonesWithAlpha(
  ctx: CanvasRenderingContext2D,
  zones: PitchZone[],
  alphaMultiplier: number,
  scratch?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
) {
  if (zones.length === 0 || alphaMultiplier <= 0.01) return;
  if (alphaMultiplier >= 0.99 || !scratch) {
    drawZonesDirect(ctx, zones);
    return;
  }

  resetCanvasState(scratch.ctx, null);
  drawZonesDirect(scratch.ctx, zones);

  ctx.save();
  ctx.globalAlpha = alphaMultiplier;
  ctx.drawImage(scratch.canvas, 0, 0);
  ctx.restore();
}

function drawEquipment(ctx: CanvasRenderingContext2D, equipment: PitchEquipment[]) {
  for (const eq of equipment) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    ctx.translate(sx(eq.x), sy(eq.y));
    ctx.rotate(((eq.rotation || 0) * Math.PI) / 180);
    const eqScale = clampEquipmentScale(eq.scale);
    if (eqScale !== 1) {
      ctx.scale(eqScale, eqScale);
    }

    if (eq.tipo === 'cono') {
      const col = eq.color || '#f97316';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, sv(11.5), sv(12), sv(4.5), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = col;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = sv(1.2);
      ctx.beginPath();
      ctx.ellipse(0, sv(9), sv(12), sv(4.5), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(sv(-9), sv(8));
      ctx.lineTo(sv(-2), sv(-11));
      ctx.lineTo(sv(2), sv(-11));
      ctx.lineTo(sv(9), sv(8));
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(sv(-5), 0);
      ctx.lineTo(sv(-3), sv(-5));
      ctx.lineTo(sv(3), sv(-5));
      ctx.lineTo(sv(5), 0);
      ctx.closePath();
      ctx.fill();
    } else if (eq.tipo === 'plato') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, sv(4.5), sv(13), sv(6), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = eq.color || '#facc15';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = sv(1.3);
      ctx.beginPath();
      ctx.ellipse(0, sv(2), sv(13), sv(6), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.beginPath();
      ctx.ellipse(0, 0, sv(5), sv(2.5), 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (eq.tipo === 'valla') {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = sv(2.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sv(-15), sv(8));
      ctx.lineTo(sv(-12), sv(-8));
      ctx.moveTo(sv(15), sv(8));
      ctx.lineTo(sv(12), sv(-8));
      ctx.stroke();

      ctx.strokeStyle = eq.color || '#38bdf8';
      ctx.lineWidth = sv(4);
      ctx.beginPath();
      ctx.moveTo(sv(-14), sv(-8));
      ctx.lineTo(sv(14), sv(-8));
      ctx.stroke();
    } else if (eq.tipo === 'escalera') {
      ctx.strokeStyle = eq.color || '#facc15';
      ctx.lineWidth = sv(2.2);
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(sv(-26), sv(-8));
      ctx.lineTo(sv(26), sv(-8));
      ctx.moveTo(sv(-26), sv(8));
      ctx.lineTo(sv(26), sv(8));
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      [-22, -11, 0, 11, 22].forEach((rx) => {
        ctx.moveTo(sv(rx), sv(-8));
        ctx.lineTo(sv(rx), sv(8));
      });
      ctx.stroke();
    } else if (eq.tipo === 'arco') {
      // 3D high-contrast portable goal matching PitchSVG
      ctx.fillStyle = 'rgba(2, 6, 23, 0.4)';
      drawRoundedRect(ctx, sv(-29), sv(-14), sv(58), sv(29), sv(3));
      ctx.fill();

      drawGoalNetPattern(
        ctx,
        sv(-26),
        sv(-15),
        sv(52),
        sv(24),
        'rgba(203, 213, 225, 0.78)',
        sv(1.4),
        sv(2)
      );

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.75)';
      ctx.lineWidth = sv(1.5);
      ctx.beginPath();
      ctx.moveTo(sv(-26), sv(9));
      ctx.lineTo(sv(-22), sv(-13));
      ctx.moveTo(sv(26), sv(9));
      ctx.lineTo(sv(22), sv(-13));
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = sv(4);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(sv(-26), sv(9));
      ctx.lineTo(sv(-26), sv(-15));
      ctx.lineTo(sv(26), sv(-15));
      ctx.lineTo(sv(26), sv(9));
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = sv(1.1);
      ctx.beginPath();
      ctx.arc(sv(-26), sv(9), sv(3.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sv(26), sv(9), sv(3.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (eq.tipo === 'estaca') {
      const col = eq.color || '#facc15';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.ellipse(0, sv(14), sv(11), sv(4), 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = sv(1);
      drawRoundedRect(ctx, sv(-8), sv(10), sv(16), sv(3.5), sv(1.5));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = sv(1.6);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(sv(-7), sv(10));
      ctx.lineTo(sv(-9), sv(-4));
      ctx.quadraticCurveTo(sv(-9), sv(-8), sv(-4), sv(-8));
      ctx.lineTo(sv(4), sv(-8));
      ctx.quadraticCurveTo(sv(9), sv(-8), sv(9), sv(-4));
      ctx.lineTo(sv(7), sv(10));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, sv(-13), sv(4.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = sv(2);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sv(-6), sv(-1));
      ctx.lineTo(sv(6), sv(-1));
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawArrowsDirect(ctx: CanvasRenderingContext2D, arrows: PitchArrow[]) {
  for (const arrow of arrows) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    drawTacticalArrowCanvas(ctx, arrow, SCALE);
    ctx.restore();
  }
}

function drawArrowsWithAlpha(
  ctx: CanvasRenderingContext2D,
  arrows: PitchArrow[],
  alphaMultiplier: number,
  scratch?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
) {
  if (arrows.length === 0 || alphaMultiplier <= 0.01) return;
  if (alphaMultiplier >= 0.99 || !scratch) {
    drawArrowsDirect(ctx, arrows);
    return;
  }

  resetCanvasState(scratch.ctx, null);
  drawArrowsDirect(scratch.ctx, arrows);

  ctx.save();
  ctx.globalAlpha = alphaMultiplier;
  ctx.drawImage(scratch.canvas, 0, 0);
  ctx.restore();
}

export interface CanvasPlayerRenderStyle {
  fill: string;
  text: string;
  label: string;
  isJoker: boolean;
}

/**
 * Resolves exact 2D Canvas colors and badge label for any player (Team A/B/C/D or individual
 * neutral joker C1..C8), falling back to '#ef4444' ONLY if color is undefined.
 */
export function resolveCanvasPlayerRenderStyle(
  player: Pick<PitchPlayer, 'equipo' | 'dorsal' | 'sigla' | 'customColor' | 'customTextColor'>,
  teamAppearance: TeamAppearance
): CanvasPlayerRenderStyle {
  const resolved = resolvePlayerColors(player, teamAppearance);
  const fill =
    typeof resolved.fill === 'string' && resolved.fill.trim() ? resolved.fill : '#ef4444';
  const text =
    typeof resolved.text === 'string' && resolved.text.trim() ? resolved.text : '#ffffff';
  const isJoker = player.equipo === 'neutral';
  const label = isJoker
    ? (player.sigla && player.sigla.trim()) || `C${player.dorsal}`
    : String(player.dorsal);
  return { fill, text, label, isJoker };
}

function drawPlayers(
  ctx: CanvasRenderingContext2D,
  players: Array<PitchPlayer & { alpha?: number }>,
  teamAppearance: TeamAppearance,
  avatarImages?: ReadonlyMap<string, HTMLImageElement>,
  showPlayerNames = false
) {
  for (const player of players) {
    const alpha = player.alpha ?? 1;
    if (alpha <= 0.01) continue;

    const px = sx(player.x);
    const py = sy(player.y);
    const { fill, text: textCol, label: badgeLabel, isJoker } = resolveCanvasPlayerRenderStyle(
      player,
      teamAppearance
    );

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    ctx.translate(px, py);

    if (player.rolEntidad === 'staff') {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      drawRoundedRect(ctx, sv(-17), sv(-14), sv(34), sv(34), sv(8));
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = fill;
      ctx.lineWidth = sv(3);
      drawRoundedRect(ctx, sv(-17), sv(-17), sv(34), sv(34), sv(8));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f59e0b';
      drawRoundedRect(ctx, sv(-11), sv(-17), sv(22), sv(4), sv(2));
      ctx.fill();

      ctx.fillStyle = '#fde68a';
      ctx.font = `900 ${sv(11.5)}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(player.sigla || player.posicion || 'DT', 0, sv(2));
    } else {
      const avatarImg = avatarImages?.get(player.id);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
      ctx.beginPath();
      ctx.arc(0, sv(3), sv(18), 0, Math.PI * 2);
      ctx.fill();

      if (avatarImg && avatarImg.naturalWidth > 0) {
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(0, 0, sv(17), 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, sv(16.5), 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        const imgW = avatarImg.naturalWidth;
        const imgH = avatarImg.naturalHeight;
        const side = Math.min(imgW, imgH);
        const srcX = (imgW - side) / 2;
        const srcY = (imgH - side) / 2;
        ctx.drawImage(
          avatarImg,
          srcX,
          srcY,
          side,
          side,
          sv(-16.5),
          sv(-16.5),
          sv(33),
          sv(33)
        );
        ctx.restore();

        // Team color border ring + outer white crisp rim
        ctx.strokeStyle = fill;
        ctx.lineWidth = sv(3.2);
        ctx.beginPath();
        ctx.arc(0, 0, sv(17.5), 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = sv(1.2);
        ctx.beginPath();
        ctx.arc(0, 0, sv(19), 0, Math.PI * 2);
        ctx.stroke();

        // Small dorsal badge at bottom-right
        ctx.save();
        ctx.translate(sv(13), sv(12));
        ctx.fillStyle = fill;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = sv(1.4);
        ctx.beginPath();
        ctx.arc(0, 0, sv(7.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = textCol;
        ctx.font = `900 ${sv(isJoker ? 7.8 : 8.8)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeLabel, 0, sv(0.5));
        ctx.restore();
      } else {
        ctx.fillStyle = fill;
        ctx.strokeStyle = isJoker ? '#0f172a' : '#ffffff';
        ctx.lineWidth = sv(isJoker ? 2.6 : 2.4);
        ctx.beginPath();
        ctx.arc(0, 0, sv(18), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (isJoker) {
          // Distinctive joker outer dashed ring matching PitchSVG identity
          ctx.save();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = sv(1.8);
          ctx.setLineDash([sv(4), sv(3)]);
          ctx.beginPath();
          ctx.arc(0, 0, sv(20.5), 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = textCol;
        ctx.font = `800 ${sv(isJoker ? 12.5 : 14)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeLabel, 0, sv(1));
      }
    }

    const shortName = showPlayerNames ? getDisplayPlayerName(player.nombre) : '';
    if (shortName) {
      ctx.font = `600 ${sv(10.5)}px system-ui, -apple-system, sans-serif`;
      const measuredW = ctx.measureText(shortName).width;
      const pillW = Math.max(sv(48), measuredW + sv(16));
      const pillH = sv(16);
      const pillY = sv(26);

      ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = sv(0.8);
      drawRoundedRect(ctx, -pillW / 2, pillY - pillH / 2, pillW, pillH, sv(5));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.fillText(shortName, 0, pillY + sv(0.5));
    }

    ctx.restore();
  }
}

function drawBalls(
  ctx: CanvasRenderingContext2D,
  balls: Array<Partial<InterpolatedBall> & PitchBall>
) {
  for (const ball of balls) {
    const alpha = ball.alpha ?? 1;
    if (alpha <= 0.01) continue;

    const elevation = ball.elevation ?? 0;
    const arcOffsetY = ball.arcOffsetY ?? 0;
    const ballScale = 1 + 0.36 * elevation;
    const groundX = sx(ball.x);
    const groundY = sy(ball.y);
    const airY = sy(ball.y + arcOffsetY);

    ctx.save();
    ctx.globalAlpha = alpha * Math.max(0.16, 0.38 - 0.22 * elevation);
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.ellipse(
      groundX,
      groundY + sv(2.5),
      sv(11.5 * Math.max(0.58, 1 - 0.42 * elevation)),
      sv(11.5 * Math.max(0.48, 1 - 0.48 * elevation)),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.translate(groundX, airY);
    if (ballScale !== 1) {
      ctx.scale(ballScale, ballScale);
    }

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = sv(1.8);
    ctx.beginPath();
    ctx.arc(0, 0, sv(11.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    const pts: Array<[number, number]> = [
      [0, -5],
      [4.7, -1.5],
      [2.9, 4],
      [-2.9, 4],
      [-4.7, -1.5],
    ];
    pts.forEach(([x, y], idx) => {
      if (idx === 0) ctx.moveTo(sv(x), sv(y));
      else ctx.lineTo(sv(x), sv(y));
    });
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = sv(1.2);
    ctx.beginPath();
    ctx.moveTo(0, sv(-5));
    ctx.lineTo(0, sv(-11));
    ctx.moveTo(sv(4.7), sv(-1.5));
    ctx.lineTo(sv(10.5), sv(-3.5));
    ctx.moveTo(sv(-4.7), sv(-1.5));
    ctx.lineTo(sv(-10.5), sv(-3.5));
    ctx.moveTo(sv(2.9), sv(4));
    ctx.lineTo(sv(6.8), sv(9.2));
    ctx.moveTo(sv(-2.9), sv(4));
    ctx.lineTo(sv(-6.8), sv(9.2));
    ctx.stroke();

    ctx.restore();
  }
}

function drawStepBadge(ctx: CanvasRenderingContext2D, step: number, total: number) {
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  const text = `Paso ${step} / ${total}`;
  ctx.font = `700 ${sv(12)}px system-ui, -apple-system, sans-serif`;
  const w = ctx.measureText(text).width + sv(22);
  const h = sv(24);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.55)';
  ctx.lineWidth = sv(1.2);
  drawRoundedRect(ctx, sv(14), sv(12), w, h, sv(12));
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, sv(14) + w / 2, sv(12) + h / 2);
  ctx.restore();
}

function drawTextAnnotationsDirect(
  ctx: CanvasRenderingContext2D,
  texts: PitchTextAnnotation[] | undefined
) {
  const validTexts = sanitizeTextAnnotations(texts);
  for (const item of validTexts) {
    const fontSize = clampTextFontSize(item.fontSize, 14);
    const tx = sx(item.x);
    const ty = sy(item.y);

    ctx.save();
    ctx.setLineDash([]);
    ctx.font = `700 ${sv(fontSize)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(item.text).width;
    const padX = sv(10);
    const padY = sv(5);
    const boxW = textW + padX * 2;
    const boxH = sv(fontSize) + padY * 2;

    ctx.fillStyle = item.backgroundColor || 'rgba(2, 6, 23, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = sv(1.1);
    drawRoundedRect(ctx, tx - boxW / 2, ty - boxH / 2, boxW, boxH, sv(6));
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = item.color || '#ffffff';
    ctx.fillText(item.text, tx, ty + sv(0.5));
    ctx.restore();
  }
}

function zoneSignature(z: PitchZone): string {
  const pts = z.points ? z.points.map((p) => `${p.x},${p.y}`).join(';') : '';
  return `${z.forma}|${z.strokeStyle ?? 'dashed'}|${z.fillColor || z.color}|${z.strokeColor || z.color}|${z.fillOpacity ?? 0.24}|${z.x}|${z.y}|${z.width}|${z.height}|${pts}`;
}

function arrowSignature(a: PitchArrow): string {
  return `${a.tipo}|${a.color}|${a.x1}|${a.y1}|${a.x2}|${a.y2}|${a.cx ?? ''}|${a.cy ?? ''}|${a.trajectory ?? ''}`;
}

/**
 * Renders shared zones/arrows ONCE at alpha = 1 and fades added/removed items
 * through an isolated scratch canvas to avoid semi-transparent seam artifacts.
 */
function drawTransitionZonesAndArrows(
  ctx: CanvasRenderingContext2D,
  equipment: PitchEquipment[],
  fromFrame: AnimationFrame,
  toFrame: AnimationFrame,
  tEased: number,
  scratch?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }
) {
  const fromZones = sanitizeZones(fromFrame.zonas);
  const toZones = sanitizeZones(toFrame.zonas);

  if (fromFrame.id === toFrame.id || tEased <= 0) {
    drawZonesDirect(ctx, fromZones);
    drawEquipment(ctx, equipment);
    drawArrowsDirect(ctx, fromFrame.flechas);
    return;
  }

  if (tEased >= 1) {
    drawZonesDirect(ctx, toZones);
    drawEquipment(ctx, equipment);
    drawArrowsDirect(ctx, toFrame.flechas);
    return;
  }

  const toZoneSigs = new Set(toZones.map(zoneSignature));
  const fromZoneSigs = new Set(fromZones.map(zoneSignature));
  const sharedZones = toZones.filter((z) => fromZoneSigs.has(zoneSignature(z)));
  const leavingZones = fromZones.filter((z) => !toZoneSigs.has(zoneSignature(z)));
  const enteringZones = toZones.filter((z) => !fromZoneSigs.has(zoneSignature(z)));

  drawZonesDirect(ctx, sharedZones);
  drawZonesWithAlpha(ctx, leavingZones, 1 - tEased, scratch);
  drawZonesWithAlpha(ctx, enteringZones, tEased, scratch);

  drawEquipment(ctx, equipment);

  const toArrowSigs = new Set(toFrame.flechas.map(arrowSignature));
  const fromArrowSigs = new Set(fromFrame.flechas.map(arrowSignature));
  const sharedArrows = toFrame.flechas.filter((a) => fromArrowSigs.has(arrowSignature(a)));
  const leavingArrows = fromFrame.flechas.filter((a) => !toArrowSigs.has(arrowSignature(a)));
  const enteringArrows = toFrame.flechas.filter((a) => !fromArrowSigs.has(arrowSignature(a)));

  drawArrowsDirect(ctx, sharedArrows);
  drawArrowsWithAlpha(ctx, leavingArrows, 1 - tEased, scratch);
  drawArrowsWithAlpha(ctx, enteringArrows, tEased, scratch);
}

function renderInterpolatedBoard(
  ctx: CanvasRenderingContext2D,
  boardState: BoardState,
  fromFrame: AnimationFrame,
  toFrame: AnimationFrame,
  tRaw: number,
  displayStep: number,
  scratch?: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D },
  avatarImages?: ReadonlyMap<string, HTMLImageElement>
) {
  resetCanvasState(ctx, '#020617');
  const sample = resolveInterpolatedSample(fromFrame, toFrame, tRaw, displayStep - 1);

  drawPitchBackground(
    ctx,
    boardState.pitchMode,
    Boolean(boardState.isPitchFlipped),
    Boolean(boardState.showThirdsZones)
  );
  drawTransitionZonesAndArrows(
    ctx,
    boardState.equipment,
    fromFrame,
    toFrame,
    sample.tEased,
    scratch
  );

  drawPlayers(
    ctx,
    sample.players,
    boardState.teamAppearance,
    avatarImages,
    Boolean(boardState.showPlayerNames)
  );
  drawBalls(ctx, sample.balls);
  drawTextAnnotationsDirect(ctx, sample.tEased >= 0.5 ? toFrame.textos : fromFrame.textos);
  drawStepBadge(ctx, displayStep, boardState.frames.length);
}

/**
 * Renders a single clean diagram snapshot (without selection rings or UI overlays)
 * onto the deterministic high-res 1600x1040 Canvas 2D engine and returns a JPEG data URL
 * ready for embedding in jsPDF or PPTX documents. Releases the canvas buffer immediately after encoding.
 */
export function renderBoardSnapshotToDataUrl(
  boardState: BoardState,
  frameIndex = 0,
  showStepBadge = true,
  avatarImages?: ReadonlyMap<string, HTMLImageElement>
): string {
  const safeState = sanitizeBoardState(boardState);
  const frame = safeState.frames[frameIndex] || safeState.frames[0];
  if (!frame) return '';
  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  try {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return '';

    resetCanvasState(ctx, '#020617');
    drawPitchBackground(
      ctx,
      safeState.pitchMode,
      Boolean(safeState.isPitchFlipped),
      Boolean(safeState.showThirdsZones)
    );
    drawZonesDirect(ctx, frame.zonas);
    drawEquipment(ctx, safeState.equipment);
    drawArrowsDirect(ctx, frame.flechas);
    drawPlayers(
      ctx,
      frame.jugadores.map((p) => ({ ...p, alpha: 1 })),
      safeState.teamAppearance,
      avatarImages,
      Boolean(safeState.showPlayerNames)
    );
    drawBalls(
      ctx,
      frame.pelotas.map((b) => ({ ...b, alpha: 1 }))
    );
    drawTextAnnotationsDirect(ctx, frame.textos);
    if (showStepBadge && safeState.frames.length > 1) {
      drawStepBadge(ctx, frameIndex + 1, safeState.frames.length);
    }
    return canvas.toDataURL('image/jpeg', 0.93);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Async helper that preloads squad player avatar images before rendering a snapshot
 * onto the deterministic Canvas 2D engine.
 */
export async function renderBoardSnapshotToDataUrlAsync(
  boardState: BoardState,
  frameIndex = 0,
  showStepBadge = true,
  playerPhotos?: Readonly<Record<string, string>>,
  preloadedAvatars?: ReadonlyMap<string, HTMLImageElement>
): Promise<string> {
  const avatars =
    preloadedAvatars ?? (playerPhotos ? await preloadAvatarImages(playerPhotos) : undefined);
  return renderBoardSnapshotToDataUrl(boardState, frameIndex, showStepBadge, avatars);
}

export interface VideoExportCallbacks {
  onFrameIndexSync?: (frameIndex: number) => void;
  onProgress?: (percent: number) => void;
}

export interface PreparedVideoTimeline {
  snapshot: BoardState;
  frames: AnimationFrame[];
  segments: ReturnType<typeof buildPlaybackSegments>['segments'];
  totalDurationMs: number;
}

/**
 * Prepares a sanitized deep snapshot of the active board timeline, preserving
 * every recorded frame (`frames.length`, 1..N) in exact order without truncating.
 */
export function prepareVideoExportTimeline(
  boardState: BoardState,
  speed: PlaybackSpeed
): PreparedVideoTimeline {
  const snapshot: BoardState = sanitizeBoardState(
    JSON.parse(JSON.stringify(boardState)) as BoardState
  );
  const frames: AnimationFrame[] = snapshot.frames.map((frame, idx) => ({
    ...frame,
    paso: idx + 1,
  }));
  snapshot.frames = frames;

  const { segments, totalDurationMs } = buildPlaybackSegments(
    frames.length,
    speed,
    frames.map((f) => f.durationMs)
  );

  return { snapshot, frames, segments, totalDurationMs };
}

/**
 * Records the tactical board animation sequence from frame 0 through the final frame
 * at a smooth 60 FPS via continuous `requestAnimationFrame` interpolation on a
 * compositor-mounted high-resolution 2D canvas, releasing all GPU/DOM buffers and
 * MediaStream tracks cleanly.
 */
export async function exportBoardAnimationToVideo(
  boardState: BoardState,
  speed: PlaybackSpeed,
  callbacks: VideoExportCallbacks = {},
  abortSignal?: AbortSignal,
  playerPhotos?: Readonly<Record<string, string>>
): Promise<{ extension: 'mp4' | 'webm'; mimeType: string }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no soporta la API MediaRecorder para exportar video.');
  }

  // Deep sanitized snapshot preserving ALL active timeline frames (e.g. 6/6 or up to 30)
  const { snapshot, frames, segments, totalDurationMs } = prepareVideoExportTimeline(
    boardState,
    speed
  );
  if (frames.length === 0) {
    throw new Error('No hay fotogramas para exportar.');
  }

  const avatarImages = playerPhotos ? await preloadAvatarImages(playerPhotos) : undefined;
  if (abortSignal?.aborted) {
    throw new Error('Grabación cancelada por el usuario.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  // Mount off-screen with non-zero compositor visibility so browsers flush frame 0 cleanly
  canvas.style.position = 'fixed';
  canvas.style.left = '-10000px';
  canvas.style.top = '0px';
  canvas.style.width = '16px';
  canvas.style.height = '10px';
  canvas.style.opacity = '0.01';
  canvas.style.pointerEvents = 'none';
  canvas.style.zIndex = '-1';
  if (typeof document !== 'undefined' && document.body) {
    document.body.appendChild(canvas);
  }

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    canvas.remove();
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('No se pudo inicializar el contexto gráfico 2D para grabar.');
  }

  const scratchCanvas = document.createElement('canvas');
  scratchCanvas.width = CANVAS_W;
  scratchCanvas.height = CANVAS_H;
  const scratchCtx = scratchCanvas.getContext('2d');
  const scratch = scratchCtx ? { canvas: scratchCanvas, ctx: scratchCtx } : undefined;

  // Paint initial frame BEFORE capturing stream so frame 0 is guaranteed visible
  renderInterpolatedBoard(ctx, snapshot, frames[0], frames[0], 0, 1, scratch, avatarImages);

  const { mimeType, extension } = pickSupportedVideoMimeType();
  const stream = canvas.captureStream(60);
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond: 8_000_000,
    ...(mimeType ? { mimeType } : {}),
  };

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: BlobPart[] = [];
  let rafId = 0;
  let objectUrl: string | null = null;

  try {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const stopPromise = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = (ev) => {
        reject(new Error(`Error en MediaRecorder: ${String(ev)}`));
      };
    });

    // Warm up 2 RAF paint cycles so the 2D canvas is fully composited before MediaRecorder starts
    await new Promise<void>((resolve, reject) => {
      let warmupLeft = 2;
      const warmupTick = () => {
        if (abortSignal?.aborted) {
          reject(new Error('Grabación cancelada por el usuario.'));
          return;
        }
        renderInterpolatedBoard(ctx, snapshot, frames[0], frames[0], 0, 1, scratch, avatarImages);
        warmupLeft -= 1;
        if (warmupLeft <= 0) {
          resolve();
          return;
        }
        rafId = requestAnimationFrame(warmupTick);
      };
      rafId = requestAnimationFrame(warmupTick);
    });

    callbacks.onFrameIndexSync?.(0);
    callbacks.onProgress?.(0);

    recorder.start(100);

    await new Promise<void>((resolve, reject) => {
      const startTime = performance.now();
      let lastRenderTime = -Infinity;
      let lastSyncedFrame = 0;
      let lastReportedPct = 0;
      // Continuous 60 FPS pacing (no 30Hz skipping; prevents over-rendering on 120Hz+ monitors)
      const minFrameIntervalMs = 1000 / 62;
      let tailFramesLeft = 0;

      const tick = (now: number) => {
        if (abortSignal?.aborted) {
          reject(new Error('Grabación cancelada por el usuario.'));
          return;
        }

        const elapsed = now - startTime;

        if (elapsed >= totalDurationMs) {
          const lastIdx = frames.length - 1;
          renderInterpolatedBoard(
            ctx,
            snapshot,
            frames[lastIdx],
            frames[lastIdx],
            1,
            lastIdx + 1,
            scratch,
            avatarImages
          );
          if (lastSyncedFrame !== lastIdx) {
            lastSyncedFrame = lastIdx;
            callbacks.onFrameIndexSync?.(lastIdx);
          }
          callbacks.onProgress?.(100);
          // Flush 3 clean RAF frames at 60 FPS so MediaRecorder captures the final frame smoothly
          if (tailFramesLeft === 0) {
            tailFramesLeft = 3;
          } else {
            tailFramesLeft -= 1;
            if (tailFramesLeft === 0) {
              resolve();
              return;
            }
          }
          rafId = requestAnimationFrame(tick);
          return;
        }

        if (now - lastRenderTime >= minFrameIntervalMs) {
          lastRenderTime = now;

          let acc = 0;
          let activeSeg = segments[segments.length - 1];
          let segElapsed = 0;
          for (const seg of segments) {
            if (elapsed < acc + seg.durationMs) {
              activeSeg = seg;
              segElapsed = elapsed - acc;
              break;
            }
            acc += seg.durationMs;
          }

          const tRaw = activeSeg.isTransition
            ? Math.min(1, segElapsed / activeSeg.durationMs)
            : 0;
          const displayIdx = activeSeg.isTransition ? activeSeg.toIdx : activeSeg.fromIdx;

          if (displayIdx !== lastSyncedFrame) {
            lastSyncedFrame = displayIdx;
            callbacks.onFrameIndexSync?.(displayIdx);
          }

          const pct = Math.min(99, Math.round((elapsed / totalDurationMs) * 100));
          if (pct !== lastReportedPct) {
            lastReportedPct = pct;
            callbacks.onProgress?.(pct);
          }

          renderInterpolatedBoard(
            ctx,
            snapshot,
            frames[activeSeg.fromIdx],
            frames[activeSeg.toIdx],
            tRaw,
            displayIdx + 1,
            scratch,
            avatarImages
          );
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

    if (recorder.state === 'recording') {
      try {
        recorder.requestData();
      } catch {
        // Ignore if requestData is unsupported in current browser
      }
    }
    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stopPromise;

    const finalMime = recorder.mimeType || mimeType || 'video/mp4';
    const resolvedExt: 'mp4' | 'webm' = finalMime.includes('webm') ? 'webm' : extension;
    const blob = new Blob(chunks, { type: finalMime });
    if (blob.size === 0) {
      throw new Error('No se capturaron datos de video 2D. Intenta nuevamente.');
    }
    objectUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `pizarra-tactica-${new Date().toISOString().slice(0, 10)}.${resolvedExt}`;
    a.click();

    const urlToRevoke = objectUrl;
    objectUrl = null;
    window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 5000);

    return { extension: resolvedExt, mimeType: finalMime };
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore if already inactive
      }
    }
    stream.getTracks().forEach((track) => track.stop());
    chunks.length = 0;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
    canvas.remove();
    canvas.width = 0;
    canvas.height = 0;
    scratchCanvas.width = 0;
    scratchCanvas.height = 0;
  }
}

export interface Capture3DBridge {
  getCanvas: () => HTMLCanvasElement | null;
  getCameraPreset: () => string;
  renderInterpolatedFrame: (
    fromFrame: AnimationFrame,
    toFrame: AnimationFrame,
    tRaw: number,
    smartPassingEnabled?: boolean
  ) => void;
  restoreLiveFrame: () => void;
}

const CAMERA_PRESET_LABELS: Record<string, string> = {
  aerea: 'Vista Aérea',
  tribuna: 'Vista Tribuna',
  cesped: 'Ras de Césped',
};

function draw3DWatermarkBadge(
  ctx: CanvasRenderingContext2D,
  preset: string,
  step: number,
  total: number
) {
  drawStepBadge(ctx, step, total);

  ctx.save();
  ctx.setLineDash([]);
  const presetLabel = CAMERA_PRESET_LABELS[preset] || 'Vista 3D';
  const brandText = `PIZARRA TÁCTICA IA · 3D · ${presetLabel.toUpperCase()}`;
  ctx.font = `700 ${sv(11)}px system-ui, -apple-system, sans-serif`;
  const w = ctx.measureText(brandText).width + sv(24);
  const h = sv(24);
  const x = CANVAS_W - w - sv(14);
  const y = sv(12);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
  ctx.strokeStyle = 'rgba(99, 102, 241, 0.55)';
  ctx.lineWidth = sv(1.2);
  drawRoundedRect(ctx, x, y, w, h, sv(12));
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brandText, x + w / 2, y + h / 2);
  ctx.restore();
}

/**
 * Records the live 3D WebGL tactical scene across the full animation timeline
 * at 30fps while preserving the user's selected 3D camera angle, compositing
 * a clean tactical header and watermark with strict MediaStream & buffer cleanup.
 */
export async function exportBoardAnimation3DToVideo(
  boardState: BoardState,
  speed: PlaybackSpeed,
  bridge: Capture3DBridge,
  callbacks: VideoExportCallbacks = {},
  abortSignal?: AbortSignal,
  smartPassingEnabled = true
): Promise<{ extension: 'mp4' | 'webm'; mimeType: string }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Tu navegador no soporta la API MediaRecorder para exportar video.');
  }

  const webglCanvas = bridge.getCanvas();
  if (!webglCanvas || webglCanvas.width === 0 || webglCanvas.height === 0) {
    throw new Error('El lienzo WebGL 3D no está listo para grabar.');
  }

  const snapshot: BoardState = sanitizeBoardState(
    JSON.parse(JSON.stringify(boardState)) as BoardState
  );
  const frames = snapshot.frames;
  if (frames.length === 0) {
    throw new Error('No hay fotogramas para exportar.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    throw new Error('No se pudo inicializar el contexto de composición 3D.');
  }

  const { mimeType, extension } = pickSupportedVideoMimeType();
  const stream = canvas.captureStream(30);
  const recorderOptions: MediaRecorderOptions = {
    videoBitsPerSecond: 6_500_000,
    ...(mimeType ? { mimeType } : {}),
  };

  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks: BlobPart[] = [];
  let rafId = 0;
  let flushTimerId = 0;
  let objectUrl: string | null = null;

  const paint3DComposite = (
    fromFrame: AnimationFrame,
    toFrame: AnimationFrame,
    tRaw: number,
    displayStep: number
  ) => {
    bridge.renderInterpolatedFrame(fromFrame, toFrame, tRaw, smartPassingEnabled);
    const src = bridge.getCanvas();
    resetCanvasState(ctx, '#020617');
    if (src && src.width > 0 && src.height > 0) {
      // Aspect-preserving contain fit onto 1600x1040 recording canvas
      const scale = Math.min(CANVAS_W / src.width, CANVAS_H / src.height);
      const drawW = src.width * scale;
      const drawH = src.height * scale;
      const dx = (CANVAS_W - drawW) / 2;
      const dy = (CANVAS_H - drawH) / 2;
      ctx.drawImage(src, dx, dy, drawW, drawH);
    }
    draw3DWatermarkBadge(ctx, bridge.getCameraPreset(), displayStep, frames.length);
  };

  try {
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const stopPromise = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = (ev) => {
        reject(new Error(`Error en MediaRecorder 3D: ${String(ev)}`));
      };
    });

    const { segments, totalDurationMs } = buildPlaybackSegments(
      frames.length,
      speed,
      frames.map((f) => f.durationMs)
    );

    paint3DComposite(frames[0], frames[0], 0, 1);
    callbacks.onFrameIndexSync?.(0);
    callbacks.onProgress?.(0);

    recorder.start(100);

    await new Promise<void>((resolve, reject) => {
      const startTime = performance.now();
      let lastRenderTime = -Infinity;
      let lastSyncedFrame = 0;
      let lastReportedPct = 0;
      const targetFrameIntervalMs = 1000 / 32;

      const tick = (now: number) => {
        if (abortSignal?.aborted) {
          reject(new Error('Grabación 3D cancelada por el usuario.'));
          return;
        }

        const elapsed = now - startTime;

        if (elapsed >= totalDurationMs) {
          const lastIdx = frames.length - 1;
          paint3DComposite(frames[lastIdx], frames[lastIdx], 1, lastIdx + 1);
          if (lastSyncedFrame !== lastIdx) {
            callbacks.onFrameIndexSync?.(lastIdx);
          }
          callbacks.onProgress?.(100);
          flushTimerId = window.setTimeout(resolve, 60);
          return;
        }

        if (now - lastRenderTime >= targetFrameIntervalMs) {
          lastRenderTime = now;

          let acc = 0;
          let activeSeg = segments[segments.length - 1];
          let segElapsed = 0;
          for (const seg of segments) {
            if (elapsed < acc + seg.durationMs) {
              activeSeg = seg;
              segElapsed = elapsed - acc;
              break;
            }
            acc += seg.durationMs;
          }

          const tRaw = activeSeg.isTransition
            ? Math.min(1, segElapsed / activeSeg.durationMs)
            : 0;
          const displayIdx = activeSeg.isTransition ? activeSeg.toIdx : activeSeg.fromIdx;

          if (displayIdx !== lastSyncedFrame) {
            lastSyncedFrame = displayIdx;
            callbacks.onFrameIndexSync?.(displayIdx);
          }

          const pct = Math.min(99, Math.round((elapsed / totalDurationMs) * 100));
          if (pct !== lastReportedPct) {
            lastReportedPct = pct;
            callbacks.onProgress?.(pct);
          }

          paint3DComposite(
            frames[activeSeg.fromIdx],
            frames[activeSeg.toIdx],
            tRaw,
            displayIdx + 1
          );
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    await stopPromise;

    const finalMime = recorder.mimeType || mimeType || 'video/mp4';
    const resolvedExt: 'mp4' | 'webm' = finalMime.includes('webm') ? 'webm' : extension;
    const blob = new Blob(chunks, { type: finalMime });
    objectUrl = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = `pizarra-tactica-3d-${new Date().toISOString().slice(0, 10)}.${resolvedExt}`;
    a.click();

    const urlToRevoke = objectUrl;
    objectUrl = null;
    window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 5000);

    return { extension: resolvedExt, mimeType: finalMime };
  } finally {
    if (rafId) cancelAnimationFrame(rafId);
    if (flushTimerId) window.clearTimeout(flushTimerId);
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore if already inactive
      }
    }
    stream.getTracks().forEach((track) => track.stop());
    chunks.length = 0;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
    bridge.restoreLiveFrame();
    canvas.width = 0;
    canvas.height = 0;
  }
}
