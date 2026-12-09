import React, { useState } from 'react';
import {
  MousePointer2,
  ArrowUpRight,
  MoveUpRight,
  Minus,
  MoreHorizontal,
  Spline,
  Activity,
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
  Triangle,
  PanelLeftOpen,
  PanelLeftClose,
} from 'lucide-react';
import {
  EquipmentType,
  ToolMode,
  ZoneShapeMode,
  ZoneStrokeStyle,
} from '../types/tactical';
import { EquipmentSelectorPopover } from './EquipmentSelectorPopover';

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
  shapeStrokeStyle: ZoneStrokeStyle;
  onSelectShapeStrokeStyle: (style: ZoneStrokeStyle) => void;
  activePlacementType: EquipmentType | null;
  onSelectEquipmentForPlacement: (type: EquipmentType) => void;
  onAddEquipmentToCenter: (type: EquipmentType) => void;
  onUndoDrawing: () => void;
  onClearDrawings: () => void;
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

const TOOLS_SIDEBAR_STORAGE_KEY = 'pizarra_tactica_tools_sidebar_open_v1';
const MOBILE_BREAKPOINT_PX = 768;
const DESKTOP_BREAKPOINT_PX = 1280;

function getInitialToolsOpen(): boolean {
  if (typeof window === 'undefined') return true;
  const width = window.innerWidth;
  if (width < MOBILE_BREAKPOINT_PX) return false;
  try {
    const saved = window.localStorage.getItem(TOOLS_SIDEBAR_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage access errors (private browsing / restricted storage)
  }
  return width >= DESKTOP_BREAKPOINT_PX;
}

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
  shapeStrokeStyle,
  onSelectShapeStrokeStyle,
  activePlacementType,
  onSelectEquipmentForPlacement,
  onAddEquipmentToCenter,
  onUndoDrawing,
  onClearDrawings,
  onOpenSquadModal,
  onOpenFormationsModal,
}) => {
  const [isToolsOpen, setIsToolsOpen] = useState<boolean>(getInitialToolsOpen);

  const handleSetToolsOpen = (nextOpen: boolean) => {
    setIsToolsOpen(nextOpen);
    if (typeof window !== 'undefined' && window.innerWidth >= MOBILE_BREAKPOINT_PX) {
      try {
        window.localStorage.setItem(TOOLS_SIDEBAR_STORAGE_KEY, String(nextOpen));
      } catch {
        // Ignore storage write errors
      }
    }
  };

  const closeOnlyOnMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT_PX) {
      setIsToolsOpen(false);
    }
  };

  const tools: Array<{
    id: ToolMode;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }> = [
    { id: 'mover', label: 'Mover / Seleccionar', shortLabel: 'Mover', icon: <MousePointer2 className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'pase', label: 'Flecha de Pase', shortLabel: 'Pase', icon: <ArrowUpRight className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'movimiento', label: 'Flecha Movimiento / Desmarque', shortLabel: 'Desmarq.', icon: <MoveUpRight className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5 stroke-[2.2]" /> },
    { id: 'curva_flecha', label: 'Curva con Flecha', shortLabel: 'Curva', icon: <Spline className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'zigzag', label: 'Zig-Zag (Conducción)', shortLabel: 'Zig-Zag', icon: <Activity className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'linea_continua', label: 'Línea Continua', shortLabel: 'Línea', icon: <Minus className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5 stroke-[2.5]" /> },
    { id: 'linea_discontinua', label: 'Línea Discontinua', shortLabel: 'Punteada', icon: <MoreHorizontal className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5 stroke-[2.5]" /> },
    { id: 'zona', label: 'Zona / Polígono', shortLabel: 'Zona', icon: <SquareDashed className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'rectangulo', label: 'Rectángulo Configurable', shortLabel: 'Rect.', icon: <Square className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'elipse', label: 'Elipse / Círculo Configurable', shortLabel: 'Elipse', icon: <Circle className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'triangulo', label: 'Triángulo Configurable', shortLabel: 'Triáng.', icon: <Triangle className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'texto', label: 'Texto Libre en Campo', shortLabel: 'Texto', icon: <Type className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
    { id: 'borrador', label: 'Borrador', shortLabel: 'Borrar', icon: <Eraser className="w-4 h-4 md:w-5 md:h-5 lg:w-3.5 lg:h-3.5" /> },
  ];

  return (
    <>
      {!isToolsOpen && (
        <button
          type="button"
          onClick={() => handleSetToolsOpen(true)}
          aria-label="Abrir barra de herramientas tácticas"
          aria-expanded={false}
          title="Mostrar herramientas tácticas"
          className="absolute left-1.5 top-11 md:left-2.5 md:top-[52px] z-30 min-w-[44px] min-h-[40px] md:min-w-[48px] md:min-h-[44px] px-2 py-1.5 rounded-xl bg-slate-900/95 hover:bg-slate-800 border border-emerald-500/60 text-emerald-300 hover:text-emerald-200 shadow-2xl flex flex-col items-center justify-center gap-0.5 transition-colors touch-manipulation"
        >
          <PanelLeftOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="text-[9px] md:text-[10px] font-extrabold leading-none">Herram.</span>
        </button>
      )}

      {isToolsOpen && (
        <aside
          aria-label="Barra de herramientas tácticas"
          className="flex absolute inset-y-0 left-0 z-30 w-[58px] shadow-2xl shadow-black/80 md:static md:w-[72px] xl:w-[76px] md:shadow-none shrink-0 h-full max-h-full min-h-0 bg-slate-900 border-r border-slate-800 flex-col items-center py-1.5 md:py-2 lg:py-1 px-1 md:px-1.5 gap-1 md:gap-1.5 lg:gap-1 overflow-y-auto overflow-x-hidden custom-scrollbar"
        >
          <button
            type="button"
            onClick={() => handleSetToolsOpen(false)}
            aria-label="Ocultar barra de herramientas tácticas"
            aria-expanded={true}
            title="Ocultar barra de herramientas"
            className="w-full min-h-[34px] lg:min-h-[28px] lg:py-1 rounded-xl lg:rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 hover:border-slate-500 text-slate-200 hover:text-white flex items-center justify-center gap-1 transition-colors touch-manipulation"
          >
            <PanelLeftClose className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" aria-hidden="true" />
          </button>

        {/* Exclusive Tool Selector */}
        <div className="flex flex-col items-center gap-1 lg:gap-0.5 w-full">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
            Modo
          </span>
          {tools.map((t) => {
            const active = toolMode === t.id && !activePlacementType;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTool(t.id)}
                aria-label={t.label}
                title={t.label}
                className={`min-w-[44px] min-h-[44px] lg:min-h-[32px] lg:py-1 w-full rounded-xl lg:rounded-lg flex flex-col items-center justify-center gap-0.5 px-1 transition-all border touch-manipulation ${
                  active
                    ? 'bg-emerald-700 text-white border-emerald-400 shadow-lg shadow-emerald-950/60'
                    : 'bg-slate-800/80 text-slate-200 border-slate-700/80 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {t.icon}
                <span className="text-[8.5px] md:text-[9px] font-semibold leading-none">{t.shortLabel}</span>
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
            aria-label="Zona rectangular"
            title="Zona Rectangular"
            className={`p-1.5 rounded-md touch-manipulation ${
              zoneShape === 'rect' ? 'bg-emerald-700 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSelectZoneShape('polygon')}
            aria-label="Zona poligonal"
            title="Zona Poligonal"
            className={`p-1.5 rounded-md touch-manipulation ${
              zoneShape === 'polygon' ? 'bg-emerald-700 text-white' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Pentagon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Configurable Shape Style Controls (Fill, Stroke, Opacity & Line Pattern) */}
      {(toolMode === 'rectangulo' ||
        toolMode === 'elipse' ||
        toolMode === 'triangulo' ||
        toolMode === 'zona') && (
        <div className="w-full bg-slate-950 border border-slate-800 rounded-xl p-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-1">
            <label htmlFor="shape-fill-color" className="text-[9px] font-bold text-slate-300" title="Color de relleno">
              Rell.
            </label>
            <input
              id="shape-fill-color"
              type="color"
              value={shapeFillColor}
              onChange={(e) => onSelectShapeFillColor(e.target.value)}
              aria-label="Color de relleno de zona o forma"
              title="Color de relleno"
              className="w-6 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
            />
          </div>
          <div className="flex items-center justify-between gap-1">
            <label htmlFor="shape-stroke-color" className="text-[9px] font-bold text-slate-300" title="Color de trazo">
              Trazo
            </label>
            <input
              id="shape-stroke-color"
              type="color"
              value={shapeStrokeColor}
              onChange={(e) => onSelectShapeStrokeColor(e.target.value)}
              aria-label="Color de trazo de zona o forma"
              title="Color de trazo"
              className="w-6 h-5 rounded cursor-pointer bg-transparent border border-slate-700"
            />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center justify-between text-[9px] text-slate-300 font-semibold">
              <label htmlFor="shape-fill-opacity">Opac.</label>
              <span className="text-emerald-300 font-mono">
                {Math.round(shapeFillOpacity * 100)}%
              </span>
            </div>
            <input
              id="shape-fill-opacity"
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={shapeFillOpacity}
              onChange={(e) => onChangeShapeFillOpacity(parseFloat(e.target.value))}
              aria-label="Opacidad de relleno de zona o forma"
              title="Opacidad de relleno"
              className="w-full accent-emerald-500 h-1.5 cursor-pointer"
            />
          </div>
          <div className="grid grid-cols-2 gap-1 pt-0.5" role="group" aria-label="Tipo de contorno">
            <button
              type="button"
              onClick={() => onSelectShapeStrokeStyle('solid')}
              aria-pressed={shapeStrokeStyle === 'solid'}
              title="Contorno continuo"
              className={`min-h-[26px] rounded-md text-[9px] font-bold transition-colors touch-manipulation ${
                shapeStrokeStyle === 'solid'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Cont.
            </button>
            <button
              type="button"
              onClick={() => onSelectShapeStrokeStyle('dashed')}
              aria-pressed={shapeStrokeStyle === 'dashed'}
              title="Contorno punteado"
              className={`min-h-[26px] rounded-md text-[9px] font-bold transition-colors touch-manipulation ${
                shapeStrokeStyle === 'dashed'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Punt.
            </button>
          </div>
        </div>
      )}

      {/* Color Swatches */}
      <div className="grid grid-cols-3 gap-2 lg:gap-1.5 py-1.5 lg:py-1 border-y border-slate-800 w-full place-items-center">
        {DRAW_COLORS.map((c) => (
          <button
            key={c.hex}
            type="button"
            onClick={() => onSelectColor(c.hex)}
            aria-label={`Color de trazo ${c.label}`}
            title={c.label}
            className={`w-5 h-5 lg:w-4 lg:h-4 rounded-full border-2 transition-transform touch-manipulation ${
              drawColor === c.hex
                ? 'border-white scale-115 ring-2 ring-emerald-400/50'
                : 'border-slate-700'
            }`}
            style={{ backgroundColor: c.hex }}
          />
        ))}
      </div>

      {/* Undo / Clear Drawings */}
      <div className="flex gap-1.5 w-full">
        <button
          type="button"
          onClick={onUndoDrawing}
          aria-label="Deshacer último trazo"
          title="Deshacer último trazo"
          className="flex-1 min-h-[38px] lg:min-h-[30px] lg:py-1 rounded-xl lg:rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
        >
          <Undo2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
        </button>
        <button
          type="button"
          onClick={onClearDrawings}
          aria-label="Limpiar todos los trazos"
          title="Limpiar trazos"
          className="flex-1 min-h-[38px] lg:min-h-[30px] lg:py-1 rounded-xl lg:rounded-lg bg-slate-800/80 hover:bg-red-900/60 border border-slate-700 text-slate-200 hover:text-red-300 flex items-center justify-center touch-manipulation"
        >
          <Trash2 className="w-4 h-4 lg:w-3.5 lg:h-3.5" />
        </button>
      </div>

      {/* Unified Materials Selector Popover */}
      <div className="w-full pt-1 border-t border-slate-800">
        <EquipmentSelectorPopover
          activePlacementType={activePlacementType}
          onSelectForPlacement={onSelectEquipmentForPlacement}
          onAddToCenter={onAddEquipmentToCenter}
        />
      </div>

      {/* Squad & Systems Management */}
      <div className="flex flex-col items-center gap-1 w-full pt-1 pb-1.5 border-t border-slate-800 mt-auto">
        <button
          type="button"
          onClick={() => {
            closeOnlyOnMobile();
            onOpenFormationsModal();
          }}
          title="Sistemas Tácticos y Creador Libre"
          className="min-w-[42px] min-h-[36px] md:min-h-[40px] lg:min-h-[36px] lg:py-1 w-full rounded-xl lg:rounded-lg bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/40 text-indigo-300 flex flex-col items-center justify-center gap-0.5 px-1 touch-manipulation"
        >
          <LayoutGrid className="w-4 h-4 md:w-5 md:h-5 lg:w-4 lg:h-4" />
          <span className="text-[8.5px] md:text-[9px] font-semibold leading-none">Sistemas</span>
        </button>

        <button
          type="button"
          onClick={() => {
            closeOnlyOnMobile();
            onOpenSquadModal();
          }}
          title="Gestión de Plantel"
          className="min-w-[42px] min-h-[36px] md:min-h-[40px] lg:min-h-[36px] lg:py-1 w-full rounded-xl lg:rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-sky-300 flex flex-col items-center justify-center gap-0.5 px-1 touch-manipulation"
        >
          <Users className="w-4 h-4 md:w-5 md:h-5 lg:w-4 lg:h-4" />
          <span className="text-[8.5px] md:text-[9px] font-semibold leading-none">Plantel</span>
        </button>
      </div>
        </aside>
      )}
    </>
  );
};

export const LeftToolbar = React.memo(LeftToolbarInner);
LeftToolbar.displayName = 'LeftToolbar';
