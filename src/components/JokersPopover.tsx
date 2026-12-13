import React, { useEffect, useRef, useState } from 'react';
import { Check, Trash2, Users } from 'lucide-react';
import { PitchPlayer } from '../types/tactical';

export interface JokerColorOption {
  id: string;
  label: string;
  fill: string;
  text: string;
}

export const JOKER_COLOR_PALETTE: ReadonlyArray<JokerColorOption> = [
  { id: 'orange', label: 'Naranja', fill: '#fb923c', text: '#0F172A' },
  { id: 'neon-yellow', label: 'Amarillo Neón', fill: '#facc15', text: '#0F172A' },
  { id: 'lime', label: 'Verde Lima', fill: '#4ade80', text: '#0F172A' },
  { id: 'cyan', label: 'Celeste', fill: '#38bdf8', text: '#0F172A' },
];

export const MAX_MANUAL_JOKERS = 8;

interface JokersPopoverProps {
  playersOnPitch: PitchPlayer[];
  activeColor: JokerColorOption;
  onChangeColor: (color: JokerColorOption) => void;
  onRecolorJokers?: (indices: number[], color: JokerColorOption) => void;
  onToggleJoker: (index: number, color: JokerColorOption) => void;
  onClearJokers: () => void;
}

export const JokersPopover: React.FC<JokersPopoverProps> = ({
  playersOnPitch,
  activeColor,
  onChangeColor,
  onRecolorJokers,
  onToggleJoker,
  onClearJokers,
}) => {
  const [open, setOpen] = useState(false);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 44, left: 12 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const neutralPlayers = playersOnPitch.filter((p) => p.equipo === 'neutral');
  const activeCount = neutralPlayers.length;

  const findJokerByIndex = (idx: number): PitchPlayer | undefined => {
    const sigla = `C${idx}`;
    return neutralPlayers.find(
      (p) => p.sigla === sigla || p.id === `neutral-c${idx}` || p.dorsal === idx
    );
  };

  const activeJokerIndices = Array.from({ length: MAX_MANUAL_JOKERS }, (_, i) => i + 1).filter(
    (idx) => Boolean(findJokerByIndex(idx))
  );

  const toggleSelectForColor = (idx: number) => {
    setSelectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((v) => v !== idx) : [...prev, idx]
    );
  };

  const handleSelectColorSwatch = (opt: JokerColorOption) => {
    onChangeColor(opt);
    if (onRecolorJokers && activeCount > 0) {
      const validSelection = selectedIndices.filter((idx) => activeJokerIndices.includes(idx));
      onRecolorJokers(validSelection, opt);
    }
  };

  const updatePosition = () => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const panelWidth = 264;
    const maxLeft = Math.max(8, window.innerWidth - panelWidth - 8);
    setCoords({
      top: Math.min(window.innerHeight - 240, rect.bottom + 6),
      left: Math.max(8, Math.min(rect.left, maxLeft)),
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !panelRef.current?.contains(target) &&
        !buttonRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open]);

  return (
    <div className="shrink-0 relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Insertar o quitar comodines (C1..C8) con color configurable"
        className={`shrink-0 min-h-[28px] md:min-h-[32px] px-2 py-0.5 rounded-lg border text-[10px] md:text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap touch-manipulation transition-colors ${
          open || activeCount > 0
            ? 'bg-slate-800 border-amber-500/70 text-amber-100'
            : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
        }`}
      >
        <span
          className="w-2.5 h-2.5 rounded-full border border-white/80 shrink-0 shadow-sm"
          style={{ backgroundColor: activeColor.fill }}
        />
        <span>
          Comodines ({activeCount}/{MAX_MANUAL_JOKERS})
        </span>
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Selector manual de comodines"
          style={{ top: coords.top, left: coords.left }}
          className="fixed z-50 w-[264px] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-3 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-amber-400" />
              Comodines (C1–C8)
            </span>
            <span className="text-[10px] font-mono font-bold text-amber-300">
              {activeCount}/{MAX_MANUAL_JOKERS} en cancha
            </span>
          </div>

          {/* Target selector for individual or all-joker color changes */}
          {activeJokerIndices.length > 0 && (
            <div className="space-y-1">
              <span className="block text-[10px] uppercase tracking-wider font-bold text-slate-400">
                Aplicar color a:
              </span>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedIndices([])}
                  aria-pressed={selectedIndices.length === 0}
                  className={`min-h-[28px] px-2 py-0.5 rounded-lg border text-[10px] font-bold touch-manipulation transition-colors ${
                    selectedIndices.length === 0
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Todos
                </button>
                {activeJokerIndices.map((idx) => {
                  const isSel = selectedIndices.includes(idx);
                  const joker = findJokerByIndex(idx);
                  return (
                    <button
                      key={`sel-${idx}`}
                      type="button"
                      onClick={() => toggleSelectForColor(idx)}
                      aria-pressed={isSel}
                      className={`min-h-[28px] px-2 py-0.5 rounded-lg border text-[10px] font-extrabold flex items-center gap-1 touch-manipulation transition-colors ${
                        isSel
                          ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100 ring-1 ring-emerald-400/50'
                          : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span
                        className="w-2 h-2 rounded-full border border-white/70 shrink-0"
                        style={{ backgroundColor: joker?.customColor || activeColor.fill }}
                      />
                      <span>C{idx}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4-Color Tactile Palette */}
          <div className="space-y-1.5">
            <span className="block text-[10px] uppercase tracking-wider font-bold text-slate-400">
              Color activo
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {JOKER_COLOR_PALETTE.map((opt) => {
                const selected = opt.fill === activeColor.fill;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectColorSwatch(opt)}
                    title={opt.label}
                    aria-label={`Color ${opt.label}`}
                    aria-pressed={selected}
                    className={`min-h-[34px] rounded-xl border-2 flex items-center justify-center transition-transform touch-manipulation ${
                      selected
                        ? 'border-white scale-105 shadow-md'
                        : 'border-slate-700 hover:border-slate-500'
                    }`}
                    style={{ backgroundColor: opt.fill, color: opt.text }}
                  >
                    {selected && <Check className="w-4 h-4 stroke-[3]" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* C1..C8 Insertion Grid */}
          <div className="space-y-1.5">
            <span className="block text-[10px] uppercase tracking-wider font-bold text-slate-400">
              Toca para insertar / quitar
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: MAX_MANUAL_JOKERS }, (_, i) => {
                const idx = i + 1;
                const existing = findJokerByIndex(idx);
                const isActive = Boolean(existing);
                const chipFill = existing?.customColor || activeColor.fill;
                const chipText = existing?.customTextColor || activeColor.text;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onToggleJoker(idx, activeColor)}
                    aria-pressed={isActive}
                    className={`min-h-[38px] rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1 transition-all touch-manipulation ${
                      isActive
                        ? 'border-white shadow-md ring-2 ring-emerald-400/60'
                        : 'bg-slate-950 border-slate-700 hover:border-slate-500 text-slate-200'
                    }`}
                    style={isActive ? { backgroundColor: chipFill, color: chipText } : undefined}
                  >
                    C{idx}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Clear All Jokers */}
          <button
            type="button"
            disabled={activeCount === 0}
            onClick={() => {
              onClearJokers();
              setOpen(false);
            }}
            className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-red-950/70 disabled:opacity-40 border border-slate-700 hover:border-red-600/60 text-slate-200 hover:text-red-200 text-xs font-bold flex items-center justify-center gap-1.5 touch-manipulation transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Quitar Comodines</span>
          </button>
        </div>
      )}
    </div>
  );
};
