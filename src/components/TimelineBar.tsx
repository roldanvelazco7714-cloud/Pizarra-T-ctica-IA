import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Plus,
  Trash2,
  Gauge,
  Zap,
} from 'lucide-react';
import { AnimationFrame } from '../types/tactical';

interface TimelineBarProps {
  frames: AnimationFrame[];
  activeFrameIndex: number;
  isPlaying: boolean;
  speed: 0.5 | 1 | 1.5;
  smartPassingEnabled?: boolean;
  onToggleSmartPassing?: () => void;
  onTogglePlay: () => void;
  onPrevFrame: () => void;
  onNextFrame: () => void;
  onSelectFrame: (index: number) => void;
  onRecordFrame: () => void;
  onDeleteFrame: () => void;
  onChangeSpeed: (speed: 0.5 | 1 | 1.5) => void;
}

const TimelineBarInner: React.FC<TimelineBarProps> = ({
  frames,
  activeFrameIndex,
  isPlaying,
  speed,
  smartPassingEnabled = true,
  onToggleSmartPassing,
  onTogglePlay,
  onPrevFrame,
  onNextFrame,
  onSelectFrame,
  onRecordFrame,
  onDeleteFrame,
  onChangeSpeed,
}) => {
  const speeds: Array<0.5 | 1 | 1.5> = [0.5, 1, 1.5];

  return (
    <div className="shrink-0 bg-slate-900 border-t border-slate-800 px-1.5 py-1 md:px-2.5 md:py-1.5 flex flex-nowrap md:flex-wrap items-center justify-between gap-1.5 md:gap-2 overflow-x-auto no-scrollbar z-20">
      {/* Playback Controls */}
      <div className="shrink-0 flex items-center gap-1 md:gap-1.5">
        <button
          type="button"
          onClick={onPrevFrame}
          disabled={activeFrameIndex <= 0}
          title="Paso Anterior"
          className="min-w-[34px] min-h-[32px] md:min-w-[40px] md:min-h-[38px] px-1.5 md:px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
        >
          <SkipBack className="w-3.5 h-3.5 md:w-4 md:h-4" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          disabled={frames.length < 2}
          title={isPlaying ? 'Pausar Animación' : 'Reproducir Animación'}
          className={`min-w-[36px] min-h-[32px] md:min-w-[44px] md:min-h-[38px] px-2 md:px-3 rounded-lg font-bold text-[11px] md:text-xs flex items-center gap-1 md:gap-1.5 border transition-colors disabled:opacity-40 touch-manipulation ${
            isPlaying
              ? 'bg-amber-600 hover:bg-amber-500 border-amber-400 text-white'
              : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400 text-white'
          }`}
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5 md:w-4 md:h-4" /> : <Play className="w-3.5 h-3.5 md:w-4 md:h-4" />}
          <span className="hidden sm:inline">{isPlaying ? 'Pausa' : 'Play'}</span>
        </button>

        <button
          type="button"
          onClick={onNextFrame}
          disabled={activeFrameIndex >= frames.length - 1}
          title="Paso Siguiente"
          className="min-w-[34px] min-h-[32px] md:min-w-[40px] md:min-h-[38px] px-1.5 md:px-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 flex items-center justify-center touch-manipulation"
        >
          <SkipForward className="w-3.5 h-3.5 md:w-4 md:h-4" />
        </button>
      </div>

      {/* Keyframe Pills */}
      <div className="flex-1 flex items-center gap-1 md:gap-1.5 overflow-x-auto custom-scrollbar px-0.5 md:px-1 min-w-[90px] md:min-w-[120px] touch-pan-x">
        {frames.map((frame, idx) => {
          const active = idx === activeFrameIndex;
          return (
            <button
              key={frame.id}
              type="button"
              onClick={() => onSelectFrame(idx)}
              className={`shrink-0 px-2 py-1 md:px-2.5 md:py-1.5 rounded-lg text-[11px] md:text-xs font-bold border transition-all whitespace-nowrap touch-manipulation ${
                active
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500 shadow-sm'
                  : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
            >
              Paso {idx + 1}
            </button>
          );
        })}
      </div>

      {/* Record / Delete / Smart Passing / Speed */}
      <div className="shrink-0 flex items-center gap-1 md:gap-1.5">
        {onToggleSmartPassing && (
          <button
            type="button"
            onClick={onToggleSmartPassing}
            title="Smart Passing: vectoriza automáticamente el trayecto del balón según las flechas de pase"
            className={`min-h-[32px] md:min-h-[38px] px-2 md:px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-colors whitespace-nowrap touch-manipulation ${
              smartPassingEnabled
                ? 'bg-emerald-600/20 border-emerald-500/60 text-emerald-300'
                : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Smart Pass</span>
          </button>
        )}

        <button
          type="button"
          onClick={onRecordFrame}
          title="Grabar nuevo fotograma clonando el estado actual"
          className="min-h-[32px] md:min-h-[38px] px-2 md:px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 border border-sky-400 text-white text-[11px] md:text-xs font-bold flex items-center gap-1 whitespace-nowrap touch-manipulation"
        >
          <Plus className="w-3.5 h-3.5 md:w-4 md:h-4" />
          <span className="hidden md:inline">Grabar Fotograma</span>
          <span className="md:hidden">+ Paso</span>
        </button>

        <button
          type="button"
          onClick={onDeleteFrame}
          disabled={frames.length <= 1}
          title="Eliminar fotograma activo"
          className="min-w-[34px] min-h-[32px] md:min-w-[38px] md:min-h-[38px] px-1.5 md:px-2 rounded-lg bg-slate-800 hover:bg-red-900/70 disabled:opacity-35 border border-slate-700 text-slate-300 hover:text-red-300 flex items-center justify-center touch-manipulation"
        >
          <Trash2 className="w-3.5 h-3.5 md:w-4 md:h-4" />
        </button>

        <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 shrink-0">
          <Gauge className="w-3.5 h-3.5 text-slate-400 mx-1 hidden sm:block" />
          {speeds.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChangeSpeed(s)}
              className={`px-1.5 md:px-2 py-0.5 md:py-1 rounded-md text-[10px] md:text-[11px] font-bold transition-colors touch-manipulation ${
                speed === s
                  ? 'bg-slate-700 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export const TimelineBar = React.memo(TimelineBarInner);
TimelineBar.displayName = 'TimelineBar';
