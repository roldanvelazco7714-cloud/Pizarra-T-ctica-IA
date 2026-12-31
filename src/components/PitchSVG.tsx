import React, { useRef, useState, useCallback, useMemo, useEffect } from 'react';
import {
  ArrowStyleType,
  EquipmentType,
  PitchArrow,
  PitchBall,
  PitchEquipment,
  PitchMode,
  PitchPlayer,
  PitchTextAnnotation,
  PitchZone,
  SelectedBoardItem,
  TeamAppearance,
  ToolMode,
  ZoneShapeMode,
  ZoneStrokeStyle,
  resolvePlayerColors,
} from '../types/tactical';
import {
  VIEW_W,
  VIEW_H,
  clampNormSize,
  clampNormX,
  clampNormY,
  clientToNormCoords,
  computeArrowGeometry,
  computePlayerLabelWidth,
  getDisplayPlayerName,
  isClientInsideSvgPitch,
  normToViewX,
  normToViewY,
} from '../utils/coordinates';
import {
  getBasePitchMode,
  getPitchOverlayGeometry,
  isHalfOrAreaMode,
} from '../utils/pitchOverlays';
import {
  ArrowEditHandle,
  BoxResizeHandle,
  computeBallVisualOffsetPx,
  computeCurvedArrowGeometry,
  computeDefaultCurveControlPoint,
  computeZigzagArrowGeometry,
  getTriangleVertices,
  movePolygonVertex,
  resizeBoxZone,
  translateArrow,
  translateZone,
  updateArrowHandle,
} from '../utils/drawingGeometry';
import { resolveSmartPassTrajectories } from '../engine/smartPassing';
import { sanitizeText } from '../utils/sanitize';
import {
  buildValidatedPolygonZone,
  clampEquipmentScale,
  clampFillOpacity,
  clampTextFontSize,
} from '../engine/polygonValidation';

export {
  clientToNormCoords,
  isClientInsideSvgPitch,
  normToViewX as toSvgX,
  normToViewY as toSvgY,
};

interface PitchSVGProps {
  svgRef: React.RefObject<SVGSVGElement>;
  boardCaptureRef?: React.RefObject<HTMLDivElement>;
  activeFrameId?: string;
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  showThirdsZones?: boolean;
  toolMode: ToolMode;
  zoneShape: ZoneShapeMode;
  drawColor: string;
  shapeFillColor: string;
  shapeStrokeColor: string;
  shapeFillOpacity: number;
  shapeStrokeStyle: ZoneStrokeStyle;
  players: PitchPlayer[];
  balls: PitchBall[];
  prevFrameBalls?: ReadonlyArray<PitchBall>;
  nextFrameBalls?: ReadonlyArray<PitchBall>;
  isFinalFrame?: boolean;
  equipment: PitchEquipment[];
  arrows: PitchArrow[];
  zones: PitchZone[];
  texts: PitchTextAnnotation[];
  teamAppearance: TeamAppearance;
  showPlayerNames?: boolean;
  playerPhotos?: Readonly<Record<string, string>>;
  isPlaying: boolean;
  cleanCaptureMode?: boolean;
  transitionMs: number;
  placementEquipment?: EquipmentType | null;
  onPlaceEquipmentAt?: (type: EquipmentType, x: number, y: number) => void;
  selectedItem: SelectedBoardItem | null;
  onSelectItem: (item: SelectedBoardItem | null) => void;
  onMovePlayer: (id: string, x: number, y: number) => void;
  onMoveBall: (id: string, x: number, y: number) => void;
  onMoveEquipment: (id: string, x: number, y: number) => void;
  onAddArrow: (arrow: Omit<PitchArrow, 'id'>) => void;
  onUpdateArrow: (arrow: PitchArrow) => void;
  onAddZone: (zone: Omit<PitchZone, 'id'>) => void;
  onUpdateZone: (zone: PitchZone) => void;
  onAddText: (text: Omit<PitchTextAnnotation, 'id'>) => void;
  onMoveText: (id: string, x: number, y: number) => void;
  onDeleteText: (id: string) => void;
  onDeleteArrow: (id: string) => void;
  onDeleteZone: (id: string) => void;
  onDeleteEquipment: (id: string) => void;
  onDeleteBall: (id: string) => void;
  onRemovePlayerFromPitch: (id: string) => void;
}

