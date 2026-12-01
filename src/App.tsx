import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Download,
  Video,
  FileText,
  BookOpen,
  Settings,
  Sparkles,
  RotateCw,
  Trash2,
  WifiOff,
  CheckCircle2,
  X,
  Loader2,
} from 'lucide-react';
import {
  AnimationFrame,
  BoardState,
  EquipmentType,
  GeminiExerciseResponse,
  GeminiScenario,
  PitchMode,
  PitchPlayer,
  SavedExercise,
  SquadPlayer,
  TacticalSystem,
  TeamAppearance,
  TeamId,
  ToolMode,
  ZoneShapeMode,
} from './types/tactical';
import { INITIAL_BOARD_STATE } from './data/defaultData';
import { applySystemToTeam } from './utils/formations';
import { clampNormX, clampNormY } from './utils/coordinates';
import {
  loadApiKey,
  loadBoardState,
  loadCustomSystems,
  loadExerciseLibrary,
  loadSquad,
  saveApiKey,
  saveBoardState,
  saveCustomSystems,
  saveExerciseLibrary,
  saveSquad,
} from './utils/storage';
import { captureBoardForGemini, exportBoardToPng } from './utils/exportBoard';
import { exportBoardAnimationToVideo } from './utils/exportVideo';
import { clearGeminiClientCache } from './services/geminiService';
import { PitchSVG, clientToNormCoords, isClientInsideSvgPitch } from './components/PitchSVG';
import { PlayerDock } from './components/PlayerDock';
import { LeftToolbar } from './components/LeftToolbar';
import { TimelineBar } from './components/TimelineBar';
import { AiAssistantPanel } from './components/AiAssistantPanel';
import { SquadModal } from './components/Modals/SquadModal';
import { FormationsModal } from './components/Modals/FormationsModal';
import { LibraryModal } from './components/Modals/LibraryModal';
import { SettingsModal } from './components/Modals/SettingsModal';
import { PdfExportModal } from './components/Modals/PdfExportModal';

type ExternalDragPayload =
  | { kind: 'player'; player: SquadPlayer; x: number; y: number }
  | { kind: 'equipment'; eqType: EquipmentType; x: number; y: number };

const PITCH_MODE_LABELS: Array<{ id: PitchMode; label: string; short: string }> = [
  { id: 'f11', label: 'Fútbol 11', short: 'F11' },
  { id: 'f9', label: 'Fútbol 9', short: 'F9' },
  { id: 'media', label: 'Media Cancha', short: '1/2' },
  { id: 'liso', label: 'Campo Liso', short: 'Liso' },
];

