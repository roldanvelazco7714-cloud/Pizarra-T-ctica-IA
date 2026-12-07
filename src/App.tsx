import { lazy, Suspense, useState } from 'react';
import { SplashScreen } from './components/SplashScreen';
import { AccessGate } from './components/AccessGate';

const TacticalWorkspace = lazy(() =>
  import('./TacticalWorkspace').then((m) => ({
    default: m.TacticalWorkspace,
  }))
);

export function App() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <>
      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}

      <AccessGate isSplashActive={showSplash}>
        <Suspense
          fallback={
            <div className="h-[100dvh] w-screen bg-slate-950 text-slate-200 flex items-center justify-center text-xs font-semibold">
              Cargando pizarra táctica...
            </div>
          }
        >
          <TacticalWorkspace />
        </Suspense>
      </AccessGate>
    </>
  );
}

export default App;
