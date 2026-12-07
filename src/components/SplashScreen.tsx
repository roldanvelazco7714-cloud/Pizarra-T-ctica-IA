import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
}

/**
 * Brand Orchestration Splash Screen (Directive 1):
 * Preloads critical brand/font assets and plays a smooth transition from the
 * shield/logo to the full "Pizarra Táctica IA" title before revealing the workspace.
 */
export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const [phase, setPhase] = useState<'logo' | 'brand' | 'exit'>('logo');
  const [progress, setProgress] = useState(18);

  useEffect(() => {
    let cancelled = false;

    const preloadAssets = async () => {
      const iconPromise = new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = '/icon.svg';
      });
      const fontsPromise =
        typeof document !== 'undefined' && document.fonts?.ready
          ? document.fonts.ready.then(() => undefined).catch(() => undefined)
          : Promise.resolve();

      await Promise.all([iconPromise, fontsPromise]);
    };

    const tBrand = window.setTimeout(() => {
      if (!cancelled) {
        setPhase('brand');
        setProgress(68);
      }
    }, 420);

    let tExit = 0;
    let tDone = 0;

    preloadAssets().then(() => {
      if (cancelled) return;
      setProgress(100);
      tExit = window.setTimeout(() => {
        if (!cancelled) setPhase('exit');
      }, 1150);
      tDone = window.setTimeout(() => {
        if (!cancelled) onComplete();
      }, 1580);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(tBrand);
      window.clearTimeout(tExit);
      window.clearTimeout(tDone);
    };
  }, [onComplete]);

  return (
    <div
      onClick={() => {
        setPhase('exit');
        window.setTimeout(onComplete, 220);
      }}
      className={`fixed inset-0 z-[100] bg-slate-950 flex flex-col items-center justify-center overflow-hidden transition-opacity duration-500 cursor-pointer ${
        phase === 'exit' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle tactical pitch radial background glow */}
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.18)_0%,rgba(2,6,23,0.96)_65%)]" />

      <div className="relative z-10 flex flex-col items-center gap-5 px-6 text-center">
        {/* Shield / Logo with smooth reveal transition */}
        <div
          className={`relative flex items-center justify-center transition-all duration-700 ease-out ${
            phase === 'logo'
              ? 'scale-110 translate-y-3'
              : 'scale-100 translate-y-0'
          }`}
        >
          <div className="absolute -inset-4 rounded-3xl bg-emerald-500/20 blur-xl animate-pulse" />
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-slate-900/90 border-2 border-emerald-500/60 shadow-2xl shadow-emerald-950/80 flex items-center justify-center">
            <img
              src="/icon.svg"
              alt="Escudo oficial de Pizarra Táctica IA"
              width={80}
              height={80}
              fetchPriority="high"
              decoding="sync"
              className="w-16 h-16 sm:w-20 sm:h-20 drop-shadow-[0_0_14px_rgba(16,185,129,0.5)]"
            />
          </div>
        </div>

        {/* Title & Tagline orchestrated reveal */}
        <div
          className={`space-y-1.5 transition-all duration-700 ease-out ${
            phase === 'logo'
              ? 'opacity-0 translate-y-4 scale-95'
              : 'opacity-100 translate-y-0 scale-100'
          }`}
        >
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Pizarra Táctica <span className="text-emerald-400">IA</span>
          </h1>
          <p className="text-xs sm:text-sm font-medium text-slate-300 tracking-wide">
            Motor Táctico Profesional · 2D · 3D · Análisis Multimodal
          </p>
        </div>

        {/* Synchronized Asset Preload Progress Bar */}
        <div className="w-52 sm:w-64 h-1.5 bg-slate-800/90 rounded-full overflow-hidden border border-slate-700/70 mt-1">
          <div
            className="h-full w-full origin-left bg-gradient-to-r from-emerald-500 via-teal-400 to-sky-400 rounded-full transition-transform duration-500 ease-out"
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
      </div>
    </div>
  );
};