export function App() {
  // Persistent States
  const [apiKey, setApiKey] = useState<string>(() => loadApiKey());
  const [squad, setSquad] = useState<SquadPlayer[]>(() => loadSquad());
  const [customSystems, setCustomSystems] = useState<TacticalSystem[]>(() =>
    loadCustomSystems()
  );
  const [library, setLibrary] = useState<SavedExercise[]>(() =>
    loadExerciseLibrary()
  );
  const [boardState, setBoardState] = useState<BoardState>(() => loadBoardState());

  // Tool & UI States
  const [toolMode, setToolMode] = useState<ToolMode>('mover');
  const [zoneShape, setZoneShape] = useState<ZoneShapeMode>('rect');
  const [drawColor, setDrawColor] = useState<string>('#ffffff');
  const [selectedItem, setSelectedItem] = useState<{
    kind: 'player' | 'ball' | 'equipment';
    id: string;
  } | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 1.5>(1);
  const [isAiOpen, setIsAiOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  // Modals
  const [squadModalOpen, setSquadModalOpen] = useState(false);
  const [formationsModalOpen, setFormationsModalOpen] = useState(false);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [lastAiResult, setLastAiResult] = useState<GeminiExerciseResponse | null>(null);

  // Misc UI Feedback
  const [toast, setToast] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [externalDrag, setExternalDrag] = useState<ExternalDragPayload | null>(null);
  const [isExportingVideo, setIsExportingVideo] = useState(false);
  const [isCapturingClean, setIsCapturingClean] = useState(false);
  const [videoExportProgress, setVideoExportProgress] = useState(0);

  const videoAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const boardContainerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  // Debounced auto-save to localStorage (skipped during live playback/recording)
  useEffect(() => {
    if (isPlaying || isExportingVideo) return;
    const timer = window.setTimeout(() => {
      saveBoardState(boardState);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [boardState, isPlaying, isExportingVideo]);

  useEffect(() => {
    saveSquad(squad);
  }, [squad]);

  useEffect(() => {
    saveCustomSystems(customSystems);
  }, [customSystems]);

  useEffect(() => {
    saveExerciseLibrary(library);
  }, [library]);

  // Online / Offline listener
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const currentFrame: AnimationFrame =
    boardState.frames[boardState.activeFrameIndex] || boardState.frames[0];

  const transitionMs = Math.round(600 / speed);

  // Vsync-aligned requestAnimationFrame Playback Scheduler (eliminates setInterval drift & micro-cuts)
  useEffect(() => {
    if (!isPlaying) return;
    if (boardState.frames.length < 2) {
      setIsPlaying(false);
      return;
    }

    setSelectedItem(null);

    const stepIntervalMs = Math.round(1150 / speed);
    let rafId = 0;
    // Start the first transition quickly (~90ms) after pressing Play so response feels immediate
    let nextTickAt = performance.now() + 90;

    const loop = (now: number) => {
      if (now >= nextTickAt) {
        // Advance one keyframe and snap nextTickAt forward without accumulating tab-switch drift
        nextTickAt = now + stepIntervalMs;
        setBoardState((prev) => {
          if (prev.frames.length < 2) return prev;
          const nextIdx = (prev.activeFrameIndex + 1) % prev.frames.length;
          return { ...prev, activeFrameIndex: nextIdx };
        });
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, boardState.frames.length]);

  useEffect(() => {
    return () => {
      videoAbortRef.current?.abort();
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Helper to update the active frame cleanly
  const updateActiveFrame = useCallback(
    (updater: (frame: AnimationFrame) => AnimationFrame) => {
      setBoardState((prev) => {
        const nextFrames = prev.frames.map((f, idx) =>
          idx === prev.activeFrameIndex ? updater(f) : f
        );
        return { ...prev, frames: nextFrames };
      });
    },
    []
  );

  // Place or move a squad player onto the pitch
  const placeSquadPlayerAt = useCallback(
    (player: SquadPlayer, x: number, y: number) => {
      setBoardState((prev) => {
        const frame = prev.frames[prev.activeFrameIndex];
        const exists = frame.jugadores.some((p) => p.id === player.id);

        if (!exists && player.equipo === 'A') {
          const teamACount = frame.jugadores.filter((p) => p.equipo === 'A').length;
          if (teamACount >= 11) {
            showToast('Máximo 11 jugadores de Equipo A en cancha.');
            return prev;
          }
        }

        const updatedPlayers: PitchPlayer[] = exists
          ? frame.jugadores.map((p) => (p.id === player.id ? { ...p, x, y } : p))
          : [
              ...frame.jugadores,
              {
                id: player.id,
                dorsal: player.dorsal,
                nombre: player.nombre,
                posicion: player.posicion,
                equipo: player.equipo,
                x,
                y,
              },
            ];

        const nextFrames = prev.frames.map((f, idx) =>
          idx === prev.activeFrameIndex ? { ...f, jugadores: updatedPlayers } : f
        );
        return { ...prev, frames: nextFrames };
      });
    },
    [showToast]
  );

  const handleTogglePlayerOnPitch = useCallback(
    (player: SquadPlayer) => {
      const exists = currentFrame.jugadores.some((p) => p.id === player.id);
      if (exists) {
        updateActiveFrame((f) => ({
          ...f,
          jugadores: f.jugadores.filter((p) => p.id !== player.id),
        }));
      } else {
        const defaultX = player.equipo === 'A' ? 28 : 72;
        const defaultY = 20 + ((player.dorsal * 13) % 60);
        placeSquadPlayerAt(player, defaultX, defaultY);
      }
    },
    [currentFrame.jugadores, placeSquadPlayerAt, updateActiveFrame]
  );

  const addEquipmentAt = useCallback(
    (eqType: EquipmentType, x: number, y: number) => {
      if (eqType === 'pelota') {
        updateActiveFrame((f) => ({
          ...f,
          pelotas: [...f.pelotas, { id: `ball-${Date.now()}`, x, y }],
        }));
      } else {
        const defaultColors: Record<Exclude<EquipmentType, 'pelota'>, string> = {
          cono: '#f97316',
          plato: '#facc15',
          valla: '#38bdf8',
          escalera: '#facc15',
          arco: '#ffffff',
        };
        setBoardState((prev) => ({
          ...prev,
          equipment: [
            ...prev.equipment,
            {
              id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              tipo: eqType,
              x,
              y,
              color: defaultColors[eqType],
              rotation: 0,
            },
          ],
        }));
      }
      setToolMode('mover');
    },
    [updateActiveFrame]
  );

  // Unified External Pointer Drag (from PlayerDock or LeftToolbar onto PitchSVG)
  useEffect(() => {
    if (!externalDrag) return;

    const handleMove = (e: PointerEvent) => {
      setExternalDrag((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
    };

    const handleUp = (e: PointerEvent) => {
      const svg = svgRef.current;
      if (svg && isClientInsideSvgPitch(svg, e.clientX, e.clientY)) {
        const coords = clientToNormCoords(svg, e.clientX, e.clientY);
        if (externalDrag.kind === 'player') {
          placeSquadPlayerAt(externalDrag.player, coords.x, coords.y);
        } else {
          addEquipmentAt(externalDrag.eqType, coords.x, coords.y);
        }
      }
      setExternalDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [externalDrag, placeSquadPlayerAt, addEquipmentAt]);

  // Stabilized callbacks for memoized children
  const handleMovePlayer = useCallback(
    (id: string, x: number, y: number) => {
      updateActiveFrame((f) => ({
        ...f,
        jugadores: f.jugadores.map((p) => (p.id === id ? { ...p, x, y } : p)),
      }));
    },
    [updateActiveFrame]
  );

  const handleMoveBall = useCallback(
    (id: string, x: number, y: number) => {
      updateActiveFrame((f) => ({
        ...f,
        pelotas: f.pelotas.map((b) => (b.id === id ? { ...b, x, y } : b)),
      }));
    },
    [updateActiveFrame]
  );

  const handleMoveEquipment = useCallback((id: string, x: number, y: number) => {
    setBoardState((prev) => ({
      ...prev,
      equipment: prev.equipment.map((eq) => (eq.id === id ? { ...eq, x, y } : eq)),
    }));
  }, []);

  const handleAddArrow = useCallback(
    (arrow: Omit<AnimationFrame['flechas'][number], 'id'>) => {
      updateActiveFrame((f) => ({
        ...f,
        flechas: [
          ...f.flechas,
          { ...arrow, id: `arr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
        ],
      }));
    },
    [updateActiveFrame]
  );

  const handleAddZone = useCallback(
    (zone: Omit<AnimationFrame['zonas'][number], 'id'>) => {
      updateActiveFrame((f) => ({
        ...f,
        zonas: [
          ...f.zonas,
          { ...zone, id: `zn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
        ],
      }));
    },
    [updateActiveFrame]
  );

  const handleDeleteArrow = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        flechas: f.flechas.filter((a) => a.id !== id),
      }));
    },
    [updateActiveFrame]
  );

  const handleDeleteZone = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        zonas: f.zonas.filter((z) => z.id !== id),
      }));
    },
    [updateActiveFrame]
  );

  const handleDeleteEquipment = useCallback((id: string) => {
    setBoardState((prev) => ({
      ...prev,
      equipment: prev.equipment.filter((eq) => eq.id !== id),
    }));
    setSelectedItem((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleDeleteBall = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        pelotas: f.pelotas.filter((b) => b.id !== id),
      }));
      setSelectedItem((prev) => (prev?.id === id ? null : prev));
    },
    [updateActiveFrame]
  );

  const handleRemovePlayerFromPitch = useCallback(
    (id: string) => {
      updateActiveFrame((f) => ({
        ...f,
        jugadores: f.jugadores.filter((p) => p.id !== id),
      }));
      setSelectedItem((prev) => (prev?.id === id ? null : prev));
    },
    [updateActiveFrame]
  );

  const handleUndoDrawing = useCallback(() => {
    updateActiveFrame((f) => {
      if (f.flechas.length > 0) {
        return { ...f, flechas: f.flechas.slice(0, -1) };
      }
      if (f.zonas.length > 0) {
        return { ...f, zonas: f.zonas.slice(0, -1) };
      }
      return f;
    });
  }, [updateActiveFrame]);

  const handleClearDrawings = useCallback(() => {
    updateActiveFrame((f) => ({ ...f, flechas: [], zonas: [] }));
  }, [updateActiveFrame]);

  const handleSelectTool = useCallback((t: ToolMode) => {
    setToolMode(t);
    if (t !== 'mover') setSelectedItem(null);
  }, []);

  const handleStartDragEquipment = useCallback(
    (eqType: EquipmentType, x: number, y: number) => {
      setExternalDrag({ kind: 'equipment', eqType, x, y });
    },
    []
  );

  const handleTapEquipment = useCallback(
    (eqType: EquipmentType) => {
      addEquipmentAt(eqType, 50, 50);
    },
    [addEquipmentAt]
  );

  const handleStartDragPlayer = useCallback(
    (player: SquadPlayer, x: number, y: number) => {
      setExternalDrag({ kind: 'player', player, x, y });
    },
    []
  );

  const handleOpenSquadModal = useCallback(() => setSquadModalOpen(true), []);
  const handleOpenFormationsModal = useCallback(() => setFormationsModalOpen(true), []);
  const handleOpenSettingsModal = useCallback(() => setSettingsModalOpen(true), []);
  const handleCloseAiPanel = useCallback(() => setIsAiOpen(false), []);

  // Timeline Handlers
  const handleRecordFrame = useCallback(() => {
    setIsPlaying(false);
    setBoardState((prev) => {
      const active = prev.frames[prev.activeFrameIndex];
      const cloned: AnimationFrame = {
        id: `frame-${Date.now()}`,
        paso: prev.frames.length + 1,
        jugadores: active.jugadores.map((p) => ({ ...p })),
        pelotas: active.pelotas.map((b) => ({ ...b })),
        flechas: active.flechas.map((a) => ({ ...a })),
        zonas: active.zonas.map((z) => ({
          ...z,
          points: z.points ? z.points.map((pt) => ({ ...pt })) : undefined,
        })),
      };
      const nextFrames = [...prev.frames, cloned];
      return {
        ...prev,
        frames: nextFrames,
        activeFrameIndex: nextFrames.length - 1,
      };
    });
    showToast('Nuevo fotograma grabado. Mueve las fichas para el siguiente paso.');
  }, [showToast]);

  const handleDeleteFrame = useCallback(() => {
    setIsPlaying(false);
    setBoardState((prev) => {
      if (prev.frames.length <= 1) return prev;
      const filtered = prev.frames
        .filter((_, idx) => idx !== prev.activeFrameIndex)
        .map((f, idx) => ({ ...f, paso: idx + 1 }));
      return {
        ...prev,
        frames: filtered,
        activeFrameIndex: Math.min(prev.activeFrameIndex, filtered.length - 1),
      };
    });
  }, []);

  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);

  const handlePrevFrame = useCallback(() => {
    setIsPlaying(false);
    setBoardState((prev) => ({
      ...prev,
      activeFrameIndex: Math.max(0, prev.activeFrameIndex - 1),
    }));
  }, []);

  const handleNextFrame = useCallback(() => {
    setIsPlaying(false);
    setBoardState((prev) => ({
      ...prev,
      activeFrameIndex: Math.min(prev.frames.length - 1, prev.activeFrameIndex + 1),
    }));
  }, []);

  const handleSelectFrame = useCallback((idx: number) => {
    setIsPlaying(false);
    setBoardState((prev) => ({ ...prev, activeFrameIndex: idx }));
  }, []);

  // Apply Tactical System
  const handleApplySystem = (system: TacticalSystem, team: TeamId) => {
    setIsPlaying(false);
    const placed = applySystemToTeam(system, team, squad, boardState.pitchMode);
    updateActiveFrame((f) => ({
      ...f,
      jugadores: [...f.jugadores.filter((p) => p.equipo !== team), ...placed],
    }));
    showToast(`Sistema ${system.esquema} aplicado a Equipo ${team}`);
  };

  // Export PNG via html-to-image (clear selection ring & drafts cleanly before capture)
  const handleExportPng = async () => {
    if (!boardContainerRef.current) return;
    try {
      setIsPlaying(false);
      setSelectedItem(null);
      setIsCapturingClean(true);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      await exportBoardToPng(boardContainerRef.current);
      showToast('Imagen PNG exportada en alta resolución');
    } catch {
      showToast('No se pudo exportar la imagen');
    } finally {
      setIsCapturingClean(false);
    }
  };

  // Export Animated Video via MediaRecorder
  const handleExportVideo = async () => {
    if (isExportingVideo) {
      videoAbortRef.current?.abort();
      return;
    }

    setIsPlaying(false);
    setSelectedItem(null);
    const controller = new AbortController();
    videoAbortRef.current = controller;
    setIsExportingVideo(true);
    setVideoExportProgress(0);

    try {
      const { extension } = await exportBoardAnimationToVideo(
        boardState,
        speed,
        {
          onFrameIndexSync: (idx) => {
            setBoardState((prev) =>
              prev.activeFrameIndex === idx ? prev : { ...prev, activeFrameIndex: idx }
            );
          },
          onProgress: (pct) => {
            setVideoExportProgress(pct);
          },
        },
        controller.signal
      );
      showToast(`Video ${extension.toUpperCase()} exportado correctamente`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al exportar video';
      showToast(msg);
    } finally {
      videoAbortRef.current = null;
      setIsExportingVideo(false);
      setVideoExportProgress(0);
    }
  };

  // Capture Board for Gemini (clear selection ring & drafts cleanly before capture)
  const handleCaptureBoardForAi = useCallback(async () => {
    if (!boardContainerRef.current) {
      throw new Error('No se encontró el lienzo de la pizarra.');
    }
    setIsPlaying(false);
    setSelectedItem(null);
    setIsCapturingClean(true);
    try {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );
      return await captureBoardForGemini(boardContainerRef.current);
    } finally {
      setIsCapturingClean(false);
    }
  }, []);

  // Load AI Scenario onto the Board
  const handleLoadScenario = useCallback(
    (scenario: GeminiScenario) => {
      setIsPlaying(false);
      setSelectedItem(null);
      const mappedEquipment = (scenario.materialesEnCancha || [])
        .filter((m) => m.tipo !== 'pelota')
        .map((m, idx) => ({
          id: `ai-eq-${Date.now()}-${idx}`,
          tipo: m.tipo as Exclude<EquipmentType, 'pelota'>,
          x: clampNormX(m.x),
          y: clampNormY(m.y),
          color: m.color || '#f97316',
          rotation: 0,
        }));

      const mappedFrames: AnimationFrame[] = (scenario.fotogramas || []).map(
        (fg, fIdx) => ({
          id: `ai-frame-${Date.now()}-${fIdx}`,
          paso: fg.paso || fIdx + 1,
          jugadores: (fg.jugadores || []).map((j, jIdx) => ({
            id: j.id || `${j.equipo}${j.dorsal}-${jIdx}`,
            dorsal: j.dorsal || jIdx + 1,
            nombre: j.nombre || `J${j.dorsal}`,
            equipo: j.equipo === 'B' ? 'B' : 'A',
            x: clampNormX(j.x),
            y: clampNormY(j.y),
          })),
          pelotas:
            fg.pelotas && fg.pelotas.length > 0
              ? fg.pelotas.map((b, bIdx) => ({
                  id: `ai-ball-${bIdx}`,
                  x: clampNormX(b.x),
                  y: clampNormY(b.y),
                }))
              : [{ id: 'ai-ball-0', x: 50, y: 50 }],
          flechas: (fg.flechas || []).map((a, aIdx) => ({
            id: `ai-arr-${fIdx}-${aIdx}`,
            tipo: a.tipo === 'movimiento' ? 'movimiento' : 'pase',
            x1: clampNormX(a.x1),
            y1: clampNormY(a.y1),
            x2: clampNormX(a.x2),
            y2: clampNormY(a.y2),
            color: a.color || (a.tipo === 'movimiento' ? '#facc15' : '#ffffff'),
          })),
          zonas: [],
        })
      );

      if (mappedFrames.length === 0) return;

      setBoardState((prev) => ({
        ...prev,
        pitchMode: scenario.tipoCancha || prev.pitchMode,
        equipment: mappedEquipment,
        frames: mappedFrames,
        activeFrameIndex: 0,
      }));
      showToast(`Escenario "${scenario.nombre}" cargado en la pizarra`);
    },
    [showToast]
  );

  // Save AI scenario to Library
  const handleSaveAiToLibrary = useCallback(
    (response: GeminiExerciseResponse, scenario: GeminiScenario) => {
      const newItem: SavedExercise = {
        id: `lib-${Date.now()}`,
        titulo: `${response.titulo} — ${scenario.nombre}`,
        fechaCreacion: new Date().toISOString().slice(0, 10),
        modalidad: scenario.tipoCancha || 'f11',
        origen: 'ia',
        metodologia: response.metodologia,
        escenario: scenario,
      };
      setLibrary((prev) => [newItem, ...prev]);
    },
    []
  );

  // Save current manual board to Library
  const handleSaveManualToLibrary = (titulo: string, objetivo: string) => {
    const newItem: SavedExercise = {
      id: `lib-${Date.now()}`,
      titulo,
      fechaCreacion: new Date().toISOString().slice(0, 10),
      modalidad: boardState.pitchMode,
      origen: 'manual',
      metodologia: objetivo
        ? {
            objetivoPrincipal: objetivo,
            organizacion: '',
            materiales: [],
            reglasDeProvocacion: [],
            consignasClaves: [],
            duracionSugerida: '',
          }
        : undefined,
      boardSnapshot: JSON.parse(JSON.stringify(boardState)) as BoardState,
    };
    setLibrary((prev) => [newItem, ...prev]);
    showToast(`"${titulo}" guardado en Biblioteca`);
  };

  // Load saved exercise from Library
  const handleLoadExerciseFromLibrary = (ex: SavedExercise) => {
    if (ex.boardSnapshot) {
      setIsPlaying(false);
      setSelectedItem(null);
      setBoardState(ex.boardSnapshot);
      showToast(`"${ex.titulo}" cargado`);
    } else if (ex.escenario) {
      handleLoadScenario(ex.escenario);
    }
  };

  // Selected Item Quick Actions (Rotate equipment / Delete)
  const selectedEquipment =
    selectedItem?.kind === 'equipment'
      ? boardState.equipment.find((e) => e.id === selectedItem.id)
      : null;

  return (
    <div className="h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* TOP APP BAR */}
      <header className="shrink-0 h-12 bg-slate-950 border-b border-slate-800 px-2.5 sm:px-4 flex items-center justify-between gap-2 z-30">
        {/* Brand */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-600/20 border border-emerald-500/50 flex items-center justify-center shrink-0">
            <img src="/icon.svg" alt="Logo" className="w-6 h-6" />
          </div>
          <div className="hidden md:block leading-tight">
            <h1 className="text-sm font-extrabold tracking-tight text-white">
              Pizarra Táctica IA
            </h1>
            <p className="text-[10px] text-slate-400">Fútbol 11 & Fútbol 9</p>
          </div>
          {isOffline && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-950/70 border border-amber-600/60 text-amber-300 text-[10px] font-bold">
              <WifiOff className="w-3 h-3" /> Offline
            </span>
          )}
        </div>

        {/* Instant Pitch Mode Switcher */}
        <div className="flex items-center bg-slate-900 border border-slate-800 rounded-xl p-0.5 gap-0.5">
          {PITCH_MODE_LABELS.map((mode) => {
            const active = boardState.pitchMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() =>
                  setBoardState((prev) => ({ ...prev, pitchMode: mode.id }))
                }
                className={`px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all ${
                  active
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span className="hidden sm:inline">{mode.label}</span>
                <span className="sm:hidden">{mode.short}</span>
              </button>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setLibraryModalOpen(true)}
            title="Biblioteca de Ejercicios"
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <BookOpen className="w-4 h-4 text-emerald-400" />
            <span className="hidden lg:inline">Biblioteca</span>
          </button>

          <button
            type="button"
            onClick={handleExportPng}
            disabled={isExportingVideo}
            title="Exportar Pizarra a PNG de Alta Resolución"
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4 text-sky-400" />
            <span className="hidden lg:inline">Exportar PNG</span>
          </button>

          <button
            type="button"
            onClick={() => setPdfModalOpen(true)}
            disabled={isExportingVideo}
            title="Exportar Ficha Metodológica y Diagramas a PDF"
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <FileText className="w-4 h-4 text-amber-400" />
            <span className="hidden lg:inline">Exportar PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportVideo}
            title={
              isExportingVideo
                ? 'Cancelar grabación de video'
                : 'Exportar secuencia animada a Video MP4'
            }
            className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all ${
              isExportingVideo
                ? 'bg-red-950/80 hover:bg-red-900 border-red-500 text-red-200 animate-pulse'
                : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            {isExportingVideo ? (
              <>
                <Loader2 className="w-4 h-4 text-red-400 animate-spin" />
                <span>Grabando {videoExportProgress}%</span>
              </>
            ) : (
              <>
                <Video className="w-4 h-4 text-rose-400" />
                <span className="hidden lg:inline">Exportar Video</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenSettingsModal}
            title="Ajustes y Gemini API Key"
            className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
          >
            <Settings className={`w-4 h-4 ${apiKey ? 'text-slate-300' : 'text-amber-400'}`} />
          </button>

          <button
            type="button"
            onClick={() => setIsAiOpen((v) => !v)}
            title="Asistente Metodológico IA"
            className={`min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all ${
              isAiOpen
                ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                : 'bg-emerald-600/20 hover:bg-emerald-600/35 border-emerald-500/50 text-emerald-300'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span className="hidden sm:inline">Asistente IA</span>
          </button>
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left Tactical Toolbar */}
        <LeftToolbar
          toolMode={toolMode}
          onSelectTool={handleSelectTool}
          zoneShape={zoneShape}
          onSelectZoneShape={setZoneShape}
          drawColor={drawColor}
          onSelectColor={setDrawColor}
          onUndoDrawing={handleUndoDrawing}
          onClearDrawings={handleClearDrawings}
          onStartDragEquipment={handleStartDragEquipment}
          onTapEquipment={handleTapEquipment}
          onOpenSquadModal={handleOpenSquadModal}
          onOpenFormationsModal={handleOpenFormationsModal}
        />

        {/* Center Pitch Area + Player Bars + Timeline */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-950 relative">
          {/* Top Bar: Titulares / Equipo A */}
          <PlayerDock
            variant="top"
            squad={squad}
            playersOnPitch={currentFrame.jugadores}
            teamAppearance={boardState.teamAppearance}
            onStartDragPlayer={handleStartDragPlayer}
            onTogglePlayerOnPitch={handleTogglePlayerOnPitch}
            onOpenSquadModal={handleOpenSquadModal}
          />

          {/* Central Tactical Pitch Container */}
          <div className="flex-1 min-h-0 p-1.5 sm:p-2.5 flex items-center justify-center relative overflow-hidden">
            <PitchSVG
              svgRef={svgRef}
              boardCaptureRef={boardContainerRef}
              pitchMode={boardState.pitchMode}
              toolMode={toolMode}
              zoneShape={zoneShape}
              drawColor={drawColor}
              players={currentFrame.jugadores}
              balls={currentFrame.pelotas}
              equipment={boardState.equipment}
              arrows={currentFrame.flechas}
              zones={currentFrame.zonas}
              teamAppearance={boardState.teamAppearance}
              isPlaying={isPlaying}
              cleanCaptureMode={isCapturingClean || isExportingVideo}
              transitionMs={transitionMs}
              selectedItem={selectedItem}
              onSelectItem={setSelectedItem}
              onMovePlayer={handleMovePlayer}
              onMoveBall={handleMoveBall}
              onMoveEquipment={handleMoveEquipment}
              onAddArrow={handleAddArrow}
              onAddZone={handleAddZone}
              onDeleteArrow={handleDeleteArrow}
              onDeleteZone={handleDeleteZone}
              onDeleteEquipment={handleDeleteEquipment}
              onDeleteBall={handleDeleteBall}
              onRemovePlayerFromPitch={handleRemovePlayerFromPitch}
            />

            {/* Contextual Action Pill for Selected Item */}
            {selectedItem && toolMode === 'mover' && !isPlaying && !isExportingVideo && (
              <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 bg-slate-900/95 border border-slate-700 px-2.5 py-1.5 rounded-full shadow-xl text-xs">
                {selectedEquipment && (
                  <button
                    type="button"
                    onClick={() =>
                      setBoardState((prev) => ({
                        ...prev,
                        equipment: prev.equipment.map((eq) =>
                          eq.id === selectedEquipment.id
                            ? { ...eq, rotation: ((eq.rotation || 0) + 45) % 360 }
                            : eq
                        ),
                      }))
                    }
                    className="px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-sky-300 font-semibold flex items-center gap-1"
                  >
                    <RotateCw className="w-3.5 h-3.5" /> Rotar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (selectedItem.kind === 'player') {
                      updateActiveFrame((f) => ({
                        ...f,
                        jugadores: f.jugadores.filter((p) => p.id !== selectedItem.id),
                      }));
                    } else if (selectedItem.kind === 'ball') {
                      updateActiveFrame((f) => ({
                        ...f,
                        pelotas: f.pelotas.filter((b) => b.id !== selectedItem.id),
                      }));
                    } else if (selectedItem.kind === 'equipment') {
                      setBoardState((prev) => ({
                        ...prev,
                        equipment: prev.equipment.filter(
                          (eq) => eq.id !== selectedItem.id
                        ),
                      }));
                    }
                    setSelectedItem(null);
                  }}
                  className="px-2 py-1 rounded-full bg-red-950/80 hover:bg-red-900 text-red-300 font-semibold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Quitar
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Toast Notification */}
            {toast && (
              <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 bg-slate-900/95 border border-emerald-500/60 text-emerald-200 px-3.5 py-2 rounded-full shadow-xl text-xs font-semibold flex items-center gap-2 pointer-events-none">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{toast}</span>
              </div>
            )}
          </div>

          {/* Bottom Bar: Suplentes / Equipo B / Rival */}
          <PlayerDock
            variant="bottom"
            squad={squad}
            playersOnPitch={currentFrame.jugadores}
            teamAppearance={boardState.teamAppearance}
            onStartDragPlayer={handleStartDragPlayer}
            onTogglePlayerOnPitch={handleTogglePlayerOnPitch}
            onOpenSquadModal={handleOpenSquadModal}
          />

          {/* Bottom Timeline Animation Bar */}
          <TimelineBar
            frames={boardState.frames}
            activeFrameIndex={boardState.activeFrameIndex}
            isPlaying={isPlaying}
            speed={speed}
            onTogglePlay={handleTogglePlay}
            onPrevFrame={handlePrevFrame}
            onNextFrame={handleNextFrame}
            onSelectFrame={handleSelectFrame}
            onRecordFrame={handleRecordFrame}
            onDeleteFrame={handleDeleteFrame}
            onChangeSpeed={setSpeed}
          />
        </main>

        {/* Right Collapsible Multimodal AI Assistant Panel */}
        <AiAssistantPanel
          isOpen={isAiOpen}
          onClose={handleCloseAiPanel}
          apiKey={apiKey}
          pitchMode={boardState.pitchMode}
          teamAppearance={boardState.teamAppearance}
          onOpenSettings={handleOpenSettingsModal}
          onCaptureBoard={handleCaptureBoardForAi}
          onLoadScenario={handleLoadScenario}
          onSaveToLibrary={handleSaveAiToLibrary}
          onResultGenerated={setLastAiResult}
        />
      </div>

      {/* Floating External Drag Ghost (Touch & Mouse) */}
      {externalDrag && (
        <div
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2"
          style={{ left: externalDrag.x, top: externalDrag.y }}
        >
          {externalDrag.kind === 'player' ? (
            <div
              className="w-10 h-10 rounded-full border-2 border-white shadow-2xl flex items-center justify-center font-extrabold text-sm"
              style={{
                backgroundColor:
                  externalDrag.player.equipo === 'A'
                    ? boardState.teamAppearance.colorA
                    : boardState.teamAppearance.colorB,
                color:
                  externalDrag.player.equipo === 'A'
                    ? boardState.teamAppearance.colorTextoA
                    : boardState.teamAppearance.colorTextoB,
              }}
            >
              {externalDrag.player.dorsal}
            </div>
          ) : (
            <div className="px-3 py-1.5 rounded-full bg-emerald-600 text-white border border-white/80 text-xs font-bold shadow-2xl uppercase">
              + {externalDrag.eqType}
            </div>
          )}
        </div>
      )}

      {/* MODALS */}
      <SquadModal
        isOpen={squadModalOpen}
        onClose={() => setSquadModalOpen(false)}
        squad={squad}
        onUpdateSquad={setSquad}
        teamAppearance={boardState.teamAppearance}
        onUpdateTeamAppearance={(teamAppearance: TeamAppearance) =>
          setBoardState((prev) => ({ ...prev, teamAppearance }))
        }
      />

      <FormationsModal
        isOpen={formationsModalOpen}
        onClose={() => setFormationsModalOpen(false)}
        pitchMode={boardState.pitchMode}
        customSystems={customSystems}
        playersOnPitch={currentFrame.jugadores}
        onApplySystem={handleApplySystem}
        onSaveCustomSystem={(sys) => setCustomSystems((prev) => [sys, ...prev])}
        onDeleteCustomSystem={(id) =>
          setCustomSystems((prev) => prev.filter((s) => s.id !== id))
        }
      />

      <LibraryModal
        isOpen={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        exercises={library}
        teamAppearance={boardState.teamAppearance}
        onSaveCurrentBoard={handleSaveManualToLibrary}
        onLoadExercise={handleLoadExerciseFromLibrary}
        onDeleteExercise={(id) =>
          setLibrary((prev) => prev.filter((e) => e.id !== id))
        }
      />

      <PdfExportModal
        isOpen={pdfModalOpen}
        onClose={() => setPdfModalOpen(false)}
        boardState={boardState}
        lastAiResult={lastAiResult}
        onExportSuccess={showToast}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        apiKey={apiKey}
        onSaveApiKey={(k) => {
          setApiKey(k);
          saveApiKey(k);
          clearGeminiClientCache();
        }}
        onResetBoardToDefault={() => {
          setIsPlaying(false);
          setSelectedItem(null);
          setBoardState(INITIAL_BOARD_STATE);
          showToast('Pizarra reiniciada al parado inicial');
        }}
      />
    </div>
  );
}

export default App;
