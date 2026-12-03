import React, { useRef } from 'react';
import {
  MousePointer2,
  ArrowUpRight,
  MoveUpRight,
  SquareDashed,
  Circle,
  Type,
  Eraser,
  Undo2,
  Trash2,
  Users,
  LayoutGrid,
  Pentagon,
  Square,
} from 'lucide-react';
import { EquipmentType, ToolMode, ZoneShapeMode } from '../types/tactical';

interface LeftToolbarProps {
  toolMode: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  zoneShape: ZoneShapeMode;
  onSelectZoneShape: (shape: ZoneShapeMode) => void;
  drawColor: string;
  onSelectColor: (color: string) => void;
  shapeFillColor: string;
  onSelectShapeFillColor: (color: string) => void;
  shapeStrokeColor: string;
  onSelectShapeStrokeColor: (color: string) => void;
  shapeFillOpacity: number;
  onChangeShapeFillOpacity: (opacity: number) => void;
  onUndoDrawing: () => void;
  onClearDrawings: () => void;
  onStartDragEquipment: (type: EquipmentType, clientX: number, clientY: number) => void;
  onTapEquipment: (type: EquipmentType) => void;
  onOpenSquadModal: () => void;
  onOpenFormationsModal: () => void;
}

const DRAW_COLORS = [
  { hex: '#ffffff', label: 'Blanco' },
  { hex: '#facc15', label: 'Amarillo' },
  { hex: '#38bdf8', label: 'Celeste' },
  { hex: '#f97316', label: 'Naranja' },
  { hex: '#ef4444', label: 'Rojo' },
  { hex: '#4ade80', label: 'Verde' },
];

const EQUIPMENT_ITEMS: Array<{
  type: EquipmentType;
  label: string;
  renderIcon: () => React.ReactNode;
}> = [
  {
    type: 'pelota',
    label: 'Pelota',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <circle cx="14" cy="14" r="10" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
        <polygon points="14,9 18.5,12.2 16.8,17.4 11.2,17.4 9.5,12.2" fill="#0f172a" />
      </svg>
    ),
  },
  {
    type: 'cono',
    label: 'Cono',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <ellipse cx="14" cy="22" rx="9" ry="3" fill="#f97316" stroke="#ffffff" strokeWidth="1" />
        <polygon points="8,21 12.5,5 15.5,5 20,21" fill="#f97316" />
        <polygon points="10.8,14 12,10 16,10 17.2,14" fill="#ffffff" />
      </svg>
    ),
  },
  {
    type: 'plato',
    label: 'Plato',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <ellipse cx="14" cy="15" rx="10" ry="5" fill="#facc15" stroke="#ffffff" strokeWidth="1.2" />
        <ellipse cx="14" cy="13.5" rx="3.5" ry="1.8" fill="#0f172a" fillOpacity="0.5" />
      </svg>
    ),
  },
  {
    type: 'valla',
    label: 'Valla',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <line x1="5" y1="21" x2="8" y2="9" stroke="#e2e8f0" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="23" y1="21" x2="20" y2="9" stroke="#e2e8f0" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="7" y1="9" x2="21" y2="9" stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    type: 'escalera',
    label: 'Escalera',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <line x1="3" y1="9" x2="25" y2="9" stroke="#facc15" strokeWidth="2" />
        <line x1="3" y1="19" x2="25" y2="19" stroke="#facc15" strokeWidth="2" />
        {[6, 11.5, 16.5, 22].map((x) => (
          <line key={x} x1={x} y1="9" x2={x} y2="19" stroke="#ffffff" strokeWidth="2" />
        ))}
      </svg>
    ),
  },
  {
    type: 'arco',
    label: 'Arco',
    renderIcon: () => (
      <svg viewBox="0 0 28 28" className="w-6 h-6">
        <rect
          x="4"
          y="7"
          width="20"
          height="14"
          rx="1.5"
          fill="rgba(255,255,255,0.12)"
          stroke="#ffffff"
          strokeWidth="2.4"
        />
        <line x1="10" y1="7" x2="10" y2="21" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <line x1="18" y1="7" x2="18" y2="21" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
        <line x1="4" y1="14" x2="24" y2="14" stroke="#cbd5e1" strokeWidth="0.8" strokeOpacity="0.6" />
      </svg>
    ),
  },
];

