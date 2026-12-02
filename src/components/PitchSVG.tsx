import React, { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import {
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchZone,
  TeamAppearance,
  ToolMode,
  ZoneShapeMode,
} from '../types/tactical';
import {
  VIEW_W,
  VIEW_H,
  clampNormSize,
  clientToNormCoords,
  computeArrowGeometry,
  computePlayerLabelWidth,
  getDisplayPlayerName,
  isClientInsideSvgPitch,
  normToViewX,
  normToViewY,
} from '../utils/coordinates';

export {
  clientToNormCoords,
  isClientInsideSvgPitch,
  normToViewX as toSvgX,
  normToViewY as toSvgY,
};

interface PitchSVGProps {
  svgRef: React.RefObject<SVGSVGElement>;
  boardCaptureRef?: React.RefObject<HTMLDivElement>;
  pitchMode: PitchMode;
  toolMode: ToolMode;
  zoneShape: ZoneShapeMode;
  drawColor: string;
  players: PitchPlayer[];
  balls: PitchBall[];
  equipment: PitchEquipment[];
  arrows: PitchArrow[];
  zones: PitchZone[];
  teamAppearance: TeamAppearance;
  isPlaying: boolean;
  cleanCaptureMode?: boolean;
  transitionMs: number;
  selectedItem: { kind: 'player' | 'ball' | 'equipment'; id: string } | null;
  onSelectItem: (item: { kind: 'player' | 'ball' | 'equipment'; id: string } | null) => void;
  onMovePlayer: (id: string, x: number, y: number) => void;
  onMoveBall: (id: string, x: number, y: number) => void;
  onMoveEquipment: (id: string, x: number, y: number) => void;
  onAddArrow: (arrow: Omit<PitchArrow, 'id'>) => void;
  onAddZone: (zone: Omit<PitchZone, 'id'>) => void;
  onDeleteArrow: (id: string) => void;
  onDeleteZone: (id: string) => void;
  onDeleteEquipment: (id: string) => void;
  onDeleteBall: (id: string) => void;
  onRemovePlayerFromPitch: (id: string) => void;
}

const PitchMarkings = React.memo<{ pitchMode: PitchMode }>(({ pitchMode }) => (
  <g pointerEvents="none" stroke="#ffffff" strokeOpacity="0.92" fill="none">
    {pitchMode === 'f11' && (
      <>
        <rect x="35" y="30" width="930" height="590" strokeWidth="2.8" />
        <line x1="500" y1="30" x2="500" y2="620" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="80" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="4" fill="#ffffff" stroke="none" />

        <rect x="35" y="150" width="148" height="350" strokeWidth="2.5" />
        <rect x="35" y="242" width="52" height="166" strokeWidth="2.5" />
        <circle cx="134" cy="325" r="3.8" fill="#ffffff" stroke="none" />
        <path d="M 183 264.3 A 78 78 0 0 1 183 385.7" strokeWidth="2.5" />
        <rect x="15" y="287" width="20" height="76" fill="url(#goal-net)" stroke="#e2e8f0" strokeWidth="2.5" />

        <rect x="817" y="150" width="148" height="350" strokeWidth="2.5" />
        <rect x="913" y="242" width="52" height="166" strokeWidth="2.5" />
        <circle cx="866" cy="325" r="3.8" fill="#ffffff" stroke="none" />
        <path d="M 817 264.3 A 78 78 0 0 0 817 385.7" strokeWidth="2.5" />
        <rect x="965" y="287" width="20" height="76" fill="url(#goal-net)" stroke="#e2e8f0" strokeWidth="2.5" />

        <path d="M 35 46 A 16 16 0 0 0 51 30" strokeWidth="2" />
        <path d="M 51 620 A 16 16 0 0 0 35 604" strokeWidth="2" />
        <path d="M 949 30 A 16 16 0 0 0 965 46" strokeWidth="2" />
        <path d="M 965 604 A 16 16 0 0 0 949 620" strokeWidth="2" />
      </>
    )}

    {pitchMode === 'f9' && (
      <>
        <rect x="55" y="55" width="890" height="540" strokeWidth="2.8" />
        <line x1="500" y1="55" x2="500" y2="595" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="66" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="4" fill="#ffffff" stroke="none" />

        <rect x="55" y="185" width="115" height="280" strokeWidth="2.5" />
        <rect x="55" y="255" width="42" height="140" strokeWidth="2.5" />
        <circle cx="136" cy="325" r="3.5" fill="#ffffff" stroke="none" />
        <path d="M 170 280.5 A 56 56 0 0 1 170 369.5" strokeWidth="2.5" />
        <rect x="35" y="290" width="20" height="70" fill="url(#goal-net)" stroke="#e2e8f0" strokeWidth="2.5" />

        <rect x="830" y="185" width="115" height="280" strokeWidth="2.5" />
        <rect x="903" y="255" width="42" height="140" strokeWidth="2.5" />
        <circle cx="864" cy="325" r="3.5" fill="#ffffff" stroke="none" />
        <path d="M 830 280.5 A 56 56 0 0 0 830 369.5" strokeWidth="2.5" />
        <rect x="945" y="290" width="20" height="70" fill="url(#goal-net)" stroke="#e2e8f0" strokeWidth="2.5" />

        <path d="M 55 70 A 15 15 0 0 0 70 55" strokeWidth="2" />
        <path d="M 70 595 A 15 15 0 0 0 55 580" strokeWidth="2" />
        <path d="M 930 55 A 15 15 0 0 0 945 70" strokeWidth="2" />
        <path d="M 945 580 A 15 15 0 0 0 930 595" strokeWidth="2" />

        <text
          x="500"
          y="43"
          textAnchor="middle"
          fill="#ffffff"
          fillOpacity="0.45"
          stroke="none"
          fontSize="13"
          fontWeight="700"
          letterSpacing="3"
        >
          FÚTBOL 9 — CAMPO ADAPTADO
        </text>
      </>
    )}

    {pitchMode === 'media' && (
      <>
        <rect x="40" y="30" width="915" height="590" strokeWidth="3" />
        <path d="M 40 215 A 110 110 0 0 1 40 435" strokeWidth="2.8" />
        <circle cx="40" cy="325" r="4.5" fill="#ffffff" stroke="none" />

        <rect x="680" y="120" width="275" height="410" strokeWidth="2.8" />
        <rect x="855" y="218" width="100" height="214" strokeWidth="2.8" />
        <circle cx="772" cy="325" r="4.5" fill="#ffffff" stroke="none" />
        <path d="M 680 245 A 122 122 0 0 0 680 405" strokeWidth="2.8" />
        <rect x="955" y="275" width="26" height="100" fill="url(#goal-net)" stroke="#e2e8f0" strokeWidth="3" />
        <path d="M 937 30 A 18 18 0 0 0 955 48" strokeWidth="2.2" />
        <path d="M 955 602 A 18 18 0 0 0 937 620" strokeWidth="2.2" />
      </>
    )}

    {pitchMode === 'liso' && (
      <>
        <rect x="35" y="30" width="930" height="590" strokeWidth="2.2" strokeOpacity="0.55" strokeDasharray="10 6" />
        <line x1="250" y1="30" x2="250" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
        <line x1="500" y1="30" x2="500" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
        <line x1="750" y1="30" x2="750" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
        <line x1="35" y1="177" x2="965" y2="177" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
        <line x1="35" y1="325" x2="965" y2="325" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
        <line x1="35" y1="473" x2="965" y2="473" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
      </>
    )}
  </g>
));
PitchMarkings.displayName = 'PitchMarkings';

const StaticTurfLayer = React.memo(() => (
  <>
    <defs>
      <pattern id="grass-stripes" width="100" height="650" patternUnits="userSpaceOnUse">
        <rect x="0" y="0" width="50" height="650" fill="#0d663f" />
        <rect x="50" y="0" width="50" height="650" fill="#0b5b38" />
      </pattern>

      <pattern id="goal-net" width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M 8 0 L 0 0 0 8" fill="none" stroke="#cbd5e1" strokeWidth="0.7" strokeOpacity="0.45" />
      </pattern>
    </defs>

    <rect x="0" y="0" width={VIEW_W} height={VIEW_H} fill="url(#grass-stripes)" />
    <rect
      x="0"
      y="0"
      width={VIEW_W}
      height={VIEW_H}
      fill="none"
      stroke="#052e16"
      strokeWidth="18"
      strokeOpacity="0.35"
    />
  </>
));
StaticTurfLayer.displayName = 'StaticTurfLayer';

type DragTarget =
  | { kind: 'player'; id: string }
  | { kind: 'ball'; id: string }
  | { kind: 'equipment'; id: string }
  | null;

const PitchSVGInner: React.FC<PitchSVGProps> = ({
  svgRef,
  boardCaptureRef,
  pitchMode,
  toolMode,
  zoneShape,
  drawColor,
  players,
  balls,
  equipment,
  arrows,
  zones,
  teamAppearance,
  isPlaying,
  cleanCaptureMode = false,
  transitionMs,
  selectedItem,
  onSelectItem,
  onMovePlayer,
  onMoveBall,
  onMoveEquipment,
  onAddArrow,
  onAddZone,
  onDeleteArrow,
  onDeleteZone,
  onDeleteEquipment,
  onDeleteBall,
  onRemovePlayerFromPitch,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const [boxSize, setBoxSize] = useState<{ width: number; height: number } | null>(null);

  const [dragging, setDragging] = useState<DragTarget>(null);
  const [draftArrow, setDraftArrow] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [draftRect, setDraftRect] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const [polyPoints, setPolyPoints] = useState<Array<{ x: number; y: number }>>([]);

  const activePointerId = useRef<number | null>(null);
  const cachedCtmInverseRef = useRef<DOMMatrix | null>(null);
  const pendingMoveRef = useRef<{
    target: Exclude<DragTarget, null>;
    x: number;
    y: number;
  } | null>(null);
  const moveRafRef = useRef<number>(0);

  // Lock wrapper dimensions strictly to 1000:650 aspect ratio so preview and Canvas export align 1:1
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const scale = Math.min(w / VIEW_W, h / VIEW_H);
      const nextW = Math.max(1, Math.floor(VIEW_W * scale));
      const nextH = Math.max(1, Math.floor(VIEW_H * scale));
      setBoxSize((prev) =>
        prev && prev.width === nextW && prev.height === nextH
          ? prev
          : { width: nextW, height: nextH }
      );
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Clear all transient drawing/selection drafts before playback or clean captures
  useEffect(() => {
    if (isPlaying || cleanCaptureMode) {
      if (moveRafRef.current) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = 0;
      }
      pendingMoveRef.current = null;
      cachedCtmInverseRef.current = null;
      setDragging(null);
      setDraftArrow(null);
      setDraftRect(null);
      setPolyPoints([]);
    }
  }, [isPlaying, cleanCaptureMode]);

  useEffect(() => {
    return () => {
      if (moveRafRef.current) {
        cancelAnimationFrame(moveRafRef.current);
      }
    };
  }, []);

  const refreshCachedCtm = useCallback(() => {
    const svg = svgRef.current;
    cachedCtmInverseRef.current = svg?.getScreenCTM()?.inverse() ?? null;
  }, [svgRef]);

  const getCoords = useCallback(
    (e: React.PointerEvent) => {
      const svg = svgRef.current;
      if (!svg) return { x: 50, y: 50 };
      return clientToNormCoords(svg, e.clientX, e.clientY, cachedCtmInverseRef.current);
    },
    [svgRef]
  );

  const flushPendingMove = useCallback(() => {
    moveRafRef.current = 0;
    const pending = pendingMoveRef.current;
    if (!pending) return;
    pendingMoveRef.current = null;

    if (pending.target.kind === 'player') {
      onMovePlayer(pending.target.id, pending.x, pending.y);
    } else if (pending.target.kind === 'ball') {
      onMoveBall(pending.target.id, pending.x, pending.y);
    } else if (pending.target.kind === 'equipment') {
      onMoveEquipment(pending.target.id, pending.x, pending.y);
    }
  }, [onMovePlayer, onMoveBall, onMoveEquipment]);

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    refreshCachedCtm();
    const coords = getCoords(e);

    if (toolMode === 'mover') {
      onSelectItem(null);
      return;
    }

    if (toolMode === 'pase' || toolMode === 'movimiento') {
      activePointerId.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftArrow({ x1: coords.x, y1: coords.y, x2: coords.x, y2: coords.y });
      return;
    }

    if (toolMode === 'zona') {
      if (zoneShape === 'rect') {
        activePointerId.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraftRect({ x1: coords.x, y1: coords.y, x2: coords.x, y2: coords.y });
      } else {
        if (polyPoints.length >= 3) {
          const first = polyPoints[0];
          const dist = Math.hypot(coords.x - first.x, coords.y - first.y);
          if (dist < 4.5) {
            onAddZone({
              forma: 'polygon',
              x: 0,
              y: 0,
              width: 0,
              height: 0,
              points: polyPoints,
              color: drawColor,
            });
            setPolyPoints([]);
            return;
          }
        }
        setPolyPoints((prev) => [...prev, coords]);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging && !draftArrow && !draftRect) return;
    const coords = getCoords(e);

    if (dragging) {
      pendingMoveRef.current = { target: dragging, x: coords.x, y: coords.y };
      if (!moveRafRef.current) {
        moveRafRef.current = requestAnimationFrame(flushPendingMove);
      }
      return;
    }

    if (draftArrow) {
      setDraftArrow((prev) => (prev ? { ...prev, x2: coords.x, y2: coords.y } : null));
      return;
    }

    if (draftRect) {
      setDraftRect((prev) => (prev ? { ...prev, x2: coords.x, y2: coords.y } : null));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointerId.current === e.pointerId) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if already released
      }
      activePointerId.current = null;
    }

    if (dragging) {
      if (moveRafRef.current) {
        cancelAnimationFrame(moveRafRef.current);
        moveRafRef.current = 0;
      }
      flushPendingMove();
      cachedCtmInverseRef.current = null;
      setDragging(null);
      return;
    }

    cachedCtmInverseRef.current = null;

    if (draftArrow) {
      const length = Math.hypot(draftArrow.x2 - draftArrow.x1, draftArrow.y2 - draftArrow.y1);
      if (length > 2.5 && (toolMode === 'pase' || toolMode === 'movimiento')) {
        onAddArrow({
          tipo: toolMode,
          x1: draftArrow.x1,
          y1: draftArrow.y1,
          x2: draftArrow.x2,
          y2: draftArrow.y2,
          color: drawColor,
        });
      }
      setDraftArrow(null);
      return;
    }

    if (draftRect) {
      const x = Math.min(draftRect.x1, draftRect.x2);
      const y = Math.min(draftRect.y1, draftRect.y2);
      const width = Math.abs(draftRect.x2 - draftRect.x1);
      const height = Math.abs(draftRect.y2 - draftRect.y1);
      if (width > 2.5 && height > 2.5) {
        onAddZone({
          forma: 'rect',
          x,
          y,
          width,
          height,
          color: drawColor,
        });
      }
      setDraftRect(null);
    }
  };

  const startEntityDrag = (
    e: React.PointerEvent,
    kind: 'player' | 'ball' | 'equipment',
    id: string
  ) => {
    if (toolMode === 'borrador') {
      e.stopPropagation();
      if (kind === 'equipment') onDeleteEquipment(id);
      else if (kind === 'ball') onDeleteBall(id);
      else if (kind === 'player') onRemovePlayerFromPitch(id);
      return;
    }
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    refreshCachedCtm();
    if (svgRef.current) {
      activePointerId.current = e.pointerId;
      svgRef.current.setPointerCapture(e.pointerId);
    }
    onSelectItem({ kind, id });
    setDragging({ kind, id });
  };

  const finishPolygon = () => {
    if (polyPoints.length >= 3) {
      onAddZone({
        forma: 'polygon',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        points: polyPoints,
        color: drawColor,
      });
    }
    setPolyPoints([]);
  };

  // Pre-promoted GPU compositor transform transition to prevent first-frame micro-stutters
  const transitionStyle: React.CSSProperties = useMemo(() => {
    if (dragging || cleanCaptureMode) {
      return {
        transition: 'none',
        willChange: 'transform',
      };
    }
    if (isPlaying) {
      return {
        transitionProperty: 'transform, opacity',
        transitionDuration: `${transitionMs}ms`,
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      };
    }
    return {
      transitionProperty: 'transform',
      transitionDuration: '180ms',
      transitionTimingFunction: 'ease-out',
      willChange: 'transform',
    };
  }, [dragging, isPlaying, cleanCaptureMode, transitionMs]);

  const activeSelection = cleanCaptureMode || isPlaying ? null : selectedItem;

  const renderExactArrow = (
    x1Norm: number,
    y1Norm: number,
    x2Norm: number,
    y2Norm: number,
    tipo: 'pase' | 'movimiento',
    color: string,
    opacity = 1
  ) => {
    const x1 = normToViewX(x1Norm);
    const y1 = normToViewY(y1Norm);
    const x2 = normToViewX(x2Norm);
    const y2 = normToViewY(y2Norm);
    const geom = computeArrowGeometry(x1, y1, x2, y2, 1);
    if (!geom) return null;

    return (
      <g opacity={opacity}>
        {geom.hasShaft && (
          <line
            x1={x1}
            y1={y1}
            x2={geom.lineEndX}
            y2={geom.lineEndY}
            stroke={color}
            strokeWidth="3.6"
            strokeLinecap={tipo === 'movimiento' ? 'butt' : 'round'}
            strokeDasharray={tipo === 'movimiento' ? '10 7' : undefined}
          />
        )}
        <polygon
          points={`${geom.tipX},${geom.tipY} ${geom.wing1X},${geom.wing1Y} ${geom.wing2X},${geom.wing2Y}`}
          fill={color}
        />
      </g>
    );
  };

  return (
    <div
      ref={outerRef}
      className="relative w-full h-full flex items-center justify-center overflow-hidden"
    >
      <div
        ref={boardCaptureRef}
        style={
          boxSize
            ? { width: `${boxSize.width}px`, height: `${boxSize.height}px` }
            : undefined
        }
        className={`relative rounded-xl overflow-hidden shadow-2xl border border-emerald-900/70 ${
          boxSize ? '' : 'w-full h-full'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="xMidYMid meet"
          className={`tactical-svg block w-full h-full ${
            toolMode === 'mover'
              ? dragging
                ? 'cursor-grabbing'
                : 'cursor-default'
              : toolMode === 'borrador'
                ? 'cursor-not-allowed'
                : 'cursor-crosshair'
          }`}
          onPointerDown={handleBackgroundPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <StaticTurfLayer />

          {/* PITCH MARKINGS LAYER */}
          <PitchMarkings pitchMode={pitchMode} />

          {/* TACTICAL ZONES LAYER */}
          <g>
            {zones.map((zone) => {
              const isErasable = toolMode === 'borrador';
              if (zone.forma === 'rect') {
                return (
                  <rect
                    key={zone.id}
                    x={normToViewX(zone.x)}
                    y={normToViewY(zone.y)}
                    width={normToViewX(clampNormSize(zone.width), 0)}
                    height={normToViewY(clampNormSize(zone.height), 0)}
                    rx="8"
                    fill={zone.color}
                    fillOpacity="0.24"
                    stroke={zone.color}
                    strokeWidth="2.5"
                    strokeLinecap="butt"
                    strokeLinejoin="miter"
                    strokeDasharray="7 5"
                    className={
                      isErasable
                        ? 'cursor-pointer hover:stroke-red-400 hover:fill-opacity-40'
                        : 'pointer-events-none'
                    }
                    onPointerDown={(e) => {
                      if (isErasable) {
                        e.stopPropagation();
                        onDeleteZone(zone.id);
                      }
                    }}
                  />
                );
              }
              const ptsStr = (zone.points || [])
                .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                .join(' ');
              return (
                <polygon
                  key={zone.id}
                  points={ptsStr}
                  fill={zone.color}
                  fillOpacity="0.24"
                  stroke={zone.color}
                  strokeWidth="2.5"
                  strokeLinecap="butt"
                  strokeLinejoin="miter"
                  strokeDasharray="7 5"
                  className={
                    isErasable ? 'cursor-pointer hover:stroke-red-400' : 'pointer-events-none'
                  }
                  onPointerDown={(e) => {
                    if (isErasable) {
                      e.stopPropagation();
                      onDeleteZone(zone.id);
                    }
                  }}
                />
              );
            })}

            {/* Draft Rectangle Zone */}
            {draftRect && !cleanCaptureMode && (
              <rect
                x={normToViewX(Math.min(draftRect.x1, draftRect.x2))}
                y={normToViewY(Math.min(draftRect.y1, draftRect.y2))}
                width={normToViewX(Math.abs(draftRect.x2 - draftRect.x1), 0)}
                height={normToViewY(Math.abs(draftRect.y2 - draftRect.y1), 0)}
                rx="8"
                fill={drawColor}
                fillOpacity="0.25"
                stroke={drawColor}
                strokeWidth="2.5"
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            )}

            {/* Draft Polygon Zone */}
            {polyPoints.length > 0 && !cleanCaptureMode && (
              <g pointerEvents="none">
                <polyline
                  points={polyPoints
                    .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                    .join(' ')}
                  fill={drawColor}
                  fillOpacity="0.18"
                  stroke={drawColor}
                  strokeWidth="2.5"
                  strokeDasharray="6 4"
                />
                {polyPoints.map((pt, i) => (
                  <circle
                    key={i}
                    cx={normToViewX(pt.x)}
                    cy={normToViewY(pt.y)}
                    r={i === 0 ? 7 : 5}
                    fill={i === 0 ? '#facc15' : drawColor}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                ))}
              </g>
            )}
          </g>

          {/* TRAINING EQUIPMENT LAYER */}
          <g>
            {equipment.map((eq) => {
              const ex = normToViewX(eq.x);
              const ey = normToViewY(eq.y);
              const isSelected =
                activeSelection?.kind === 'equipment' && activeSelection.id === eq.id;

              return (
                <g
                  key={eq.id}
                  transform={`translate(${ex}, ${ey}) rotate(${eq.rotation || 0})`}
                  onPointerDown={(e) => startEntityDrag(e, 'equipment', eq.id)}
                  className={
                    toolMode === 'mover'
                      ? 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  <circle cx="0" cy="0" r="24" fill="transparent" />

                  {isSelected && (
                    <circle
                      cx="0"
                      cy="0"
                      r="23"
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                    />
                  )}

                  {eq.tipo === 'cono' && (
                    <g>
                      <ellipse cx="0" cy="11.5" rx="12" ry="4.5" fill="#000000" fillOpacity="0.35" />
                      <ellipse
                        cx="0"
                        cy="9"
                        rx="12"
                        ry="4.5"
                        fill={eq.color || '#f97316'}
                        stroke="#ffffff"
                        strokeWidth="1.2"
                      />
                      <polygon points="-9,8 -2,-11 2,-11 9,8" fill={eq.color || '#f97316'} />
                      <polygon points="-5,0 -3,-5 3,-5 5,0" fill="#ffffff" fillOpacity="0.85" />
                    </g>
                  )}

                  {eq.tipo === 'plato' && (
                    <g>
                      <ellipse cx="0" cy="4.5" rx="13" ry="6" fill="#000000" fillOpacity="0.35" />
                      <ellipse
                        cx="0"
                        cy="2"
                        rx="13"
                        ry="6"
                        fill={eq.color || '#facc15'}
                        stroke="#ffffff"
                        strokeWidth="1.3"
                      />
                      <ellipse cx="0" cy="0" rx="5" ry="2.5" fill="#0f172a" fillOpacity="0.45" />
                    </g>
                  )}

                  {eq.tipo === 'valla' && (
                    <g>
                      <line
                        x1="-15"
                        y1="8"
                        x2="-12"
                        y2="-8"
                        stroke="#e2e8f0"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <line
                        x1="15"
                        y1="8"
                        x2="12"
                        y2="-8"
                        stroke="#e2e8f0"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      <line
                        x1="-14"
                        y1="-8"
                        x2="14"
                        y2="-8"
                        stroke={eq.color || '#38bdf8'}
                        strokeWidth="4"
                        strokeLinecap="round"
                      />
                    </g>
                  )}

                  {eq.tipo === 'escalera' && (
                    <g>
                      <line
                        x1="-26"
                        y1="-8"
                        x2="26"
                        y2="-8"
                        stroke={eq.color || '#facc15'}
                        strokeWidth="2.2"
                      />
                      <line
                        x1="-26"
                        y1="8"
                        x2="26"
                        y2="8"
                        stroke={eq.color || '#facc15'}
                        strokeWidth="2.2"
                      />
                      {[-22, -11, 0, 11, 22].map((rx) => (
                        <line
                          key={rx}
                          x1={rx}
                          y1="-8"
                          x2={rx}
                          y2="8"
                          stroke="#ffffff"
                          strokeWidth="2.2"
                        />
                      ))}
                    </g>
                  )}

                  {eq.tipo === 'arco' && (
                    <g>
                      {/* Sombra de la portería */}
                      <rect
                        x="-28"
                        y="-13"
                        width="56"
                        height="26"
                        rx="3"
                        fill="#000000"
                        fillOpacity="0.28"
                      />
                      {/* Fondo y malla de la red */}
                      <rect
                        x="-26"
                        y="-15"
                        width="52"
                        height="24"
                        rx="2"
                        fill="#ffffff"
                        fillOpacity="0.12"
                      />
                      <rect
                        x="-26"
                        y="-15"
                        width="52"
                        height="24"
                        rx="2"
                        fill="url(#goal-net)"
                        stroke="#cbd5e1"
                        strokeWidth="1.2"
                        strokeOpacity="0.7"
                      />
                      {/* Estructura blanca rígida (poste izq, travesaño fondo, poste der) */}
                      <path
                        d="M -26 9 L -26 -15 L 26 -15 L 26 9"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Postes frontales marcados */}
                      <circle cx="-26" cy="9" r="3" fill="#ffffff" />
                      <circle cx="26" cy="9" r="3" fill="#ffffff" />
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* ARROWS LAYER */}
          <g>
            {arrows.map((arrow) => {
              const x1 = normToViewX(arrow.x1);
              const y1 = normToViewY(arrow.y1);
              const x2 = normToViewX(arrow.x2);
              const y2 = normToViewY(arrow.y2);
              const isErasable = toolMode === 'borrador';

              return (
                <g
                  key={arrow.id}
                  className={isErasable ? 'cursor-pointer' : 'pointer-events-none'}
                  onPointerDown={(e) => {
                    if (isErasable) {
                      e.stopPropagation();
                      onDeleteArrow(arrow.id);
                    }
                  }}
                >
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="22" />
                  {renderExactArrow(arrow.x1, arrow.y1, arrow.x2, arrow.y2, arrow.tipo, arrow.color, 1)}
                </g>
              );
            })}

            {draftArrow && !cleanCaptureMode && (
              <g pointerEvents="none">
                {renderExactArrow(
                  draftArrow.x1,
                  draftArrow.y1,
                  draftArrow.x2,
                  draftArrow.y2,
                  toolMode === 'movimiento' ? 'movimiento' : 'pase',
                  drawColor,
                  0.85
                )}
              </g>
            )}
          </g>

          {/* PLAYERS LAYER */}
          <g>
            {players.map((player) => {
              const px = normToViewX(player.x);
              const py = normToViewY(player.y);
              const fillColor =
                player.equipo === 'A' ? teamAppearance.colorA : teamAppearance.colorB;
              const textColor =
                player.equipo === 'A' ? teamAppearance.colorTextoA : teamAppearance.colorTextoB;
              const isSelected =
                activeSelection?.kind === 'player' && activeSelection.id === player.id;
              const displayName = getDisplayPlayerName(player.nombre);
              const pillW = computePlayerLabelWidth(displayName, 1);

              return (
                <g
                  key={player.id}
                  style={{
                    transform: `translate3d(${px}px, ${py}px, 0)`,
                    ...transitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'player', player.id)}
                  className={
                    toolMode === 'mover'
                      ? 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  <circle cx="0" cy="3" r="18" fill="#000000" fillOpacity="0.38" />
                  {isSelected && (
                    <circle
                      cx="0"
                      cy="0"
                      r="23"
                      fill="none"
                      stroke="#facc15"
                      strokeWidth="2.5"
                      strokeDasharray="4 3"
                    />
                  )}

                  <circle
                    cx="0"
                    cy="0"
                    r="18"
                    fill={fillColor}
                    stroke="#ffffff"
                    strokeWidth="2.4"
                  />

                  <text
                    x="0"
                    y="1"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={textColor}
                    fontSize="14"
                    fontWeight="800"
                    fontFamily="system-ui, -apple-system, sans-serif"
                  >
                    {player.dorsal}
                  </text>

                  {displayName && (
                    <g transform="translate(0, 26)">
                      <rect
                        x={-pillW / 2}
                        y="-8"
                        width={pillW}
                        height="16"
                        rx="5"
                        fill="#020617"
                        fillOpacity="0.85"
                        stroke="#ffffff"
                        strokeOpacity="0.22"
                        strokeWidth="0.8"
                      />
                      <text
                        x="0"
                        y="0.5"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#f8fafc"
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="system-ui, -apple-system, sans-serif"
                      >
                        {displayName}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* BALLS LAYER */}
          <g>
            {balls.map((ball) => {
              const bx = normToViewX(ball.x);
              const by = normToViewY(ball.y);
              const isSelected =
                activeSelection?.kind === 'ball' && activeSelection.id === ball.id;

              return (
                <g
                  key={ball.id}
                  style={{
                    transform: `translate3d(${bx}px, ${by}px, 0)`,
                    ...transitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'ball', ball.id)}
                  className={
                    toolMode === 'mover'
                      ? 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  <circle cx="0" cy="0" r="20" fill="transparent" />
                  <circle cx="0" cy="2.5" r="11.5" fill="#000000" fillOpacity="0.38" />
                  {isSelected && (
                    <circle
                      cx="0"
                      cy="0"
                      r="16"
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2"
                      strokeDasharray="3 3"
                    />
                  )}
                  <circle
                    cx="0"
                    cy="0"
                    r="11.5"
                    fill="#ffffff"
                    stroke="#0f172a"
                    strokeWidth="1.8"
                  />
                  <polygon points="0,-5 4.7,-1.5 2.9,4 -2.9,4 -4.7,-1.5" fill="#0f172a" />
                  <line x1="0" y1="-5" x2="0" y2="-11" stroke="#0f172a" strokeWidth="1.2" />
                  <line x1="4.7" y1="-1.5" x2="10.5" y2="-3.5" stroke="#0f172a" strokeWidth="1.2" />
                  <line x1="-4.7" y1="-1.5" x2="-10.5" y2="-3.5" stroke="#0f172a" strokeWidth="1.2" />
                  <line x1="2.9" y1="4" x2="6.8" y2="9.2" stroke="#0f172a" strokeWidth="1.2" />
                  <line x1="-2.9" y1="4" x2="-6.8" y2="9.2" stroke="#0f172a" strokeWidth="1.2" />
                </g>
              );
            })}
          </g>
        </svg>

        {/* Polygon Zone floating helper when drawing multi-point polygon */}
        {toolMode === 'zona' && zoneShape === 'polygon' && polyPoints.length > 0 && !cleanCaptureMode && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-slate-900/95 border border-slate-700 px-3 py-1.5 rounded-full shadow-lg text-xs">
            <span className="text-slate-200 font-medium">
              Polígono ({polyPoints.length} puntos)
            </span>
            {polyPoints.length >= 3 && (
              <button
                type="button"
                onClick={finishPolygon}
                className="px-2.5 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                Cerrar Zona
              </button>
            )}
            <button
              type="button"
              onClick={() => setPolyPoints([])}
              className="px-2 py-0.5 rounded-full bg-slate-700 hover:bg-slate-600 text-slate-200"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const PitchSVG = React.memo(PitchSVGInner);
PitchSVG.displayName = 'PitchSVG';