const PitchMarkings = React.memo<{
  pitchMode: PitchMode;
  isPitchFlipped?: boolean;
  showThirdsZones?: boolean;
}>(({ pitchMode, isPitchFlipped = false, showThirdsZones = false }) => {
  const baseMode = getBasePitchMode(pitchMode);
  const flipAsymmetric = Boolean(isPitchFlipped) && isHalfOrAreaMode(pitchMode);
  const flipTransform = flipAsymmetric
    ? `translate(${VIEW_W}, 0) scale(-1, 1)`
    : undefined;
  const overlayGeom = useMemo(
    () => getPitchOverlayGeometry(pitchMode, isPitchFlipped, showThirdsZones),
    [pitchMode, isPitchFlipped, showThirdsZones]
  );

  return (
    <g pointerEvents="none" stroke="#ffffff" strokeOpacity="0.92" fill="none">
      {baseMode === 'f11' && (
      <>
        <rect x="35" y="30" width="930" height="590" strokeWidth="2.8" />
        <line x1="500" y1="30" x2="500" y2="620" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="80" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="4" fill="#ffffff" stroke="none" />

        <rect x="35" y="150" width="148" height="350" strokeWidth="2.5" />
        <rect x="35" y="242" width="52" height="166" strokeWidth="2.5" />
        <circle cx="134" cy="325" r="3.8" fill="#ffffff" stroke="none" />
        <path d="M 183 264.3 A 78 78 0 0 1 183 385.7" strokeWidth="2.5" />
        {/* 3D Left Goal: recessed net + high-contrast rigid 4px front posts */}
        <g>
          <rect x="13" y="285" width="22" height="80" fill="#020617" fillOpacity="0.34" stroke="none" />
          <rect x="15" y="287" width="20" height="76" fill="url(#goal-net)" fillOpacity="0.55" stroke="#cbd5e1" strokeWidth="1.4" strokeOpacity="0.72" />
          <line x1="35" y1="287" x2="15" y2="291" stroke="#e2e8f0" strokeWidth="1.6" strokeOpacity="0.75" />
          <line x1="35" y1="363" x2="15" y2="359" stroke="#e2e8f0" strokeWidth="1.6" strokeOpacity="0.75" />
          <path d="M 15 287 L 35 287 L 35 363 L 15 363" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="35" cy="287" r="2.8" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
          <circle cx="35" cy="363" r="2.8" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
        </g>

        <rect x="817" y="150" width="148" height="350" strokeWidth="2.5" />
        <rect x="913" y="242" width="52" height="166" strokeWidth="2.5" />
        <circle cx="866" cy="325" r="3.8" fill="#ffffff" stroke="none" />
        <path d="M 817 264.3 A 78 78 0 0 0 817 385.7" strokeWidth="2.5" />
        {/* 3D Right Goal: recessed net + high-contrast rigid 4px front posts */}
        <g>
          <rect x="965" y="285" width="22" height="80" fill="#020617" fillOpacity="0.34" stroke="none" />
          <rect x="965" y="287" width="20" height="76" fill="url(#goal-net)" fillOpacity="0.55" stroke="#cbd5e1" strokeWidth="1.4" strokeOpacity="0.72" />
          <line x1="965" y1="287" x2="985" y2="291" stroke="#e2e8f0" strokeWidth="1.6" strokeOpacity="0.75" />
          <line x1="965" y1="363" x2="985" y2="359" stroke="#e2e8f0" strokeWidth="1.6" strokeOpacity="0.75" />
          <path d="M 985 287 L 965 287 L 965 363 L 985 363" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="965" cy="287" r="2.8" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
          <circle cx="965" cy="363" r="2.8" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
        </g>

        <path d="M 35 46 A 16 16 0 0 0 51 30" strokeWidth="2" />
        <path d="M 51 620 A 16 16 0 0 0 35 604" strokeWidth="2" />
        <path d="M 949 30 A 16 16 0 0 0 965 46" strokeWidth="2" />
        <path d="M 965 604 A 16 16 0 0 0 949 620" strokeWidth="2" />
      </>
    )}

    {baseMode === 'f9' && (
      <>
        <rect x="55" y="55" width="890" height="540" strokeWidth="2.8" />
        <line x1="500" y1="55" x2="500" y2="595" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="66" strokeWidth="2.5" />
        <circle cx="500" cy="325" r="4" fill="#ffffff" stroke="none" />

        <rect x="55" y="185" width="115" height="280" strokeWidth="2.5" />
        <rect x="55" y="255" width="42" height="140" strokeWidth="2.5" />
        <circle cx="136" cy="325" r="3.5" fill="#ffffff" stroke="none" />
        <path d="M 170 280.5 A 56 56 0 0 1 170 369.5" strokeWidth="2.5" />
        <g>
          <rect x="33" y="288" width="22" height="74" fill="#020617" fillOpacity="0.34" stroke="none" />
          <rect x="35" y="290" width="20" height="70" fill="url(#goal-net)" fillOpacity="0.55" stroke="#cbd5e1" strokeWidth="1.4" strokeOpacity="0.72" />
          <path d="M 35 290 L 55 290 L 55 360 L 35 360" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="55" cy="290" r="2.6" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
          <circle cx="55" cy="360" r="2.6" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
        </g>

        <rect x="830" y="185" width="115" height="280" strokeWidth="2.5" />
        <rect x="903" y="255" width="42" height="140" strokeWidth="2.5" />
        <circle cx="864" cy="325" r="3.5" fill="#ffffff" stroke="none" />
        <path d="M 830 280.5 A 56 56 0 0 0 830 369.5" strokeWidth="2.5" />
        <g>
          <rect x="945" y="288" width="22" height="74" fill="#020617" fillOpacity="0.34" stroke="none" />
          <rect x="945" y="290" width="20" height="70" fill="url(#goal-net)" fillOpacity="0.55" stroke="#cbd5e1" strokeWidth="1.4" strokeOpacity="0.72" />
          <path d="M 965 290 L 945 290 L 945 360 L 965 360" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="945" cy="290" r="2.6" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
          <circle cx="945" cy="360" r="2.6" fill="#ffffff" stroke="#0f172a" strokeWidth="0.9" />
        </g>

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

    {baseMode === 'media' && (
      <g transform={flipTransform}>
        <rect x="40" y="30" width="915" height="590" strokeWidth="3" />
        <path d="M 40 215 A 110 110 0 0 1 40 435" strokeWidth="2.8" />
        <circle cx="40" cy="325" r="4.5" fill="#ffffff" stroke="none" />

        <rect x="680" y="120" width="275" height="410" strokeWidth="2.8" />
        <rect x="855" y="218" width="100" height="214" strokeWidth="2.8" />
        <circle cx="772" cy="325" r="4.5" fill="#ffffff" stroke="none" />
        <path d="M 680 245 A 122 122 0 0 0 680 405" strokeWidth="2.8" />
        <g>
          <rect x="955" y="273" width="28" height="104" fill="#020617" fillOpacity="0.36" stroke="none" />
          <rect x="955" y="275" width="26" height="100" fill="url(#goal-net)" fillOpacity="0.58" stroke="#cbd5e1" strokeWidth="1.5" strokeOpacity="0.75" />
          <line x1="955" y1="275" x2="981" y2="281" stroke="#e2e8f0" strokeWidth="1.8" strokeOpacity="0.78" />
          <line x1="955" y1="375" x2="981" y2="369" stroke="#e2e8f0" strokeWidth="1.8" strokeOpacity="0.78" />
          <path d="M 981 275 L 955 275 L 955 375 L 981 375" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="955" cy="275" r="3.2" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
          <circle cx="955" cy="375" r="3.2" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
        </g>
        <path d="M 937 30 A 18 18 0 0 0 955 48" strokeWidth="2.2" />
        <path d="M 955 602 A 18 18 0 0 0 937 620" strokeWidth="2.2" />
      </g>
    )}

    {baseMode === 'area' && (
      <>
        <g transform={flipTransform}>
          {/* Último tercio a escala ampliada — Pelota Parada */}
          <path d="M 35 25 L 935 25 L 935 625 L 35 625" strokeWidth="3.2" />
          <line x1="35" y1="25" x2="35" y2="625" strokeWidth="1.8" strokeOpacity="0.35" strokeDasharray="10 8" />
          {/* Área Grande */}
          <rect x="395" y="75" width="540" height="500" strokeWidth="3" />
          {/* Área Chica */}
          <rect x="755" y="195" width="180" height="260" strokeWidth="3" />
          {/* Punto Penal */}
          <circle cx="575" cy="325" r="5" fill="#ffffff" stroke="none" />
          {/* Semicírculo / Medialuna */}
          <path d="M 395 207.4 A 215 215 0 0 0 395 442.6" strokeWidth="3" />
          {/* Arco reglamentario 3D de alto contraste */}
          <g>
            <rect x="935" y="248" width="38" height="154" fill="#020617" fillOpacity="0.38" stroke="none" />
            <rect x="935" y="250" width="36" height="150" fill="url(#goal-net)" fillOpacity="0.6" stroke="#cbd5e1" strokeWidth="1.6" strokeOpacity="0.78" />
            <line x1="935" y1="250" x2="971" y2="258" stroke="#e2e8f0" strokeWidth="1.8" strokeOpacity="0.8" />
            <line x1="935" y1="400" x2="971" y2="392" stroke="#e2e8f0" strokeWidth="1.8" strokeOpacity="0.8" />
            <path d="M 971 250 L 935 250 L 935 400 L 971 400" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="935" cy="250" r="3.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" />
            <circle cx="935" cy="400" r="3.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" />
          </g>
          {/* Vértices de Córner */}
          <path d="M 909 25 A 26 26 0 0 0 935 51" strokeWidth="2.6" />
          <path d="M 935 599 A 26 26 0 0 0 909 625" strokeWidth="2.6" />
        </g>
        <text
          x={flipAsymmetric ? 515 : 485}
          y="46"
          textAnchor="middle"
          fill="#ffffff"
          fillOpacity="0.48"
          stroke="none"
          fontSize="13"
          fontWeight="700"
          letterSpacing="3"
        >
          ÁREA GRANDE — PELOTA PARADA
        </text>
      </>
    )}

    {baseMode === 'liso' && (
      <>
        <rect x="35" y="30" width="930" height="590" strokeWidth="2.2" strokeOpacity="0.55" strokeDasharray="10 6" />
        {pitchMode === 'liso' && (
          <>
            <line x1="250" y1="30" x2="250" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
            <line x1="500" y1="30" x2="500" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
            <line x1="750" y1="30" x2="750" y2="620" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
            <line x1="35" y1="177" x2="965" y2="177" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
            <line x1="35" y1="325" x2="965" y2="325" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
            <line x1="35" y1="473" x2="965" y2="473" strokeWidth="1" strokeOpacity="0.2" strokeDasharray="4 6" />
          </>
        )}      </>
    )}

    {/* 5 Clean Longitudinal Lanes Overlay (4 dashed lines, no text badges) */}
    {overlayGeom.laneLines.length > 0 && (
      <g>
        {overlayGeom.laneLines.map((ln, idx) => (
          <line
            key={`lane-line-${idx}`}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            stroke="#ffffff"
            strokeOpacity="0.44"
            strokeWidth="1.8"
            strokeDasharray="9 7"
          />
        ))}
      </g>
    )}

    {/* 3 Equal Tactical Thirds Overlay (Zona 1..3) — non-mirrored labels */}
    {overlayGeom.thirdLines.length > 0 && (
      <g>
        {overlayGeom.thirdLines.map((ln, idx) => (
          <line
            key={`third-line-${idx}`}
            x1={ln.x1}
            y1={ln.y1}
            x2={ln.x2}
            y2={ln.y2}
            stroke="#facc15"
            strokeOpacity="0.55"
            strokeWidth="2.1"
            strokeDasharray="10 7"
          />
        ))}
        {overlayGeom.thirdLabels.map((lbl) => (
          <g key={lbl.text} transform={`translate(${lbl.x}, ${lbl.y})`}>
            <rect
              x="-31"
              y="-10"
              width="62"
              height="20"
              rx="6"
              fill="#020617"
              fillOpacity="0.72"
              stroke="#facc15"
              strokeOpacity="0.48"
              strokeWidth="1"
            />
            <text
              x="0"
              y="0.5"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#fef08a"
              stroke="none"
              fontSize="11.5"
              fontWeight="700"
              fontFamily="system-ui, -apple-system, sans-serif"
            >
              {lbl.text}
            </text>
          </g>
        ))}
      </g>
    )}
  </g>
  );
});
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
  | { kind: 'text'; id: string }
  | {
      kind: 'zone-move';
      id: string;
      originX: number;
      originY: number;
      initialZone: PitchZone;
    }
  | {
      kind: 'zone-resize';
      id: string;
      handle: BoxResizeHandle;
      initialZone: PitchZone;
    }
  | {
      kind: 'zone-vertex';
      id: string;
      vertexIndex: number;
      initialZone: PitchZone;
    }
  | {
      kind: 'arrow-move';
      id: string;
      originX: number;
      originY: number;
      initialArrow: PitchArrow;
    }
  | {
      kind: 'arrow-handle';
      id: string;
      handle: ArrowEditHandle;
      initialArrow: PitchArrow;
    }
  | null;

const STROKE_TOOL_SET = new Set<ToolMode>([
  'pase',
  'movimiento',
  'linea_continua',
  'linea_discontinua',
  'curva_flecha',
  'zigzag',
]);

function isStrokeTool(tool: ToolMode): tool is ArrowStyleType {
  return STROKE_TOOL_SET.has(tool);
}

function deriveCurveControlPoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  samples: ReadonlyArray<{ x: number; y: number }>
): { cx: number; cy: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chordLen = Math.hypot(dx, dy);
  if (chordLen < 1 || samples.length < 3) {
    return computeDefaultCurveControlPoint(x1, y1, x2, y2);
  }

  let bestDist = 0;
  let bestPt = samples[Math.floor(samples.length / 2)];
  for (const pt of samples) {
    // Perpendicular distance from pt to chord (x1, y1) -> (x2, y2)
    const cross = Math.abs((pt.x - x1) * dy - (pt.y - y1) * dx);
    const perp = cross / chordLen;
    if (perp > bestDist) {
      bestDist = perp;
      bestPt = pt;
    }
  }

  if (bestDist < 2.2) {
    return computeDefaultCurveControlPoint(x1, y1, x2, y2);
  }

  return {
    cx: clampNormX(2 * bestPt.x - (x1 + x2) / 2),
    cy: clampNormY(2 * bestPt.y - (y1 + y2) / 2),
  };
}

const PitchSVGInner: React.FC<PitchSVGProps> = ({
  svgRef,
  boardCaptureRef,
  activeFrameId,
  pitchMode,
  isPitchFlipped = false,
  showThirdsZones = false,
  toolMode,
  zoneShape,
  drawColor,
  shapeFillColor,
  shapeStrokeColor,
  shapeFillOpacity,
  shapeStrokeStyle,
  players,
  balls,
  prevFrameBalls,
  nextFrameBalls,
  isFinalFrame = false,
  equipment,
  arrows,
  zones,
  texts,
  teamAppearance,
  showPlayerNames = false,
  playerPhotos,
  isPlaying,
  cleanCaptureMode = false,
  transitionMs,
  placementEquipment = null,
  onPlaceEquipmentAt,
  selectedItem,
  onSelectItem,
  onMovePlayer,
  onMoveBall,
  onMoveEquipment,
  onAddArrow,
  onUpdateArrow,
  onAddZone,
  onUpdateZone,
  onAddText,
  onMoveText,
  onDeleteText,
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
    cx?: number;
    cy?: number;
  } | null>(null);
  const [draftRect, setDraftRect] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    forma: 'rect' | 'ellipse' | 'triangle';
  } | null>(null);
  const [polyPoints, setPolyPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [draftText, setDraftText] = useState<{ x: number; y: number; value: string } | null>(null);

  const activePointerId = useRef<number | null>(null);
  const cachedCtmInverseRef = useRef<DOMMatrix | null>(null);
  const curveSamplesRef = useRef<Array<{ x: number; y: number }>>([]);
  const hasMovedDragRef = useRef(false);
  const dragStartCoordsRef = useRef<{ x: number; y: number }>({ x: 50, y: 50 });
  const lastPolyTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const pendingMoveRef = useRef<{
    target: Exclude<DragTarget, null>;
    x: number;
    y: number;
  } | null>(null);
  const moveRafRef = useRef<number>(0);

  // Lock wrapper dimensions strictly to 1000:650 aspect ratio via ResizeObserver contentRect (zero forced reflow)
  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const applySize = (w: number, h: number) => {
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

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      applySize(entry.contentRect.width, entry.contentRect.height);
    });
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
      hasMovedDragRef.current = false;
      lastPolyTapRef.current = null;
      setDragging(null);
      setDraftArrow(null);
      setDraftRect(null);
      setPolyPoints([]);
      setDraftText(null);
    }
  }, [isPlaying, cleanCaptureMode]);

  // Purge incomplete polygon, shape, or text drafts whenever tool, shape mode, or keyframe changes
  useEffect(() => {
    if (toolMode !== 'zona' || zoneShape !== 'polygon') {
      setPolyPoints((prev) => (prev.length > 0 ? [] : prev));
      lastPolyTapRef.current = null;
    }
    if (
      toolMode !== 'rectangulo' &&
      toolMode !== 'elipse' &&
      toolMode !== 'triangulo' &&
      !(toolMode === 'zona' && (zoneShape === 'rect' || zoneShape === 'ellipse' || zoneShape === 'triangle'))
    ) {
      setDraftRect(null);
    }
    if (!isStrokeTool(toolMode)) {
      setDraftArrow(null);
      curveSamplesRef.current = [];
    }
    if (toolMode !== 'texto') {
      setDraftText(null);
    }
  }, [toolMode, zoneShape]);

  useEffect(() => {
    setPolyPoints((prev) => (prev.length > 0 ? [] : prev));
    lastPolyTapRef.current = null;
    setDraftRect(null);
    setDraftArrow(null);
    setDraftText(null);
  }, [activeFrameId]);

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

    const target = pending.target;
    if (target.kind === 'player') {
      onMovePlayer(target.id, pending.x, pending.y);
    } else if (target.kind === 'ball') {
      onMoveBall(target.id, pending.x, pending.y);
    } else if (target.kind === 'equipment') {
      onMoveEquipment(target.id, pending.x, pending.y);
    } else if (target.kind === 'text') {
      onMoveText(target.id, pending.x, pending.y);
    } else if (target.kind === 'zone-move') {
      onUpdateZone(
        translateZone(
          target.initialZone,
          pending.x - target.originX,
          pending.y - target.originY
        )
      );
    } else if (target.kind === 'zone-resize') {
      onUpdateZone(
        resizeBoxZone(target.initialZone, target.handle, pending.x, pending.y)
      );
    } else if (target.kind === 'zone-vertex') {
      onUpdateZone(
        movePolygonVertex(
          target.initialZone,
          target.vertexIndex,
          pending.x,
          pending.y
        )
      );
    } else if (target.kind === 'arrow-move') {
      onUpdateArrow(
        translateArrow(
          target.initialArrow,
          pending.x - target.originX,
          pending.y - target.originY
        )
      );
    } else if (target.kind === 'arrow-handle') {
      onUpdateArrow(
        updateArrowHandle(target.initialArrow, target.handle, pending.x, pending.y)
      );
    }
  }, [
    onMovePlayer,
    onMoveBall,
    onMoveEquipment,
    onMoveText,
    onUpdateZone,
    onUpdateArrow,
  ]);

  const handleBackgroundPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    refreshCachedCtm();
    const coords = getCoords(e);

    if (placementEquipment && onPlaceEquipmentAt) {
      onPlaceEquipmentAt(placementEquipment, coords.x, coords.y);
      return;
    }

    if (toolMode === 'mover') {
      onSelectItem(null);
      return;
    }

    if (isStrokeTool(toolMode)) {
      activePointerId.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      curveSamplesRef.current =
        toolMode === 'curva_flecha' ? [{ x: coords.x, y: coords.y }] : [];
      setDraftArrow({ x1: coords.x, y1: coords.y, x2: coords.x, y2: coords.y });
      return;
    }

    if (toolMode === 'texto') {
      setDraftText({ x: coords.x, y: coords.y, value: '' });
      return;
    }

    if (toolMode === 'rectangulo') {
      activePointerId.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftRect({
        x1: coords.x,
        y1: coords.y,
        x2: coords.x,
        y2: coords.y,
        forma: 'rect',
      });
      return;
    }

    if (toolMode === 'elipse') {
      activePointerId.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftRect({
        x1: coords.x,
        y1: coords.y,
        x2: coords.x,
        y2: coords.y,
        forma: 'ellipse',
      });
      return;
    }

    if (toolMode === 'triangulo') {
      activePointerId.current = e.pointerId;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftRect({
        x1: coords.x,
        y1: coords.y,
        x2: coords.x,
        y2: coords.y,
        forma: 'triangle',
      });
      return;
    }

    if (toolMode === 'zona') {
      if (zoneShape === 'rect' || zoneShape === 'ellipse' || zoneShape === 'triangle') {
        activePointerId.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDraftRect({
          x1: coords.x,
          y1: coords.y,
          x2: coords.x,
          y2: coords.y,
          forma: zoneShape,
        });
      } else {
        const now = Date.now();
        const prevTap = lastPolyTapRef.current;
        const isDoubleTap =
          prevTap !== null &&
          now - prevTap.time <= 380 &&
          Math.hypot(coords.x - prevTap.x, coords.y - prevTap.y) < 4.5;
        const first = polyPoints[0];
        const isNearFirst =
          first !== undefined &&
          Math.hypot(coords.x - first.x, coords.y - first.y) < 5.2;

        if (polyPoints.length >= 3 && (isNearFirst || isDoubleTap)) {
          const validatedZone = buildValidatedPolygonZone(polyPoints, shapeStrokeColor, {
            fillColor: shapeFillColor,
            strokeColor: shapeStrokeColor,
            fillOpacity: shapeFillOpacity,
            strokeStyle: shapeStrokeStyle,
          });
          if (validatedZone) {
            onAddZone(validatedZone);
          }
          setPolyPoints([]);
          lastPolyTapRef.current = null;
          return;
        }
        lastPolyTapRef.current = { time: now, x: coords.x, y: coords.y };
        setPolyPoints((prev) => [...prev, coords]);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging && !draftArrow && !draftRect) return;
    const coords = getCoords(e);

    if (dragging) {
      if (!hasMovedDragRef.current) {
        if (
          Math.hypot(
            coords.x - dragStartCoordsRef.current.x,
            coords.y - dragStartCoordsRef.current.y
          ) < 0.25
        ) {
          return;
        }
        hasMovedDragRef.current = true;
      }
      pendingMoveRef.current = { target: dragging, x: coords.x, y: coords.y };
      if (!moveRafRef.current) {
        moveRafRef.current = requestAnimationFrame(flushPendingMove);
      }
      return;
    }

    if (draftArrow) {
      if (toolMode === 'curva_flecha') {
        const samples = curveSamplesRef.current;
        const last = samples[samples.length - 1];
        if (
          samples.length < 70 &&
          (!last || Math.hypot(coords.x - last.x, coords.y - last.y) >= 1.4)
        ) {
          samples.push({ x: coords.x, y: coords.y });
        }
        const ctrl = deriveCurveControlPoint(
          draftArrow.x1,
          draftArrow.y1,
          coords.x,
          coords.y,
          samples
        );
        setDraftArrow((prev) =>
          prev ? { ...prev, x2: coords.x, y2: coords.y, cx: ctrl.cx, cy: ctrl.cy } : null
        );
      } else {
        setDraftArrow((prev) => (prev ? { ...prev, x2: coords.x, y2: coords.y } : null));
      }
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
      if (hasMovedDragRef.current) {
        flushPendingMove();
      } else {
        pendingMoveRef.current = null;
      }
      hasMovedDragRef.current = false;
      cachedCtmInverseRef.current = null;
      setDragging(null);
      return;
    }

    cachedCtmInverseRef.current = null;

    if (draftArrow) {
      const length = Math.hypot(draftArrow.x2 - draftArrow.x1, draftArrow.y2 - draftArrow.y1);
      if (length > 2.5 && isStrokeTool(toolMode)) {
        const ctrl =
          toolMode === 'curva_flecha'
            ? deriveCurveControlPoint(
                draftArrow.x1,
                draftArrow.y1,
                draftArrow.x2,
                draftArrow.y2,
                curveSamplesRef.current
              )
            : null;
        onAddArrow({
          tipo: toolMode,
          x1: draftArrow.x1,
          y1: draftArrow.y1,
          x2: draftArrow.x2,
          y2: draftArrow.y2,
          ...(ctrl ? { cx: ctrl.cx, cy: ctrl.cy } : {}),
          color: drawColor,
        });
      }
      curveSamplesRef.current = [];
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
          forma: draftRect.forma,
          x,
          y,
          width,
          height,
          color: shapeStrokeColor,
          fillColor: shapeFillColor,
          strokeColor: shapeStrokeColor,
          fillOpacity: shapeFillOpacity,
          strokeStyle: shapeStrokeStyle,
        });
      }
      setDraftRect(null);
    }
  };

  const captureDrag = (
    e: React.PointerEvent,
    nextDragging: Exclude<DragTarget, null>,
    coords: { x: number; y: number }
  ) => {
    dragStartCoordsRef.current = coords;
    hasMovedDragRef.current = false;
    if (svgRef.current) {
      activePointerId.current = e.pointerId;
      svgRef.current.setPointerCapture(e.pointerId);
    }
    setDragging(nextDragging);
  };

  const startEntityDrag = (
    e: React.PointerEvent,
    kind: 'player' | 'ball' | 'equipment' | 'text',
    id: string,
    isAnchored?: boolean
  ) => {
    if (toolMode === 'borrador') {
      e.stopPropagation();
      if (kind === 'equipment') onDeleteEquipment(id);
      else if (kind === 'ball') onDeleteBall(id);
      else if (kind === 'player') onRemovePlayerFromPitch(id);
      else if (kind === 'text') onDeleteText(id);
      return;
    }
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind, id });
    if (isAnchored) {
      // Allow selecting anchored entity to unlock it, but block spatial drag
      return;
    }
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(e, { kind, id }, coords);
  };

  const startZoneMove = (e: React.PointerEvent, zone: PitchZone) => {
    if (toolMode === 'borrador') {
      e.stopPropagation();
      onDeleteZone(zone.id);
      return;
    }
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind: 'zone', id: zone.id });
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(
      e,
      {
        kind: 'zone-move',
        id: zone.id,
        originX: coords.x,
        originY: coords.y,
        initialZone: {
          ...zone,
          points: zone.points ? zone.points.map((pt) => ({ ...pt })) : undefined,
        },
      },
      coords
    );
  };

  const startZoneResize = (
    e: React.PointerEvent,
    zone: PitchZone,
    handle: BoxResizeHandle
  ) => {
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind: 'zone', id: zone.id });
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(
      e,
      {
        kind: 'zone-resize',
        id: zone.id,
        handle,
        initialZone: { ...zone },
      },
      coords
    );
  };

  const startPolygonVertexDrag = (
    e: React.PointerEvent,
    zone: PitchZone,
    vertexIndex: number
  ) => {
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind: 'zone', id: zone.id });
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(
      e,
      {
        kind: 'zone-vertex',
        id: zone.id,
        vertexIndex,
        initialZone: {
          ...zone,
          points: zone.points ? zone.points.map((pt) => ({ ...pt })) : undefined,
        },
      },
      coords
    );
  };

  const startArrowMove = (e: React.PointerEvent, arrow: PitchArrow) => {
    if (toolMode === 'borrador') {
      e.stopPropagation();
      onDeleteArrow(arrow.id);
      return;
    }
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind: 'arrow', id: arrow.id });
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(
      e,
      {
        kind: 'arrow-move',
        id: arrow.id,
        originX: coords.x,
        originY: coords.y,
        initialArrow: { ...arrow },
      },
      coords
    );
  };

  const startArrowHandleDrag = (
    e: React.PointerEvent,
    arrow: PitchArrow,
    handle: ArrowEditHandle
  ) => {
    if (toolMode !== 'mover') return;
    e.stopPropagation();
    onSelectItem({ kind: 'arrow', id: arrow.id });
    refreshCachedCtm();
    const coords = getCoords(e);
    captureDrag(
      e,
      {
        kind: 'arrow-handle',
        id: arrow.id,
        handle,
        initialArrow: { ...arrow },
      },
      coords
    );
  };

  const finishPolygon = () => {
    const validatedZone = buildValidatedPolygonZone(polyPoints, shapeStrokeColor, {
      fillColor: shapeFillColor,
      strokeColor: shapeStrokeColor,
      fillOpacity: shapeFillOpacity,
      strokeStyle: shapeStrokeStyle,
    });
    if (validatedZone) {
      onAddZone(validatedZone);
    }
    lastPolyTapRef.current = null;
    setPolyPoints([]);
  };

  const commitDraftText = () => {
    const cleanText = draftText ? sanitizeText(draftText.value, 80) : '';
    if (draftText && cleanText) {
      onAddText({
        text: cleanText,
        x: draftText.x,
        y: draftText.y,
        color: drawColor,
        fontSize: 14,
      });
    }
    setDraftText(null);
  };

  // Decoupled GPU compositor transitions per entity channel:
  // Moving/anchoring players or equipment never alters or forces ball transitions.
  const playerTransitionStyle: React.CSSProperties = useMemo(() => {
    if (dragging?.kind === 'player' || cleanCaptureMode || (isPlaying && transitionMs <= 0)) {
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
  }, [dragging?.kind, isPlaying, cleanCaptureMode, transitionMs]);

  const ballTransitionStyle: React.CSSProperties = useMemo(() => {
    if (dragging?.kind === 'ball' || cleanCaptureMode || (isPlaying && transitionMs <= 0)) {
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
  }, [dragging?.kind, isPlaying, cleanCaptureMode, transitionMs]);

  const equipmentTransitionStyle: React.CSSProperties = useMemo(() => {
    if (dragging?.kind === 'equipment' || cleanCaptureMode || (isPlaying && transitionMs <= 0)) {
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
  }, [dragging?.kind, isPlaying, cleanCaptureMode, transitionMs]);

  const activeSelection = cleanCaptureMode || isPlaying ? null : selectedItem;

  const selectedZone = useMemo(
    () =>
      activeSelection?.kind === 'zone'
        ? zones.find((z) => z.id === activeSelection.id) ?? null
        : null,
    [activeSelection, zones]
  );

  const selectedArrow = useMemo(
    () =>
      activeSelection?.kind === 'arrow'
        ? arrows.find((a) => a.id === activeSelection.id) ?? null
        : null,
    [activeSelection, arrows]
  );

  const renderExactArrow = (
    x1Norm: number,
    y1Norm: number,
    x2Norm: number,
    y2Norm: number,
    tipo: ArrowStyleType,
    color: string,
    opacity = 1,
    cxNorm?: number,
    cyNorm?: number
  ) => {
    const x1 = normToViewX(x1Norm);
    const y1 = normToViewY(y1Norm);
    const x2 = normToViewX(x2Norm);
    const y2 = normToViewY(y2Norm);

    if (tipo === 'linea_continua' || tipo === 'linea_discontinua') {
      if (Math.hypot(x2 - x1, y2 - y1) < 2) return null;
      return (
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          opacity={opacity}
          stroke={color}
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray={tipo === 'linea_discontinua' ? '10 7' : undefined}
        />
      );
    }

    if (tipo === 'curva_flecha') {
      const defCtrl = computeDefaultCurveControlPoint(x1Norm, y1Norm, x2Norm, y2Norm);
      const cx = normToViewX(
        typeof cxNorm === 'number' && Number.isFinite(cxNorm) ? cxNorm : defCtrl.cx
      );
      const cy = normToViewY(
        typeof cyNorm === 'number' && Number.isFinite(cyNorm) ? cyNorm : defCtrl.cy
      );
      const geom = computeCurvedArrowGeometry(x1, y1, x2, y2, cx, cy, 1);
      if (!geom) return null;

      return (
        <g opacity={opacity} strokeLinecap="round" strokeLinejoin="round">
          {geom.hasShaft && (
            <path
              d={geom.pathD}
              fill="none"
              stroke={color}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <polygon
            points={`${geom.tipX},${geom.tipY} ${geom.wing1X},${geom.wing1Y} ${geom.wing2X},${geom.wing2Y}`}
            fill={color}
            stroke={color}
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    if (tipo === 'zigzag') {
      const geom = computeZigzagArrowGeometry(x1, y1, x2, y2, 1);
      if (!geom) return null;

      return (
        <g opacity={opacity} strokeLinecap="round" strokeLinejoin="round">
          {geom.hasShaft && (
            <polyline
              points={geom.pointsAttr}
              fill="none"
              stroke={color}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <polygon
            points={`${geom.tipX},${geom.tipY} ${geom.wing1X},${geom.wing1Y} ${geom.wing2X},${geom.wing2Y}`}
            fill={color}
            stroke={color}
            strokeWidth="0.6"
            strokeLinejoin="round"
          />
        </g>
      );
    }

    const geom = computeArrowGeometry(x1, y1, x2, y2, 1);
    if (!geom) return null;

    return (
      <g opacity={opacity} strokeLinecap="round" strokeLinejoin="round">
        {geom.hasShaft && (
          <line
            x1={x1}
            y1={y1}
            x2={geom.lineEndX}
            y2={geom.lineEndY}
            stroke={color}
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={tipo === 'movimiento' ? '10 7' : undefined}
          />
        )}
        <polygon
          points={`${geom.tipX},${geom.tipY} ${geom.wing1X},${geom.wing1Y} ${geom.wing2X},${geom.wing2Y}`}
          fill={color}
          stroke={color}
          strokeWidth="0.6"
          strokeLinejoin="round"
        />
      </g>
    );
  };

  const smartPassDestinations = useMemo(
    () =>
      !isPlaying && !cleanCaptureMode
        ? resolveSmartPassTrajectories({ pelotas: balls, flechas: arrows })
        : null,
    [isPlaying, cleanCaptureMode, balls, arrows]
  );

  return (
    <div
      ref={outerRef}
      style={{ containerType: 'size' }}
      className="relative flex-1 w-full h-full min-h-0 flex items-center justify-center overflow-hidden"
    >
      <div
        ref={boardCaptureRef}
        style={
          boxSize
            ? {
                width: `${boxSize.width}px`,
                height: `${boxSize.height}px`,
                aspectRatio: `${VIEW_W} / ${VIEW_H}`,
              }
            : {
                aspectRatio: `${VIEW_W} / ${VIEW_H}`,
                width: `min(100cqw, calc(100cqh * ${VIEW_W} / ${VIEW_H}))`,
                height: `min(100cqh, calc(100cqw * ${VIEW_H} / ${VIEW_W}))`,
                maxWidth: '100%',
                maxHeight: '100%',
              }
        }
        className="relative rounded-xl overflow-hidden shadow-2xl border border-emerald-900/70 bg-emerald-950/40 shrink-0"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          preserveAspectRatio="xMidYMid meet"
          className={`tactical-svg block w-full h-full ${
            placementEquipment
              ? 'cursor-crosshair'
              : toolMode === 'mover'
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
          <PitchMarkings
            pitchMode={pitchMode}
            isPitchFlipped={isPitchFlipped}
            showThirdsZones={showThirdsZones}
          />

          {/* TACTICAL ZONES LAYER */}
          <g>
            {zones.map((zone) => {
              const isErasable = toolMode === 'borrador';
              const isMovable = toolMode === 'mover';
              const isZoneInteractive = isErasable || isMovable;
              const zFill = zone.fillColor || zone.color;
              const zStroke = zone.strokeColor || zone.color;
              const zOpacity = clampFillOpacity(zone.fillOpacity, 0.24);
              const zDash = zone.strokeStyle === 'solid' ? undefined : '7 5';
              const zoneCls = isErasable
                ? 'cursor-pointer hover:stroke-red-400 hover:fill-opacity-40'
                : isMovable
                  ? 'cursor-move'
                  : 'pointer-events-none';
              const zonePtr = isZoneInteractive ? 'all' : 'none';

              if (zone.forma === 'rect') {
                return (
                  <rect
                    key={zone.id}
                    x={normToViewX(zone.x)}
                    y={normToViewY(zone.y)}
                    width={normToViewX(clampNormSize(zone.width), 0)}
                    height={normToViewY(clampNormSize(zone.height), 0)}
                    rx="8"
                    fill={zFill}
                    fillOpacity={zOpacity}
                    stroke={zStroke}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={zDash}
                    pointerEvents={zonePtr}
                    className={zoneCls}
                    onPointerDown={(e) => startZoneMove(e, zone)}
                  />
                );
              }
              if (zone.forma === 'ellipse') {
                const w = normToViewX(clampNormSize(zone.width), 0);
                const h = normToViewY(clampNormSize(zone.height), 0);
                if (w < 1 || h < 1) return null;
                const cx = normToViewX(zone.x) + w / 2;
                const cy = normToViewY(zone.y) + h / 2;
                return (
                  <ellipse
                    key={zone.id}
                    cx={cx}
                    cy={cy}
                    rx={w / 2}
                    ry={h / 2}
                    fill={zFill}
                    fillOpacity={zOpacity}
                    stroke={zStroke}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={zDash}
                    pointerEvents={zonePtr}
                    className={zoneCls}
                    onPointerDown={(e) => startZoneMove(e, zone)}
                  />
                );
              }
              if (zone.forma === 'triangle') {
                const wNorm = clampNormSize(zone.width);
                const hNorm = clampNormSize(zone.height);
                if (wNorm < 0.5 || hNorm < 0.5) return null;
                const triPts = getTriangleVertices(zone.x, zone.y, wNorm, hNorm)
                  .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                  .join(' ');
                return (
                  <polygon
                    key={zone.id}
                    points={triPts}
                    fill={zFill}
                    fillOpacity={zOpacity}
                    stroke={zStroke}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray={zDash}
                    pointerEvents={zonePtr}
                    className={zoneCls}
                    onPointerDown={(e) => startZoneMove(e, zone)}
                  />
                );
              }
              if (!zone.points || zone.points.length < 3) {
                return null;
              }
              const ptsStr = zone.points
                .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                .join(' ');
              return (
                <polygon
                  key={zone.id}
                  points={ptsStr}
                  fill={zFill}
                  fillOpacity={zOpacity}
                  stroke={zStroke}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={zDash}
                  pointerEvents={zonePtr}
                  className={
                    isErasable
                      ? 'cursor-pointer hover:stroke-red-400'
                      : isMovable
                        ? 'cursor-move'
                        : 'pointer-events-none'
                  }
                  onPointerDown={(e) => startZoneMove(e, zone)}
                />
              );
            })}

            {/* Draft Rectangle, Ellipse or Triangle Zone */}
            {draftRect && !cleanCaptureMode && draftRect.forma === 'rect' && (
              <rect
                x={normToViewX(Math.min(draftRect.x1, draftRect.x2))}
                y={normToViewY(Math.min(draftRect.y1, draftRect.y2))}
                width={normToViewX(Math.abs(draftRect.x2 - draftRect.x1), 0)}
                height={normToViewY(Math.abs(draftRect.y2 - draftRect.y1), 0)}
                rx="8"
                fill={shapeFillColor}
                fillOpacity={shapeFillOpacity}
                stroke={shapeStrokeColor}
                strokeWidth="2.5"
                strokeDasharray={shapeStrokeStyle === 'solid' ? undefined : '6 4'}
                pointerEvents="none"
              />
            )}
            {draftRect && !cleanCaptureMode && draftRect.forma === 'ellipse' && (
              <ellipse
                cx={normToViewX((draftRect.x1 + draftRect.x2) / 2)}
                cy={normToViewY((draftRect.y1 + draftRect.y2) / 2)}
                rx={normToViewX(Math.abs(draftRect.x2 - draftRect.x1) / 2, 0)}
                ry={normToViewY(Math.abs(draftRect.y2 - draftRect.y1) / 2, 0)}
                fill={shapeFillColor}
                fillOpacity={shapeFillOpacity}
                stroke={shapeStrokeColor}
                strokeWidth="2.5"
                strokeDasharray={shapeStrokeStyle === 'solid' ? undefined : '6 4'}
                pointerEvents="none"
              />
            )}
            {draftRect && !cleanCaptureMode && draftRect.forma === 'triangle' && (
              <polygon
                points={getTriangleVertices(
                  Math.min(draftRect.x1, draftRect.x2),
                  Math.min(draftRect.y1, draftRect.y2),
                  Math.abs(draftRect.x2 - draftRect.x1),
                  Math.abs(draftRect.y2 - draftRect.y1)
                )
                  .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                  .join(' ')}
                fill={shapeFillColor}
                fillOpacity={shapeFillOpacity}
                stroke={shapeStrokeColor}
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeDasharray={shapeStrokeStyle === 'solid' ? undefined : '6 4'}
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
                  fill={shapeFillColor}
                  fillOpacity={Math.max(0.14, shapeFillOpacity * 0.75)}
                  stroke={shapeStrokeColor}
                  strokeWidth="2.5"
                  strokeDasharray={shapeStrokeStyle === 'solid' ? undefined : '6 4'}
                />
                {polyPoints.map((pt, i) => (
                  <circle
                    key={i}
                    cx={normToViewX(pt.x)}
                    cy={normToViewY(pt.y)}
                    r={i === 0 ? (polyPoints.length >= 3 ? 8.5 : 6.5) : 5}
                    fill={i === 0 ? '#facc15' : shapeStrokeColor}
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
              const rot = eq.rotation || 0;
              const eqScale = clampEquipmentScale(eq.scale);
              const isSelected =
                activeSelection?.kind === 'equipment' && activeSelection.id === eq.id;

              return (
                <g
                  key={eq.id}
                  style={{
                    transform: `translate3d(${ex}px, ${ey}px, 0) rotate(${rot}deg) scale(${eqScale})`,
                    ...equipmentTransitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'equipment', eq.id, eq.anchored)}
                  className={
                    toolMode === 'mover'
                      ? eq.anchored
                        ? 'cursor-not-allowed'
                        : 'cursor-grab active:cursor-grabbing'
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
                      {/* Sombra 3D proyectada sobre el césped para alto contraste */}
                      <rect
                        x="-29"
                        y="-14"
                        width="58"
                        height="29"
                        rx="3"
                        fill="#020617"
                        fillOpacity="0.4"
                      />
                      {/* Red trasera con opacidad controlada */}
                      <rect
                        x="-26"
                        y="-15"
                        width="52"
                        height="24"
                        rx="2"
                        fill="#ffffff"
                        fillOpacity="0.14"
                      />
                      <rect
                        x="-26"
                        y="-15"
                        width="52"
                        height="24"
                        rx="2"
                        fill="url(#goal-net)"
                        fillOpacity="0.58"
                        stroke="#cbd5e1"
                        strokeWidth="1.4"
                        strokeOpacity="0.78"
                      />
                      {/* Tirantes de profundidad 3D */}
                      <line x1="-26" y1="9" x2="-22" y2="-13" stroke="#e2e8f0" strokeWidth="1.5" strokeOpacity="0.75" />
                      <line x1="26" y1="9" x2="22" y2="-13" stroke="#e2e8f0" strokeWidth="1.5" strokeOpacity="0.75" />
                      {/* Estructura rígida blanca de 4px de alto contraste */}
                      <path
                        d="M -26 9 L -26 -15 L 26 -15 L 26 9"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Postes frontales fijos con borde oscuro de contraste */}
                      <circle cx="-26" cy="9" r="3.4" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" />
                      <circle cx="26" cy="9" r="3.4" fill="#ffffff" stroke="#0f172a" strokeWidth="1.1" />
                    </g>
                  )}

                  {eq.tipo === 'estaca' && (
                    <g>
                      {/* Sombra en el césped */}
                      <ellipse cx="0" cy="14" rx="11" ry="4" fill="#000000" fillOpacity="0.38" />
                      {/* Base / soporte de pica */}
                      <rect x="-8" y="10" width="16" height="3.5" rx="1.5" fill="#cbd5e1" stroke="#0f172a" strokeWidth="1" />
                      {/* Silueta de muñeco de barrera / estaca táctica */}
                      <path
                        d="M -7 10 L -9 -4 Q -9 -8 -4 -8 L 4 -8 Q 9 -8 9 -4 L 7 10 Z"
                        fill={eq.color || '#facc15'}
                        stroke="#0f172a"
                        strokeWidth="1.6"
                        strokeLinejoin="round"
                      />
                      {/* Cabeza del muñeco */}
                      <circle
                        cx="0"
                        cy="-13"
                        r="4.5"
                        fill={eq.color || '#facc15'}
                        stroke="#0f172a"
                        strokeWidth="1.5"
                      />
                      {/* Banda reflectante central */}
                      <line x1="-6" y1="-1" x2="6" y2="-1" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.9" />
                    </g>
                  )}

                  {eq.anchored && !cleanCaptureMode && (
                    <g transform="translate(16, -16)">
                      <circle cx="0" cy="0" r="6.5" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.5" />
                      <rect x="-2.6" y="-0.5" width="5.2" height="4" rx="0.8" fill="#f59e0b" />
                      <path d="M -1.8 -0.5 V -2.2 A 1.8 1.8 0 0 1 1.8 -2.2 V -0.5" fill="none" stroke="#f59e0b" strokeWidth="1.2" />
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
              const isMovable = toolMode === 'mover';
              const curveDef =
                arrow.tipo === 'curva_flecha'
                  ? computeDefaultCurveControlPoint(arrow.x1, arrow.y1, arrow.x2, arrow.y2)
                  : null;
              const hitCx = normToViewX(
                typeof arrow.cx === 'number' ? arrow.cx : (curveDef?.cx ?? 50)
              );
              const hitCy = normToViewY(
                typeof arrow.cy === 'number' ? arrow.cy : (curveDef?.cy ?? 50)
              );

              return (
                <g
                  key={arrow.id}
                  className={
                    isErasable
                      ? 'cursor-pointer'
                      : isMovable
                        ? 'cursor-move'
                        : 'pointer-events-none'
                  }
                  onPointerDown={(e) => startArrowMove(e, arrow)}
                >
                  {arrow.tipo === 'curva_flecha' ? (
                    <path
                      d={`M ${x1} ${y1} Q ${hitCx} ${hitCy} ${x2} ${y2}`}
                      fill="none"
                      stroke="transparent"
                      strokeWidth="22"
                    />
                  ) : (
                    <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth="22" />
                  )}
                  {renderExactArrow(
                    arrow.x1,
                    arrow.y1,
                    arrow.x2,
                    arrow.y2,
                    arrow.tipo,
                    arrow.color,
                    1,
                    arrow.cx,
                    arrow.cy
                  )}
                </g>
              );
            })}

            {draftArrow && !cleanCaptureMode && isStrokeTool(toolMode) && (
              <g pointerEvents="none">
                {renderExactArrow(
                  draftArrow.x1,
                  draftArrow.y1,
                  draftArrow.x2,
                  draftArrow.y2,
                  toolMode,
                  drawColor,
                  0.85,
                  draftArrow.cx,
                  draftArrow.cy
                )}
              </g>
            )}
          </g>

          {/* PLAYERS LAYER */}
          <g>
            {players.map((player) => {
              const px = normToViewX(player.x);
              const py = normToViewY(player.y);
              const { fill: fillColor, text: textColor } = resolvePlayerColors(
                player,
                teamAppearance
              );
              const playerBadge =
                player.equipo === 'neutral'
                  ? player.sigla || `C${player.dorsal}`
                  : String(player.dorsal);
              const isSelected =
                activeSelection?.kind === 'player' && activeSelection.id === player.id;
              const displayName = getDisplayPlayerName(player.nombre);
              const pillW = computePlayerLabelWidth(displayName, 1);
              const photoUrl =
                player.rolEntidad !== 'staff'
                  ? playerPhotos?.[player.id] || player.fotoDataUrl
                  : undefined;
              const avatarClipId = `pitch-avatar-${player.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

              return (
                <g
                  key={player.id}
                  style={{
                    transform: `translate3d(${px}px, ${py}px, 0)`,
                    ...playerTransitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'player', player.id, player.anchored)}
                  className={
                    toolMode === 'mover'
                      ? player.anchored
                        ? 'cursor-not-allowed'
                        : 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  {player.rolEntidad === 'staff' ? (
                    <>
                      <rect x="-17" y="-14" width="34" height="34" rx="8" fill="#000000" fillOpacity="0.4" />
                      {isSelected && (
                        <rect
                          x="-22"
                          y="-22"
                          width="44"
                          height="44"
                          rx="11"
                          fill="none"
                          stroke="#facc15"
                          strokeWidth="2.5"
                          strokeDasharray="4 3"
                        />
                      )}
                      <rect
                        x="-17"
                        y="-17"
                        width="34"
                        height="34"
                        rx="8"
                        fill="#0f172a"
                        stroke={fillColor}
                        strokeWidth="3"
                      />
                      <rect x="-11" y="-17" width="22" height="4" rx="2" fill="#f59e0b" />
                      <text
                        x="0"
                        y="2"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#fde68a"
                        fontSize="11.5"
                        fontWeight="900"
                        fontFamily="system-ui, -apple-system, sans-serif"
                      >
                        {player.sigla || player.posicion || 'DT'}
                      </text>
                    </>
                  ) : (
                    <>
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

                      {photoUrl ? (
                        <>
                          <defs>
                            <clipPath id={avatarClipId}>
                              <circle cx="0" cy="0" r="16.5" />
                            </clipPath>
                          </defs>
                          <circle cx="0" cy="0" r="17" fill="#0f172a" />
                          <image
                            href={photoUrl}
                            x="-16.5"
                            y="-16.5"
                            width="33"
                            height="33"
                            preserveAspectRatio="xMidYMid slice"
                            clipPath={`url(#${avatarClipId})`}
                          />
                          <circle
                            cx="0"
                            cy="0"
                            r="17.5"
                            fill="none"
                            stroke={fillColor}
                            strokeWidth="3.2"
                          />
                          <circle
                            cx="0"
                            cy="0"
                            r="19"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="1.2"
                            strokeOpacity="0.92"
                          />
                          <g transform="translate(13, 12)">
                            <circle
                              cx="0"
                              cy="0"
                              r="7.5"
                              fill={fillColor}
                              stroke="#ffffff"
                              strokeWidth="1.4"
                            />
                            <text
                              x="0"
                              y="0.5"
                              textAnchor="middle"
                              dominantBaseline="central"
                              fill={textColor}
                              fontSize="8.8"
                              fontWeight="900"
                              fontFamily="system-ui, -apple-system, sans-serif"
                            >
                              {player.dorsal}
                            </text>
                          </g>
                        </>
                      ) : (
                        <>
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
                            fontSize={playerBadge.length > 2 ? '11.5' : '14'}
                            fontWeight="800"
                            fontFamily="system-ui, -apple-system, sans-serif"
                          >
                            {playerBadge}
                          </text>
                        </>
                      )}
                    </>
                  )}

                  {player.anchored && !cleanCaptureMode && (
                    <g transform="translate(14, -14)">
                      <circle cx="0" cy="0" r="6.5" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.5" />
                      <rect x="-2.6" y="-0.5" width="5.2" height="4" rx="0.8" fill="#f59e0b" />
                      <path d="M -1.8 -0.5 V -2.2 A 1.8 1.8 0 0 1 1.8 -2.2 V -0.5" fill="none" stroke="#f59e0b" strokeWidth="1.2" />
                    </g>
                  )}

                  {showPlayerNames && displayName && (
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
            {!isPlaying &&
              !cleanCaptureMode &&
              balls.map((ball) => {
                if (ball.trajectory !== 'aereo') return null;
                const nextBall = nextFrameBalls?.find((nb) => nb.id === ball.id);
                const smartDest = smartPassDestinations?.get(ball.id);
                const destXNorm =
                  nextBall && Math.hypot(nextBall.x - ball.x, nextBall.y - ball.y) > 1.5
                    ? nextBall.x
                    : smartDest?.endX;
                const destYNorm =
                  nextBall && Math.hypot(nextBall.x - ball.x, nextBall.y - ball.y) > 1.5
                    ? nextBall.y
                    : smartDest?.endY;

                if (destXNorm === undefined || destYNorm === undefined) return null;
                const dist = Math.hypot(destXNorm - ball.x, destYNorm - ball.y);
                if (dist <= 1.5) return null;

                const ballVisOff = computeBallVisualOffsetPx(ball, players, arrows);
                const sx1 = normToViewX(ball.x) + ballVisOff.dxPx;
                const sy1 = normToViewY(ball.y) + ballVisOff.dyPx;
                const sx2 = normToViewX(destXNorm);
                const sy2 = normToViewY(destYNorm);
                const liftPx = Math.min(72, Math.max(24, dist * 1.1));
                const midX = (sx1 + sx2) / 2;
                const midY = (sy1 + sy2) / 2 - liftPx;

                return (
                  <g key={`aerial-preview-${ball.id}`} pointerEvents="none">
                    <path
                      d={`M ${sx1} ${sy1} Q ${midX} ${midY} ${sx2} ${sy2}`}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2.4"
                      strokeDasharray="6 5"
                      strokeOpacity="0.88"
                    />
                    <circle
                      cx={sx2}
                      cy={sy2}
                      r="5"
                      fill="#38bdf8"
                      fillOpacity="0.32"
                      stroke="#38bdf8"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}

            {balls.map((ball) => {
              const isDraggingThisBall = dragging?.kind === 'ball' && dragging.id === ball.id;
              const ballOffset = isDraggingThisBall
                ? { dxPx: 0, dyPx: 0 }
                : computeBallVisualOffsetPx(ball, players, arrows);
              const bx = normToViewX(ball.x) + ballOffset.dxPx;
              const by = normToViewY(ball.y) + ballOffset.dyPx;
              const isSelected =
                activeSelection?.kind === 'ball' && activeSelection.id === ball.id;
              const prevBall = prevFrameBalls?.find((pb) => pb.id === ball.id);
              const movedFromPrev =
                prevBall !== undefined &&
                Math.hypot(ball.x - prevBall.x, ball.y - prevBall.y) > 1;
              const isAerialTransition =
                isPlaying &&
                !cleanCaptureMode &&
                movedFromPrev &&
                (prevBall?.trajectory === 'aereo' ||
                  (isFinalFrame && ball.trajectory === 'aereo'));

              return (
                <g
                  key={ball.id}
                  style={{
                    transform: `translate3d(${bx}px, ${by}px, 0)`,
                    ...ballTransitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'ball', ball.id, ball.anchored)}
                  className={
                    toolMode === 'mover'
                      ? ball.anchored
                        ? 'cursor-not-allowed'
                        : 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  <circle cx="0" cy="0" r="20" fill="transparent" />
                  <circle
                    key={isAerialTransition ? `sh-${activeFrameId}-${ball.id}` : 'sh-static'}
                    cx="0"
                    cy="2.5"
                    r="11.5"
                    fill="#000000"
                    fillOpacity="0.38"
                    className={isAerialTransition ? 'animate-ball-aerial-shadow' : undefined}
                    style={
                      isAerialTransition
                        ? {
                            animation: `ball-aerial-shadow ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                          }
                        : undefined
                    }
                  />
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
                  <g
                    key={isAerialTransition ? `arc-${activeFrameId}-${ball.id}` : 'arc-static'}
                    className={isAerialTransition ? 'animate-ball-aerial-arc' : undefined}
                    style={
                      isAerialTransition
                        ? {
                            animation: `ball-aerial-arc ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`,
                          }
                        : undefined
                    }
                  >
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
                  {ball.trajectory === 'aereo' && !cleanCaptureMode && !isPlaying && (
                    <g transform="translate(-10, -10)">
                      <circle cx="0" cy="0" r="5.5" fill="#0369a1" stroke="#38bdf8" strokeWidth="1.2" />
                      <path
                        d="M -2.6 1.2 Q 0 -2.6 2.6 1.2"
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                      />
                    </g>
                  )}
                  {ball.anchored && !cleanCaptureMode && (
                    <g transform="translate(10, -10)">
                      <circle cx="0" cy="0" r="5.5" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.3" />
                      <rect x="-2.1" y="-0.4" width="4.2" height="3.2" rx="0.6" fill="#f59e0b" />
                      <path d="M -1.4 -0.4 V -1.8 A 1.4 1.4 0 0 1 1.4 -1.8 V -0.4" fill="none" stroke="#f59e0b" strokeWidth="1" />
                    </g>
                  )}
                </g>
              );
            })}
          </g>
          {/* TEXT ANNOTATIONS LAYER (Directive 12) */}
          <g>
            {texts.map((item) => {
              const tx = normToViewX(item.x);
              const ty = normToViewY(item.y);
              const fontSize = clampTextFontSize(item.fontSize, 14);
              const estW = Math.max(44, item.text.length * (fontSize * 0.62) + 20);
              const boxH = fontSize + 10;
              const isSelected =
                activeSelection?.kind === 'text' && activeSelection.id === item.id;

              return (
                <g
                  key={item.id}
                  style={{
                    transform: `translate3d(${tx}px, ${ty}px, 0)`,
                    ...equipmentTransitionStyle,
                  }}
                  onPointerDown={(e) => startEntityDrag(e, 'text', item.id, item.anchored)}
                  className={
                    toolMode === 'mover'
                      ? item.anchored
                        ? 'cursor-not-allowed'
                        : 'cursor-grab active:cursor-grabbing'
                      : toolMode === 'borrador'
                        ? 'cursor-pointer'
                        : 'pointer-events-none'
                  }
                >
                  <rect
                    x={-estW / 2}
                    y={-boxH / 2}
                    width={estW}
                    height={boxH}
                    rx="6"
                    fill={item.backgroundColor || 'rgba(2, 6, 23, 0.82)'}
                    stroke={isSelected ? '#38bdf8' : 'rgba(255, 255, 255, 0.28)'}
                    strokeWidth={isSelected ? '2' : '1.1'}
                    strokeDasharray={isSelected ? '4 2' : undefined}
                  />
                  <text
                    x="0"
                    y="0.5"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={item.color || '#ffffff'}
                    fontSize={fontSize}
                    fontWeight="700"
                    fontFamily="system-ui, -apple-system, sans-serif"
                  >
                    {item.text}
                  </text>
                  {item.anchored && !cleanCaptureMode && (
                    <g transform={`translate(${estW / 2}, ${-boxH / 2})`}>
                      <circle cx="0" cy="0" r="5.5" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.3" />
                      <rect x="-2" y="-0.4" width="4" height="3" rx="0.6" fill="#f59e0b" />
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* SELECTION OUTLINE & RESIZE HANDLES LAYER (Mover mode) */}
          {toolMode === 'mover' && !isPlaying && !cleanCaptureMode && selectedZone && (
            <g>
              {selectedZone.forma === 'polygon' &&
              selectedZone.points &&
              selectedZone.points.length >= 3 ? (
                <>
                  <polygon
                    points={selectedZone.points
                      .map((p) => `${normToViewX(p.x)},${normToViewY(p.y)}`)
                      .join(' ')}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.2"
                    strokeDasharray="5 3"
                    pointerEvents="none"
                  />
                  {selectedZone.points.map((pt, idx) => (
                    <g
                      key={`poly-handle-${idx}`}
                      transform={`translate(${normToViewX(pt.x)}, ${normToViewY(pt.y)})`}
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => startPolygonVertexDrag(e, selectedZone, idx)}
                    >
                      <circle cx="0" cy="0" r="20" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r="6.5"
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth="2.2"
                      />
                    </g>
                  ))}
                </>
              ) : (
                (() => {
                  const zx = normToViewX(selectedZone.x);
                  const zy = normToViewY(selectedZone.y);
                  const zw = normToViewX(clampNormSize(selectedZone.width), 0);
                  const zh = normToViewY(clampNormSize(selectedZone.height), 0);
                  const corners: Array<{
                    key: BoxResizeHandle;
                    cx: number;
                    cy: number;
                    cursor: string;
                  }> = [
                    { key: 'nw', cx: zx, cy: zy, cursor: 'cursor-nwse-resize' },
                    { key: 'ne', cx: zx + zw, cy: zy, cursor: 'cursor-nesw-resize' },
                    { key: 'se', cx: zx + zw, cy: zy + zh, cursor: 'cursor-nwse-resize' },
                    { key: 'sw', cx: zx, cy: zy + zh, cursor: 'cursor-nesw-resize' },
                  ];
                  return (
                    <>
                      <rect
                        x={zx}
                        y={zy}
                        width={zw}
                        height={zh}
                        rx="4"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="2"
                        strokeDasharray="5 3"
                        pointerEvents="none"
                      />
                      {corners.map((c) => (
                        <g
                          key={`zone-handle-${c.key}`}
                          transform={`translate(${c.cx}, ${c.cy})`}
                          className={c.cursor}
                          onPointerDown={(e) => startZoneResize(e, selectedZone, c.key)}
                        >
                          <circle cx="0" cy="0" r="20" fill="transparent" />
                          <circle
                            cx="0"
                            cy="0"
                            r="6.5"
                            fill="#ffffff"
                            stroke="#0284c7"
                            strokeWidth="2.2"
                          />
                        </g>
                      ))}
                    </>
                  );
                })()
              )}
            </g>
          )}

          {toolMode === 'mover' && !isPlaying && !cleanCaptureMode && selectedArrow && (
            <g>
              {(() => {
                const ax1 = normToViewX(selectedArrow.x1);
                const ay1 = normToViewY(selectedArrow.y1);
                const ax2 = normToViewX(selectedArrow.x2);
                const ay2 = normToViewY(selectedArrow.y2);
                const isCurve = selectedArrow.tipo === 'curva_flecha';
                const defCtrl = isCurve
                  ? computeDefaultCurveControlPoint(
                      selectedArrow.x1,
                      selectedArrow.y1,
                      selectedArrow.x2,
                      selectedArrow.y2
                    )
                  : null;
                const acx = normToViewX(
                  typeof selectedArrow.cx === 'number' && Number.isFinite(selectedArrow.cx)
                    ? selectedArrow.cx
                    : (defCtrl?.cx ?? 50)
                );
                const acy = normToViewY(
                  typeof selectedArrow.cy === 'number' && Number.isFinite(selectedArrow.cy)
                    ? selectedArrow.cy
                    : (defCtrl?.cy ?? 50)
                );

                return (
                  <>
                    {isCurve ? (
                      <>
                        <path
                          d={`M ${ax1} ${ay1} Q ${acx} ${acy} ${ax2} ${ay2}`}
                          fill="none"
                          stroke="#38bdf8"
                          strokeOpacity="0.55"
                          strokeWidth="7"
                          strokeDasharray="5 4"
                          pointerEvents="none"
                        />
                        <line
                          x1={ax1}
                          y1={ay1}
                          x2={acx}
                          y2={acy}
                          stroke="#facc15"
                          strokeOpacity="0.55"
                          strokeWidth="1.4"
                          strokeDasharray="4 4"
                          pointerEvents="none"
                        />
                        <line
                          x1={acx}
                          y1={acy}
                          x2={ax2}
                          y2={ay2}
                          stroke="#facc15"
                          strokeOpacity="0.55"
                          strokeWidth="1.4"
                          strokeDasharray="4 4"
                          pointerEvents="none"
                        />
                        <g
                          transform={`translate(${acx}, ${acy})`}
                          className="cursor-grab active:cursor-grabbing"
                          onPointerDown={(e) =>
                            startArrowHandleDrag(e, selectedArrow, 'control')
                          }
                        >
                          <circle cx="0" cy="0" r="20" fill="transparent" />
                          <circle
                            cx="0"
                            cy="0"
                            r="6.5"
                            fill="#facc15"
                            stroke="#0f172a"
                            strokeWidth="2"
                          />
                        </g>
                      </>
                    ) : (
                      <line
                        x1={ax1}
                        y1={ay1}
                        x2={ax2}
                        y2={ay2}
                        stroke="#38bdf8"
                        strokeOpacity="0.5"
                        strokeWidth="7"
                        strokeDasharray="5 4"
                        pointerEvents="none"
                      />
                    )}
                    <g
                      transform={`translate(${ax1}, ${ay1})`}
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startArrowHandleDrag(e, selectedArrow, 'start')
                      }
                    >
                      <circle cx="0" cy="0" r="20" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r="6.5"
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth="2.2"
                      />
                    </g>
                    <g
                      transform={`translate(${ax2}, ${ay2})`}
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startArrowHandleDrag(e, selectedArrow, 'end')
                      }
                    >
                      <circle cx="0" cy="0" r="20" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r="6.5"
                        fill="#ffffff"
                        stroke="#0284c7"
                        strokeWidth="2.2"
                      />
                    </g>
                  </>
                );
              })()}
            </g>
          )}
        </svg>

        {/* Inline Free-Text Input Overlay (Directive 12) */}
        {draftText && !cleanCaptureMode && (
          <div
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 bg-slate-950/95 border border-emerald-500/80 rounded-xl px-2 py-1 shadow-2xl"
            style={{ left: `${draftText.x}%`, top: `${draftText.y}%` }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              autoFocus
              maxLength={80}
              value={draftText.value}
              onChange={(e) =>
                setDraftText((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitDraftText();
                } else if (e.key === 'Escape') {
                  setDraftText(null);
                }
              }}
              placeholder="Anotación táctica..."
              className="w-40 bg-transparent text-xs text-white focus:outline-none font-semibold"
            />
            <button
              type="button"
              onClick={commitDraftText}
              className="px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => setDraftText(null)}
              className="px-1.5 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
            >
              ✕
            </button>
          </div>
        )}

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
              onClick={() => {
                lastPolyTapRef.current = null;
                setPolyPoints([]);
              }}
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