const LeftToolbarInner: React.FC<LeftToolbarProps> = ({
  toolMode,
  onSelectTool,
  zoneShape,
  onSelectZoneShape,
  drawColor,
  onSelectColor,
  shapeFillColor,
  onSelectShapeFillColor,
  shapeStrokeColor,
  onSelectShapeStrokeColor,
  shapeFillOpacity,
  onChangeShapeFillOpacity,
  onUndoDrawing,
  onClearDrawings,
  onStartDragEquipment,
  onTapEquipment,
  onOpenSquadModal,
  onOpenFormationsModal,
}) => {
  const dragRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const handleEqPointerDown = (e: React.PointerEvent, type: EquipmentType) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragRef.current = { x: e.clientX, y: e.clientY, moved: false };

    const handleMove = (mv: PointerEvent) => {
      if (!dragRef.current) return;
      const dist = Math.hypot(mv.clientX - dragRef.current.x, mv.clientY - dragRef.current.y);
      if (dist > 6 && !dragRef.current.moved) {
        dragRef.current.moved = true;
        onStartDragEquipment(type, mv.clientX, mv.clientY);
        cleanup();
      }
    };

    const handleUp = () => {
      if (dragRef.current && !dragRef.current.moved) {
        onTapEquipment(type);
      }
      cleanup();
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      dragRef.current = null;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const tools: Array<{
    id: ToolMode;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }> = [
    { id: 'mover', label: 'Mover / Seleccionar', shortLabel: 'Mover', icon: <MousePointer2 className="w-5 h-5" /> },
    { id: 'pase', label: 'Flecha de Pase', shortLabel: 'Pase', icon: <ArrowUpRight className="w-5 h-5" /> },
    { id: 'movimiento', label: 'Flecha Movimiento / Desmarque', shortLabel: 'Desmarq.', icon: <MoveUpRight className="w-5 h-5 stroke-[2.2]" /> },
    { id: 'zona', label: 'Zona / Polígono', shortLabel: 'Zona', icon: <SquareDashed className="w-5 h-5" /> },
    { id: 'rectangulo', label: 'Rectángulo Configurable', shortLabel: 'Rect.', icon: <Square className="w-5 h-5" /> },
    { id: 'elipse', label: 'Elipse / Círculo Configurable', shortLabel: 'Elipse', icon: <Circle className="w-5 h-5" /> },
    { id: 'texto', label: 'Texto Libre en Campo', shortLabel: 'Texto', icon: <Type className="w-5 h-5" /> },
    { id: 'borrador', label: 'Borrador', shortLabel: 'Borrar', icon: <Eraser className="w-5 h-5" /> },
  ];

  return (
    <aside className="shrink-0 w-[64px] sm:w-[76px] bg-slate-900 border-r border-slate-800 flex flex-col items-center py-2 px-1.5 gap-2 overflow-y-auto custom-scrollbar z-20">
      {/* Exclusive Tool Selector */}
      <div className="flex flex-col items-center gap-1.5 w-full">
        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
          Modo
        </span>
        {tools.map((t) => {
          const active = toolMode === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTool(t.id)}
              title={t.label}
              className={`min-w-[44px] min-h-[44px] w-full rounded-xl flex flex-col items-center justify-center gap-0.5 px-1 transition-all border ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-400 shadow-lg shadow-emerald-950/60'
                  : 'bg-slate-800/80 text-slate-300 border-slate-700/80 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {t.icon}
              <span className="text-[9px] font-semibold leading-none">{t.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* Zone Shape Sub-toggle */}
      {toolMode === 'zona' && (
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800 w-full justify-center">
          <button
            type="button"
            onClick={() => onSelectZoneShape('rect')}
            title="Zona Rectangular"
            className={`p-1.5 rounded-md ${
              zoneShape === 'rect' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSelectZoneShape('polygon')}
            title="Zona Poligonal"
            className={`p-1.5 rounded-md ${
              zoneShape === 'polygon' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Pentagon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Configurable Shape Style Controls (Fill, Stroke, Opacity) for Rect / Ellipse / Zone */}
      {(toolMode === 'rectangulo' || toolMode === 'elipse' || toolMode === 'zona') && (
        <div className="w-full bg-slate-950 border border-slate-800 rounded-xl p-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <label className="text-[9px] font-bold text-slate-400" title="Color de relleno">
              Rell.
            </label>
            <input
              type="color"
              value={shapeFillColor}
              onChange={(e) => onSelectShapeFillColor(e.target.value)}
              title="Color de relleno"
              className="w-6 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
            />
          </div>
          <div className="flex items-center justify-between gap-1">
            <label className="text-[9px] font-bold text-slate-400" title="Color de trazo">
              Trazo
            </label>
            <input
              type="color"
              value={shapeStrokeColor}
              onChange={(e) => onSelectShapeStrokeColor(e.target.value)}
              title="Color de trazo"
              className="w-6 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
            />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[9px] text-slate-400 font-semibold">
              <span>Opac.</span>
              <span className="text-emerald-300 font-mono">{Math.round(shapeFillOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={shapeFillOpacity}
              onChange={(e) => onChangeShapeFillOpacity(parseFloat(e.target.value))}
              title="Opacidad de relleno"
              className="w-full accent-emerald-500 h-1.5 cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Color Swatches */}
      <div className="grid grid-cols-3 gap-1.5 py-1 border-y border-slate-800 w-full place-items-center">
        {DRAW_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            onClick={() => onSelectColor(c.hex)}
            title={c.label}
            className={`w-5 h-5 rounded-full border-2 transition-transform ${
              drawColor === c.hex ? 'border-white scale-115 ring-2 ring-emerald-400/50' : 'border-slate-700'
            }`}
            style={{ backgroundColor: c.hex }}
          />
        ))}
      </div>

      {/* Undo / Clear Drawings */}
      <div className="flex gap-1 w-full">
        <button
          type="button"
          onClick={onUndoDrawing}
          title="Deshacer último trazo"
          className="flex-1 min-h-[44px] rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 flex items-center justify-center"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onClearDrawings}
          title="Limpiar trazos"
          className="flex-1 min-h-[44px] rounded-xl bg-slate-800/80 hover:bg-red-900/60 border border-slate-700 text-slate-300 hover:text-red-300 flex items-center justify-center"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Training Equipment Palette */}
      <div className="flex flex-col items-center gap-1.5 w-full pt-1 border-t border-slate-800">
        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
          Material
        </span>
        <div className="grid grid-cols-1 gap-1.5 w-full">
          {EQUIPMENT_ITEMS.map((item) => (
            <button
              key={item.type}
              type="button"
              onPointerDown={(e) => handleEqPointerDown(e, item.type)}
              title={`${item.label}: arrastra a la cancha o toca para agregar`}
              className="min-w-[44px] min-h-[44px] w-full rounded-xl bg-slate-800/75 hover:bg-slate-800 border border-slate-700/80 hover:border-slate-500 flex flex-col items-center justify-center gap-0.5 touch-none transition-colors"
            >
              {item.renderIcon()}
              <span className="text-[9px] font-medium text-slate-300 leading-none">
                {item.label}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Squad & Systems Management */}
      <div className="flex flex-col items-center gap-1.5 w-full pt-1 border-t border-slate-800 mt-auto">
        <button
          type="button"
          onClick={onOpenFormationsModal}
          title="Sistemas Tácticos y Creador Libre"
          className="min-w-[44px] min-h-[44px] w-full rounded-xl bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-300 flex flex-col items-center justify-center gap-0.5 px-1"
        >
          <LayoutGrid className="w-5 h-5" />
          <span className="text-[9px] font-semibold leading-none">Sistemas</span>
        </button>

        <button
          type="button"
          onClick={onOpenSquadModal}
          title="Gestión de Plantel"
          className="min-w-[44px] min-h-[44px] w-full rounded-xl bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 flex flex-col items-center justify-center gap-0.5 px-1"
        >
          <Users className="w-5 h-5" />
          <span className="text-[9px] font-semibold leading-none">Plantel</span>
        </button>
      </div>
    </aside>
  );
};

export const LeftToolbar = React.memo(LeftToolbarInner);
LeftToolbar.displayName = 'LeftToolbar';
